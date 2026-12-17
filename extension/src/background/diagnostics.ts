import browser from '../shared/browser';
import { parseHealth, type PlayerHealth } from '../shared/playback-health';
import { type Session, sendReady, recordDiagnostic } from './state';
import { notifyPopup } from './roster';
import { activePlayerFrame, framesWithVideo } from './presence';

declare const __SYNCWATCH_VERSION_LABEL__: string;

export function updatePlayerHealth(s:Session,health:PlayerHealth,frameId:number):void {
  const clean=parseHealth(health);if(!clean)return;
  if(frameId!==activePlayerFrame(s))return;
  const changed=s.health.state!==clean.state||s.health.ready!==clean.ready;
  s.health=clean;
  if(changed){recordDiagnostic(s,'PLAYER',clean.state);notifyPopup(s);}
  if (!s.navTransition) sendReady(s, clean.ready);
}
export function diagnosticReport(s:Session|undefined):object {
  // Constructed afresh: never serialize a session or arbitrary runtime payload.
  return {schema:1,version:browser.runtime.getManifest().version,
    versionLabel:__SYNCWATCH_VERSION_LABEL__,generatedAt:new Date().toISOString(),
    connection:s?.connectionState??'disconnected',protocol:s?.protocolVersion??1,
    sequence:s?.lastSequence??0,generation:s?.generation??0,
    participants:s?.roster.size??0,videoFrames:s?framesWithVideo(s.tabId).length:0,
    player:s?parseHealth(s.health):null,pendingCommands:s?.pendingCommands.size??0,
    events:s?.diagnostics.map(e=>({at:e.at,type:e.type,result:e.result}))??[]};
}
