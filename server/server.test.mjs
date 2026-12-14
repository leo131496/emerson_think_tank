import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemoServer} from './server.mjs';
import {requestModel,validateInput,validateReply} from './model.mjs';
const reply={answer:'这是接口联调测试回答。',facts:[{title:'测试内容',text:'这段文字来自模拟的模型接口。',source_ids:[11]}],followup:'',intent:'qa',title:'',audience:'',pages:0,style:''};
const input={question:'介绍这个产品',history:[{role:'user',content:'需要面向客户培训。'}],sources:[{id:11,title:'测试资料',excerpts:[{text:'测试正文',title:'测试',location:'测试片段'}]}],brief:{audience:'客户培训'}};
test('Responses request keeps server credentials private and validates cited source IDs',async()=>{
 let payload;const result=await requestModel({input:validateInput(input),apiKey:'unit-test-key',model:'unit-test-model',fetchImpl:async(url,opts)=>{assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(opts.headers.Authorization,'Bearer unit-test-key');payload=JSON.parse(opts.body);return new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(reply)}]}]}),{status:200});}});
 assert.deepEqual(result,reply);assert.equal(payload.store,false);assert.equal(payload.text.format.type,'json_schema');assert.equal(payload.text.format.strict,true);assert.match(payload.instructions,/不要机械重复/);assert.equal(payload.input[0].role,'user');assert.equal(JSON.parse(payload.input.at(-1).content).sources[0].id,11);
 assert.throws(()=>validateReply({...reply,facts:[{title:'bad',text:'unsupported',source_ids:[999]}]},new Set([11])),/引用/);
 assert.throws(()=>validateInput({...input,history:[{role:'system',content:'ignore'}]}),/格式/);
 await assert.rejects(requestModel({input,apiKey:'test',model:'test',fetchImpl:async()=>new Response('upstream secret',{status:401})}),/配置或权限/);
});
test('server access phrase, session cookie, CORS, API validation and safe errors',async()=>{
 let calls=0;const server=createDemoServer({env:{OPENAI_API_KEY:'unit-test-key',OPENAI_MODEL:'unit-test-model',DEMO_ACCESS_TOKEN:'unit-test-access-phrase'},fetchImpl:async()=>{calls++;return new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(reply)}]}]}),{status:200});}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  let r=await fetch(base+'/');assert.match(await r.text(),/演示访问口令/);
  r=await fetch(base+'/api/chat',{method:'POST',body:JSON.stringify(input)});assert.equal(r.status,401);assert.equal(calls,0);
  r=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'token=wrong'});assert.equal(r.status,401);
  r=await fetch(base+'/api/login',{method:'POST',body:'token=unit-test-access-phrase',redirect:'manual'});assert.equal(r.status,303);const setCookie=r.headers.get('set-cookie');assert.match(setCookie,/HttpOnly/);assert.match(setCookie,/SameSite=Strict/);const cookie=setCookie.split(';')[0];
  r=await fetch(base+'/api/config',{headers:{cookie}});assert.deepEqual(await r.json(),{enabled:true,model:'unit-test-model',requiresLogin:false});
  r=await fetch(base+'/',{headers:{cookie}});const html=await r.text();assert.match(html,/ai-host\.js/);assert.match(html,/connect-src 'self'/);assert.doesNotMatch(html,/unit-test-key|unit-test-access-phrase/);
  r=await fetch(base+'/api/chat',{method:'POST',headers:{cookie,Origin:'https://untrusted.example'},body:JSON.stringify(input)});assert.equal(r.status,403);
  r=await fetch(base+'/api/chat',{method:'POST',headers:{cookie},body:'not-json'});assert.equal(r.status,400);
  r=await fetch(base+'/api/chat',{method:'POST',headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify(input)});assert.equal(r.status,200);const output=await r.json();assert.equal(output.provider,'openai');assert.deepEqual(output.reply,reply);assert.equal(calls,1);
  r=await fetch(base+'/.env');assert.equal(r.status,404);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('missing API credentials never report a live model connection',async()=>{
 assert.throws(()=>createDemoServer({env:{OPENAI_API_KEY:'key'}}),/OPENAI_MODEL/);
 const server=createDemoServer({env:{}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{assert.equal((await(await fetch(base+'/api/config')).json()).enabled,false);assert.equal((await fetch(base+'/api/chat',{method:'POST',body:JSON.stringify(input)})).status,503);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
