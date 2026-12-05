from fastapi import APIRouter,Depends,Request,Query
from sqlalchemy import select
from ..db import get_db
from ..tables import facilities,courts,pricing_rules,vouchers
from ..schemas import Pricing,PricingPatch,Voucher,VoucherValidate,Sport,Day,patch_data
from ..common import ok,page,must,create,change,scope,lock_facility,audit,fail,utc,valid_range,row
from ..security import current_user
from ..scheduling import validate_hours,minutes
from ..pricing import quote,discount_for
router=APIRouter(tags=['3. Bảng giá & Mã khuyến mãi'])
def validate_rule(db,f,d,id=None):
    validate_hours(f,d['start_time'],d['end_time'])
    if d['court_id'] is not None:
        c=must(db,courts,d['court_id'])
        if c['facility_id']!=f['id'] or c['sport_type']!=d['sport_type']: fail(422,'VALIDATION_ERROR','Sân không thuộc cơ sở hoặc sai bộ môn.')
    if d['is_active']:
        q=select(pricing_rules.c.id).where(pricing_rules.c.facility_id==f['id'],pricing_rules.c.sport_type==d['sport_type'],pricing_rules.c.court_id==d['court_id'],pricing_rules.c.day_type==d['day_type'],pricing_rules.c.priority==d['priority'],pricing_rules.c.is_active==True,pricing_rules.c.start_time<d['end_time'],pricing_rules.c.end_time>d['start_time'])
        if id is not None: q=q.where(pricing_rules.c.id!=id)
        if db.scalar(q.limit(1)): fail(409,'PRICING_RULE_OVERLAP','Quy tắc giá trùng khung giờ và mức ưu tiên.')
@router.get('/facilities/{facility_id}/pricing-rules')
def list_rules(facility_id:int,page_number:int=Query(1,alias='page',ge=1),limit:int=Query(20,ge=1,le=100),sport_type:Sport|None=None,day_type:Day|None=None,court_id:int|None=None,db=Depends(get_db)):
    f=must(db,facilities,facility_id)
    if f['status']!='ACTIVE': fail(404,'RESOURCE_NOT_FOUND','Cơ sở không hoạt động.')
    q=select(pricing_rules).where(pricing_rules.c.facility_id==facility_id,pricing_rules.c.is_active==True)
    if sport_type: q=q.where(pricing_rules.c.sport_type==sport_type)
    if day_type: q=q.where(pricing_rules.c.day_type==day_type)
    if court_id: q=q.where((pricing_rules.c.court_id==court_id)|pricing_rules.c.court_id.is_(None))
    return page(db,q.order_by(pricing_rules.c.id),page_number,limit)
@router.post('/facilities/{facility_id}/pricing-rules',status_code=201)
def post_rule(facility_id:int,body:Pricing,request:Request,u=Depends(current_user),db=Depends(get_db)):
    f=lock_facility(db,facility_id); scope(db,u,facility_id); d=body.model_dump(); validate_rule(db,f,d); r=create(db,pricing_rules,{**d,'facility_id':facility_id}); audit(db,request,u,'CREATE','pricing_rules',r['id'],after=r); db.commit(); return ok(request,r)
@router.patch('/pricing-rules/{rule_id}')
def patch_rule(rule_id:int,body:PricingPatch,request:Request,u=Depends(current_user),db=Depends(get_db)):
    r=must(db,pricing_rules,rule_id); f=lock_facility(db,r['facility_id']); scope(db,u,f['id']); r=must(db,pricing_rules,rule_id); d=patch_data(body,('court_id',)); validate_rule(db,f,{**r,**d},rule_id); result=change(db,pricing_rules,rule_id,d); audit(db,request,u,'UPDATE','pricing_rules',rule_id,r,result); db.commit(); return ok(request,result)
@router.delete('/pricing-rules/{rule_id}')
def delete_rule(rule_id:int,request:Request,u=Depends(current_user),db=Depends(get_db)):
    r=must(db,pricing_rules,rule_id); f=lock_facility(db,r['facility_id']); scope(db,u,f['id']); r=must(db,pricing_rules,rule_id); result=change(db,pricing_rules,rule_id,{'is_active':False}); audit(db,request,u,'DEACTIVATE','pricing_rules',rule_id,r,result); db.commit(); return ok(request,{'id':rule_id,'is_active':False,'message':'Đã vô hiệu hóa quy tắc giá.'})
@router.post('/vouchers',status_code=201)
def post_voucher(body:Voucher,request:Request,u=Depends(current_user),db=Depends(get_db)):
    f=lock_facility(db,body.facility_id); scope(db,u,f['id']); d=body.model_dump(); d['code']=d['code'].upper(); d['valid_from']=utc(body.valid_from); d['valid_to']=utc(body.valid_to); valid_range(d['valid_from'],d['valid_to'])
    if body.discount_type=='PERCENTAGE' and body.discount_value>100: fail(422,'VALIDATION_ERROR','Phần trăm giảm không vượt quá 100.')
    if bool(body.applicable_start_time)!=bool(body.applicable_end_time): fail(422,'INVALID_TIME_RANGE','Cần cả giờ bắt đầu và kết thúc áp dụng.')
    if body.applicable_start_time is not None: validate_hours(f,body.applicable_start_time,body.applicable_end_time)
    if db.scalar(select(vouchers.c.id).where(vouchers.c.code==d['code'])): fail(409,'VOUCHER_CODE_EXISTS','Mã đã tồn tại.')
    r=create(db,vouchers,d); audit(db,request,u,'CREATE','vouchers',r['id'],after=r); db.commit(); return ok(request,r)
@router.post('/vouchers/validate')
def validate_voucher(body:VoucherValidate,request:Request,u=Depends(current_user),db=Depends(get_db)):
    f=must(db,facilities,body.facility_id); v=row(db,select(vouchers).where(vouchers.c.code==body.code.upper(),vouchers.c.facility_id==f['id']))
    if not v: fail(422,'VOUCHER_NOT_APPLICABLE','Mã không áp dụng cho cơ sở này.')
    total=quote(db,f,body.items); discount=discount_for(db,v,u['id'],body.items,total)
    return ok(request,{'valid':True,'voucher_id':v['id'],'code':v['code'],'discount_type':v['discount_type'],'discount_value':v['discount_value'],'order_amount':total,'discount_amount':discount,'final_amount':total-discount,'currency':'VND','message':'Mã khuyến mãi hợp lệ.'})
