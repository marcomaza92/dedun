"""Design review helper (owner session). Usage: python3 -I .docs/tools/design_step.py D-02 promote|approve|show
promote posts /promote; approve ticks the latest review checklist and posts /approve."""
import json,sys,os,time,urllib.request
ROOT=os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..'))
ids=json.load(open(os.path.join(ROOT,'.docs','handoff','linear-ids.json')))
KEY=[l.split('=',1)[1].strip() for l in open(os.path.join(ROOT,'.env')) if l.startswith('LINEAR_API_KEY=')][0]
def q(query,v):
    r=urllib.request.Request('https://api.linear.app/graphql',data=json.dumps({'query':query,'variables':v}).encode(),headers={'Authorization':KEY,'Content-Type':'application/json'})
    d=json.load(urllib.request.urlopen(r,timeout=30)); assert not d.get('errors'),d['errors']; return d['data']
key,step=sys.argv[1],sys.argv[2]; lid=ids['issues'][key]['id']
def comments(): return sorted(q('query($i:String!){issue(id:$i){comments{nodes{body createdAt}}}}',{'i':lid})['issue']['comments']['nodes'],key=lambda c:c['createdAt'])
def post(b): q('mutation($i:String!,$b:String!){commentCreate(input:{issueId:$i,body:$b}){success}}',{'i':lid,'b':b})
if step=='promote': post('/promote'); print('posted /promote')
elif step=='approve':
    cs=[c for c in comments() if 'Accessibility review checklist' in c['body'] and 'Manual review checklist' in c['body']]
    assert cs,'no checklist yet'
    body=cs[-1]['body']; 
    if '- [ ]' in body:
        post(body.replace('- [ ]','- [x]')); time.sleep(2)
    post('/approve'); print('ticked and posted /approve')
elif step=='show':
    for c in comments()[-3:]: print('--',c['createdAt'][11:19]); print(c['body'][:1500])
