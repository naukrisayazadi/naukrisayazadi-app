"""End-to-end security and calculation tests. Run through tests/run.sh on a fresh database."""
import json, subprocess, urllib.request, urllib.error
B='http://127.0.0.1:8788'; ok=0; bad=[]
def post(path, body, tok=None):
    r=urllib.request.Request(B+path, json.dumps(body).encode(), {'Content-Type':'application/json', **({'Authorization':'Bearer '+tok} if tok else {})})
    try: return 200, json.loads(urllib.request.urlopen(r).read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read())
def rpc(n, a=None, tok=None):
    c,d=post('/rest/v1/rpc/'+n, a or {}, tok)
    if c!=200: raise RuntimeError(d['message'])
    return d
def check(name, cond):
    global ok
    if cond: ok+=1
    else: bad.append(name); print('FAIL', name)
def denied(name, n, a=None, tok=None, expect=''):
    try: rpc(n,a,tok); check(name,False)
    except RuntimeError as e: check(name+f' [{e}]', expect.lower() in str(e).lower())
def sql(q): return subprocess.run(['psql','-h','/tmp','-p','5433','-U','postgres','-d','nsa','-qAt','-c',q],capture_output=True,text=True)
def user(email,name): return post('/auth/v1/signup',{'email':email,'password':'Passw0rd-test','data':{'full_name':name,'phone':'0300'}})[1]['access_token']

adm=user('owner@test.pk','Owner'); mem=user('member@test.pk','Member One'); other=user('free@test.pk','Free User')
denied('no admin before setup','admin_overview',tok=adm,expect='Administrator')
sql("update profiles set role='admin' where email='owner@test.pk'")
mid=rpc('me',tok=mem)['id']
for t in ['profiles','signals','signal_events','payments','memberships','executions','settings','audit_log','notifications']:
    for role in ['anon','authenticated']:
        check(f'{role} cannot read {t}', 'permission denied' in sql(f'set role {role}; select * from {t}').stderr)
check('private schema hidden', 'permission denied' in sql('set role authenticated; select * from private.results').stderr)
check('cannot self-promote', 'permission denied' in sql("set role authenticated; update profiles set role='admin'").stderr)
for fn,a in [('member_signals',{}),('member_dashboard',{}),('member_performance',{}),('notifications_open',{}),('me',{}),('admin_overview',{}),('admin_export',{}),('submit_payment',{'p_plan':'monthly','p_amount':1,'p_method':'Other','p_reference':'abc','p_paid_on':'2026-01-01'})]:
    denied('anon blocked '+fn, fn, a, expect='permission denied')
denied('free user no signals','member_signals',tok=mem,expect='membership')
for fn,a in [('admin_overview',{}),('admin_members',{}),('admin_export',{}),('admin_publish_signal',{'p':{}}),('admin_record_payment',{'p_user':mid,'p_plan':'annual','p_amount':0,'p_method':'Other','p_reference':'','p_paid_on':'2026-01-01'}),('admin_reset_password',{'p_user':mid,'p_password':'x'*12})]:
    denied('member blocked '+fn, fn, a, mem, 'Administrator')

# payment -> approval -> access
rpc('submit_payment',{'p_plan':'monthly','p_amount':3000,'p_method':'JazzCash','p_reference':'TX123','p_paid_on':'2026-01-05'},mem)
denied('pending payment gives no access','member_signals',tok=mem)
pid=rpc('admin_payments',tok=adm)[0]['id']
rpc('admin_decide_payment',{'p_id':pid,'p_approve':True},adm)
denied('no double approval','admin_decide_payment',{'p_id':pid,'p_approve':True},adm,'already')
check('approved member has access', rpc('member_signals',tok=mem)==[])

def sig(**k):
    d=dict(symbol='trsm',company='Test Co',direction='BUY',timeframe='Swing',entry_price=45,entry_min=45,entry_max=46,stop_loss=42.5,tp1=48,tp2=51,tp3=54,analysis='SECRET-ANALYSIS'); d.update(k)
    return rpc('admin_publish_signal',{'p':d},adm)
