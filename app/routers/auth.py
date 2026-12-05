from fastapi import APIRouter,Depends,Request
from sqlalchemy import select,update,or_
from ..db import get_db
from ..tables import users,refresh_tokens
from ..schemas import Register,Login,Token,UserPatch,patch_data
from ..security import hash_password,verify_password,issue,digest,current_user,public,DUMMY_HASH
from ..common import row,create,change,must,now,ok,fail
router=APIRouter(tags=['1. Xác thực & Tài khoản'])
def unique(db,data,uid=None):
    for k in ('phone','email'):
        if data.get(k):
            q=select(users.c.id).where(users.c[k]==data[k]); q=q.where(users.c.id!=uid) if uid else q
            if db.scalar(q): fail(409,k.upper()+'_ALREADY_EXISTS','Thông tin đã được sử dụng.')
@router.post('/auth/register',status_code=201)
def register(body:Register,request:Request,db=Depends(get_db)):
    d=body.model_dump(exclude={'password'}); d['email']=d['email'].lower() if d['email'] else None
    unique(db,d); u=create(db,users,{**d,'password_hash':hash_password(body.password)}); db.commit(); return ok(request,public(u))
@router.post('/auth/login')
def login(body:Login,request:Request,db=Depends(get_db)):
    u=row(db,select(users).where(or_(users.c.phone==body.identifier,users.c.email==body.identifier.lower())))
    if not verify_password(body.password,u['password_hash'] if u else DUMMY_HASH) or not u: fail(401,'INVALID_CREDENTIALS','Sai tài khoản hoặc mật khẩu.')
    u=must(db,users,u['id'],lock=True)
    if not verify_password(body.password,u['password_hash']): fail(401,'INVALID_CREDENTIALS','Sai tài khoản hoặc mật khẩu.')
    if u['status']!='ACTIVE': fail(403,'ACCOUNT_INACTIVE','Tài khoản không hoạt động.')
    data=issue(db,u); db.commit(); return ok(request,{**data,'user':public(u)})
@router.post('/auth/refresh')
def refresh(body:Token,request:Request,db=Depends(get_db)):
    t=row(db,select(refresh_tokens).where(refresh_tokens.c.token_hash==digest(body.refresh_token)))
    if not t: fail(401,'INVALID_REFRESH_TOKEN','Refresh token không hợp lệ.')
    u=must(db,users,t['user_id'],lock=True); t=must(db,refresh_tokens,t['id'],lock=True)
    if t['revoked_at']:
        db.execute(update(refresh_tokens).where(refresh_tokens.c.family_id==t['family_id'],refresh_tokens.c.revoked_at.is_(None)).values(revoked_at=now())); db.commit(); fail(401,'INVALID_REFRESH_TOKEN','Refresh token đã bị thu hồi.')
    if t['expires_at']<=now(): fail(401,'REFRESH_TOKEN_EXPIRED','Refresh token hết hạn.')
    if u['status']!='ACTIVE': fail(403,'ACCOUNT_INACTIVE','Tài khoản không hoạt động.')
    change(db,refresh_tokens,t['id'],{'revoked_at':now()}); data=issue(db,u,t['family_id']); db.commit(); return ok(request,data)
@router.post('/auth/logout')
def logout(body:Token,request:Request,u=Depends(current_user),db=Depends(get_db)):
    must(db,users,u['id'],lock=True)
    t=row(db,select(refresh_tokens).where(refresh_tokens.c.user_id==u['id'],refresh_tokens.c.token_hash==digest(body.refresh_token)))
    if t: db.execute(update(refresh_tokens).where(refresh_tokens.c.family_id==t['family_id'],refresh_tokens.c.revoked_at.is_(None)).values(revoked_at=now()))
    db.commit(); return ok(request,{'message':'Đăng xuất thành công.'})
@router.get('/users/me')
def me(request:Request,u=Depends(current_user)): return ok(request,public(u))
@router.patch('/users/me')
def patch_me(body:UserPatch,request:Request,u=Depends(current_user),db=Depends(get_db)):
    u=must(db,users,u['id'],lock=True); d=patch_data(body,('phone','email')); old=d.pop('current_password',None); new=d.pop('new_password',None)
    if d.get('email'): d['email']=d['email'].lower()
    if not (d.get('phone',u['phone']) or d.get('email',u['email'])): fail(422,'VALIDATION_ERROR','Cần phone hoặc email.')
    unique(db,d,u['id'])
    if new:
        if not verify_password(old,u['password_hash']): fail(401,'INVALID_CREDENTIALS','Mật khẩu hiện tại không đúng.')
        d['password_hash']=hash_password(new); db.execute(update(refresh_tokens).where(refresh_tokens.c.user_id==u['id'],refresh_tokens.c.revoked_at.is_(None)).values(revoked_at=now()))
    d['updated_at']=now(); u=change(db,users,u['id'],d); db.commit(); return ok(request,public(u))
