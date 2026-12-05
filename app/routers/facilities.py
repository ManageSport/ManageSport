from datetime import timezone
from fastapi import APIRouter,Depends,Request,Query
from sqlalchemy import select,insert,delete
from ..db import get_db
from ..tables import facilities,courts,court_compositions,court_blocks,pricing_rules
from ..schemas import Facility,FacilityPatch,Court,CourtPatch,Block,Sport,patch_data
from ..common import ok,page,must,create,change,scope,lock_facility,audit,fail,utc,valid_range,now,VN
from ..security import current_user
from ..scheduling import minutes,validate_hours,relations,conflicts,future_bookings,check_block
router=APIRouter(tags=['2. Cơ sở, Sân tập & Lịch chặn sân'])
def sport_types(db,id): return sorted(set(db.scalars(select(courts.c.sport_type).where(courts.c.facility_id==id,courts.c.status=='ACTIVE'))))
def facility_view(db,f): return {**f,'sport_types':sport_types(db,f['id'])}
def court_view(db,c): return {**c,'child_court_ids':sorted(db.scalars(select(court_compositions.c.child_court_id).where(court_compositions.c.parent_court_id==c['id'])))}
def facility_valid(f):
    a,b=minutes(f['open_time']),minutes(f['close_time']); step=f['slot_step_minutes']
    if b<=a or (b-a)%step or f['min_booking_minutes']%step or f['min_booking_minutes']>b-a: fail(422,'INVALID_TIME_RANGE','Giờ hoạt động hoặc thời lượng tối thiểu không phù hợp bước slot.')
@router.get('/facilities')
def list_facilities(page_number:int=Query(1,alias='page',ge=1),limit:int=Query(20,ge=1,le=100),sport_type:Sport|None=None,area:str|None=None,db=Depends(get_db)):
    q=select(facilities).where(facilities.c.status=='ACTIVE')
    if area: q=q.where(facilities.c.area==area)
    if sport_type: q=q.where(facilities.c.id.in_(select(courts.c.facility_id).where(courts.c.sport_type==sport_type,courts.c.status=='ACTIVE')))
    r=page(db,q.order_by(facilities.c.id),page_number,limit)
    for f in r['data']: f['sport_types']=sport_types(db,f['id'])
    return r
@router.get('/facilities/{facility_id}')
def get_facility(facility_id:int,request:Request,db=Depends(get_db)):
    f=must(db,facilities,facility_id)
    if f['status']!='ACTIVE': fail(404,'RESOURCE_NOT_FOUND','Cơ sở không hoạt động.')
    return ok(request,facility_view(db,f))
@router.post('/facilities',status_code=201)
def post_facility(body:Facility,request:Request,u=Depends(current_user),db=Depends(get_db)):
    if u['role']!='SUPER_ADMIN': fail(403,'INSUFFICIENT_PERMISSION','Chỉ Super Admin được tạo cơ sở.')
    d=body.model_dump(); facility_valid(d); f=create(db,facilities,d); audit(db,request,u,'CREATE','facilities',f['id'],after=f); db.commit(); return ok(request,f)
@router.patch('/facilities/{facility_id}')
def patch_facility(facility_id:int,body:FacilityPatch,request:Request,u=Depends(current_user),db=Depends(get_db)):
    f=lock_facility(db,facility_id); scope(db,u,facility_id); d=patch_data(body,('phone','area')); new={**f,**d}; facility_valid(new)
    if any(k in d and d[k]!=f[k] for k in ('open_time','close_time','slot_step_minutes','min_booking_minutes','status')):
        cs,m=relations(db,facility_id)
        if future_bookings(db,set(cs)): fail(409,'SLOT_ALREADY_BOOKED','Có đơn tương lai; không thể đổi cấu hình vận hành.')
        if db.scalar(select(court_blocks.c.id).where(court_blocks.c.court_id.in_(cs),court_blocks.c.end_at>now()).limit(1)): fail(409,'COURT_UNDER_MAINTENANCE','Có lịch chặn tương lai; hãy xử lý trước.')
        for rule in db.execute(select(pricing_rules).where(pricing_rules.c.facility_id==facility_id,pricing_rules.c.is_active==True)).mappings(): validate_hours(new,rule['start_time'],rule['end_time'])
    result=change(db,facilities,facility_id,d); audit(db,request,u,'UPDATE','facilities',facility_id,f,result); db.commit(); return ok(request,result)
@router.get('/facilities/{facility_id}/courts')
def list_courts(facility_id:int,page_number:int=Query(1,alias='page',ge=1),limit:int=Query(20,ge=1,le=100),sport_type:Sport|None=None,db=Depends(get_db)):
    f=must(db,facilities,facility_id)
    if f['status']!='ACTIVE': fail(404,'RESOURCE_NOT_FOUND','Cơ sở không hoạt động.')
    q=select(courts).where(courts.c.facility_id==facility_id)
    if sport_type: q=q.where(courts.c.sport_type==sport_type)
    r=page(db,q.order_by(courts.c.id),page_number,limit); r['data']=[court_view(db,c) for c in r['data']]; return r

