import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {validateInput,requestModel} from './model.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const digest=s=>createHash('sha256').update(s).digest();
const loginPage=error=>`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>艾默生智库演示</title><style>body{font:16px/1.8 system-ui;background:#f5f8fb;color:#26354a}main{max-width:380px;margin:12vh auto;padding:32px;background:white;border:1px solid #dfe6ee;border-radius:8px}input,button{box-sizing:border-box;width:100%;padding:12px;margin-top:12px;font:inherit}button{background:#174b77;color:white;border:0}p{font-size:14px;color:#708198}</style><main><h2>艾默生智库演示</h2><p>请输入演示管理员提供的访问口令。</p>${error?'<p role="alert">口令不正确，请重试。</p>':''}<form method="post" action="/api/login"><input name="token" type="password" autocomplete="current-password" aria-label="演示访问口令" required><button>进入演示</button></form></main></html>`;
export function createDemoServer({env=process.env,fetchImpl=fetch}={}){
  const apiKey=env.OPENAI_API_KEY||'',model=env.OPENAI_MODEL||'',accessToken=env.DEMO_ACCESS_TOKEN||'',sessions=new Map(),loginAttempts=new Map();
  if(apiKey&&(!model||accessToken.length<16))throw new Error('启用真实模型前，请设置 OPENAI_MODEL 和至少16位的 DEMO_ACCESS_TOKEN。');
  const configured=!!(apiKey&&model&&accessToken),allowed=new Set((env.ALLOWED_ORIGINS||'').split(',').filter(Boolean));
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Frame-Options','DENY');
    const send=(status,data,type='application/json')=>{if(res.destroyed)return;res.writeHead(status,{'Content-Type':type+'; charset=utf-8'});res.end(type==='application/json'?JSON.stringify(data):data);};
    let path;try{path=new URL(req.url,'http://localhost').pathname;}catch{return send(400,{error:'请求地址不正确。'});}
    const origin=req.headers.origin;
    if(origin){let same=false;try{same=new URL(origin).host===req.headers.host;}catch{}if(!same&&!allowed.has(origin))return send(403,{error:'请求来源不被允许。'});}
    const sessionId=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('emerson_session='))?.slice(16),session=sessions.get(sessionId);
    if(session&&session.expires<Date.now()){sessions.delete(sessionId);}
    const authenticated=!!session&&session.expires>=Date.now();
    const body=()=>new Promise((done,reject)=>{let bytes=0,chunks=[];req.on('data',c=>{bytes+=c.length;if(bytes>1048576){reject(new Error('请求超过1MB，请减少资料。'));req.resume();}else chunks.push(c);});req.on('end',()=>done(Buffer.concat(chunks).toString()));req.on('error',reject);});
    try{
      if(path==='/healthz')return send(200,{ok:true,configured});
      if(path==='/api/login'&&req.method==='POST'){
        const ip=req.socket.remoteAddress||'local',now=Date.now(),attempt=loginAttempts.get(ip);if(attempt&&now-attempt.start<600000&&attempt.count>=20)return send(429,{error:'尝试次数较多，请稍后重试。'});
        if(loginAttempts.size>1000)for(const [k,v] of loginAttempts)if(now-v.start>600000)loginAttempts.delete(k);
        const next=attempt&&now-attempt.start<600000?attempt:{start:now,count:0};next.count++;loginAttempts.set(ip,next);
        const token=new URLSearchParams(await body()).get('token')||'';
        if(!accessToken||!timingSafeEqual(digest(token),digest(accessToken)))return send(401,loginPage(true),'text/html');
        for(const [k,v] of sessions)if(v.expires<now)sessions.delete(k);if(sessions.size>=1000)return send(503,{error:'当前演示会话已满。'});
        const id=randomBytes(32).toString('hex');sessions.set(id,{expires:now+8*3600000,requests:[],active:0});
        const secure=req.socket.encrypted||req.headers['x-forwarded-proto']==='https';res.writeHead(303,{Location:'/', 'Set-Cookie':`emerson_session=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure?'; Secure':''}`});return res.end();
      }
      if(/^\/media\/(?:(?:ocr|speech)-1-[0-9]+|(?:pdfreader|pdfwriter|slides|examples)-[0-9a-f]{16})\.bin$/.test(path)&&req.method==='GET'){
        if(configured&&!authenticated)return send(401,{error:'请先登录。'});
        try{const data=await readFile(resolve(root,path.slice(1)));res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'private, max-age=86400'});res.end(data);return;}
        catch{return send(404,{error:'识别资源不存在。'});}
      }
      if(path==='/api/config')return send(200,{enabled:configured&&authenticated,model:authenticated?model:'',requiresLogin:configured&&!authenticated});
      if(path==='/ai-host.js'&&req.method==='GET')return send(200,await readFile(resolve(root,'server/host-bridge.js'),'utf8'),'text/javascript');
      if(path==='/api/chat'&&req.method==='POST'){
        if(!configured)return send(503,{error:'尚未配置 OpenAI 模型服务。'});if(!authenticated)return send(401,{error:'演示登录已过期，请刷新页面重新登录。'});
        session.requests=session.requests.filter(t=>Date.now()-t<60000);if(session.requests.length>=15||session.active>=2)return send(429,{error:'请求较多，请等待当前回答完成。'});
        let input;try{input=validateInput(JSON.parse(await body()));}catch(e){return send(400,{error:e.message});}
        session.requests.push(Date.now());session.active++;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);res.on('close',()=>controller.abort());
        try{const reply=await requestModel({input,apiKey,model,fetchImpl,signal:controller.signal});send(200,{provider:'openai',model,reply});}catch(e){send(502,{error:controller.signal.aborted?'模型响应超时或请求已取消，请重试。':e.message});}finally{clearTimeout(timer);session.active--;}
        return;
      }
      if((path==='/'||path==='/index.html')&&req.method==='GET'){
        if(configured&&!authenticated)return send(200,loginPage(false),'text/html');
        let html=await readFile(resolve(root,'index.html'),'utf8');html=html.replace("script-src ","script-src 'self' ").replace('connect-src blob: data:',"connect-src 'self' blob: data:").replace('</body>','<script src="/ai-host.js" defer></script></body>');return send(200,html,'text/html');
      }
      send(404,{error:'未找到页面。'});
    }catch{send(500,{error:'服务暂时无法完成请求。'});}
  });return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const server=createDemoServer();server.listen(Number(process.env.PORT)||8080,process.env.HOST||'0.0.0.0',()=>console.log('Emerson demo listening on port '+(Number(process.env.PORT)||8080)));}
