import os
os.environ['DATABASE_URL']='sqlite+pysqlite:///:memory:'
os.environ['JWT_SECRET']='only-for-unit-tests-not-production-0123456789'
from fastapi.testclient import TestClient
from app.db import engine
from app.tables import metadata,bookings,booking_slots
from app.main import app
from seed_data import seed,PASSWORD
from datetime import date,time
import pytest

@pytest.fixture
def client():
    metadata.drop_all(engine()); metadata.create_all(engine())
    with engine().begin() as c: seed(c)
    with TestClient(app) as c: yield c

def call(c,method,path,status=200,**kw):
    r=c.request(method,'/api/v1'+path,**kw)
    assert r.status_code==status,(method,path,r.status_code,r.text)
    assert r.json()['success']==(status<400)
    return r.json().get('data',r.json().get('error'))
def auth(c,email):
    t=call(c,'POST','/auth/login',json={'identifier':email+'@example.com','password':PASSWORD})
    return {'Authorization':'Bearer '+t['access_token']},t

def test_all_21_endpoints(client):
    c=client
    assert sum(len(p) for p in c.get('/openapi.json').json()['paths'].values())==21
    u=call(c,'POST','/auth/register',201,json={'full_name':'Nguyen An','phone':'0912345678','email':'an@example.com','password':PASSWORD}); assert u['role']=='CUSTOMER' and 'password_hash' not in u
    h,t=auth(c,'an'); assert call(c,'GET','/users/me',headers=h)['id']==u['id']
    assert call(c,'PATCH','/users/me',headers=h,json={'full_name':'An Minh'})['full_name']=='An Minh'
    nt=call(c,'POST','/auth/refresh',json={'refresh_token':t['refresh_token']})
    call(c,'POST','/auth/logout',headers={'Authorization':'Bearer '+nt['access_token']},json={'refresh_token':nt['refresh_token']})
    call(c,'POST','/auth/refresh',401,json={'refresh_token':nt['refresh_token']})
    admin,_=auth(c,'admin'); manager,_=auth(c,'manager')
    assert len(call(c,'GET','/facilities'))==2
    assert call(c,'GET','/facilities/1')['slot_step_minutes']==30
    f=call(c,'POST','/facilities',201,headers=admin,json={'name':'Test','address':'HCM','open_time':'06:00','close_time':'23:00'})
    call(c,'PATCH','/facilities/'+str(f['id']),headers=admin,json={'default_deposit_rate':0.5})
    call(c,'PATCH','/facilities/2',403,headers=manager,json={'name':'Forbidden'})
    assert len(call(c,'GET','/facilities/1/courts'))==4
    court=call(c,'POST','/facilities/1/courts',201,headers=manager,json={'name':'Sân mới','sport_type':'FOOTBALL'})
    cid=court['id']; call(c,'PATCH',f'/courts/{cid}',headers=manager,json={'name':'Đổi tên'})
    b=call(c,'POST',f'/courts/{cid}/blocks',201,headers=manager,json={'start_at':'2026-12-10T08:00:00+07:00','end_at':'2026-12-10T09:00:00+07:00','reason':'Test'})
    call(c,'DELETE',f"/court-blocks/{b['id']}",headers=manager)
    assert call(c,'GET','/facilities/1/pricing-rules?day_type=WEEKDAY&sport_type=FOOTBALL')
    rule={'name':'Giá riêng','sport_type':'FOOTBALL','court_id':cid,'day_type':'WEEKDAY','start_time':'06:00','end_time':'23:00','price_per_hour':123000}
    r=call(c,'POST','/facilities/1/pricing-rules',201,headers=manager,json=rule)
    call(c,'POST','/facilities/1/pricing-rules',409,headers=manager,json=rule)
    call(c,'PATCH',f"/pricing-rules/{r['id']}",headers=manager,json={'price_per_hour':150000})
    assert not call(c,'DELETE',f"/pricing-rules/{r['id']}",headers=manager)['is_active']
    call(c,'POST','/vouchers',201,headers=manager,json={'facility_id':1,'code':'TEST','name':'Test','discount_type':'FIXED_AMOUNT','discount_value':50000,'usage_limit':20,'valid_from':'2025-01-01T00:00:00+07:00','valid_to':'2035-01-01T00:00:00+07:00'})
    out=call(c,'POST','/vouchers/validate',headers=h,json={'facility_id':1,'code':'CHAOBANMOI','items':[{'court_id':101,'date':'2026-12-10','start_time':'16:30','end_time':'18:30'}]}); assert (out['order_amount'],out['discount_amount'],out['final_amount'])==(825000,50000,775000)

def test_conflicts_and_validation(client):
    c=client; manager,_=auth(c,'manager'); customer,_=auth(c,'customer')
    payload={'start_at':'2026-12-10T09:00:00+07:00','end_at':'2026-12-10T10:00:00+07:00','reason':'Trùng'}
    assert call(c,'POST','/courts/103/blocks',409,headers=manager,json=payload)['code']=='COMPOSITE_COURT_CONFLICT'
    call(c,'POST','/courts/102/blocks',201,headers=manager,json=payload) # siblings don't conflict
    with engine().begin() as db:
        db.execute(bookings.insert(),dict(id=500,booking_code='TESTBOOK',facility_id=1,customer_id=3,booking_status='CONFIRMED',payment_status='PAID',source='ONLINE'))
        db.execute(booking_slots.insert(),dict(booking_id=500,court_id=101,booking_date=date(2026,12,10),start_time=time(18),end_time=time(19),price_breakdown_json=[],slot_total=450000))
    payload.update(start_at='2026-12-10T18:00:00+07:00',end_at='2026-12-10T19:00:00+07:00')
    assert call(c,'POST','/courts/103/blocks',409,headers=manager,json=payload)['code']=='COMPOSITE_COURT_CONFLICT'
    call(c,'POST','/courts/101/blocks',403,headers=customer,json=payload)
    call(c,'PATCH','/users/me',422,headers=customer,json={'role':'SUPER_ADMIN'})
    call(c,'POST','/vouchers/validate',422,headers=customer,json={'facility_id':1,'code':'MISSING','items':[{'court_id':101,'date':'2026-12-10','start_time':'16:30','end_time':'18:30'}]})
