import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BackDismiss } from '../src/core/manager';
import { backDismiss } from '../src/svelte/back-dismiss-action';

// These tests use the real (jsdom) session history instead of mocks.

const DEPTH_KEY = '__back_dismiss_depth';

// Many short waits instead of one long one: on a busy machine, a single timer
// can fire before the history events that were queued ahead of it.
async function settle() {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function pressBack() {
  const popped = new Promise((resolve) =>
    window.addEventListener('popstate', resolve, { once: true }),
  );
  window.history.back();
  await popped;
  await settle();
}

// Cleanup is deferred only in browsers with the Navigation API (jsdom has none)
describe.each([
  ['without the Navigation API', false],
  ['with the Navigation API', true],
])('history regressions %s', (_name, hasNavigationApi) => {
  beforeEach(() => {
    if (hasNavigationApi) vi.stubGlobal('navigation', new EventTarget());
    BackDismiss.configure({ adapter: 'history' });
    window.history.pushState({ page: 'start' }, '');
  });

  afterEach(async () => {
    BackDismiss.clear();
    await settle();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('closes an overlay when the page was reloaded on an old entry', async () => {
    window.history.replaceState({ [DEPTH_KEY]: 1 }, '');
    const onClose = vi.fn();
    BackDismiss.push(onClose);

    await pressBack();

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes an overlay opened after going back and forward', async () => {
    BackDismiss.push(vi.fn());
    await pressBack();
    window.history.forward();
    await settle();

    const onClose = vi.fn();
    BackDismiss.push(onClose);
    await pressBack();

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('clear() removes the history entries of all nested overlays', async () => {
    BackDismiss.push(vi.fn());
    BackDismiss.push(vi.fn());
    BackDismiss.push(vi.fn());

    BackDismiss.clear();
    await settle();

    expect(window.history.state).toEqual({ page: 'start' });
  });

  it('removes the entry of an outer overlay that closed first', async () => {
    const outer = BackDismiss.push(vi.fn());
    const onCloseInner = vi.fn();
    BackDismiss.push(onCloseInner);

    outer.dismiss();
    await settle();
    expect(onCloseInner).not.toHaveBeenCalled();

    await pressBack();
    expect(onCloseInner).toHaveBeenCalledOnce();
    expect(window.history.state).toEqual({ page: 'start' });
  });

  it('keeps a new overlay open when another closes in the same tick', async () => {
    const first = BackDismiss.push(vi.fn());
    const onClose = vi.fn();
    first.dismiss();
    BackDismiss.push(onClose);
    await settle();
    expect(onClose).not.toHaveBeenCalled();

    await pressBack();
    expect(onClose).toHaveBeenCalledOnce();
    expect(window.history.state).toEqual({ page: 'start' });
  });

  it('keeps overlays open when opened during the cleanup traversal', async () => {
    const onOuter = vi.fn();
    const onInner = vi.fn();
    BackDismiss.push(vi.fn()).dismiss();
    await Promise.resolve(); // the traversal has started but not finished
    BackDismiss.push(onOuter);
    BackDismiss.push(onInner);
    await settle();
    expect(onOuter).not.toHaveBeenCalled();
    expect(onInner).not.toHaveBeenCalled();

    await pressBack();
    expect(onInner).toHaveBeenCalledOnce();
    expect(onOuter).not.toHaveBeenCalled();

    await pressBack();
    expect(onOuter).toHaveBeenCalledOnce();
  });

  it('does not undo a navigation made right after closing', async () => {
    BackDismiss.push(vi.fn()).dismiss();
    window.history.pushState({ page: 'next' }, '');
    await settle();

    expect(window.history.state).toEqual({ page: 'next' });
  });

  it.runIf(hasNavigationApi)(
    'does not cancel a navigation to another page made right after closing',
    async () => {
      const back = vi.spyOn(window.history, 'back');
      const { navigation } = window as unknown as { navigation: EventTarget };
      BackDismiss.push(vi.fn()).dismiss();
      navigation.dispatchEvent(
        Object.assign(new Event('navigate'), {
          destination: { sameDocument: false },
          downloadRequest: null,
        }),
      );
      await settle();
      expect(back).not.toHaveBeenCalled();

      // The navigation failed, so the entry has to be removed after all
      navigation.dispatchEvent(new Event('navigateerror'));
      await settle();
      expect(back).toHaveBeenCalledOnce();
      expect(window.history.state).toEqual({ page: 'start' });
    },
  );

  it('does not leak popstate listeners', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    for (let i = 0; i < 3; i++) {
      BackDismiss.push(vi.fn());
      await pressBack();
    }

    // pressBack() adds listeners of its own, all with `once`
    const count = (spy: { mock: { calls: unknown[][] } }) =>
      spy.mock.calls.filter(
        ([type, , options]) =>
          type === 'popstate' && !(options as { once?: boolean })?.once,
      ).length;
    expect(count(add)).toBe(3);
    expect(count(remove)).toBe(3);
  });

  it('ignores an async onCancel that resolves after the overlay closed', async () => {
    let resolveCancel!: (allowed: boolean) => void;
    const onClose = vi.fn();
    const entry = BackDismiss.push({
      onClose,
      onCancel: () => new Promise((resolve) => (resolveCancel = resolve)),
    });
    await pressBack();

    entry.dismiss();
    resolveCancel(true);
    await settle();

    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps working after onClose throws', () => {
    // Drive popstate directly so the error can be observed
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      event.preventDefault();
      errors.push(event.error);
    };
    window.addEventListener('error', onError);
    BackDismiss.push(() => {
      throw new Error('boom');
    });
    window.history.replaceState({}, '');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.removeEventListener('error', onError);
    expect(errors).toHaveLength(1);

    BackDismiss.push(vi.fn()).dismiss();
    expect(BackDismiss.depth()).toBe(0);
  });

  it('closes nested overlays registered through different APIs in order', async () => {
    const onOuter = vi.fn();
    const onInner = vi.fn();
    BackDismiss.push(onOuter);
    const action = backDismiss(document.createElement('div'), onInner);
    expect(BackDismiss.depth()).toBe(2);

    await pressBack();
    expect(onInner).toHaveBeenCalledOnce();
    expect(onOuter).not.toHaveBeenCalled();
    action.destroy();
  });
});
