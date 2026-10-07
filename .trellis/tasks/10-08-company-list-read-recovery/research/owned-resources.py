import json
import subprocess
import sys
from pathlib import Path
ROOT=Path('/Users/karashawy/Documents/github/JOB_SCRAPER')
OWNED=('company_list_contract_test','company_list_browser_test')
def docker_python(code):
    return subprocess.check_output(['docker','exec','-i','backend-api','python','-'],input=code,text=True)
if sys.argv[1]=='setup':
    ids=subprocess.check_output(['docker','compose','ps','-aq'],cwd=ROOT,text=True).split()
    rows=json.loads(subprocess.check_output(['docker','inspect',*ids],text=True))
    state=[{'service':r['Config']['Labels']['com.docker.compose.service'],'id':r['Id'],'image':r['Image'],'started_at':r['State']['StartedAt']} for r in rows]
    Path('/tmp/company-list-runtime-before.json').write_text(json.dumps(state,indent=2)+'\n')
    print(docker_python('''
from app.config import settings
from sqlalchemy.engine import make_url
import psycopg2
from psycopg2 import sql
import json
url=make_url(settings.database_url)
assert url.database=='jobsdb'
owned=('company_list_contract_test','company_list_browser_test')
assert all(name.endswith('_test') for name in owned)
c=psycopg2.connect(url.set(database='postgres').render_as_string(hide_password=False));c.autocommit=True
try:
    with c.cursor() as cur:
        cur.execute('SELECT datname FROM pg_database WHERE datname=ANY(%s)',(list(owned),))
        assert cur.fetchall()==[], 'Owned names already exist'
        cur.execute('SELECT oid FROM pg_database WHERE datname=%s',('jobsdb',));shared_oid=cur.fetchone()[0]
        for name in owned: cur.execute(sql.SQL('CREATE DATABASE {}').format(sql.Identifier(name)))
finally: c.close()
print(json.dumps({'created':owned,'shared_jobsdb_oid':shared_oid}))
''').strip())
elif sys.argv[1] in ('test','full'):
    files=['tests/test_company_description_lifecycle.py','-q'] if sys.argv[1]=='test' else ['tests','-q']
    code='''
import os,pytest
from app.config import settings
from sqlalchemy.engine import make_url
url=make_url(settings.database_url).set(database='company_list_contract_test')
assert url.database.endswith('_test')
os.environ['JOB_INTELLIGENCE_TEST_DATABASE_URL']=url.render_as_string(hide_password=False)
os.environ['MANUAL_JOB_TEST_REDIS_URL']=settings.redis_url
raise SystemExit(pytest.main(FILES))
'''.replace('FILES',repr(files))
    r=subprocess.run(['docker','exec','-i','backend-api','python','-'],input=code,text=True);raise SystemExit(r.returncode)
elif sys.argv[1]=='canary':
    config=json.loads(docker_python("from app.config import settings; import json; print(json.dumps({'database_url':settings.database_url}))"))
    import urllib.parse
    u=urllib.parse.urlsplit(config['database_url']);assert u.path=='/jobsdb'
    db_url=urllib.parse.urlunsplit(u._replace(path='/company_list_browser_test'))
    image=subprocess.check_output(['docker','inspect','backend-api','--format','{{.Image}}'],text=True).strip()
    result=subprocess.run(['docker','run','-d','--name','company-list-canary','--network','job_scraper_jobsdb-network','-p','127.0.0.1:8012:8012','-v',f'{ROOT / "backend"}:/app','-e',f'DATABASE_URL={db_url}',image,'python','tests/e2e/company_description_smoke_api.py'],check=False,capture_output=True,text=True)
    assert result.returncode==0, 'Owned Company canary start failed'
    print('Owned company-list-canary started; deterministic Company LLM, no model cache or Redis writes')
