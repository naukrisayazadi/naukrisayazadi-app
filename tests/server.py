"""Testing only: imitates Supabase's login and function endpoints on top of a real local PostgreSQL."""
import json, subprocess, uuid, os, http.server, socketserver, urllib.parse
ROOT = os.path.join(os.path.dirname(__file__), '..', 'public')
PSQL = ['psql','-h','/tmp','-p','5433','-U','postgres','-d','nsa','-qAt','-v','ON_ERROR_STOP=1']
TOKENS = {}
def lit(v):
    if v is None: return 'null'
    if isinstance(v,(dict,list)): v=json.dumps(v)
    if isinstance(v,bool): v='true' if v else 'false'
    return "'" + str(v).replace("'","''") + "'"
def sql(q):
    r = subprocess.run(PSQL, input=q, capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr.split('ERROR:',1)[-1].split('\n')[0].strip())
    return r.stdout.strip()
def call(name, args, uid):
    sig = sql(f"select proargnames, (select array_agg(t::regtype::text order by o) from unnest(proargtypes) with ordinality u(t,o)), prorettype::regtype from pg_proc where proname={lit(name)} and pronamespace='public'::regnamespace;")
    if not sig: raise RuntimeError('no such function')
    names, types, ret = sig.split('|')
    names = names.strip('{}').split(',') if names else []
    types = types.strip('{}').replace('"','').split(',') if types else []
    a = ', '.join(f"{n} => {lit(args[n])}::{t}" for n,t in zip(names,types) if n in args)
    expr = f"public.{name}({a})"
    out = f"select {expr};" if ret=='void' else f"select to_json({expr});"
    role = 'authenticated' if uid else 'anon'
    res = sql(f"begin; set local role {role}; select set_config('request.jwt.claim.sub',{lit(uid or '')},true) \\g /dev/null\n{out}\ncommit;")
    return None if ret=='void' or not res else json.loads(res)
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s,*a,**k): super().__init__(*a,directory=ROOT,**k)
    def log_message(s,*a): pass
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.webmanifest':'application/manifest+json'}
    def end_headers(s):
        # Same security policy as production (_headers), so the tests catch anything it would block.
        for line in open(os.path.join(ROOT,'_headers')):
            if line.strip().startswith('Content-Security-Policy:'): s.send_header('Content-Security-Policy',line.split(':',1)[1].strip()); break
        super().end_headers()
    def send(s,code,obj):
        b=json.dumps(obj).encode(); s.send_response(code); s.send_header('Content-Type','application/json'); s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_GET(s):
        if s.path=='/config.js':
            b=f"window.NSA_CONFIG={{SUPABASE_URL:'http://{s.headers['Host']}',SUPABASE_KEY:'test'}};".encode()
            s.send_response(200); s.send_header('Content-Type','text/javascript'); s.end_headers(); return s.wfile.write(b)
        super().do_GET()
    def do_PUT(s): s.do_POST()
    def do_POST(s):
        body=json.loads(s.rfile.read(int(s.headers.get('Content-Length') or 0)) or b'null') or {}
        uid=TOKENS.get((s.headers.get('Authorization') or '')[7:])
        u=urllib.parse.urlparse(s.path)
        def session(i):
            t=uuid.uuid4().hex; TOKENS[t]=i; return {'access_token':t,'refresh_token':t,'expires_in':3600}
        try:
            if u.path=='/auth/v1/signup':
                i=sql(f"insert into auth.users(email,encrypted_password,raw_user_meta_data) values (lower({lit(body['email'])}), extensions.crypt({lit(body['password'])}, extensions.gen_salt('bf')), {lit(body.get('data',{}))}) returning id;")
                return s.send(200,session(i))
            if u.path=='/auth/v1/token':
                i=sql(f"select id from auth.users where email=lower({lit(body.get('email'))}) and encrypted_password=extensions.crypt({lit(body.get('password'))},encrypted_password);")
                return s.send(200,session(i)) if i else s.send(400,{'msg':'Invalid login credentials'})
            if u.path in ('/auth/v1/logout','/auth/v1/user'): return s.send(200,{})
            if u.path.startswith('/rest/v1/rpc/'): return s.send(200,call(u.path.split('/')[-1],body,uid))
            s.send(404,{})
        except Exception as e: s.send(400,{'message':str(e)})
socketserver.ThreadingTCPServer.allow_reuse_address=True
socketserver.ThreadingTCPServer(('127.0.0.1',8788),H).serve_forever()
