from pathlib import Path
from datetime import date,datetime,time
from decimal import Decimal
import json
from sqlalchemy.schema import CreateTable,CreateIndex
from sqlalchemy.dialects import mysql
from app.tables import metadata
from seed_data import records
root=Path(__file__).resolve().parent
dialect=mysql.dialect()
lines=['-- TiDB / MySQL compatible; run on a new development database.','-- Existing tables are intentionally not overwritten.','CREATE DATABASE IF NOT EXISTS sports_venue_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;','USE sports_venue_db;',"SET time_zone = '+00:00';",'']
for table in metadata.sorted_tables:
    lines.append(str(CreateTable(table,if_not_exists=True).compile(dialect=dialect)).strip()+' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;')
    for idx in sorted(table.indexes,key=lambda x:x.name):
        # Indexes inline in CREATE TABLE for safe reruns.
        stmt=str(CreateIndex(idx).compile(dialect=dialect)); definition=stmt.split(' ON ',1)[0].replace('CREATE ','')+' '+stmt.split(' ON ',1)[1].split(' ',1)[1]
        lines[-1]=lines[-1].replace('\n) ENGINE=',',\n\t'+definition+'\n) ENGINE=')
    lines.append('')
(root/'schema.sql').write_text('\n'.join(lines),encoding='utf8')
def literal(v):
    if v is None:return 'NULL'
    if isinstance(v,bool):return '1' if v else '0'
    if isinstance(v,(int,Decimal)):return str(v)
    if isinstance(v,(date,datetime,time)):v=str(v)
    if isinstance(v,(list,dict)):v=json.dumps(v,ensure_ascii=False)
    return "'"+v.replace("'","''")+"'"
lines=['-- Demo only, execute once on an empty schema. No real credentials.','USE sports_venue_db;',"SET time_zone = '+00:00';",'START TRANSACTION;']
for table,rows in records():
    for r in rows: lines.append('INSERT INTO `'+table.name+'` ('+', '.join('`'+k+'`' for k in r)+') VALUES ('+', '.join(literal(v) for v in r.values())+');')
lines.append('COMMIT;')
(root/'seed.sql').write_text('\n'.join(lines)+'\n',encoding='utf8')
