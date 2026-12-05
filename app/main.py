import logging
from uuid import uuid4
from fastapi import FastAPI,Request,HTTPException
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from sqlalchemy.exc import IntegrityError,OperationalError
from .routers import auth,facilities,pricing
app=FastAPI(title='Sports Venue Management API',version='1.0.0',description='21 endpoint nhóm 1–3; API Booking chưa triển khai.')
@app.middleware('http')
async def trace(request:Request,call_next):
    request.state.trace_id='req_'+uuid4().hex
    response=await call_next(request); response.headers['X-Trace-Id']=request.state.trace_id; return response

def error(request,status,code,message,details=None):
    return JSONResponse(status_code=status,content={'success':False,'error':{'code':code,'message':message,'details':details or [],'trace_id':request.state.trace_id}},headers={'WWW-Authenticate':'Bearer'} if status==401 else {})
@app.exception_handler(HTTPException)
async def http_error(request,exc):
    d=exc.detail if isinstance(exc.detail,dict) else {'code':'HTTP_ERROR','message':str(exc.detail)}
    return error(request,exc.status_code,d['code'],d['message'],d.get('details'))
@app.exception_handler(RequestValidationError)
async def validation(request,exc):
    return error(request,422,'VALIDATION_ERROR','Dữ liệu đầu vào không hợp lệ.',[{'field':'.'.join(map(str,e['loc'])),'message':e['msg']} for e in exc.errors()])
@app.exception_handler(IntegrityError)
async def integrity(request,exc):
    msg=str(exc.orig).lower()
    code='PHONE_ALREADY_EXISTS' if 'phone' in msg else 'EMAIL_ALREADY_EXISTS' if 'email' in msg else 'VOUCHER_CODE_EXISTS' if 'vouchers' in msg and 'code' in msg else 'DUPLICATE_OR_CONSTRAINT'
    return error(request,409,code,'Dữ liệu trùng hoặc vi phạm ràng buộc.')
@app.exception_handler(OperationalError)
async def database_error(request,exc):
    logging.getLogger(__name__).error('Database operation failed; trace=%s',request.state.trace_id)
    return error(request,503,'DATABASE_UNAVAILABLE','Không thể hoàn tất giao dịch; vui lòng thử lại.')
@app.exception_handler(Exception)
async def unexpected(request,exc):
    logging.getLogger(__name__).error('Unexpected error; trace=%s type=%s',request.state.trace_id,type(exc).__name__)
    return error(request,500,'INTERNAL_SERVER_ERROR','Lỗi hệ thống.')
for router in (auth.router,facilities.router,pricing.router): app.include_router(router,prefix='/api/v1')
