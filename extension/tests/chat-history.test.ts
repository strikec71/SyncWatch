import { describe, it, expect } from 'vitest';
import { chatEntryKey, mergeChatEntries } from '../src/content/overlay-chat';
import type { ChatEntry } from '../src/shared/messages';
import { CHAT_LOG_MAX } from '../src/shared/chat';

const entry = (ts: number, text = String(ts)): ChatEntry => ({ ts, text, name: 'Alex', self: false });

describe('chat history and live-message merge', () => {
  it('places a delayed history snapshot before messages already received live', () => {
    const live = entry(300);
    const result = mergeChatEntries([live], [entry(100), entry(200), live]);
    expect(result.map(item => item.ts)).toEqual([100, 200, 300]);
    expect(result[2]).toBe(live);
  });
  it('keeps polling idempotent and retains newer live messages', () => {
    const history = [entry(100), entry(200)];
    const initial = mergeChatEntries([entry(300)], history);
    expect(mergeChatEntries(initial, history)).toEqual(initial);
  });
  it('keeps equal-time distinct messages with deterministic order', () => {
    const a = entry(100, 'a');
    const b = entry(100, 'b');
    expect(chatEntryKey(a)).not.toBe(chatEntryKey(b));
    expect(mergeChatEntries([a], [b])).toEqual(mergeChatEntries([b], [a]));
  });
  it('caps the oldest rows after combining both sources', () => {
    const history = Array.from({ length: CHAT_LOG_MAX }, (_, i) => entry(i));
    const merged = mergeChatEntries([entry(CHAT_LOG_MAX)], history);
    expect(merged).toHaveLength(CHAT_LOG_MAX);
    expect(merged[0].ts).toBe(1);
    expect(merged.at(-1)?.ts).toBe(CHAT_LOG_MAX);
  });
});