def act(i,a,**p): rpc('admin_signal_action',{'p_id':i,'p_action':a,'p':p},adm)
def get(i): return rpc('member_signal',{'p_id':i},adm)['signal']
denied('bad levels rejected','admin_publish_signal',{'p':dict(symbol='X',company='X',direction='BUY',timeframe='S',entry_price=45,stop_loss=50,tp1=48,tp2=51,tp3=54)},adm,'wrong side')

a=sig(); denied('target needs entry','admin_signal_action',{'p_id':a,'p_action':'target','p':{'level':1}},adm,'entry')
act(a,'entry',price=45); act(a,'target',level=1,price=48,pct=20)
x=get(a); check('TP1 alone is not a win', x['outcome'] is None and x['closed_at'] is None and x['open_pct']==80)
act(a,'target',level=2,price=51,pct=50); act(a,'stop',price=42.5)
x=get(a); check('partial booking maths', abs(x['realized_pct']-6.3333)<0.001 and x['outcome']=='WIN' and x['status']=='STOP_LOSS_HIT')
b=sig(symbol='bbb'); act(b,'entry',price=45); act(b,'target',level=1,price=48,pct=20); act(b,'stop',price=40)
x=get(b); check('TP1 then SL can be a loss', abs(x['realized_pct']+7.5556)<0.001 and x['outcome']=='LOSS')
c=sig(symbol='sss',direction='SELL',entry_price=100,entry_min=99,entry_max=101,stop_loss=105,tp1=95,tp2=90,tp3=85); act(c,'entry',price=100); act(c,'exit',price=90)
check('SELL profit', get(c)['realized_pct']==10 and get(c)['status']=='CLOSED_PROFIT')
d=sig(symbol='can'); act(d,'cancel',reason='setup invalid')
e=sig(symbol='dem',is_demo=True); act(e,'entry',price=45); act(e,'exit',price=90)
f=sig(symbol='live'); act(f,'entry',price=45); act(f,'target',level=1); act(f,'price',price=47)
x=get(f); check('target mark without booking sells nothing', x['open_pct']==100 and x['realized_pct'] is None and x['unrealized_pct']>4)
denied('cannot cancel an entered call','admin_signal_action',{'p_id':f,'p_action':'cancel','p':{'reason':'x'}},adm,'cannot be cancelled')
denied('cannot oversell','admin_signal_action',{'p_id':f,'p_action':'exit','p':{'price':50,'pct':101}},adm,'Quantity')
denied('achieved target locked','admin_signal_action',{'p_id':f,'p_action':'amend','p':{'changes':{'tp1':'47'},'reason':'x'}},adm,'achieved')
act(f,'amend',changes={'stop_loss':'45'},reason='trail to cost')
d2=rpc('member_signal',{'p_id':f},mem); am=[v for v in d2['events'] if v['type']=='AMENDMENT'][0]
check('amendment keeps original', am['old_values']['stop_loss']==42.5 and am['new_values']['stop_loss']==45 and d2['signal']['initial_stop_loss']==42.5)
check('history immutable', 'cannot be changed' in sql('delete from signal_events').stderr and 'cannot be changed' in sql('delete from signals').stderr)

p=rpc('public_performance'); t=p['totals']
check('totals', (t['total'],t['active'],t['closed'],t['wins'],t['losses'],t['cancelled'],t['tp1'],t['tp2'],t['tp3'],t['sl'])==(5,1,3,2,1,1,3,1,0,2))
check('win rate', t['win_rate']==66.7)
m=rpc('member_performance',tok=mem)
check('public equals member figures', m['totals']==t and m['periods']==p['periods'])
for g in ['quarter','half','year']: check('group '+g, len(rpc('public_performance',{'p_group':g})['periods'])==1)
check('empty range', rpc('public_performance',{'p_from':'2000-01-01','p_to':'2000-02-01'})['totals']['total']==0)
h=rpc('public_history')
check('public history: finished, real only', sorted(r['symbol'] for r in h)==['BBB','CAN','SSS','TRSM'])
check('public history: limited fields', set(h[0])=={'symbol','signal_date','direction','result','amended'})
blob=json.dumps([h,p,rpc('site_info')])
check('no premium leakage', not any(s in blob for s in ['SECRET-ANALYSIS','LIVE','entry_price','stop_loss','tp1_hit_at']))
denied('anon cannot open signal','member_signal',{'p_id':f},expect='permission denied')

