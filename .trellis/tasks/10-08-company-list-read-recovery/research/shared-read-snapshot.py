import json,subprocess,sys
from pathlib import Path
assert sys.argv[1] in ('before','after')
code='''
import json
from sqlalchemy import create_engine,text
from sqlalchemy.engine import make_url
from app.config import settings
from app.models.company import Company
from app.models.company_enrichment_run import CompanyEnrichmentRun,CompanyEnrichmentRunItem
from app.models.app_runtime_settings import AppRuntimeSettings
from app.models.event_outbox import EventOutbox
url=make_url(settings.database_url);assert url.database=='jobsdb'
engine=create_engine(url,isolation_level='REPEATABLE READ')
rows={}
try:
 with engine.connect() as c:
  with c.begin():
   c.execute(text('SET TRANSACTION READ ONLY'))
   for table in (Company.__table__,CompanyEnrichmentRun.__table__,CompanyEnrichmentRunItem.__table__,AppRuntimeSettings.__table__,EventOutbox.__table__):
    name=table.name;assert name.replace('_','').isalnum()
    count,digest=c.execute(text('SELECT count(*),md5(coalesce(string_agg(row_to_json(t)::text,chr(10) ORDER BY row_to_json(t)::text),:empty)) FROM '+name+' t'),{'empty':''}).one()
    rows[name]={'count':count,'digest':digest}
finally:engine.dispose()
print(json.dumps(rows))
'''
r=subprocess.run(['docker','exec','-i','backend-api','python','-'],input=code,capture_output=True,text=True)
assert r.returncode==0,'Read-only snapshot failed: '+r.stderr[-1000:]
record=json.loads(r.stdout)
p=Path('/tmp/company-list-shared-'+sys.argv[1]+'.json');p.write_text(json.dumps(record,indent=2)+'\n')
if sys.argv[1]=='after':assert record==json.loads(Path('/tmp/company-list-shared-before.json').read_text()),'Shared task rows changed; investigate before attributing'
print(json.dumps({'phase':sys.argv[1],'readonly_tables':len(record),'exact_row_digests':True}))
