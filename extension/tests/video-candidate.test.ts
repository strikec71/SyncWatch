import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isVideoCandidate } from '../src/content/video-candidate';

function video(options: {width?:number;height?:number;preview?:boolean;parent?:object;connected?:boolean} = {}) {
  return {
    isConnected: options.connected ?? true,
    closest: () => options.preview ? {} : null,
    getBoundingClientRect: () => ({width:options.width ?? 640,height:options.height ?? 360}),
    getRootNode: () => ({}), parentElement:options.parent ?? null,
  } as unknown as HTMLVideoElement;
}
beforeEach(() => {
  vi.stubGlobal('ShadowRoot', class {});
  vi.stubGlobal('getComputedStyle', (element: {style?:object}) => ({display:'block',visibility:'visible',opacity:'1',...element.style}));
});
afterEach(() => vi.unstubAllGlobals());
describe('actual player candidates', () => {
  it('allows a visible paused player before metadata or playback', () => {
    expect(isVideoCandidate(video(),'https://video.example/watch')).toBe(true);
  });
  it('rejects a hidden ancestor even when the video has a large layout box', () => {
    expect(isVideoCandidate(video({parent:{style:{opacity:'0'},parentElement:null}}),'https://video.example/watch')).toBe(false);
  });
  it.each([{width:0},{height:0},{width:1,height:1},{preview:true},{connected:false}])('rejects hidden/preload/preview media: %j', options => {
    expect(isVideoCandidate(video(options),'https://video.example/watch')).toBe(false);
  });
  it('does not mistake a retained YouTube player for a homepage watch session', () => {
    const retained=video();
    expect(isVideoCandidate(retained,'https://www.youtube.com/watch?v=abc')).toBe(true);
    expect(isVideoCandidate(retained,'https://www.youtube.com/')).toBe(false);
    expect(isVideoCandidate(retained,'https://www.youtube.com/watch?v=def')).toBe(true);
  });
  it('rejects even a playing preview in Google search', () => {
    expect(isVideoCandidate(video(),'https://www.google.com/search?q=video')).toBe(false);
  });
});
