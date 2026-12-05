from datetime import datetime,date,time
from decimal import Decimal
from typing import Literal, Annotated
from pydantic import BaseModel, ConfigDict, Field, model_validator, field_validator
Sport=Literal['FOOTBALL','BADMINTON','PICKLEBALL','TENNIS']
Day=Literal['WEEKDAY','WEEKEND','HOLIDAY']
Status=Literal['ACTIVE','MAINTENANCE','INACTIVE']
Name=Annotated[str,Field(min_length=1,max_length=150)]
Money=Annotated[int,Field(ge=0,le=10**12)]
Positive=Annotated[int,Field(gt=0)]
Password=Annotated[str,Field(min_length=8,max_length=128)]
class Model(BaseModel):
    model_config=ConfigDict(extra='forbid')
    @field_validator('*',mode='before')
    @classmethod
    def trim(cls,v,info):
        if isinstance(v,str) and info.field_name not in ('password','current_password','new_password'): return v.strip()
        return v
class Patch(Model):
    @model_validator(mode='after')
    def not_empty(self):
        if not self.model_fields_set: raise ValueError('Không có trường cập nhật')
        return self
class Register(Model):
    full_name:Name
    phone:str|None=Field(None,pattern=r'^\+?[0-9]{9,15}$')
    email:str|None=Field(None,max_length=255,pattern=r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
    password:Password
    @model_validator(mode='after')
    def contact(self):
        if not (self.phone or self.email): raise ValueError('Cần phone hoặc email')
        return self
class Login(Model):
    identifier:str=Field(min_length=1,max_length=255)
    password:str=Field(min_length=1,max_length=128)
class Token(Model):
    refresh_token:str=Field(min_length=20,max_length=512)
class UserPatch(Patch):
    full_name:Name|None=None
    phone:str|None=Field(None,pattern=r'^\+?[0-9]{9,15}$')
    email:str|None=Field(None,max_length=255,pattern=r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
    current_password:str|None=Field(None,max_length=128)
    new_password:Password|None=None
    @model_validator(mode='after')
    def pw(self):
        if bool(self.current_password)!=bool(self.new_password): raise ValueError('Cần cả current_password và new_password')
        return self
class Facility(Model):
    name:str=Field(min_length=1,max_length=200)
    address:str=Field(min_length=1,max_length=500)
    area:str|None=Field(None,max_length=100)
    phone:str|None=Field(None,max_length=20)
    open_time:time
    close_time:time
    slot_step_minutes:Literal[30,60]=30
    min_booking_minutes:int=Field(60,ge=60,le=1440)
    default_deposit_rate:Decimal=Field(Decimal('0.3'),ge=0,le=1,max_digits=5,decimal_places=4)
    timezone:Literal['Asia/Ho_Chi_Minh']='Asia/Ho_Chi_Minh'
    amenities:list[str]=Field(default_factory=list,max_length=50)
    status:Literal['ACTIVE','INACTIVE']='ACTIVE'
class FacilityPatch(Patch):
    name:str|None=Field(None,min_length=1,max_length=200)
    address:str|None=Field(None,min_length=1,max_length=500)
    area:str|None=Field(None,max_length=100)
    phone:str|None=Field(None,max_length=20)
    open_time:time|None=None
    close_time:time|None=None
    slot_step_minutes:Literal[30,60]|None=None
    min_booking_minutes:int|None=Field(None,ge=60,le=1440)
    default_deposit_rate:Decimal|None=Field(None,ge=0,le=1,max_digits=5,decimal_places=4)
    timezone:Literal['Asia/Ho_Chi_Minh']|None=None
    amenities:list[str]|None=Field(None,max_length=50)
    status:Literal['ACTIVE','INACTIVE']|None=None
class Court(Model):
    name:Name
    sport_type:Sport
    is_composite:bool=False
    child_court_ids:list[Positive]=Field(default_factory=list,max_length=50)
    status:Status='ACTIVE'
class CourtPatch(Patch):
    name:Name|None=None
    sport_type:Sport|None=None
    is_composite:bool|None=None
    child_court_ids:list[Positive]|None=Field(None,max_length=50)
    status:Status|None=None
class Block(Model):
    start_at:datetime
    end_at:datetime
    reason:str=Field(min_length=1,max_length=500)
class Pricing(Model):
    name:Name
    sport_type:Sport
    court_id:Positive|None=None
    day_type:Day
    start_time:time
    end_time:time
    price_per_hour:Money
    lighting_fee_per_hour:Money=0
    priority:int=Field(1,ge=0,le=10000)
    is_active:bool=True
class PricingPatch(Patch):
    name:Name|None=None
    sport_type:Sport|None=None
    court_id:Positive|None=None
    day_type:Day|None=None
    start_time:time|None=None
    end_time:time|None=None
    price_per_hour:Money|None=None
    lighting_fee_per_hour:Money|None=None
    priority:int|None=Field(None,ge=0,le=10000)
    is_active:bool|None=None
class Voucher(Model):
    facility_id:Positive
    code:str=Field(min_length=1,max_length=50,pattern=r'^[a-zA-Z0-9_-]+$')
    name:Name
    discount_type:Literal['PERCENTAGE','FIXED_AMOUNT']
    discount_value:int=Field(gt=0,le=10**12)
    max_discount_amount:Money|None=None
    min_order_amount:Money=0
    usage_limit:int=Field(gt=0,le=1000000000)
    per_user_limit:int=Field(1,gt=0,le=1000000000)
    valid_from:datetime
    valid_to:datetime
    applicable_start_time:time|None=None
    applicable_end_time:time|None=None
    is_active:bool=True
class Item(Model):
    court_id:Positive
    date:date
    start_time:time
    end_time:time
class VoucherValidate(Model):
    code:str=Field(min_length=1,max_length=50)
    facility_id:Positive
    items:list[Item]=Field(min_length=1,max_length=50)

def patch_data(body,nullable=()):
    data=body.model_dump(exclude_unset=True)
    if any(v is None and k not in nullable for k,v in data.items()):
        from .common import fail
        fail(422,'VALIDATION_ERROR','Trường bắt buộc không được null.')
    return data
