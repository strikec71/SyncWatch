import browser from '../shared/browser';
import { isValidRoomCode } from '../shared/room-code';
import { normalizeNavigationUrl, normalizeRelayUrl } from '../shared/security';

const STORAGE_KEY = 'accepted-tab-sessions';
const MAX_SESSIONS = 32;

export interface AcceptedSession {
  tabId: number;
  relay: string;
  room: string;
  origin: string;
  token: string;
  lastActivityAt: number;
  detached: boolean;
}

export function viewingOrigin(url: unknown): string {
  const page = normalizeNavigationUrl(url);
  return page ? new URL(page).origin : '';
}

function isAcceptedSession(value: unknown): value is AcceptedSession {
  if (!value || typeof value !== 'object') return false;
  const entry = value as AcceptedSession;
  return Number.isSafeInteger(entry.tabId) && entry.tabId >= 0 &&
    typeof entry.relay === 'string' && normalizeRelayUrl(entry.relay) === entry.relay &&
    isValidRoomCode(entry.room) && !!entry.origin && viewingOrigin(entry.origin) === entry.origin &&
    typeof entry.token === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(entry.token) &&
    Number.isSafeInteger(entry.lastActivityAt) && entry.lastActivityAt > 0 &&
    typeof entry.detached === 'boolean';
}

let pendingWrite = Promise.resolve();

export async function loadAcceptedSessions(): Promise<AcceptedSession[]> {
  // Session storage is restricted to trusted extension contexts by default.
  const storage = browser.storage.session;
  if (!storage) return [];
  const stored: unknown = (await storage.get(STORAGE_KEY))[STORAGE_KEY];
  return Array.isArray(stored) ? stored.slice(-MAX_SESSIONS).filter(isAcceptedSession) : [];
}

export function updateAcceptedSession(tabId: number, entry?: AcceptedSession): Promise<void> {
  // Serialize read/modify/write across tabs, including a disconnect racing a checkpoint.
  pendingWrite = pendingWrite.then(async () => {
    const storage = browser.storage.session;
    if (!storage) return;
    const records = await loadAcceptedSessions();
    const previous = records.find(record => record.tabId === tabId);
    if (entry && previous && previous.relay === entry.relay && previous.room === entry.room &&
        previous.origin === entry.origin && previous.token === entry.token &&
        previous.lastActivityAt === entry.lastActivityAt && previous.detached === entry.detached) return;
    const next = records.filter(record => record.tabId !== tabId);
    if (entry && isAcceptedSession(entry)) next.push(entry);
    if (entry || next.length !== records.length) {
      await storage.set({ [STORAGE_KEY]: next.slice(-MAX_SESSIONS) });
    }
  }).catch(() => {});
  return pendingWrite;
}
