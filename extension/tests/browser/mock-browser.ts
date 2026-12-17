// Real DOM integration fixture. Only the WebExtension transport is mocked.
const messages = new Set<any>();
const storageListeners = new Set<any>();
const settings: any = { serverUrl:'',room:'',deviceName:'Alex',driftThreshold:2,autoConnect:true,overlayEnabled:true,language:'en',trustedRelayUrls:[] };
let status: any = {connected:false,connectionState:'disconnected',peerPresent:false,room:'',deviceName:'Alex',peerName:'',peers:[],amHost:false,amController:false,detached:false,self:-1};
const sent: any[] = [];
let log: any[] = [];
let nextChatSession = 0;
let detectedVideo = false;
let delayedSave: (()=>void)|null=null;
const children=new Set<Window>();
const privateTokens=new Map<string,'chat'|'captions'>();
const pushToChildren=(message:any)=>children.forEach(child=>child.postMessage(message,'*'));
const emit=(message:any)=>{ messages.forEach(listener=>listener(message,{},()=>{})); pushToChildren({channel:'syncwatch-test-push',message}); };
const selectChatSession = (room: string, serverUrl: string) => {
  if (!status.chatSessionId || status.room !== room || status.serverUrl !== serverUrl) {
    status.chatSessionId = `room-${++nextChatSession}`;
    log = [];
  }
};
const fixture={
  sent,settings,
  status:()=>structuredClone(status),
  push:(message:any)=>emit(message.kind==='chat'?{chatSessionId:status.chatSessionId,...message}:message),
  patchSettings:(patch:any)=>{Object.assign(settings,patch);storageListeners.forEach(listener=>listener({settings:{newValue:{...settings}}},'local'));pushToChildren({channel:'syncwatch-test-storage',settings:{...settings}});},
  delaySave:()=>{delayedSave=()=>{};},
  releaseSave:()=>{const release=delayedSave;delayedSave=null;release?.();},
  setStatus:(patch:any)=>{status={...status,...patch};emit({kind:'status',...status});},
  connect:()=>{
    selectChatSession(settings.room||'AB23C',settings.serverUrl||'wss://relay.example');
    status={...status,connected:true,connectionState:'connected',serverUrl:settings.serverUrl||'wss://relay.example',room:settings.room||'AB23C',peerPresent:true,self:1,amHost:true,amController:true,peers:[{id:1,name:'Alex',isHost:true,hasControl:true,detached:false},{id:2,name:'Mina',isHost:false,hasControl:false,detached:false},{id:3,name:'Chris',isHost:false,hasControl:false,detached:true}]};
    emit({kind:'status',...status});
  },
};
(window as any).hudFixture=fixture;
(window as any).hudErrors=[];
window.addEventListener('error',event=>(window as any).hudErrors.push(event.message));
window.addEventListener('unhandledrejection',event=>(window as any).hudErrors.push(String(event.reason)));
const api={
  storage:{local:{get:async()=>({settings:{...settings}}),set:async(value:any)=>{
    if(delayedSave) await new Promise<void>(resolve=>{delayedSave=resolve;});
    Object.assign(settings,value.settings);storageListeners.forEach(listener=>listener({settings:{newValue:{...settings}}},'local'));
    if(window===window.top)pushToChildren({channel:'syncwatch-test-storage',settings:{...settings}});
  },remove:async()=>{}},onChanged:{addListener:(f:any)=>storageListeners.add(f),removeListener:(f:any)=>storageListeners.delete(f)}},
  runtime:{id:'test-extension',getURL:(path:string)=>(window as any).__extensionOrigin+'/'+path,onMessage:{addListener:(f:any)=>messages.add(f),removeListener:(f:any)=>messages.delete(f)},sendMessage:async(message:any)=>{
    sent.push(structuredClone(message));
    switch(message.kind){
      case 'private-chat-token':{const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');privateTokens.set(token,message.role);return {token};}
      case 'private-chat-register':{const role=privateTokens.get(message.token);return {ok:!!role,role,status:structuredClone(status)};}
      case 'private-chat-release':privateTokens.delete(message.token);return {ok:true};
      case 'open-settings':return {ok:true};
      case 'get-status':return structuredClone(status);
      case 'get-chat-log':return {entries:structuredClone(log),chatSessionId:status.chatSessionId};
      case 'video-presence':if(new URL(location.href).searchParams.has('detector')){detectedVideo=message.present;emit({kind:'video-availability',available:detectedVideo});}return {ok:true};
      case 'query-video':return {available:new URL(location.href).searchParams.has('detector')?detectedVideo:!new URL(location.href).searchParams.has('no-video')};
      case 'query-chat-availability':return {enabled:false};
      case 'connect':
        selectChatSession(message.room,message.serverUrl);
        status={...status,connectionState:'connecting',room:message.room,serverUrl:message.serverUrl};emit({kind:'status',...status});
        setTimeout(()=>fixture.connect(),30);return {ok:true};
      case 'disconnect':status={...status,chatSessionId:'',connected:false,connectionState:'disconnected',peers:[],peerPresent:false};log=[];emit({kind:'status',...status});return {ok:true};
      case 'set-mode':status.detached=message.detached;status.peers[0].detached=message.detached;emit({kind:'status',...status});return {ok:true};
      case 'hud-fullscreen':emit(message);return {ok:true};
      case 'hud-presenter':emit(message);return {ok:true,pageUrl:location.href};
      case 'send-chat-message':{
        if (!status.connected || message.chatSessionId !== status.chatSessionId) return {ok:false,error:'chat-disconnected'};
        const entry={text:message.text,name:'Alex',self:true,ts:Date.now()};log.push(entry);emit({kind:'chat',entry,chatSessionId:status.chatSessionId});return {ok:true};
      }
      default:return {ok:true};
    }
  }},
};
window.addEventListener('message',async event=>{
  if(event.data?.channel!=='syncwatch-test-rpc'||!event.source)return;
  children.add(event.source as Window);
  const {id,method,arg}=event.data;
  const value=method==='runtime'?await api.runtime.sendMessage(arg):method==='get'?await api.storage.local.get():await api.storage.local.set(arg);
  (event.source as Window).postMessage({channel:'syncwatch-test-result',id,value},'*');
});
if(window!==window.top){
  let next=0;const pending=new Map<number,(value:any)=>void>();
  const rpc=(method:string,arg?:any)=>new Promise<any>(resolve=>{const id=++next;pending.set(id,resolve);window.parent.postMessage({channel:'syncwatch-test-rpc',id,method,arg},'*');});
  window.addEventListener('message',event=>{
    if(event.source!==window.parent)return;
    if(event.data?.channel==='syncwatch-test-result'){pending.get(event.data.id)?.(event.data.value);pending.delete(event.data.id);}
    if(event.data?.channel==='syncwatch-test-push')emit(event.data.message);
    if(event.data?.channel==='syncwatch-test-storage'){storageListeners.forEach(listener=>listener({settings:{newValue:event.data.settings}},'local'));pushToChildren(event.data);}
  });
  api.runtime.sendMessage=(message:any)=>rpc('runtime',message);
  api.storage.local.get=()=>rpc('get');api.storage.local.set=(value:any)=>rpc('set',value);
}
export default api;
