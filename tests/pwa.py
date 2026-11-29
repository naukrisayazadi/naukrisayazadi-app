"""Phone/tablet/desktop and installability checks. Run after run.sh, then ui.py (server still running)."""
from playwright.sync_api import sync_playwright
import os
B='http://localhost:8788/'; S='/tmp/shots/'; os.makedirs(S,exist_ok=True); errs=[]
def check(n,c): print(('ok   ' if c else 'FAIL ')+n); c or errs.append(n)
with sync_playwright() as p:
    br=p.chromium.launch()
    def ctx(dev=None,w=0,h=0):
        o=dict(p.devices[dev]) if dev else {'viewport':{'width':w,'height':h}}
        o.pop('default_browser_type',None); c=br.new_context(**o)
        pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.on('console',lambda m: m.type=='error' and 'ERR_INTERNET' not in m.text and errs.append(m.text))
        return c,pg
    def wait(pg,t): pg.get_by_text(t).locator('visible=true').first.wait_for(timeout=15000)
    def login(pg,e,pw,stay=True):
        pg.fill('[name=email]',e); pg.fill('[name=password]',pw)
        if not stay: pg.uncheck('[name=stay]')
        pg.click('form button.btn')
    def layout(pg,n):
        over=pg.evaluate('document.documentElement.scrollWidth-innerWidth')
        if over>0: errs.append(f'{n}: sideways scroll {over}px')
    c,pg=ctx('Pixel 7'); pg.goto(B); wait(pg,'Published signals')
    cdp=c.new_cdp_session(pg)
    m=cdp.send('Page.getAppManifest'); check('manifest loads without errors', m['url'].endswith('manifest.webmanifest') and not m['errors'])
    pg.evaluate('navigator.serviceWorker.ready.then(()=>1)'); pg.reload(); wait(pg,'Published signals')
    check('service worker controls page', pg.evaluate('!!navigator.serviceWorker.controller'))
    ie=cdp.send('Page.getInstallabilityErrors')['installabilityErrors']
    check(f'Chromium installability errors: {ie}', not [e for e in ie if e['errorId']!='in-incognito'])
    for f in ['icons/icon-192.png','icons/icon-512.png','icons/maskable-512.png','icons/apple-touch-icon.png','icons/share.png']:
        check('served '+f, pg.request.get(B+f).status==200)
    # sizes
    sizes={'small-android':(360,740),'iphone-se':(320,568),'iphone':(390,844),'tablet':(820,1180),'laptop':(1366,768),'desktop':(1920,1080),'landscape':(844,390)}
    for name,(w,h) in sizes.items():
        c2,q=ctx(w=w,h=h)
        for r,t in [('','Published signals'),('performance','Finished calls'),('subscribe','Steps'),('install','Add to your phone'),('more','Menu'),('login','Member login')]:
            q.goto(B+'#/'+r); wait(q,t); q.wait_for_timeout(150); layout(q,name+' public '+r)
        q.goto(B+'#/login'); login(q,'owner@test.pk','Passw0rd-test'); wait(q,'Payments to verify')
        for r,t in [('admin/new','Create trading signal'),('admin/signals','Manage signals'),('admin/members','To add a subscriber'),('admin/payments','Verify payments'),('admin/performance','By period'),('admin/audit','Audit history'),('admin/settings','Application settings'),('members','Active signals'),('history','All trading calls'),('notifications','Notifications')]:
            q.goto(B+'#/'+r); wait(q,t); q.wait_for_timeout(250); layout(q,name+' '+r)
        check(name+': correct menu', q.locator('#tabs').is_visible()==(w<=760))
        if name=='iphone':
            for r,t,f in [('members','Active signals','m-signals'),('admin/signals','Manage signals','m-admin'),('performance','By period','m-perf')]:
                q.goto(B+'#/'+r); wait(q,t); q.wait_for_timeout(400); q.screenshot(path=S+f+'.png')
            check('inputs are 16px (no iPhone zoom)', (q.goto(B+'#/admin/new'), wait(q,'Create trading signal'), q.eval_on_selector('[name=symbol]','e=>getComputedStyle(e).fontSize'))[2]=='16px')
            q.goto(B+'#/admin/new'); wait(q,'Create trading signal')
            for k,v in dict(symbol='PHONE',company='Phone Co',entry_price='10.5',stop_loss='9.75',tp1='11',tp2='12',tp3='13').items(): q.fill(f'[name={k}]',v)
            q.on('dialog',lambda d:d.accept()); q.click('text=Publish signal'); wait(q,'1. Record actual entry'); layout(q,'manage')
            href=q.get_attribute('[data-wa]','href'); check('signal share has no levels or symbol', 'PHONE' not in href and '10.5' not in href and 'wa.me' in href)
        c2.close()
    # shared performance link keeps period
    pg.goto(B+'#/performance/m3'); wait(pg,'Finished calls'); check('shared period applied', pg.input_value('[name=preset]')=='m3')
    check('share link carries period', '%23%2Fperformance%2Fm3' in pg.get_attribute('[data-wa]','href'))
    # deep link -> login -> same signal
    c3,q=ctx('Pixel 7'); q.goto(B+'#/login'); login(q,'owner@test.pk','Passw0rd-test'); wait(q,'Payments to verify')
    q.goto(B+'#/history'); wait(q,'All trading calls'); href=q.locator('a.card').first.get_attribute('href')
    c4,r=ctx('Pixel 7'); r.goto(B+href); wait(r,'Member login'); login(r,'owner@test.pk','Passw0rd-test'); wait(r,'Full history')
    check('shared signal link survives login', r.url.endswith(href))
    # remembered sessions
    r2=c4.new_page(); r2.goto(B+'#/start'); r2.wait_for_url('**/#/admin'); check('home-screen start opens signed-in area', True)
    c5,s=ctx('Pixel 7'); s.goto(B+'#/login'); login(s,'owner@test.pk','Passw0rd-test',stay=False); wait(s,'Payments to verify')
    check('unticked: nothing kept after closing', s.evaluate("!localStorage.getItem('nsa.session') && !!sessionStorage.getItem('nsa.session')"))
    # cache holds no data; offline behaviour
    keys=r.evaluate("caches.open('nsa-shell-v2').then(c=>c.keys()).then(k=>k.map(x=>x.url))")
    check('cache contains only app files', keys and not any('/rest/' in k or '/auth/' in k for k in keys))
    r.reload(); wait(r,'Full history'); c4.set_offline(True); r.reload(); wait(r,'You are offline')
    check('offline: app opens, shows warning, no signal data', r.locator('text=Full history').count()==0 and r.locator('text=Try again').count()==1)
    r.screenshot(path=S+'m-offline.png'); c4.set_offline(False); r.click('text=Try again'); wait(r,'Full history'); check('recovers online',True)
    br.close()
errs=[e for e in errs if 'Failed to load resource' not in e]
print('PROBLEMS:',errs or 'none')
