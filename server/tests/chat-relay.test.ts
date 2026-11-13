import { afterEach, describe, expect, it, vi } from 'vitest';
import { Room } from '../src/room';

class Socket {
  sent: Array<Record<string, unknown>> = [];
  closed: number[] = [];
  private listeners = new Map<string, Array<(event: { data: string }) => void>>();
  accept() {}
  close(code: number) { this.closed.push(code); }
  send(raw: string) { this.sent.push(JSON.parse(raw)); }
  addEventListener(type: string, listener: (event: { data: string }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  receive(message: unknown) {
    for (const listener of this.listeners.get('message') ?? []) listener({ data: JSON.stringify(message) });
  }
}
function pair() {
  const room = new Room({} as DurableObjectState, {});
  const accept = room as unknown as { accept(socket: Socket): void };
  const sender = new Socket();
  const receiver = new Socket();
  accept.accept(sender);
  accept.accept(receiver);
  sender.receive({ type: 'JOIN', room: 'ABCDE', name: 'Sender' });
  receiver.receive({ type: 'JOIN', room: 'ABCDE', name: 'Receiver' });
  sender.sent = [];
  receiver.sent = [];
  return { sender, receiver };
}
afterEach(() => vi.useRealTimers());

describe('chat relay transport', () => {
  it('limits each socket independently and overwrites forged sender identity', () => {
    vi.useFakeTimers({ now: 10000 });
    const { sender, receiver } = pair();
    sender.receive({ type: 'CHAT', text: 'hello', ts: 1, from: 999 });
    sender.receive({ type: 'CHAT', text: 'spam', ts: 2 });
    expect(receiver.sent).toEqual([{ type: 'CHAT', text: 'hello', ts: 1, from: 1 }]);
    receiver.receive({ type: 'CHAT', text: 'reply', ts: 3 });
    expect(sender.sent).toEqual([{ type: 'CHAT', text: 'reply', ts: 3, from: 2 }]);
    vi.advanceTimersByTime(800);
    sender.receive({ type: 'CHAT', text: 'next', ts: 4 });
    expect(receiver.sent.at(-1)).toMatchObject({ type: 'CHAT', text: 'next' });
  });
  it.each([
    { type: 'CHAT', code: 'brb-sec', ts: 1 },
    { type: 'CHAT', text: ' ', ts: 1 },
    { type: 'CHAT', text: 'x'.repeat(201), ts: 1 },
  ])('closes malformed chat without relaying it: %j', (message) => {
    const { sender, receiver } = pair();
    sender.receive(message);
    expect(sender.closed).toEqual([1008]);
    expect(receiver.sent.some(message => message.type === 'CHAT')).toBe(false);
    expect(receiver.sent.at(-1)).toMatchObject({ type: 'ROSTER', peers: [{ id: 2, name: 'Receiver', isHost: true }] });
  });
});
