import os
from functools import lru_cache
from dotenv import load_dotenv
from sqlalchemy import create_engine, event, URL
from sqlalchemy.orm import Session
load_dotenv()
@lru_cache
def engine():
    url = os.getenv('DATABASE_URL')
    if not url:
        url = URL.create('mysql+pymysql', username=os.environ['DB_USER'], password=os.environ['DB_PASSWORD'], host=os.environ['DB_HOST'], port=int(os.getenv('DB_PORT','4000')), database=os.getenv('DB_NAME','sports_venue_db'), query={'charset':'utf8mb4'})
    if str(url).startswith('sqlite'):
        from sqlalchemy.pool import StaticPool
        e = create_engine(url, connect_args={'check_same_thread':False}, poolclass=StaticPool)
        @event.listens_for(e,'connect')
        def sqlite_fk(conn, _): conn.execute('PRAGMA foreign_keys=ON')
        return e
    import certifi
    e = create_engine(url, pool_pre_ping=True, pool_recycle=240, isolation_level='READ COMMITTED', connect_args={'ssl_ca':os.getenv('DB_SSL_CA') or certifi.where(),'ssl_verify_cert':True,'ssl_verify_identity':True,'connect_timeout':10})
    @event.listens_for(e,'connect')
    def session_setup(conn, _):
        with conn.cursor() as cur:
            cur.execute("SET time_zone = '+00:00'")
            cur.execute("SET tidb_txn_mode = 'pessimistic'")
    return e

def get_db():
    with Session(engine()) as db:
        try: yield db
        finally: db.rollback()