def check_composition(db,facility_id,id,data,children):
    cs,m=relations(db,facility_id)
    if len(set(children))!=len(children) or id in children or (data['is_composite'] and len(children)<2) or (not data['is_composite'] and children): fail(422,'INVALID_COMPOSITION','Sân ghép cần ít nhất hai sân đơn khác nhau.')
    for c in children:
        if c not in cs or cs[c]['is_composite'] or cs[c]['sport_type']!=data['sport_type']: fail(422,'INVALID_COMPOSITION','Sân con phải là sân đơn cùng cơ sở, cùng bộ môn.')
    if id is not None:
        for p,child_ids in m.items():
            if id in child_ids and (data['is_composite'] or data['sport_type']!=cs[p]['sport_type']): fail(422,'INVALID_COMPOSITION','Thay đổi không hợp lệ với sân ghép cha.')

def set_children(db,id,children):
    db.execute(delete(court_compositions).where(court_compositions.c.parent_court_id==id))
    if children: db.execute(insert(court_compositions),[{'parent_court_id':id,'child_court_id':c} for c in children])
@router.post('/facilities/{facility_id}/courts',status_code=201)
def post_court(facility_id:int,body:Court,request:Request,u=Depends(current_user),db=Depends(get_db)):
    lock_facility(db,facility_id); scope(db,u,facility_id); d=body.model_dump(); children=d.pop('child_court_ids'); check_composition(db,facility_id,None,d,children)
    c=create(db,courts,{**d,'facility_id':facility_id}); set_children(db,c['id'],children); result=court_view(db,c); audit(db,request,u,'CREATE','courts',c['id'],after=result); db.commit(); return ok(request,result)
@router.patch('/courts/{court_id}')
def patch_court(court_id:int,body:CourtPatch,request:Request,u=Depends(current_user),db=Depends(get_db)):
    c=must(db,courts,court_id); fid=c['facility_id']; lock_facility(db,fid); scope(db,u,fid); c=must(db,courts,court_id); before=court_view(db,c); d=patch_data(body); children=d.pop('child_court_ids',before['child_court_ids']); new={**c,**d}; check_composition(db,fid,court_id,new,children)
    if set(children)!=set(before['child_court_ids']) or any(k in d and d[k]!=c[k] for k in ('sport_type','status','is_composite')):
        cs,m=relations(db,fid); affected=conflicts(m,court_id)
        for child in children: affected|=conflicts(m,child)
        if future_bookings(db,affected): fail(409,'SLOT_ALREADY_BOOKED','Có đơn tương lai bị ảnh hưởng.')
        if db.scalar(select(court_blocks.c.id).where(court_blocks.c.court_id.in_(affected),court_blocks.c.end_at>now()).limit(1)): fail(409,'COURT_UNDER_MAINTENANCE','Có lịch chặn tương lai bị ảnh hưởng.')
        if new['sport_type']!=c['sport_type'] and db.scalar(select(pricing_rules.c.id).where(pricing_rules.c.court_id==court_id,pricing_rules.c.is_active==True).limit(1)): fail(409,'PRICING_RULE_CONFLICT','Sân đang có bảng giá riêng.')
    result=change(db,courts,court_id,d); set_children(db,court_id,children); result=court_view(db,result); audit(db,request,u,'UPDATE','courts',court_id,before,result); db.commit(); return ok(request,result)
@router.post('/courts/{court_id}/blocks',status_code=201)
def post_block(court_id:int,body:Block,request:Request,u=Depends(current_user),db=Depends(get_db)):
    c=must(db,courts,court_id); f=lock_facility(db,c['facility_id']); scope(db,u,f['id']); start,end=utc(body.start_at),utc(body.end_at); valid_range(start,end)
    a=start.replace(tzinfo=timezone.utc).astimezone(VN); b=end.replace(tzinfo=timezone.utc).astimezone(VN)
    if a.date()==b.date(): validate_hours(f,a.time(),b.time())
    else:
        validate_hours(f,a.time(),f['close_time'])
        validate_hours(f,f['open_time'],b.time())
    cs,m=relations(db,f['id']); check_block(db,conflicts(m,court_id),court_id,start,end)
    result=create(db,court_blocks,{'court_id':court_id,'start_at':start,'end_at':end,'reason':body.reason,'created_by':u['id']}); audit(db,request,u,'CREATE','court_blocks',result['id'],after=result); db.commit(); return ok(request,result)
@router.delete('/court-blocks/{block_id}')
def delete_block(block_id:int,request:Request,u=Depends(current_user),db=Depends(get_db)):
    b=must(db,court_blocks,block_id); c=must(db,courts,b['court_id']); lock_facility(db,c['facility_id']); scope(db,u,c['facility_id']); b=must(db,court_blocks,block_id); db.execute(delete(court_blocks).where(court_blocks.c.id==block_id)); audit(db,request,u,'DELETE','court_blocks',block_id,before=b); db.commit(); return ok(request,{'id':block_id,'court_id':b['court_id'],'deleted':True,'message':'Đã gỡ lịch chặn sân thành công.'})
