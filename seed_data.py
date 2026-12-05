"""Demo fixtures, never load into production. Passwords are deliberately public."""
from datetime import time,datetime,date
from decimal import Decimal
from app import tables as t
from app.security import hash_password
PASSWORD='Demo@123456'
def records():
    h=hash_password(PASSWORD)
    yield t.users,[dict(id=i,full_name=n,phone=p,email=e,password_hash=h,role=r) for i,n,p,e,r in [(1,'Demo Admin','0900000001','admin@example.com','SUPER_ADMIN'),(2,'Demo Manager','0900000002','manager@example.com','MANAGER'),(3,'Demo Customer','0900000003','customer@example.com','CUSTOMER'),(4,'Demo Staff','0900000004','staff@example.com','STAFF')]]
    yield t.facilities,[dict(id=i,name=n,address=a,area='HCM',phone='0909876543',open_time=time(6),close_time=time(23),slot_step_minutes=30,min_booking_minutes=60,default_deposit_rate=Decimal('0.3'),timezone='Asia/Ho_Chi_Minh',amenities=['PARKING','RESTROOM','LIGHTING'],status='ACTIVE') for i,n,a in [(1,'Sân thể thao ABC','Quận 7, TP.HCM'),(2,'Sân thể thao XYZ','Bình Thạnh, TP.HCM')]]
    yield t.user_facilities,[dict(user_id=i,facility_id=1) for i in [2,4]]
    yield t.courts,[dict(id=i,facility_id=f,name=n,sport_type=s,is_composite=g,status='ACTIVE') for i,f,n,s,g in [(101,1,'Sân 5A','FOOTBALL',False),(102,1,'Sân 5B','FOOTBALL',False),(103,1,'Sân 7AB','FOOTBALL',True),(104,1,'Sân cầu lông 1','BADMINTON',False),(201,2,'Sân Pickleball 1','PICKLEBALL',False)]]
    yield t.court_compositions,[dict(parent_court_id=103,child_court_id=i) for i in [101,102]]
    rr=[]
    for day,low,high in [('WEEKDAY',300000,400000),('WEEKEND',350000,450000),('HOLIDAY',400000,500000)]:
        for a,b,p,fee,n in [(6,17,low,0,'Giờ thường'),(17,23,high,50000,'Giờ vàng')]:
            rr.append(dict(id=len(rr)+1,facility_id=1,name=n+' '+day,sport_type='FOOTBALL',court_id=None,day_type=day,start_time=time(a),end_time=time(b),price_per_hour=p,lighting_fee_per_hour=fee,priority=1,is_active=True))
        for fid,sport,price in [(1,'BADMINTON',100000),(2,'PICKLEBALL',150000)]:
            rr.append(dict(id=len(rr)+1,facility_id=fid,name='Giá cơ bản '+day,sport_type=sport,court_id=None,day_type=day,start_time=time(6),end_time=time(23),price_per_hour=price,lighting_fee_per_hour=0,priority=1,is_active=True))
    yield t.pricing_rules,rr
    yield t.court_blocks,[dict(id=501,court_id=101,start_at=datetime(2026,12,10,1),end_at=datetime(2026,12,10,4),reason='Bảo trì mặt sân',created_by=2)]
    yield t.vouchers,[dict(id=1,facility_id=1,code='CHAOBANMOI',name='Chào khách mới',discount_type='PERCENTAGE',discount_value=10,max_discount_amount=50000,min_order_amount=300000,usage_limit=100,used_count=0,per_user_limit=1,valid_from=datetime(2025,1,1),valid_to=datetime(2035,1,1),applicable_start_time=time(6),applicable_end_time=time(23),is_active=True)]
    yield t.holidays,[dict(date=date(2026,12,25),name='Ngày lễ giả lập để test (không phải lịch nghỉ chính thức)')]

def seed(conn):
    for table,rows in records(): conn.execute(table.insert(),rows)
