import { parseHealth } from './playback-health';
import type { RuntimeMessage } from './messages';
import { isValidRoomCode, normalizeRoomCode } from './room-code';
import { CHAT_TEXT_MAX } from './chat';

function obj(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function text(value: unknown, max: number): value is string { return typeof value === 'string' && value.length <= max; }
function bool(value: unknown): value is boolean { return typeof value === 'boolean'; }
function time(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e9; }
function id(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0; }
function rate(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) && value >= 0.0625 && value <= 16; }

/** Validate content -> background requests and construct a fresh allowlisted shape. */
function parseRuntimeBody(raw: unknown): RuntimeMessage | null {
  if (!obj(raw) || typeof raw.kind !== 'string') return null;
  const kind = raw.kind;
  switch (kind) {
    case 'disconnect': case 'get-status': case 'request-control':
    case 'get-diagnostics': case 'undo-seek': case 'query-video': case 'get-chat-log': case 'chat-input-request': case 'query-chat-availability':
      return { kind };
    case 'connect': {
      if (!text(raw.room, 24) || !isValidRoomCode(normalizeRoomCode(raw.room)) || (raw.serverUrl !== undefined && !text(raw.serverUrl, 2048))) return null;
      return { kind, room: normalizeRoomCode(raw.room), ...(raw.serverUrl !== undefined ? { serverUrl: raw.serverUrl as string } : {}) };
    }
    case 'open-settings':
      if ((raw.room !== undefined && (!text(raw.room, 24) || !isValidRoomCode(normalizeRoomCode(raw.room)))) || (raw.serverUrl !== undefined && !text(raw.serverUrl, 2048))) return null;
      return { kind, ...(raw.room !== undefined ? { room: normalizeRoomCode(raw.room as string) } : {}), ...(raw.serverUrl !== undefined ? { serverUrl: raw.serverUrl as string } : {}) };
    case 'approve-connection':
      if (!id(raw.tabId) || !text(raw.room, 24) || !isValidRoomCode(normalizeRoomCode(raw.room)) || !text(raw.serverUrl, 2048)) return null;
      return { kind, tabId: raw.tabId, room: normalizeRoomCode(raw.room), serverUrl: raw.serverUrl };
    case 'private-chat-token': return raw.role === 'chat' || raw.role === 'captions' ? { kind, role: raw.role } : null;
    case 'private-chat-register': case 'private-chat-release':
      return text(raw.token, 128) && /^[A-Za-z0-9_-]{32,128}$/.test(raw.token) ? { kind, token: raw.token } : null;
    case 'hud-presenter': return bool(raw.active) ? { kind, active: raw.active } : null;
    case 'hud-fullscreen': return bool(raw.fullscreen) ? { kind, fullscreen: raw.fullscreen } : null;
    case 'video-presence': return bool(raw.present) ? { kind, present: raw.present } : null;
    case 'set-mode': return bool(raw.detached) ? { kind, detached: raw.detached } : null;
    case 'kick-peer': return id(raw.target)&&raw.target>0 ? {kind,target:raw.target}:null;
    case 'player-health': {const health=parseHealth(raw.health);return health?{kind,health}:null;}
    case 'set-control':
      return (raw.action === 'grant' || raw.action === 'revoke') && id(raw.target) && raw.target > 0 ? { kind, action: raw.action, target: raw.target } : null;
    case 'player-event':
      if (!['play', 'pause', 'seek', 'rate'].includes(raw.action as string) || !time(raw.currentTime) || !bool(raw.paused) || (raw.rate !== undefined && !rate(raw.rate))) return null;
      return { kind, action: raw.action as 'play' | 'pause' | 'seek' | 'rate', currentTime: raw.currentTime, paused: raw.paused, ...(raw.rate !== undefined ? { rate: raw.rate as number } : {}) };
    case 'buffering': return bool(raw.buffering) && time(raw.currentTime) ? { kind, buffering: raw.buffering, currentTime: raw.currentTime } : null;
    case 'beat': return bool(raw.playing) && time(raw.currentTime) ? { kind, playing: raw.playing, currentTime: raw.currentTime } : null;
    case 'ad': return bool(raw.ad) ? { kind, ad: raw.ad } : null;
    case 'notice': return text(raw.text, 512) ? { kind, text: raw.text } : null;
    case 'send-chat-message':
      return text(raw.text, CHAT_TEXT_MAX) && text(raw.chatSessionId, 36) && raw.chatSessionId.length > 0
        ? { kind, text: raw.text, chatSessionId: raw.chatSessionId }
        : null;
    case 'nav-report':
      if (!text(raw.url, 2048) || (raw.documentToken !== undefined && !text(raw.documentToken, 64))) return null;
      return { kind, url: raw.url, documentToken: raw.documentToken as string | undefined };
    case 'media-sig': return text(raw.sig, 512) && text(raw.human, 160) ? { kind, sig: raw.sig, human: raw.human } : null;
    case 'video-ready':
      if ((raw.sourceToken !== undefined && !text(raw.sourceToken, 64)) ||
          (raw.documentToken !== undefined && !text(raw.documentToken, 64)) ||
          (raw.navigationId !== undefined && !text(raw.navigationId, 64))) return null;
      return {
        kind,
        sourceToken: raw.sourceToken as string | undefined,
        documentToken: raw.documentToken as string | undefined,
        navigationId: raw.navigationId as string | undefined,
      };
    case 'media-apply-failed':
      if ((raw.actualSig !== null && !text(raw.actualSig, 512)) ||
          (raw.navigationId !== undefined && !text(raw.navigationId, 64))) return null;
      return { kind, actualSig: raw.actualSig, navigationId: raw.navigationId as string | undefined };
    default: return null;
  }
}

export function parseRuntimeInput(raw:unknown):RuntimeMessage|null {
  const msg=parseRuntimeBody(raw);if(!msg||!obj(raw))return null;
  if(['player-event','buffering','beat','ad','player-health','video-ready'].includes(msg.kind)){
    if(raw.mediaEpoch!==undefined&&(typeof raw.mediaEpoch!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(raw.mediaEpoch)))return null;
    if(raw.mediaGeneration!==undefined&&(!id(raw.mediaGeneration)))return null;
    return {...msg,...(raw.mediaEpoch!==undefined?{mediaEpoch:raw.mediaEpoch as string}:{}),...(raw.mediaGeneration!==undefined?{mediaGeneration:raw.mediaGeneration as number}:{})};
  }
  return msg;
}
