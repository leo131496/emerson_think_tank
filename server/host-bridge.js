(()=>{
  const frame=document.getElementById('codex-visualization'),requests=new Map();if(!frame)return;
  const config=fetch('/api/config',{credentials:'same-origin',signal:AbortSignal.timeout(10000)}).then(async r=>{
    if(!r.ok)throw new Error();
    const c=await r.json();
    if(c.requiresLogin||typeof c.enabled!=='boolean')throw new Error();
    return c;
  }).catch(()=>({enabled:false,error:'无法读取模型配置，请刷新页面重新登录。'}));
  const post=data=>frame.contentWindow?.postMessage(data,'*');
  const capabilities=()=>config.then(c=>post({type:'emerson-model-config',enabled:c.enabled===true,model:c.model||'',error:c.error||''}));
  window.addEventListener('message',async e=>{
    if(e.source!==frame.contentWindow||!e.data||typeof e.data!=='object')return;const m=e.data;
    if(m.type==='emerson-model-hello')return capabilities();
    if(m.type==='emerson-model-cancel'){requests.get(m.id)?.abort();return;}
    if(m.type!=='emerson-model-request'||typeof m.id!=='string'||m.id.length>80||requests.has(m.id))return;
    const c=await config;if(!c.enabled)return post({type:'emerson-model-result',id:m.id,error:'尚未连接真实模型服务。'});
    const controller=new AbortController();requests.set(m.id,controller);
    try{const r=await fetch('/api/chat',{method:'POST',credentials:'same-origin',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(m.payload)}),data=await r.json();post({type:'emerson-model-result',id:m.id,...(r.ok?{result:data}:{error:data.error||'模型请求失败。'})});}
    catch(e){post({type:'emerson-model-result',id:m.id,error:e.name==='AbortError'?'已停止回答。':'模型服务连接失败，请重试。'});}finally{requests.delete(m.id);}
  });frame.addEventListener('load',capabilities);capabilities();
})();
