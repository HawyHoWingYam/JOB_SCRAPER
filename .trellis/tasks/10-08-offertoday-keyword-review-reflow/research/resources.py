import json, subprocess, sys
from pathlib import Path
ROOT=Path('/Users/karashawy/Documents/github/JOB_SCRAPER')
ART=ROOT/'.trellis/tasks/10-08-offertoday-keyword-review-reflow/research'
OWNED='keyword_review_browser_test'
NAME='keyword-review-canary'
def run_python(code):
    r=subprocess.run(['docker','exec','-i','backend-api','python','-'],input=code,text=True,capture_output=True)
    if r.returncode: raise RuntimeError(r.stderr or r.stdout)
    return r.stdout

def capture_runtime(file):
    ids=subprocess.check_output(['docker','compose','ps','-aq'],cwd=ROOT,text=True).split()
    raw=json.loads(subprocess.check_output(['docker','inspect',*ids],text=True))
    data=[{'service':r['Config']['Labels']['com.docker.compose.service'],'id':r['Id'],'image':r['Image'],'started_at':r['State']['StartedAt'],'status':r['State']['Status'],'health':r['State'].get('Health',{}).get('Status')} for r in raw]
    (ART/file).write_text(json.dumps(data,indent=2)+'\n')
    return data

if sys.argv[1]=='setup':
    capture_runtime('runtime-before.json')
    code='''
from app.config import settings
from sqlalchemy.engine import make_url
from psycopg2 import sql
import psycopg2,json
url=make_url(settings.database_url)
assert url.database=='jobsdb'
name='keyword_review_browser_test'
assert name.endswith('_test')
c=psycopg2.connect(url.set(database='postgres').render_as_string(hide_password=False));c.autocommit=True
try:
    with c.cursor() as cur:
        cur.execute('SELECT datname FROM pg_database WHERE datname=%s',(name,))
        assert cur.fetchone() is None, 'Owned name already exists'
        cur.execute('SELECT oid FROM pg_database WHERE datname=%s',('jobsdb',));shared_oid=cur.fetchone()[0]
        cur.execute(sql.SQL('CREATE DATABASE {}').format(sql.Identifier(name)))
finally: c.close()
print(json.dumps({'owned_database':name,'shared_jobsdb_oid':shared_oid}))
'''
    data=json.loads(run_python(code));(ART/'owned-setup.json').write_text(json.dumps(data,indent=2)+'\n');print(data)
    config=json.loads(run_python("from app.config import settings; import json; print(json.dumps({'database_url':settings.database_url}))"))
    import urllib.parse
    u=urllib.parse.urlsplit(config['database_url']);assert u.path=='/jobsdb'
    db_url=urllib.parse.urlunsplit(u._replace(path='/'+OWNED))
    image=subprocess.check_output(['docker','inspect','backend-api','--format','{{.Image}}'],text=True).strip()
    r=subprocess.run(['docker','run','-d','--name',NAME,'--network','job_scraper_jobsdb-network','-p','127.0.0.1:8015:8015','-v',f'{ROOT / "backend"}:/app','-e',f'DATABASE_URL={db_url}',image,'python','tests/e2e/offertoday_keyword_smoke_api.py'],capture_output=True,text=True)
    if r.returncode: raise RuntimeError(r.stderr)
    print('Owned keyword canary started without workers or provider calls')
elif sys.argv[1]=='snapshot':
    code='''
from app.config import settings
from sqlalchemy.engine import make_url
from sqlalchemy import create_engine,text
import json
url=make_url(settings.database_url);assert url.database=='jobsdb'
e=create_engine(url,isolation_level='REPEATABLE READ');data={}
with e.connect() as c:
    with c.begin():
        c.execute(text('SET TRANSACTION READ ONLY'))
        c.execute(text("SET LOCAL statement_timeout='10s'"))
        assert c.execute(text("SELECT current_setting('transaction_read_only')")).scalar_one()=='on'
        for name in ('source_classifications','offertoday_keyword_entries','offertoday_keyword_csv_reviews','offertoday_keyword_mutation_logs','enrichment_runs','enrichment_run_items','event_outbox','app_runtime_settings','scraper_pacing_settings'):
            n,h=c.execute(text("SELECT count(*),md5(coalesce(string_agg(row_to_json(t)::text,chr(10) ORDER BY row_to_json(t)::text),'')) FROM "+name+' t')).one()
            data[name]={'rows':n,'digest':h}
e.dispose();print(json.dumps(data,sort_keys=True))
'''
    data=json.loads(run_python(code));(ART/sys.argv[2]).write_text(json.dumps(data,indent=2)+'\n');print(data)
elif sys.argv[1]=='runtime':
    data=capture_runtime(sys.argv[2]);print({'owners':len(data),'running':sum(r['status']=='running' for r in data)})
elif sys.argv[1]=='catalog-tests':
    r=subprocess.run(['docker','exec','backend-api','python','-m','pytest','tests/test_offertoday_keyword_catalog.py','-q'],text=True)
    raise SystemExit(r.returncode)
elif sys.argv[1]=='cleanup':
    raw=json.loads(subprocess.check_output(['docker','inspect',NAME],text=True))[0]
    assert raw['Config']['Cmd'][-1]=='tests/e2e/offertoday_keyword_smoke_api.py'
    assert raw['State']['Running']
    canary_id=raw['Id']
    subprocess.run(['docker','stop','-t','15',NAME],check=True,capture_output=True,text=True)
    stopped=json.loads(subprocess.check_output(['docker','inspect',NAME],text=True))[0]
    assert stopped['Id']==canary_id and stopped['State']['ExitCode']==0 and not stopped['State']['Running']
    subprocess.run(['docker','rm',NAME],check=True,capture_output=True,text=True)
    code='''
from app.config import settings
from sqlalchemy.engine import make_url
import psycopg2,json
from psycopg2 import sql
u=make_url(settings.database_url);assert u.database=='jobsdb'
owned='keyword_review_browser_test';assert owned.endswith('_test')
c=psycopg2.connect(u.set(database='postgres').render_as_string(hide_password=False));c.autocommit=True
try:
    with c.cursor() as cur:
        cur.execute('SELECT count(*) FROM pg_stat_activity WHERE datname=%s',(owned,));active=cur.fetchone()[0]
        assert active==0
        cur.execute(sql.SQL('DROP DATABASE {}').format(sql.Identifier(owned)))
        cur.execute('SELECT count(*) FROM pg_database WHERE datname=%s',(owned,));assert cur.fetchone()[0]==0
        cur.execute('SELECT oid FROM pg_database WHERE datname=%s',('jobsdb',));shared_oid=cur.fetchone()[0]
finally: c.close()
print(json.dumps({'owned_database':owned,'connections_before_drop':active,'database_removed':True,'shared_jobsdb_oid':shared_oid}))
'''
    cleanup=json.loads(run_python(code))
    assert cleanup['shared_jobsdb_oid']==json.loads((ART/'owned-setup.json').read_text())['shared_jobsdb_oid']
    cleanup.update(canary_id=canary_id,canary_exit=0,canary_removed=True)
    temporary=ROOT/'frontend/playwright.keyword.loaded.config.js';assert temporary.exists();temporary.unlink()
    import socket
    s=socket.socket();s.settimeout(1);assert s.connect_ex(('127.0.0.1',5174))!=0;s.close()
    cleanup.update(temporary_config_removed=True,vite_5174_absent=True)
    (ART/'cleanup.json').write_text(json.dumps(cleanup,indent=2)+'\n');print(cleanup)
