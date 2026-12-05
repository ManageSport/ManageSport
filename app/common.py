from datetime import datetime, time, timezone, timedelta
from decimal import Decimal
from uuid import uuid4
from fastapi import HTTPException, Request
from sqlalchemy import select, insert, update, func
from .tables import audit_logs, facilities, user_facilities
VN = timezone(timedelta(hours=7))
def now(): return datetime.now(timezone.utc).replace(tzinfo=None)
def utc(d):
    if d.tzinfo is None or d.utcoffset() is None: fail(422,'INVALID_TIME_RANGE','Thời điểm phải có múi giờ.')
    return d.astimezone(timezone.utc).replace(tzinfo=None)
def encode(v):
    if isinstance(v,datetime): return v.replace(tzinfo=timezone.utc).astimezone(VN).isoformat(timespec='seconds')
    if isinstance(v,time): return v.strftime('%H:%M')
    if isinstance(v,Decimal): return float(v)
    if isinstance(v,dict): return {k:encode(x) for k,x in v.items()}
    if isinstance(v,(list,tuple)): return [encode(x) for x in v]
    return v

def fail(status,code,message,details=None): raise HTTPException(status,detail={'code':code,'message':message,'details':details or []})
def ok(request,data): return {'success':True,'data':encode(data),'meta':{'timestamp':encode(now()),'trace_id':request.state.trace_id}}
def page(db,stmt,pg,limit):
    total=db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    return {'success':True,'data':encode([dict(x) for x in db.execute(stmt.offset((pg-1)*limit).limit(limit)).mappings()]),'pagination':{'page':pg,'limit':limit,'total':total,'total_pages':(total+limit-1)//limit}}
def row(db,stmt):
    r=db.execute(stmt).mappings().first(); return dict(r) if r else None
def must(db,table,id,lock=False):
    stmt=select(table).where(table.c.id==id)
    r=row(db,stmt.with_for_update() if lock else stmt)
    if not r: fail(404,'RESOURCE_NOT_FOUND','Không tìm thấy dữ liệu.')
    return r

def create(db,table,data):
    result=db.execute(insert(table).values(**data)); return must(db,table,result.inserted_primary_key[0])
def change(db,table,id,data):
    if data: db.execute(update(table).where(table.c.id==id).values(**data))
    return must(db,table,id)
def audit(db,request,user,action,table,id,before=None,after=None):
    db.execute(insert(audit_logs).values(actor_id=user['id'],action=action,entity_type=table,entity_id=id,before_json=encode(before),after_json=encode(after),ip_address=request.client.host if request.client else None))
def scope(db,user,facility_id):
    if user['role']=='SUPER_ADMIN': return
    if user['role']!='MANAGER' or not db.scalar(select(user_facilities.c.user_id).where(user_facilities.c.user_id==user['id'],user_facilities.c.facility_id==facility_id)): fail(403,'INSUFFICIENT_PERMISSION','Không có quyền quản lý cơ sở này.')
def lock_facility(db,id): return must(db,facilities,id,lock=True)
def valid_range(start,end):
    if start>=end: fail(422,'INVALID_TIME_RANGE','Giờ kết thúc phải sau giờ bắt đầu.')
