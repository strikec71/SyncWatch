import { replayNativeHudClick } from './trusted-events';
import { wakeSurface } from './hud-layer';

type Restack = () => void;

interface FittedMedia {
  media: HTMLElement;
  parent: HTMLElement;
  styles: Array<{ property: string; value: string; priority: string }>;
  restore: () => void;
}

let fitted: FittedMedia | null = null;
let promoting: Promise<boolean> | null = null;

/** Keep the current frame presenter alive across the transient fullscreen exit. */
export function isNativeFullscreenPromotion(): boolean { return promoting !== null; }

/** A native media fullscreen box cannot lay out the HUD as a child. Promote its
 * existing parent during a genuine gesture, then let HudLayer join that subtree. */
export function promoteNativeFullscreen(restack: Restack = () => {}): Promise<boolean> {
  if (promoting) return promoting;
  const media = document.fullscreenElement;
  if (!(media instanceof HTMLElement) || !/^(VIDEO|AUDIO)$/.test(media.tagName)) return Promise.resolve(false);
  // A routed/programmatic chat request may arrive without a live gesture. Do
  // not leave native fullscreen if requesting the replacement would be denied.
  if (navigator.userActivation && !navigator.userActivation.isActive) return Promise.resolve(false);
  const parent = media.parentElement;
  if (!parent?.requestFullscreen) return Promise.resolve(false);

  // Start during the gesture. Exiting does not consume its transient activation;
  // clear the media's fullscreen flag before requesting its parent so a later
  // single exit leaves fullscreen, and the video remains hit-testable underneath.
  let request: Promise<void>;
  try { request = document.exitFullscreen().then(() => parent.requestFullscreen()); }
  catch { return Promise.resolve(false); }
  const pending = request.then(async () => {
    if (document.fullscreenElement !== parent || !media.isConnected) return false;
    fitMedia(media, parent);
    // Fullscreen promises settle before the browser finishes its focus changes.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    restack();
    return true;
  }, () => false).finally(() => {
    if (promoting === pending) promoting = null;
  });
  promoting = pending;
  return pending;
}

function fitMedia(media: HTMLElement, parent: HTMLElement): void {
  fitted?.restore();
  const values: Record<string, string> = {
    position: 'absolute', top: '0', right: '0', bottom: '0', left: '0', width: '100%', height: '100%',
    'max-width': 'none', 'max-height': 'none', 'margin-top': '0', 'margin-right': '0',
    'margin-bottom': '0', 'margin-left': '0', 'object-fit': 'contain',
  };
  const styles = Object.keys(values).map(property => ({
    property, value: media.style.getPropertyValue(property), priority: media.style.getPropertyPriority(property),
  }));
  const restore = () => {
    document.removeEventListener('fullscreenchange', onFullscreen);
    for (const { property, value, priority } of styles) {
      if (value) media.style.setProperty(property, value, priority);
      else media.style.removeProperty(property);
    }
    if (fitted?.media === media) fitted = null;
  };
  const onFullscreen = () => { if (document.fullscreenElement !== parent) restore(); };
  fitted = { media, parent, styles, restore };
  for (const [property, value] of Object.entries(values)) media.style.setProperty(property, value, 'important');
  document.addEventListener('fullscreenchange', onFullscreen);
}

interface Hit {
  surface: HTMLElement;
  target: HTMLElement | null;
}

function containsPoint(element: HTMLElement, x: number, y: number): boolean {
  const rect = element.getBoundingClientRect();
  if (!rect.width || !rect.height || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return false;
  const style = getComputedStyle(element);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function hitControl(shadow: ShadowRoot, x: number, y: number): Hit | null {
  // Later surfaces paint above earlier ones; toasts are last in the shared HUD.
  const surfaces = [...shadow.querySelectorAll<HTMLElement>('.hud-surface, .toast')].reverse();
  for (const surface of surfaces) {
    if (!containsPoint(surface, x, y)) continue;
    if (surface.dataset.sleeping === 'true') return { surface, target: null };
    const controls = [...surface.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],label,[role="button"],[tabindex]')].reverse();
    const target = controls.find(control => !control.matches(':disabled') && containsPoint(control, x, y)) ?? null;
    return { surface, target };
  }
  return null;
}

function activate(target: HTMLElement | null): void {
  if (!target?.isConnected || target.matches(':disabled')) return;
  if (target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLInputElement && !/^(button|submit|reset|checkbox|radio)$/.test(target.type))) {
    target.focus({ preventScroll: true });
  } else replayNativeHudClick(target);
}

/** Native video intercepts hit testing even when sibling popovers paint above it.
 * Capture only gestures inside HUD regions; ordinary player gestures pass through. */
export function installNativeFullscreenInteraction(shadow: ShadowRoot, restack: Restack, focusChat?:()=>void): () => void {
  const controller = new AbortController();
  let alive = true;
  let swallowingClick = false;
  const signal = controller.signal;
  window.addEventListener('pointerdown', event => {
    if (event.isTrusted) swallowingClick = false;
    const fullscreen = document.fullscreenElement;
    if (!event.isTrusted || event.button !== 0 || !event.isPrimary || !fullscreen ||
        !/^(VIDEO|AUDIO)$/.test(fullscreen.tagName)) return;
    // A directly targeted HUD already works and must follow its normal listeners.
    if (event.composedPath().includes(shadow.host)) return;
    const hit = hitControl(shadow, event.clientX, event.clientY);
    if (!hit) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    swallowingClick = true;
    wakeSurface(hit.surface);
    // Native select pickers also need this gesture. Open before fullscreen
    // consumes its activation; other interactions promote the containing box.
    if (hit.target instanceof HTMLSelectElement && typeof hit.target.showPicker === 'function') {
      hit.target.focus({ preventScroll: true });
      try { hit.target.showPicker(); return; } catch { /* Focus remains usable after promotion. */ }
    }
    void promoteNativeFullscreen(() => { if (alive) restack(); }).then(() => {
      if (alive) { if(hit.surface.id==='chat-window'&&!hit.target)focusChat?.();else activate(hit.target); }
    });
  }, { capture: true, signal });
  // Cancel the compatibility click belonging to our intercepted pointer press.
  // The intended control is invoked once after promotion; it must not fire twice.
  window.addEventListener('click', event => {
    if (!event.isTrusted || !swallowingClick) return;
    swallowingClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  window.addEventListener('pointercancel', () => { swallowingClick = false; }, { capture: true, signal });
  return () => { alive = false; controller.abort(); };
}
