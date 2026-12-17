const enterControl = [
  'input', 'textarea', 'select', 'button', 'a', 'summary',
  '[role~="button"]', '[role~="checkbox"]', '[role~="combobox"]',
  '[role~="link"]', '[role~="listbox"]', '[role~="menuitem"]',
  '[role~="menuitemcheckbox"]', '[role~="menuitemradio"]', '[role~="option"]',
  '[role~="radio"]', '[role~="searchbox"]', '[role~="slider"]',
  '[role~="spinbutton"]', '[role~="switch"]', '[role~="tab"]',
  '[role~="textbox"]', '[role~="treeitem"]',
].join(',');

export function isChatShortcut(event: KeyboardEvent, shadow?: ShadowRoot): boolean {
  if (!event.isTrusted || event.defaultPrevented || event.key !== 'Enter' ||
      event.repeat || event.isComposing || event.ctrlKey || event.altKey ||
      event.metaKey || event.shiftKey) return false;

  const path = event.composedPath();
  if (path.some(target =>
    target instanceof Element && (target.matches(enterControl) ||
      (target instanceof HTMLElement && target.isContentEditable)),
  )) return false;

  // Window listeners outside the closed HUD root only see its host.
  const active = shadow && path.includes(shadow.host) ? shadow.activeElement : null;
  return !(active?.closest(enterControl) || (active instanceof HTMLElement && active.isContentEditable));
}
