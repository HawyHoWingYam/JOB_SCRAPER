import json,subprocess,hashlib,urllib.request,re,base64
from pathlib import Path
paths=['src/components/companies/CompaniesPage.jsx','src/components/companies/CompaniesPage.css','src/components/companies/CompanyDetailModal.jsx']
js="const fs=require('fs'),crypto=require('crypto');console.log(JSON.stringify("+json.dumps(paths)+".map(p=>({path:p,sha256:crypto.createHash('sha256').update(fs.readFileSync('/app/'+p)).digest('hex')}))));"
rows=json.loads(subprocess.check_output(['docker','exec','frontend-ui','node','-e',js],text=True))
for row in rows:
 p=Path('frontend')/row['path'];local=p.read_text()
 assert row['sha256']==hashlib.sha256(p.read_bytes()).hexdigest(),row['path']
 body=urllib.request.urlopen('http://127.0.0.1:3000/'+row['path']).read().decode()
 marker=re.search(r'sourceMappingURL=data:application/json;base64,([^\s]+)',body)
 if marker:
  source=json.loads(base64.b64decode(marker.group(1)))['sourcesContent']
  if row['path']=='src/hooks/useModalDialog.js':
   assert source[0].splitlines()[1:]==local.splitlines()[1:]
   assert all(name in source[0].splitlines()[0] for name in ('react','useLayoutEffect','useRef'))
   row['served_source_map_body_matches_except_vite_import']=True
  else:
   assert local in source,row['path'];row['served_source_map_matches']=True
 else:
  assert row['path'] in paths
  start=body.index('const __vite__css = ')+len('const __vite__css = ')
  css,_=json.JSONDecoder().raw_decode(body[start:])
  assert css==local;row['served_css_matches']=True
before=json.loads(Path('/tmp/company-list-runtime-before.json').read_text())
ids=subprocess.check_output(['docker','compose','ps','-aq'],text=True).split()
current=json.loads(subprocess.check_output(['docker','inspect',*ids],text=True))
retained=[]
for original in before:
 row=next(r for r in current if r['Config']['Labels']['com.docker.compose.service']==original['service'])
 assert row['Id']==original['id'] and row['Image']==original['image']
 if original['service']!='frontend-ui':
  assert row['State']['StartedAt']==original['started_at'];retained.append(original['service'])
 else:assert row['State']['StartedAt']!=original['started_at']
 if original['service']=='db-bootstrap':assert row['State']['Status']=='exited'
 else:assert row['State']['Running']
assert len(retained)==11
healthy=[r['Config']['Labels']['com.docker.compose.service'] for r in current if r['State'].get('Health',{}).get('Status')=='healthy']
assert all(r['State'].get('Health',{}).get('Status','healthy')=='healthy' for r in current if r['State']['Running'])
frontend=next(r for r in current if r['Config']['Labels']['com.docker.compose.service']=='frontend-ui')
proxy=next(e.split('=',1)[1] for e in frontend['Config']['Env'] if e.startswith('VITE_PROXY_TARGET='))
assert proxy=='http://backend-api:8000'
record={'public_proxy_target':proxy,'healthy_checked_running_owners':healthy,'sources':rows,'retained_other_owners':retained,'frontend_only_restart':True,'untouched_bootstrap_state':next({'status':r['State']['Status'],'exit_code':r['State']['ExitCode'],'finished_at':r['State']['FinishedAt']} for r in current if r['Config']['Labels']['com.docker.compose.service']=='db-bootstrap'),'frontend_health_http_200':urllib.request.urlopen('http://127.0.0.1:3000/').status==200}
Path('.trellis/tasks/10-08-company-list-read-recovery/research/runtime-loaded.json').write_text(json.dumps(record,indent=2)+'\n')
print(json.dumps({'matched_sources':len(rows),'other_owners_retained':len(retained),'frontend_only_restart':True,'frontend_health_http_200':record['frontend_health_http_200']}))
