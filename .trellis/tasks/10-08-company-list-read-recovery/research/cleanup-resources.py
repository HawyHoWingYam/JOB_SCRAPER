import json,subprocess,urllib.request
from pathlib import Path
root=Path('/Users/karashawy/Documents/github/JOB_SCRAPER')
task=root/'.trellis/tasks/10-08-company-list-read-recovery'
owned=('company_list_contract_test','company_list_browser_test')
state=json.load(urllib.request.urlopen('http://127.0.0.1:8012/api/test/company-retry'))
def docker_python(code):
 return subprocess.check_output(['docker','exec','-i','backend-api','python','-'],input=code,text=True)
pre=json.loads(docker_python('''
from app.config import settings
from sqlalchemy import create_engine,inspect,text
from sqlalchemy.engine import make_url
import json
url=make_url(settings.database_url)
results={}
for name in ('company_list_contract_test','company_list_browser_test'):
 target=url.set(database=name)
 assert target.database.endswith('_test')
 engine=create_engine(target)
 tables=inspect(engine).get_table_names()
 with engine.connect() as c:
  active=c.execute(text("SELECT count(*) FROM company_enrichment_runs WHERE status IN ('pending','running')")).scalar() if 'company_enrichment_runs' in tables else 0
  assert active==0,(name,active)
  counts={table:c.execute(text('SELECT count(*) FROM '+table)).scalar() for table in ('companies','company_enrichment_runs','company_enrichment_run_items') if table in tables}
 results[name]={'table_count':len(tables),'active_company_runs':active,'counts':counts}
 engine.dispose()
print(json.dumps(results))
'''))
assert len(state['extraction_calls'])==7
subprocess.run(['docker','stop','--time','20','company-list-canary'],check=True,capture_output=True,text=True)
canary=json.loads(subprocess.check_output(['docker','inspect','company-list-canary'],text=True))[0]
assert not canary['State']['Running'] and canary['State']['ExitCode']==0,canary['State']
subprocess.run(['docker','rm','company-list-canary'],check=True,capture_output=True,text=True)
post=json.loads(docker_python('''
from app.config import settings
from sqlalchemy.engine import make_url
import psycopg2,json
from psycopg2 import sql
url=make_url(settings.database_url)
assert url.database=='jobsdb'
owned=('company_list_contract_test','company_list_browser_test')
assert all(n.endswith('_test') for n in owned)
c=psycopg2.connect(url.set(database='postgres').render_as_string(hide_password=False));c.autocommit=True
connections={}
try:
 with c.cursor() as cur:
  for name in owned:
   cur.execute('SELECT count(*) FROM pg_stat_activity WHERE datname=%s',(name,));count=cur.fetchone()[0]
   assert count==0,(name,count)
   connections[name]=count
   cur.execute(sql.SQL('DROP DATABASE {}').format(sql.Identifier(name)))
  cur.execute('SELECT datname FROM pg_database WHERE datname=ANY(%s)',(list(owned),));assert cur.fetchall()==[]
  cur.execute('SELECT oid FROM pg_database WHERE datname=%s',('jobsdb',));shared_oid=cur.fetchone()[0]
finally:c.close()
assert shared_oid==16384
print(json.dumps({'dropped_databases':owned,'connections_before_drop':connections,'shared_jobsdb_oid':shared_oid,'redis_deletes_by_cleanup':0,'model_cache_copies_created':0}))
'''))
for name in ('.playwright-company-list-host.config.mjs','.playwright-company-list-loaded.config.mjs'):
 p=root/'frontend'/name;assert p.is_file() and not p.is_symlink();p.unlink()
listener=subprocess.run(['lsof','-nP','-iTCP:5178','-sTCP:LISTEN','-Fpc'],capture_output=True,text=True)
assert listener.returncode==1 and listener.stdout==''
result={'temp_configs_removed':2,'owned_vite_5178_absent':True,'pre_cleanup_databases':pre,'canary_extraction_calls':len(state['extraction_calls']),'canary_exit_code':canary['State']['ExitCode'],'canary_removed':True,**post}
(task/'research/cleanup.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result))
