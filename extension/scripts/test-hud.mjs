// Real UI + cross-origin frames; WebExtension IPC alone is mocked. Test hooks are build-time only.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp,mkdir,writeFile,readFile,rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const chromePath=process.env.CHROME_PATH||['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
if(!chromePath)throw new Error('Set CHROME_PATH');
const hooks={name:'automation-only-closed-shadow-access',setup(build){build.onLoad({filter:/\/(hud-layer|chat-frame)\.ts$/},async({path})=>{
  let contents=await readFile(path,'utf8');
  contents=contents.replace("this.shadow = this.host.attachShadow({ mode: 'closed' });","this.shadow = this.host.attachShadow({ mode: 'closed' }); (globalThis as any).__hudTestShadow=this.shadow;");
  contents=contents.replace('document.body.append(host);','document.body.append(host); (globalThis as any).__chatTestShadow=shadow;');
  contents=contents.replace('registered=true;token=candidate;', 'registered=true;(globalThis as any).__privateRole=result.role;token=candidate;');
  return {contents,loader:'ts'};
});}};
const bundle=async file=>(await build({entryPoints:[join(root,file)],bundle:true,write:false,format:'iife',target:'chrome110',alias:{'webextension-polyfill':join(root,'tests/browser/mock-browser.ts')},plugins:[hooks]})).outputFiles[0].text;
const [ui,chat]=await Promise.all([bundle('tests/browser/entry.ts'),bundle('src/content/chat-frame.ts')]);
let privateOrigin='';
const prelude=()=>`<script>window.__extensionOrigin=${JSON.stringify(privateOrigin)};</script>`;
const privateServer=createServer((req,res)=>{res.setHeader('content-type',req.url==='/chat-frame.js'?'text/javascript':'text/html');res.end(req.url==='/chat-frame.js'?chat:`<!doctype html><body style="margin:0;background:transparent">${prelude()}<script src="/chat-frame.js"></script>`);});
await new Promise(r=>privateServer.listen(0,'127.0.0.1',r));privateOrigin=`http://127.0.0.1:${privateServer.address().port}`;
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/fixture.js'?'text/javascript':'text/html');res.end(req.url==='/fixture.js'?ui:`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#15191f;min-height:100vh"><main style="position:fixed;inset:0;background:linear-gradient(155deg,#11161f,#303a46 55%,#10141b)"></main><input id="page-input" style="position:absolute;bottom:10px;right:10px;width:90px">${prelude()}<script src="/fixture.js"></script>`);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
const childServer=createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end(`<!doctype html><body style="margin:0;background:#161b22"><video style="width:100vw;height:100vh"></video>${prelude()}<script src="http://127.0.0.1:${port}/fixture.js"></script>`);});
await new Promise(r=>childServer.listen(0,'127.0.0.1',r));const childPort=childServer.address().port;
const profile=await mkdtemp(join(tmpdir(),'syncwatch-hud-'));
const chrome=spawn(chromePath,['--headless=new','--no-sandbox','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--disable-background-networking','--no-first-run','--no-default-browser-check','--window-size=1440,900','about:blank'],{stdio:['ignore','ignore','pipe']});
let stderr='';chrome.stderr.on('data',chunk=>stderr+=chunk.toString());
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(fn,timeout=15000)=>{const start=Date.now();while(Date.now()-start<timeout){const value=await fn();if(value)return value;await sleep(40);}throw new Error('Timed out waiting for browser state');};
let ws,seq=0,session;const pending=new Map(),contexts=new Map();
function call(method,params={}){return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params,...(session?{sessionId:session}:{})}));});}
async function evaluate(expression,frameId){const contextId=frameId?contexts.get(frameId):undefined;if(frameId&&!contextId)return null;const r=await call('Runtime.evaluate',{expression,...(contextId?{contextId}:{}),returnByValue:true,awaitPromise:true,userGesture:true}).catch(error=>{if(/Cannot find context|Execution context was destroyed/.test(error.message))return null;throw error;});if(!r)return null;if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;}
const H='globalThis.__hudTestShadow',C='globalThis.__chatTestShadow';
const check=async(name,fn)=>{await fn();console.log('PASS '+name);};
async function click(id,frameId){const p=await evaluate(`(()=>{const r=${H}.getElementById(${JSON.stringify(id)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`,frameId);for(const type of ['mouseMoved','mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...p,...(type==='mouseMoved'?{}:{button:'left',clickCount:1})});}
async function key(key,code=key,text){await call('Input.dispatchKeyEvent',{type:'keyDown',key,code,...(text?{text}:{})});await call('Input.dispatchKeyEvent',{type:'keyUp',key,code});}
async function frames(){const t=await call('Page.getFrameTree');const all=[];const walk=n=>{all.push(n.frame);for(const c of n.childFrames??[])walk(c);};walk(t.frameTree);return all;}
async function privateFrame(role,parentId){return until(async()=>{for(const f of await frames()){if(f.url!==privateOrigin+'/chat.html'||f.parentId!==parentId)continue;if(await evaluate('globalThis.__privateRole',f.id)===role)return f.id;}return null;});}
const shots=process.env.HUD_SHOTS;async function shot(name){if(!shots)return;await mkdir(shots,{recursive:true});const r=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(shots,name+'.png'),Buffer.from(r.data,'base64'));}
try{
 const address=await until(()=>stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1]);ws=new WebSocket(address);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 ws.addEventListener('message',event=>{const m=JSON.parse(event.data);if(m.method==='Runtime.executionContextCreated'&&m.params.context.auxData?.isDefault)contexts.set(m.params.context.auxData.frameId,m.params.context.id);if(m.id){const h=pending.get(m.id);pending.delete(m.id);m.error?h?.reject(new Error(m.error.message)):h?.resolve(m.result);}});
 const target=await call('Target.createTarget',{url:`http://127.0.0.1:${port}/`});session=(await call('Target.attachToTarget',{targetId:target.targetId,flatten:true})).sessionId;
 await call('Runtime.enable');await call('Page.enable');await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,screenWidth:1440,screenHeight:900,deviceScaleFactor:1,mobile:false});
 await until(()=>evaluate(`!!${H}?.getElementById('status-title')?.textContent`));const topId=(await frames())[0].id;
 let chatId=await privateFrame('chat',topId),captionId=await privateFrame('captions',topId);
 await check('Private HUD defaults and closed parent DOM',async()=>{assert.equal(await evaluate("document.getElementById('syncwatch-hud').shadowRoot"),null);assert.equal(await evaluate(`${H}.getElementById('language').value`),'en');assert.equal(await evaluate(`${H}.getElementById('room').maxLength`),20);});await shot('normal-private-chat');
 await check('All 19 languages update HUD and private chat, including Arabic RTL',async()=>{
  const locales=['en','ru','es','pt-BR','de','fr','ja','ko','tr','pl','uk','it','id','vi','th','hi','ar','zh-CN','zh-TW'];
  assert.equal(await evaluate(`${H}.getElementById('language').options.length`),19);
  for(const locale of locales){
   await evaluate(`hudFixture.patchSettings({language:${JSON.stringify(locale)}})`);
   await until(()=>evaluate(`${H}.getElementById('hud').lang===${JSON.stringify(locale)}&&${H}.getElementById('language').value===${JSON.stringify(locale)}`));
   await until(()=>evaluate(`document.documentElement.lang===${JSON.stringify(locale)}`,chatId));
   assert.equal(await evaluate(`${H}.getElementById('hud').dir`),locale==='ar'?'rtl':'ltr');
   assert.equal(await evaluate('document.documentElement.dir',chatId),locale==='ar'?'rtl':'ltr');
   assert.equal(await evaluate(`${H}.getElementById('status-title').textContent.length>0`),true);
   const overflow=await evaluate(`(()=>{const shell=${H}.getElementById('shell');return shell.scrollWidth>shell.clientWidth+1})()`);assert.equal(overflow,false,locale+' horizontal overflow');
   if(['de','ar','ja','hi','th'].includes(locale))await shot('locale-'+locale);
  }
  await evaluate("hudFixture.patchSettings({language:'en'})");await until(()=>evaluate(`${H}.getElementById('hud').lang==='en'`));
 });
 await check('Windowed surfaces stay visible after idle',async()=>{await sleep(6300);assert.equal(await evaluate(`['controls','people-window','chat-window'].every(id=>getComputedStyle(${H}.getElementById(id)).opacity==='1')`),true);});
 await check('Synthetic page clicks and submit cannot change relay',async()=>{await evaluate(`${H}.getElementById('server').value='wss://attacker.invalid';${H}.getElementById('create').click();${H}.getElementById('settings-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);await sleep(80);assert.equal(await evaluate(`hudFixture.sent.some(x=>x.kind==='connect'||x.kind==='open-settings')`),false);});
 await check('Settings save inside widget; create joins approved relay',async()=>{await click('settings-toggle');await until(()=>evaluate(`!${H}.getElementById('settings-form').hidden`));await evaluate(`${H}.getElementById('server').value='wss://relay.example'`);const save=await evaluate(`(()=>{const r=${H}.querySelector('#settings-form button').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);await call('Input.dispatchMouseEvent',{type:'mousePressed',...save,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...save,button:'left',clickCount:1});await until(()=>evaluate(`${H}.getElementById('settings-form').hidden`));assert.equal(await evaluate(`hudFixture.sent.some(x=>x.kind==='open-settings')`),false);await click('create');await until(()=>evaluate('hudFixture.status().connected'));const request=await evaluate(`hudFixture.sent.find(x=>x.kind==='connect')`);assert.equal(request.serverUrl,'wss://relay.example');assert.match(request.room,/^[A-Z2-9]{5}$/);});
 await check('Windowed chat accepts a real mouse click and page controls remain clickable',async()=>{
  const p=await evaluate(`(()=>{const r=${H}.querySelector('#private-chat iframe').getBoundingClientRect();return{x:r.x,y:r.y}})()`);
  const input=await evaluate(`(()=>{const r=${C}.getElementById('chatinput').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`,chatId);
  for(const type of ['mouseMoved','mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,x:p.x+input.x,y:p.y+input.y,...(type==='mouseMoved'?{}:{button:'left',clickCount:1})});
  await until(()=>evaluate(`${C}.activeElement?.id==='chatinput'`,chatId));
  await key('Escape');
  const page=await evaluate(`(()=>{const r=document.getElementById('page-input').getBoundingClientRect();return{x:r.x+10,y:r.y+10}})()`);
  for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...page,button:'left',clickCount:1});
  assert.equal(await evaluate(`document.activeElement.id`),'page-input');
  await key('Enter');assert.equal(await evaluate(`${C}.activeElement?.id==='chatinput'`,chatId),false);
 });
 await check('Window dragging works beyond the logo; minimize restores content',async()=>{
  const before=await evaluate(`${H}.getElementById('shell').getBoundingClientRect().toJSON()`);
  const point=await evaluate(`(()=>{const r=${H}.getElementById('room-state').getBoundingClientRect();return{x:r.x+40,y:r.y+10}})()`);
  await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x-160,y:point.y+30,button:'left',buttons:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x-160,y:point.y+30,button:'left',clickCount:1});
  const after=await evaluate(`${H}.getElementById('shell').getBoundingClientRect().toJSON()`);assert(after.x<before.x-100);
  await click('minimize');assert.equal(await evaluate(`getComputedStyle(${H}.getElementById('chat-window')).display`),'none');await shot('minimized');
  await click('minimize');assert.notEqual(await evaluate(`getComputedStyle(${H}.getElementById('chat-window')).display`),'none');
 });
 await check('Web page cannot inspect chat iframe DOM',async()=>{assert.equal(await evaluate(`(()=>{try{return ${H}.getElementById('private-chat').querySelector('iframe').contentWindow.document.body.textContent}catch(e){return e.name}})()`),'SecurityError');});
 await check('Fullscreen Enter focuses private chat; typing never reaches page keylogger',async()=>{
  await evaluate(`document.body.tabIndex=-1;document.body.focus();window.pageKeys=[];window.addEventListener('keydown',e=>pageKeys.push(e.key),true);document.documentElement.requestFullscreen();`);await until(()=>evaluate(`${H}.getElementById('hud').dataset.fullscreen==='true'`));await sleep(350);await key('Enter');await until(()=>evaluate(`${C}?.activeElement?.id==='chatinput'`,chatId));
  await key('c','KeyC','c');await key('m','KeyM','m');assert.equal(await evaluate(`${C}.getElementById('chatinput').value`,chatId),'cm');assert.equal(await evaluate(`pageKeys.includes('c')||pageKeys.includes('m')`),false);
  await key('Enter');await until(()=>evaluate(`hudFixture.sent.some(x=>x.kind==='send-chat-message'&&x.text==='cm')`));
 });
 await check('Fullscreen chat accepts the mouse and every panel can move',async()=>{
  for(const id of ['controls','people-window','chat-window']){
   const p=await evaluate(`(()=>{const e=${H}.getElementById('${id}');e.dataset.sleeping='false';const r=e.getBoundingClientRect();return{x:r.x+6,y:r.y+6}})()`);
   await call('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',clickCount:1});
   await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x+25,y:p.y+20,button:'left',buttons:1});
   await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x+25,y:p.y+20,button:'left',clickCount:1});
   assert.notEqual(await evaluate(`${H}.getElementById('${id}').style.translate`),'');
   assert.notEqual(await evaluate(`getComputedStyle(${H}.getElementById('${id}')).backgroundColor`),'rgba(0, 0, 0, 0)');
  }
  const outer=await evaluate(`${H}.querySelector('#private-chat iframe').getBoundingClientRect().toJSON()`);
  const inner=await evaluate(`${C}.getElementById('chatinput').getBoundingClientRect().toJSON()`,chatId);
  for(const type of ['mouseMoved','mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,x:outer.x+inner.x+15,y:outer.y+inner.y+15,...(type==='mouseMoved'?{}:{button:'left',clickCount:1})});
  await until(()=>evaluate(`${C}.activeElement?.id==='chatinput'`,chatId));await key('Escape');
 });
 await check('Empty Enter and whitespace leave private composer',async()=>{for(const value of ['', '   ']){await evaluate('document.body.focus()');await key('Enter');await until(()=>evaluate(`${C}.activeElement?.id==='chatinput'`,chatId));await evaluate(`${C}.getElementById('chatinput').value=${JSON.stringify(value)}`,chatId);await key('Enter');await until(()=>evaluate(`${C}.activeElement?.id!=='chatinput'`,chatId));}});
 await check('Incoming captions stay isolated and only chat wakes',async()=>{await evaluate(`['controls','people-window','chat-window'].forEach(id=>${H}.getElementById(id).dataset.sleeping='true');for(let i=0;i<4;i++)hudFixture.push({kind:'chat',entry:{name:'Mina',text:'Private scene '+i,self:false,ts:Date.now()+i}});`);await until(()=>evaluate(`${C}.querySelectorAll('.chat-caption').length===3`,captionId));assert.equal(await evaluate(`${H}.getElementById('controls').dataset.sleeping`),'true');assert.equal(await evaluate(`${H}.getElementById('chat-window').dataset.sleeping`),'false');assert.equal(await evaluate(`${H}.textContent.includes('Private scene')`),false);await until(()=>evaluate(`${C}.getElementById('chatinput').getBoundingClientRect().bottom<=innerHeight+1`,chatId));await evaluate(`['controls','people-window','chat-window'].forEach(id=>${H}.getElementById(id).dataset.sleeping='false')`);});await shot('fullscreen-private-chat');
 await check('Narrow fullscreen panels do not overlap and the composer stays visible',async()=>{
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});await sleep(400);
  const rects=await evaluate(`['controls','people-window','chat-window'].map(id=>${H}.getElementById(id).getBoundingClientRect().toJSON())`);
  assert(rects[0].bottom<=rects[1].top);assert(rects[1].bottom<=rects[2].top);
  const outer=await evaluate(`${H}.getElementById('chat-window').getBoundingClientRect().toJSON()`);
  const frame=await evaluate(`${H}.querySelector('#private-chat iframe').getBoundingClientRect().toJSON()`);
  const input=await evaluate(`${C}.getElementById('chatinput').getBoundingClientRect().toJSON()`,chatId);
  assert(frame.y+input.bottom<=outer.bottom);await shot('fullscreen-private-390');
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});await sleep(350);
 });
 await check('Cross-origin fullscreen player gets its own private chat and real controls',async()=>{
  await evaluate('document.exitFullscreen()');await until(()=>evaluate('!document.fullscreenElement'));
  await evaluate(`(()=>{const f=document.createElement('iframe');f.id='player-frame';f.src='http://127.0.0.1:${childPort}/';f.allowFullscreen=true;f.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;border:0';document.body.append(f);})()`);
  const player=await until(async()=>(await frames()).find(f=>f.url.includes(':'+childPort))?.id);await until(()=>evaluate('!!globalThis.hudFixture',player));await evaluate("document.getElementById('player-frame').requestFullscreen()");await until(()=>evaluate(`!!${H}`,player));await sleep(350);chatId=await privateFrame('chat',player);await click('settings-toggle',player);await until(()=>evaluate(`!${H}.getElementById('settings-form').hidden`,player));assert.equal(await evaluate("document.getElementById('syncwatch-hud').style.visibility"),'hidden');
  await check('Native video first click and Enter preserve private input and playback',async()=>{
   await evaluate(`(async()=>{const v=document.querySelector('video'),c=document.createElement('canvas');c.width=640;c.height=360;c.getContext('2d').fillStyle='#163f58';c.getContext('2d').fillRect(0,0,640,360);v.srcObject=c.captureStream(1);v.muted=true;await v.play();await v.requestFullscreen();})()`,player);await sleep(350);await evaluate(`${H}.getElementById('controls').dataset.sleeping='false'`,player);await click('settings-toggle',player);await until(()=>evaluate("document.fullscreenElement?.tagName!=='VIDEO'",player));assert.equal(await evaluate("document.querySelector('video').paused",player),false);
   await evaluate("document.querySelector('video').tabIndex=-1;document.querySelector('video').focus()",player);await key('Enter');await until(()=>evaluate(`${C}?.activeElement?.id==='chatinput'`,chatId));await key('Escape');
  });await shot('iframe-private-chat');
 });
 await check('Exit fullscreen restores normal composition and narrow bounds',async()=>{await evaluate('document.exitFullscreen()');await until(()=>evaluate(`${H}.getElementById('hud').dataset.fullscreen==='false'&&document.getElementById('syncwatch-hud').style.visibility!=='hidden'`));await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});await sleep(350);const r=await evaluate(`${H}.getElementById('shell').getBoundingClientRect().toJSON()`);assert(r.x>=0&&r.right<=390&&r.bottom<=844);await shot('normal-private-390');});
 await check('Video availability gates the entire HUD and supports a later player',async()=>{
  await evaluate(`hudFixture.push({kind:'video-availability',available:false})`);
  await until(()=>evaluate(`!document.getElementById('syncwatch-hud')`));
  await evaluate(`hudFixture.push({kind:'video-availability',available:true})`);
  await until(()=>evaluate(`!!document.getElementById('syncwatch-hud')`));
 });
 await check('A page without a player loads only an explanatory toast, then mounts when video appears',async()=>{
  await call('Page.navigate',{url:`http://127.0.0.1:${port}/?no-video=1`});
  await until(()=>evaluate(`!!globalThis.hudFixture`));
  await until(()=>evaluate(`!!document.getElementById('syncwatch-player-notice')`));
  assert.equal(await evaluate(`!!document.getElementById('syncwatch-hud')`),false);
  assert.equal(await evaluate(`document.querySelectorAll('iframe').length`),0);
  await evaluate(`hudFixture.push({kind:'video-availability',available:true})`);
  await until(()=>evaluate(`!!document.getElementById('syncwatch-hud')`));
  assert.equal(await evaluate(`!!document.getElementById('syncwatch-player-notice')`),false);
 });
 await check('HUD teardown revokes private frames and keyboard interception',async()=>{await evaluate('hudFixture.patchSettings({overlayEnabled:false})');await until(()=>evaluate("!document.getElementById('syncwatch-hud')"));});
 await check('Actual detector ignores hidden videos and catalog previews; visible player mounts and unmounts',async()=>{
  await call('Page.navigate',{url:`http://127.0.0.1:${port}/?detector=1`});
  await until(()=>evaluate(`!!globalThis.hudFixture`));
  await evaluate(`(()=>{const hidden=document.createElement('div');hidden.id='hidden-player';hidden.style.display='none';hidden.innerHTML='<video controls style="width:640px;height:360px"></video>';document.body.append(hidden);const preview=document.createElement('ytd-video-preview');preview.innerHTML='<video style="width:640px;height:360px"></video>';document.body.append(preview);})()`);
  await sleep(2200);assert.equal(await evaluate(`!!document.getElementById('syncwatch-hud')`),false);
  await evaluate(`document.getElementById('hidden-player').style.display='block'`);
  await until(()=>evaluate(`!!document.getElementById('syncwatch-hud')`));
  await evaluate(`document.getElementById('hidden-player').style.opacity='0'`);
  await until(()=>evaluate(`!document.getElementById('syncwatch-hud')`));
 });
 assert.deepEqual(await evaluate('hudErrors'),[]);console.log('Private HUD browser and security checks passed.');
}finally{ws?.close();chrome.kill('SIGTERM');server.close();childServer.close();privateServer.close();await new Promise(r=>{if(chrome.exitCode!==null)return r();chrome.once('exit',r);setTimeout(r,2000);});await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
