import os,secrets,hashlib
from datetime import timedelta
from uuid import uuid4
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError,InvalidHashError,VerificationError
from fastapi import Depends
from fastapi.security import HTTPBearer,HTTPAuthorizationCredentials
from sqlalchemy import select
from .db import get_db
from .tables import users,refresh_tokens
from .common import now,fail,row,create
ph=PasswordHasher()
bearer=HTTPBearer(auto_error=False)
def secret():
    s=os.getenv('JWT_SECRET','')
    if len(s)<32 or s.startswith('replace-'): raise RuntimeError('JWT_SECRET must be a random secret of at least 32 characters')
    return s
def hash_password(p): return ph.hash(p)
def verify_password(p,h):
    try: return ph.verify(h,p)
    except (VerifyMismatchError,InvalidHashError,VerificationError): return False
DUMMY_HASH=hash_password('dummy-password-never-used')
def digest(t): return hashlib.sha256(t.encode()).hexdigest()
def public(u): return {k:v for k,v in u.items() if k!='password_hash'}
def issue(db,u,family=None):
    t=secrets.token_urlsafe(48)
    create(db,refresh_tokens,{'user_id':u['id'],'token_hash':digest(t),'family_id':family or str(uuid4()),'expires_at':now()+timedelta(days=14)})
    access=jwt.encode({'sub':str(u['id']),'type':'access','iat':now(),'exp':now()+timedelta(minutes=30),'jti':str(uuid4())},secret(),algorithm='HS256')
    return {'access_token':access,'refresh_token':t,'token_type':'Bearer','expires_in':1800,'refresh_expires_in':1209600}
def current_user(creds:HTTPAuthorizationCredentials|None=Depends(bearer),db=Depends(get_db)):
    if not creds: fail(401,'UNAUTHORIZED','Cần access token.')
    try:
        data=jwt.decode(creds.credentials,secret(),algorithms=['HS256'],options={'require':['exp','sub','iat','type']})
        if data['type']!='access': raise ValueError()
        uid=int(data['sub'])
    except jwt.ExpiredSignatureError: fail(401,'TOKEN_EXPIRED','Access token đã hết hạn.')
    except (jwt.InvalidTokenError,ValueError,TypeError): fail(401,'INVALID_TOKEN','Access token không hợp lệ.')
    u=row(db,select(users).where(users.c.id==uid))
    if not u or u['status']!='ACTIVE': fail(403,'ACCOUNT_INACTIVE','Tài khoản không hoạt động.')
    return u
