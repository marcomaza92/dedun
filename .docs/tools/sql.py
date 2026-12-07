"""Run SQL on the Supabase project through the Management API.
Usage: python3 -I .docs/tools/sql.py <file.sql>  |  python3 -I .docs/tools/sql.py - "select 1"
Needs SUPABASE_PROJECT_REF and SUPABASE_ACCESS_TOKEN in .env."""
import json,sys,os,urllib.request,urllib.error
ROOT=os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..'))
env=dict(l.rstrip('\n').split('=',1) for l in open(os.path.join(ROOT,'.env')) if '=' in l and not l.startswith('#'))
ref=env['SUPABASE_PROJECT_REF'].strip(); tok=env['SUPABASE_ACCESS_TOKEN'].strip()
sql=open(sys.argv[1]).read() if sys.argv[1]!='-' else sys.argv[2]
r=urllib.request.Request(f'https://api.supabase.com/v1/projects/{ref}/database/query',data=json.dumps({'query':sql}).encode(),headers={'Authorization':'Bearer '+tok,'Content-Type':'application/json','User-Agent':'dedun-agent'})
try: print(urllib.request.urlopen(r,timeout=60).read().decode()[:1500])
except urllib.error.HTTPError as e: print('HTTP',e.code,e.read().decode()[:1500]); sys.exit(1)
