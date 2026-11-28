import { isPlayerPage } from '../shared/player-page';

/** Ignore hidden/preloaded media and catalog hover previews, while allowing paused players. */
export function isVideoCandidate(video: HTMLVideoElement, pageUrl = location.href): boolean {
  if (!isPlayerPage(pageUrl) || !video.isConnected) return false;
  if (video.closest('ytd-video-preview,ytd-rich-item-renderer,ytd-video-renderer,ytd-grid-video-renderer,ytd-reel-item-renderer,ytd-miniplayer,[data-video-preview],[data-preview-video]')) return false;
  const rect = video.getBoundingClientRect();
  if (rect.width < 160 || rect.height < 90) return false;
  // A real player may be below the fold. Require layout visibility, not viewport intersection.
  let element: Element | null = video;
  while (element) {
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
    const root: Node = element.getRootNode();
    element = element.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  }
  return true;
}
