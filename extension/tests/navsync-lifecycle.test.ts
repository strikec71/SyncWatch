import { afterEach, expect, it, vi } from 'vitest';
import browser from '../src/shared/browser';
import { startNavSync } from '../src/content/navsync';

afterEach(() => { vi.clearAllTimers();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals(); });
it('reconciles the UI when a SPA changes from a watch page to a catalog and back', () => {
  vi.useFakeTimers();
  const frame: {top?:unknown;setInterval:typeof setInterval}={setInterval};frame.top=frame;
  vi.stubGlobal('window',frame);
  const page={href:'https://www.youtube.com/watch?v=abc'};vi.stubGlobal('location',page);
  vi.spyOn(browser.runtime,'sendMessage').mockResolvedValue(undefined);
  const changed=vi.fn();startNavSync(changed);
  expect(changed).not.toHaveBeenCalled();
  page.href='https://www.youtube.com/';vi.advanceTimersByTime(1000);
  expect(changed).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1000);expect(changed).toHaveBeenCalledTimes(1);
  page.href='https://www.youtube.com/watch?v=def';vi.advanceTimersByTime(1000);
  expect(changed).toHaveBeenCalledTimes(2);
});
