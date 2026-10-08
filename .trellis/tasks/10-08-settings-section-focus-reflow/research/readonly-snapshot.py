from hashlib import sha256
import json
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from app.config import settings
url=make_url(settings.database_url)
assert url.database=='jobsdb'
engine=create_engine(url,isolation_level='REPEATABLE READ')
result={}
with engine.connect() as connection:
    with connection.begin():
        connection.execute(text('SET TRANSACTION READ ONLY'))
        connection.execute(text("SET LOCAL statement_timeout='10s'"))
        assert connection.execute(text("SELECT current_setting('transaction_read_only')")).scalar_one()=='on'
        for name in ('enrichment_runs','enrichment_run_items','app_runtime_settings','event_outbox','scraper_pacing_settings'):
            count,digest=connection.execute(text("SELECT count(*),md5(coalesce(string_agg(row_to_json(t)::text,chr(10) ORDER BY row_to_json(t)::text),'')) FROM "+name+' t')).one()
            result[name]={'rows':count,'digest':digest}
engine.dispose()
print(json.dumps(result,sort_keys=True))
