from datetime import datetime, timedelta, time, timezone
from sqlalchemy import select, or_, and_
from .tables import courts,court_compositions,bookings,booking_slots,court_blocks
from .common import VN,now,fail

def minutes(t):
    if t.second or t.microsecond or t.tzinfo is not None: fail(422,'INVALID_TIME_RANGE','Giờ phải có dạng HH:mm.')
    return t.hour*60+t.minute

def validate_hours(f,start,end,min_duration=0):
    a,b=minutes(start),minutes(end); step=f['slot_step_minutes']; opening,closing=minutes(f['open_time']),minutes(f['close_time'])
    if a<opening or b>closing or b<=a or b-a<min_duration or (a-opening)%step or (b-opening)%step: fail(422,'INVALID_TIME_RANGE','Khung giờ ngoài giờ hoạt động hoặc không đúng bước slot.')

def relations(db,facility_id):
    cs=[dict(x) for x in db.execute(select(courts).where(courts.c.facility_id==facility_id)).mappings()]
    ids={c['id'] for c in cs}; mapping={i:set() for i in ids}
    for p,c in db.execute(select(court_compositions).where(court_compositions.c.parent_court_id.in_(ids))): mapping[p].add(c)
    return {c['id']:c for c in cs},mapping

def physical(mapping,id): return mapping[id] or {id}
def conflicts(mapping,id):
    own=physical(mapping,id)
    return {i for i in mapping if physical(mapping,i)&own}

def booking_query(ids):
    return select(booking_slots,bookings.c.booking_status).join(bookings,bookings.c.id==booking_slots.c.booking_id).where(booking_slots.c.court_id.in_(ids),or_(bookings.c.booking_status.in_(['CONFIRMED','CHECKED_IN']),and_(bookings.c.booking_status=='HOLDING',bookings.c.hold_expires_at>now())))

def future_bookings(db,ids):
    today=now().replace(tzinfo=timezone.utc).astimezone(VN)
    return db.execute(booking_query(ids).where(or_(booking_slots.c.booking_date>today.date(),and_(booking_slots.c.booking_date==today.date(),booking_slots.c.end_time>today.time()))).limit(1)).first() is not None

def check_block(db,ids,court_id,start,end):
    for r in db.execute(select(court_blocks).where(court_blocks.c.court_id.in_(ids),court_blocks.c.start_at<end,court_blocks.c.end_at>start)).mappings():
        fail(409,'COURT_UNDER_MAINTENANCE' if r['court_id']==court_id else 'COMPOSITE_COURT_CONFLICT','Đã tồn tại lịch chặn sân trùng thời gian.',[{'block_id':r['id'],'court_id':r['court_id']}])
    a=start.replace(tzinfo=timezone.utc).astimezone(VN); b=end.replace(tzinfo=timezone.utc).astimezone(VN)
    q=booking_query(ids).where(booking_slots.c.booking_date.between(a.date(),b.date()))
    for r in db.execute(q).mappings():
        x=datetime.combine(r['booking_date'],r['start_time'],VN); y=datetime.combine(r['booking_date'],r['end_time'],VN)
        if x<b and y>a: fail(409,'SLOT_ALREADY_BOOKED' if r['court_id']==court_id else 'COMPOSITE_COURT_CONFLICT','Đã có đơn đặt sân trùng thời gian.',[{'booking_id':r['booking_id'],'court_id':r['court_id']}])
