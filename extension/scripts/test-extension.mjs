// Installed, uninstrumented Chrome extension in a disposable profile; loopback-only relay fixture.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdtemp,rm,mkdir,writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir,tmpdir } from 'node:os';
import { resolve,join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const chromePath=process.env.CHROME_PATH||join(homedir(),'Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
if(!existsSync(chromePath))throw new Error('Set CHROME_PATH to Chrome for Testing/Chromium (supports --load-extension).');
const {WebSocketServer}=createRequire(join(root,'../server/package.json'))('ws');
const http=createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><meta charset="utf-8"><body style="background:#161b22;color:white;margin:0"><video style="width:100vw;height:100vh"></video><script>window.pageKeys=[];window.addEventListener("keydown",e=>pageKeys.push(e.key),true);</script>');});
const relay=new WebSocketServer({server:http});let socket,receivedChat='';
relay.on('connection',ws=>{socket=ws;ws.on('message',data=>{const msg=JSON.parse(data);if(msg.type==='JOIN')ws.send(JSON.stringify({type:'ROSTER',self:1,peers:[{id:1,name:'Audit viewer',isHost:true,hasControl:true,detached:false},{id:2,name:'Mina',isHost:false,hasControl:false,detached:false}]}));if(msg.type==='CHAT'){receivedChat=msg.text;ws.send(JSON.stringify({type:'CHAT',text:'Private installed-extension reply',from:2,ts:Date.now()}));}if(msg.type==='PING')ws.send(JSON.stringify(msg));});});
await new Promise(r=>http.listen(0,'127.0.0.1',r));const port=http.address().port;
const profile=await mkdtemp(join(tmpdir(),'syncwatch-installed-'));
const extension=join(root,'dist/chrome');
const chrome=spawn(chromePath,['--headless=new','--no-sandbox','--remote-debugging-port=0',`--user-data-dir=${profile}`,`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--no-first-run','--no-default-browser-check','--window-size=1440,900','about:blank'],{stdio:['ignore','ignore','pipe']});
let stderr='',ws,seq=0;chrome.stderr.on('data',c=>stderr+=c);const pending=new Map();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(fn,timeout=15000)=>{const t=Date.now();while(Date.now()-t<timeout){const v=await fn();if(v)return v;await sleep(60);}throw new Error('Installed extension check timed out');};
function call(method,params={},sessionId){return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});}
async function attach(id){const s=(await call('Target.attachToTarget',{targetId:id,flatten:true})).sessionId;await call('Runtime.enable',{},s);return s;}
async function evaluate(s,expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true},s);if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;}
async function key(s,key,code=key,text){const vk=({Enter:13,Escape:27,Home:36,End:35,ArrowDown:40,ArrowUp:38})[key]??key.toUpperCase().charCodeAt(0);await call('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,...(text?{text}:key==='Enter'?{text:'\r'}:{})},s);await call('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk},s);}
function find(node,id){if(node.attributes?.some((v,i)=>i%2===0&&v==='id'&&node.attributes[i+1]===id))return node;for(const child of [...node.children??[],...node.shadowRoots??[],...(node.contentDocument?[node.contentDocument]:[])]){const found=find(child,id);if(found)return found;}return null;}
async function node(s,id){const tree=await call('DOM.getDocument',{depth:-1,pierce:true},s);return find(tree.root,id);}
async function nodeFocus(s,id){const n=await node(s,id);assert(n,`Missing ${id}`);const r=await call('DOM.resolveNode',{nodeId:n.nodeId},s);await call('Runtime.callFunctionOn',{objectId:r.object.objectId,functionDeclaration:'function(){this.focus();}',returnByValue:true},s);}
try{
 const address=await until(()=>stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1]);ws=new WebSocket(address);await new Promise(r=>ws.addEventListener('open',r,{once:true}));ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p?.reject(new Error(m.error.message)):p?.resolve(m.result);}});
 let worker,workerSession;
 await until(async()=>{for(const t of (await call('Target.getTargets')).targetInfos.filter(t=>t.type==='service_worker'&&t.url.startsWith('chrome-extension://'))){const candidate=await attach(t.targetId);if(await evaluate(candidate,"globalThis.chrome?.runtime?.getManifest()?.name")==='SyncWatch'){worker=t;workerSession=candidate;return true;}}return false;});
 const workerUrl=new URL(worker.url),origin=workerUrl.protocol+'//'+workerUrl.host;
 const defaults=await until(()=>evaluate(workerSession,"chrome.storage.local.get('settings').then(v=>v.settings)"));assert.equal(defaults.serverUrl,'wss://syncwatch-signal.strikec71.workers.dev');assert.equal(defaults.language,'en');assert.equal(await evaluate(workerSession,"chrome.runtime.getManifest().version"),'0.12.0');console.log('PASS Fresh install ships official relay and English in version 0.12.0');
 console.log('PASS Unmodified packaged extension is installed in temporary Chrome profile');
 const target=await call('Target.createTarget',{url:`http://127.0.0.1:${port}/watch`}),page=await attach(target.targetId);await call('Page.enable',{},page);
 await until(()=>evaluate(page,"!!document.getElementById('syncwatch-hud')"));assert.equal(await evaluate(page,"document.getElementById('syncwatch-hud').shadowRoot"),null);
 const tabId=await until(()=>evaluate(workerSession,`(async()=>{const tabs=await chrome.tabs.query({});return tabs.find(t=>t.url==='http://127.0.0.1:${port}/watch')?.id;})()`));
 const settingsTarget=await call('Target.createTarget',{url:`${origin}/settings.html#${new URLSearchParams({tab:String(tabId),relay:`ws://127.0.0.1:${port}`,room:'AUDIT'})}`}),settings=await attach(settingsTarget.targetId);
 await until(()=>evaluate(settings,"!!document.getElementById('save') && !!document.getElementById('relay').value"));await call('Page.bringToFront',{},settings);
 const locales=['en','ru','es','pt-BR','de','fr','ja','ko','tr','pl','uk','it','id','vi','th','hi','ar','zh-CN','zh-TW'];
 assert.equal(await evaluate(settings,"document.getElementById('language').options.length"),19);
 await evaluate(settings,"document.getElementById('language').size=19;document.getElementById('language').focus()");await key(settings,'Home');
 for(let i=1;i<locales.length;i++){
  await key(settings,'ArrowDown');
  await until(()=>evaluate(settings,`document.documentElement.lang===${JSON.stringify(locales[i])}`));
  await until(()=>evaluate(workerSession,`chrome.storage.local.get('settings').then(v=>v.settings.language===${JSON.stringify(locales[i])})`));
  assert.equal(await evaluate(settings,'document.documentElement.dir'),locales[i]==='ar'?'rtl':'ltr');
 }
 await key(settings,'Home');await until(()=>evaluate(settings,"document.documentElement.lang==='en'"));await until(()=>evaluate(workerSession,"chrome.storage.local.get('settings').then(v=>v.settings.language==='en')"));
 await evaluate(settings,"document.getElementById('language').size=1");
 console.log('PASS Native language selector switches and persists all 19 locales in the installed extension');
 await evaluate(settings,"document.getElementById('name').value='Audit viewer';document.getElementById('save').focus()");await key(settings,'Enter');
 await until(()=>evaluate(settings,"document.getElementById('result').textContent.includes('Saved')"));assert(socket);console.log('PASS Real extension settings approve loopback relay and connect selected tab');
 let chatSession;
 await until(async()=>{const targets=(await call('Target.getTargets')).targetInfos.filter(t=>t.type==='iframe'&&t.url===origin+'/chat.html');for(const t of targets){const s=await attach(t.targetId);if(await node(s,'chatinput')){chatSession=s;return true;}}return false;});
 await until(()=>evaluate(chatSession,"(async()=>{const s=await chrome.runtime.sendMessage({kind:'get-status'});return s.connected;})()"));console.log('PASS Extension-origin chat capability registration works through native runtime');
 await call('Page.bringToFront',{},page);await nodeFocus(chatSession,'chatinput');await key(page,'c','KeyC','c');await key(page,'m','KeyM','m');await key(page,'Enter');await until(()=>receivedChat==='cm');assert.equal(await evaluate(page,"pageKeys.includes('c')||pageKeys.includes('m')"),false);console.log('PASS Installed private composer sends chat without leaking keys to host page');
 await until(async()=>{const r=await call('DOM.getDocument',{depth:-1,pierce:true},chatSession);return JSON.stringify(r).includes('Private installed-extension reply');});
 const existingTargets=new Set((await call('Target.getTargets')).targetInfos.map(t=>t.targetId));
 // An attacker-created copy of the public resource has no private capability.
 await evaluate(page,`(()=>{const f=document.createElement('iframe');f.id='unauthorized-chat';f.src='${origin}/chat.html';document.body.append(f);})()`);
 let unauthorized;
 await until(async()=>{for(const t of (await call('Target.getTargets')).targetInfos.filter(t=>t.type==='iframe'&&t.url===origin+'/chat.html'&&!existingTargets.has(t.targetId))){const s=await attach(t.targetId);if(await node(s,'chatinput'))continue;const r=await evaluate(s,"chrome.runtime.sendMessage({kind:'get-chat-log'})");if(r?.error==='UNAUTHORIZED'){unauthorized=s;return true;}}return false;});
 assert(unauthorized);console.log('PASS Unregistered extension chat embed cannot read room history');
 if(process.env.HUD_SHOTS){await mkdir(process.env.HUD_SHOTS,{recursive:true});const shot=await call('Page.captureScreenshot',{format:'png'},page);await writeFile(join(process.env.HUD_SHOTS,'installed-private-chat.png'),Buffer.from(shot.data,'base64'));}
 console.log('Installed extension security smoke checks passed.');
}finally{ws?.close();chrome.kill('SIGTERM');for(const client of relay.clients)client.terminate();relay.close();http.close();await new Promise(r=>{if(chrome.exitCode!==null)return r();chrome.once('exit',r);setTimeout(r,2000);});await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