n=rpc('notifications_open',tok=mem); check('notifications', any(i['type']=='TP1' for i in n) and rpc('me',tok=mem)['unread']==0)
sx=[v for v in rpc('member_signal',{'p_id':b},adm)['executions'] if v['reason']=='STOP_LOSS'][0]
act(b,'void_execution',execution_id=sx['id'],reason='wrong price'); x=get(b)
check('reversal reopens', x['closed_at'] is None and x['sl_hit_at'] is None and x['open_pct']==80)
denied('entry locked after booking','admin_signal_action',{'p_id':b,'p_action':'amend','p':{'changes':{'executed_entry':'20'},'reason':'x'}},adm,'locked')
check('reopened call stays visible', any(r['symbol']=='BBB' and r['result']=='UNDER_CORRECTION' for r in rpc('public_history')))
act(b,'stop',price=40)
check('correction is counted', rpc('public_performance')['totals']['corrected']==1)

rpc('admin_set_suspended',{'p_user':mid,'p_suspended':True},adm); denied('suspended blocked','member_signals',tok=mem,expect='membership')
rpc('admin_set_suspended',{'p_user':mid,'p_suspended':False},adm)
first=rpc('my_history',tok=mem)['memberships'][0]
rpc('admin_record_payment',{'p_user':mid,'p_plan':'quarterly','p_amount':8000,'p_method':'Bank Transfer','p_reference':'B1','p_paid_on':'2026-01-01'},adm)
ms=rpc('my_history',tok=mem)['memberships']
check('renewal stacks after current', ms[0]['starts_on']>first['ends_on'])
sql("update memberships set starts_on='2020-01-01', ends_on='2020-02-01'")
denied('expired blocked','member_signals',tok=mem,expect='membership'); denied('expired blocked detail','member_signal',{'p_id':f},mem,'membership')
rpc('admin_extend',{'p_user':mid,'p_until':'2099-01-01','p_note':'test'},adm); check('extension restores', len(rpc('member_signals',tok=mem))==6)
rpc('admin_revoke_membership',{'p_id':rpc('admin_member_history',{'p_user':mid},adm)['memberships'][0]['id'],'p_reason':'refund'},adm)
denied('revoked blocked','member_signals',tok=mem,expect='membership')
rpc('admin_reset_password',{'p_user':mid,'p_password':'Temporary-123'},adm)
check('password reset works', post('/auth/v1/token',{'email':'member@test.pk','password':'Temporary-123'})[0]==200)
rpc('admin_extend',{'p_user':mid,'p_until':'2099-01-01','p_note':'test'},adm)
nid=rpc('me',tok=other)['id']
for plan in ['monthly','annual']: rpc('admin_record_payment',{'p_user':nid,'p_plan':plan,'p_amount':1,'p_method':'Other','p_reference':plan,'p_paid_on':'2026-01-01'},adm)
rpc('admin_revoke_membership',{'p_id':rpc('my_history',tok=other)['memberships'][1]['id'],'p_reason':'x'},adm)
check('cancelling a period leaves later one usable', rpc('me',tok=other)['premium'])
check('member lookup by id', len(rpc('admin_members',{'p_search':nid},adm))==1)
rpc('admin_save_settings',{'p_data':{'show_public_averages':False,'show_public_history':False},'p_prices':{'monthly':'3000'}},adm)
check('public toggles enforced server-side', 'avg_gain' not in rpc('public_performance')['totals'] and rpc('public_history')==[])
rpc('admin_save_settings',{'p_data':{'show_public_averages':True,'show_public_history':True}},adm)
rpc('admin_publish_update',{'p_title':'Market','p_body':'Index update'},adm)
check('export & audit', len(rpc('admin_export',tok=adm)['signals'])==6 and len(rpc('admin_audit',tok=adm))>10)
print(f'{ok} passed, {len(bad)} failed')
raise SystemExit(1 if bad else 0)
