"""Clicks through the real screens in a browser. Run after run.sh (server still running)."""
from playwright.sync_api import sync_playwright
import re
B='http://127.0.0.1:8788/'; errs=[]; S='/tmp/shots/'
import os; os.makedirs(S,exist_ok=True)
with sync_playwright() as p:
    br=p.chromium.launch()
    def page(w,h):
        pg=br.new_context(viewport={'width':w,'height':h}).new_page()
        pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.on('console',lambda m: m.type=='error' and errs.append(m.text))
        pg.on('dialog',lambda d:d.accept('ok'))
        return pg
    def wait(pg,t): pg.get_by_text(t).locator('visible=true').first.wait_for(timeout=15000)
    def nowide(pg,n):
        o=pg.evaluate('document.documentElement.scrollWidth - innerWidth')
        if o>0: errs.append(f'{n} scrolls sideways by {o}px')
    def login(pg,e,pw):
        pg.goto(B+'#/login'); pg.fill('[name=email]',e); pg.fill('[name=password]',pw); pg.click('form button')
    a=page(1280,900); login(a,'owner@test.pk','Passw0rd-test'); wait(a,'Overview')
    wait(a,'Payments to verify'); a.screenshot(path=S+'admin.png')
    a.click('text=+ New trading signal'); wait(a,'Create trading signal')
    for k,v in dict(symbol='UITEST',company='UI Co',entry_price='20',stop_loss='18',tp1='22',tp2='24',tp3='26',analysis='<img src=x onerror=alert(1)>').items(): a.fill(f'[name={k}]',v)
    a.click('text=Publish signal'); wait(a,'1. Record actual entry')
    a.click('text=Record entry'); wait(a,'Target achieved')
    a.click('text=Save target'); wait(a,'still held 80%')
    a.locator('summary',has_text='Change stop-loss').click(); f=a.locator('form[data-act=amend]'); f.locator('[name=stop_loss]').fill('20'); f.locator('[name=reason]').fill('to cost'); f.locator('button').click(); wait(a,'Amended stop loss')
    if a.locator('img').count(): errs.append('typed HTML was executed')
    if 'Reason: to cost' not in a.inner_text('#app') or 'analysis (text)' in a.inner_text('#app'): errs.append('amendment recorded wrong fields')
    for r,t in [('signals','Manage signals'),('updates','Publish market update'),('members','To add a subscriber'),('payments','Verify payments'),('performance','Trading performance'),('public','Public dashboard settings'),('audit','Audit history'),('settings','Application settings')]:
        a.goto(B+'#/admin/'+r); wait(a,t)
    a.goto(B+'#/admin/members'); a.locator('tr',has_text='member@test.pk').locator('text=Open').click(); wait(a,'Record a payment')
    n=page(390,844); n.goto(B); wait(n,'Published signals'); nowide(n,'home'); n.screenshot(path=S+'home-m.png')
    d=page(1280,900); d.goto(B); wait(d,'Published signals'); d.screenshot(path=S+'home.png')
    for r,t in [('performance','Finished calls'),('about','Disclaimer'),('subscribe','Steps'),('register','Full name')]:
        n.goto(B+'#/'+r); wait(n,t); nowide(n,r)
    n.goto(B+'#/members'); wait(n,'Member login')
    n.fill('[name=email]','member@test.pk'); n.fill('[name=password]','Temporary-123'); n.click('form button'); wait(n,'Active signals'); nowide(n,'dashboard'); n.screenshot(path=S+'member-m.png')
    n.locator('a.card',has_text='UITEST').click(); wait(n,'Full history'); nowide(n,'signal')
    for r,t in [('history','All trading calls'),('reports','Performance reports'),('notifications','Notifications'),('account','My account')]:
        n.goto(B+'#/'+r); wait(n,t); n.wait_for_timeout(300); nowide(n,r)
    n.goto(B+'#/admin'); wait(n,'administrator only')
    f=page(390,844); f.goto(B+'#/register')
    for k,v in dict(name='New Person',phone='0300',email='new@test.pk',password='Passw0rd-new1').items(): f.fill(f'[name={k}]',v)
    f.check('input[type=checkbox]'); f.click('form button'); wait(f,'Submit a payment')
    f.fill('[name=amount]','3000'); f.fill('[name=ref]','TX999'); f.click('text=Submit payment'); wait(f,'pending')
    a.goto(B+'#/admin/payments'); wait(a,'TX999'); a.click('text=Approve'); wait(a,'Verify payments (0)')
    f.goto(B+'#/members'); f.reload(); wait(f,'Premium active until')
    br.close()
print('ERRORS:',errs if errs else 'none')
