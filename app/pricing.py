from sqlalchemy import select,func
from .tables import pricing_rules,holidays,vouchers,voucher_usages
from .common import fail,now
from .scheduling import minutes,validate_hours,relations,physical

def quote(db,f,items):
    if f['status']!='ACTIVE': fail(422,'FACILITY_INACTIVE','Cơ sở không hoạt động.')
    cs,m=relations(db,f['id']); total=0; intervals=[]
    for item in items:
        c=cs.get(item.court_id)
        if not c: fail(404,'RESOURCE_NOT_FOUND','Không tìm thấy sân trong cơ sở.')
        if any(cs[i]['status']!='ACTIVE' for i in physical(m,c['id'])|{c['id']}): fail(409,'COURT_UNDER_MAINTENANCE','Sân không hoạt động.')
        validate_hours(f,item.start_time,item.end_time,f['min_booking_minutes']); a,b=minutes(item.start_time),minutes(item.end_time)
        resources=physical(m,c['id'])
        for day,x,y,other in intervals:
            if day==item.date and x<b and y>a and resources&other: fail(422,'INVALID_TIME_RANGE','Các khung giờ trong yêu cầu bị trùng.')
        intervals.append((item.date,a,b,resources))
        day='HOLIDAY' if db.scalar(select(holidays.c.date).where(holidays.c.date==item.date)) else ('WEEKEND' if item.date.weekday()>=5 else 'WEEKDAY')
        rules=list(db.execute(select(pricing_rules).where(pricing_rules.c.facility_id==f['id'],pricing_rules.c.sport_type==c['sport_type'],pricing_rules.c.day_type==day,pricing_rules.c.is_active==True,(pricing_rules.c.court_id==c['id'])|pricing_rules.c.court_id.is_(None))).mappings())
        points=sorted({a,b}|{p for r in rules for p in (minutes(r['start_time']),minutes(r['end_time'])) if a<p<b})
        for x,y in zip(points,points[1:]):
            eligible=[r for r in rules if minutes(r['start_time'])<=x and minutes(r['end_time'])>=y]
            if not eligible: fail(422,'PRICING_RULE_NOT_FOUND','Chưa cấu hình giá cho toàn bộ khung giờ.')
            eligible.sort(key=lambda r:(r['court_id'] is not None,r['priority']),reverse=True)
            r=eligible[0]
            if len(eligible)>1 and (r['court_id'] is not None,r['priority'])==(eligible[1]['court_id'] is not None,eligible[1]['priority']): fail(409,'PRICING_RULE_OVERLAP','Nhiều bảng giá có cùng mức ưu tiên.')
            # VND: half-up per segment, without float.
            total+=((r['price_per_hour']+r['lighting_fee_per_hour'])*(y-x)+30)//60
    return total

def discount_for(db,v,user_id,items,total):
    def invalid(msg,details=None): fail(422,'VOUCHER_NOT_APPLICABLE',msg,details)
    t=now()
    if not v or not v['is_active'] or not v['valid_from']<=t<v['valid_to']: invalid('Mã không tồn tại, chưa có hiệu lực hoặc đã hết hạn.')
    if v['used_count']>=v['usage_limit']: invalid('Mã đã hết lượt sử dụng.')
    used=db.scalar(select(func.count()).select_from(voucher_usages).where(voucher_usages.c.voucher_id==v['id'],voucher_usages.c.user_id==user_id))
    if used>=v['per_user_limit']: invalid('Bạn đã hết lượt sử dụng mã.')
    if total<v['min_order_amount']: invalid('Đơn hàng chưa đạt giá trị tối thiểu.',[{'min_order_amount':v['min_order_amount'],'current_order_amount':total}])
    if v['applicable_start_time'] is not None:
        if any(i.start_time<v['applicable_start_time'] or i.end_time>v['applicable_end_time'] for i in items): invalid('Khung giờ không áp dụng voucher.')
    d=total*v['discount_value']//100 if v['discount_type']=='PERCENTAGE' else v['discount_value']
    if v['max_discount_amount'] is not None: d=min(d,v['max_discount_amount'])
    return min(total,d)
