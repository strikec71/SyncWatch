import browser from '../shared/browser';
import type { RuntimeMessage } from '../shared/messages';

type Role = 'chat' | 'captions';
type Grant = {tabId:number;parentFrameId:number;role:Role;expires:number;frameId?:number};
const grants = new Map<string,Grant>();
const MAX_GRANTS = 256;
export function isPrivateChatPage(raw: string | undefined): boolean {
  if (!raw) return false;
  try { const url=new URL(raw), own=new URL(browser.runtime.getURL('chat.html')); return url.protocol===own.protocol && url.host===own.host && url.pathname===own.pathname && !url.hash; } catch { return false; }
}
export function issuePrivateChatToken(tabId:number,parentFrameId:number,role:Role):string {
  for(const [token,g] of grants) if((g.frameId===undefined && g.expires<Date.now()) || (g.tabId===tabId && g.parentFrameId===parentFrameId && g.role===role)) grants.delete(token);
  if(grants.size>=MAX_GRANTS) throw new Error('Private HUD capacity');
  const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');
  grants.set(token,{tabId,parentFrameId,role,expires:Date.now()+30000});
  return token;
}
export function registerPrivateChat(tabId:number,frameId:number,url:string|undefined,token:string):Role|null {
  const g=grants.get(token);
  if(!g || g.tabId!==tabId || url!==browser.runtime.getURL('chat.html') || frameId===g.parentFrameId || (g.frameId!==undefined && g.frameId!==frameId) || (g.frameId===undefined && g.expires<Date.now()))return null;
  g.frameId=frameId;return g.role;
}
export function releasePrivateChat(tabId:number,parentFrameId:number,token:string):void {
  const g=grants.get(token);if(g?.tabId===tabId&&g.parentFrameId===parentFrameId)grants.delete(token);
}
export function privateChatAuthorized(tabId:number,frameId:number,kind:string):boolean {
  return [...grants.values()].some(g=>g.tabId===tabId && g.frameId===frameId && g.role==='chat' && ['get-status','get-chat-log','send-chat-message'].includes(kind));
}
export function sendPrivateChatMessage(tabId:number,msg:RuntimeMessage):void {
  if(!['status','chat'].includes(msg.kind))return;
  for(const [token,g] of grants){
    if(g.tabId!==tabId||g.frameId===undefined)continue;
    void browser.tabs.sendMessage(tabId,msg,{frameId:g.frameId}).catch(()=>{if(grants.get(token)===g)grants.delete(token);});
  }
}
export function forgetPrivateChatTab(tabId:number):void { for(const [token,g] of grants)if(g.tabId===tabId)grants.delete(token); }
