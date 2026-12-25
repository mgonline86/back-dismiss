import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BackDismiss } from '../src/core/manager';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Mobile/15E148 Safari/604.1';
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Safari/605.1.15';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';

class FakeCloseWatcher extends EventTarget {
  static created = 0;
  constructor() {
    super();
    FakeCloseWatcher.created++;
  }
  destroy() {}
}

describe("adapter: 'auto' when CloseWatcher is available", () => {
  beforeEach(() => {
    FakeCloseWatcher.created = 0;
    vi.stubGlobal('CloseWatcher', FakeCloseWatcher);
    BackDismiss.configure({ adapter: 'auto' });
  });

  afterEach(async () => {
    BackDismiss.clear();
    await new Promise((resolve) => setTimeout(resolve, 100));
    vi.unstubAllGlobals();
  });

  it.each([
    ['iPhone', IPHONE, 'iPhone', 5, 'history'],
    ['iPad with a desktop user agent', MAC, 'MacIntel', 5, 'history'],
    ['Mac', MAC, 'MacIntel', 0, 'close-watcher'],
    ['Android', ANDROID, 'Linux armv81', 5, 'close-watcher'],
  ])('%s', (_name, userAgent, platform, maxTouchPoints, expected) => {
    vi.stubGlobal('navigator', { userAgent, platform, maxTouchPoints });
    const pushState = vi.spyOn(window.history, 'pushState');

    BackDismiss.push(vi.fn());

    const usesHistory = expected === 'history';
    expect(pushState).toHaveBeenCalledTimes(usesHistory ? 1 : 0);
    expect(FakeCloseWatcher.created).toBe(usesHistory ? 0 : 1);
    pushState.mockRestore();
  });
});
