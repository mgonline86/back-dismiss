import type { Adapter } from '../types';

/**
 * Key used in `history.state` to track back-dismiss stack depth.
 * Prefixed with double underscore to avoid collisions with user state.
 * @internal
 */
const BD_STATE_KEY = '__back_dismiss_depth';

/**
 * How long to wait for the `popstate` of our own traversal. The browser can
 * drop a traversal (e.g. when another navigation starts), so we can't wait
 * for it forever. Giving up too early on a slow device would let the late
 * traversal close a new overlay, so this is generous.
 */
const TRAVERSAL_TIMEOUT_MS = 1000;

// ---------------------------------------------------------------------------
// Shared history bookkeeping
//
// `history.back()` is asynchronous and rapid calls can be merged by the
// browser, so adapters never traverse on their own. They mark their entry as
// stale, and one batched traversal removes all stale entries at the top.
// ---------------------------------------------------------------------------

/** Depths of entries that are still in the history but whose overlay closed. */
const staleDepths = new Set<number>();

/** Entries waiting for our own traversal to finish before they are pushed. */
let pendingPushes: Array<() => void> = [];

/** The page's URL when an overlay closed and its cleanup was scheduled. */
let urlAtClose: string | undefined;

let flushScheduled = false;
let traversing = false;
let traversalTimer: ReturnType<typeof setTimeout> | undefined;

/** Depths of the entries that the in-flight traversal removes. */
let traversedDepths: number[] = [];

/** Whether the app navigated within the page during our traversal. */
let pageNavigated = false;

/** The parts of the Navigation API we use (not in TypeScript's DOM lib yet). */
interface NavigateEventLike extends Event {
  destination: { sameDocument: boolean };
  downloadRequest: string | null;
}

interface HistoryEntryLike {
  key: string;
  url: string | null;
}

interface EntryChangeEventLike extends Event {
  navigationType: string | null;
  from: HistoryEntryLike;
}

interface NavigationLike extends EventTarget {
  currentEntry: HistoryEntryLike | null;
  traverseTo(key: string): {
    committed: Promise<unknown>;
    finished: Promise<unknown>;
  };
}

let watchedNavigation: NavigationLike | undefined;

/** The entry the app navigated to, if the browser has the Navigation API. */
let pageEntryKey: string | undefined;

/** Otherwise, how many entries the app pushed. */
let pagePushes = 0;

/** Whether the page is navigating to another document. */
let leavingPage = false;

/** Track navigations to other documents, where the browser supports it. */
function watchNavigation(): void {
  const { navigation } = window as { navigation?: NavigationLike };
  if (navigation === watchedNavigation) return;
  watchedNavigation = navigation;
  if (!navigation) return;

  navigation.addEventListener('navigate', (event) => {
    const { destination, downloadRequest } = event as NavigateEventLike;
    if (!destination.sameDocument && downloadRequest === null) {
      leavingPage = true;
    }
  });

  navigation.addEventListener('currententrychange', (event) => {
    if (!traversing) return;
    const { navigationType, from } = event as EntryChangeEventLike;
    const entry = navigation.currentEntry;
    // Routers also use replaceState to save data without changing the page
    if (
      entry &&
      (navigationType === 'push' ||
        (navigationType === 'replace' && entry.url !== from.url))
    ) {
      pageEntryKey = entry.key;
      pageNavigated = true;
    }
  });

  // The navigation failed, or the user came back to this page
  const resume = () => {
    if (!leavingPage) return;
    leavingPage = false;
    if (staleDepths.size > 0) scheduleFlush();
  };
  navigation.addEventListener('navigateerror', resume);
  window.addEventListener('pageshow', resume);
}

let stopWatchingHistoryCalls: (() => void) | undefined;

/**
 * Without the Navigation API, wrap `pushState` and `replaceState` to notice
 * navigations. Only used while our traversal is in flight.
 */
function watchHistoryCalls(): void {
  const { history } = window;
  const restore = (['pushState', 'replaceState'] as const).map((name) => {
    const original = history[name];
    const isOwn = Object.prototype.hasOwnProperty.call(history, name);
    const wrapper: History['pushState'] = function (this: History, ...args) {
      const url = window.location.href;
      original.apply(this, args);
      if (!traversing) return;
      if (name === 'pushState') pagePushes++;
      // Routers also use replaceState to save data without changing the page
      if (name === 'pushState' || window.location.href !== url) {
        pageNavigated = true;
      }
    };
    history[name] = wrapper;
    return () => {
      // Someone else may have wrapped it in the meantime
      if (history[name] !== wrapper) return;
      if (isOwn) history[name] = original;
      else delete (history as Partial<History>)[name];
    };
  });
  stopWatchingHistoryCalls = () => restore.forEach((fn) => fn());
}

function getCurrentDepth(): number {
  return window.history.state?.[BD_STATE_KEY] ?? 0;
}

function pushDepth(depth: number): void {
  // Pushing discards all forward entries, including stale ones
  for (const stale of staleDepths) {
    if (stale >= depth) staleDepths.delete(stale);
  }
  // Merge with existing state to preserve framework router state
  window.history.pushState(
    { ...window.history.state, [BD_STATE_KEY]: depth },
    '',
  );
}

/**
 * Remove stale entries once the current synchronous work is done, so that code
 * like `close(); router.push('/next')` isn't undone by our traversal.
 *
 * Waiting is only safe when we can tell that the page is being left: in Safari,
 * a traversal after `location.href = '/next'` cancels that navigation. Without
 * the Navigation API we therefore traverse right away.
 */
function scheduleFlush(): void {
  if (!watchedNavigation) {
    flushStaleEntries();
    return;
  }
  if (flushScheduled) return;
  flushScheduled = true;
  Promise.resolve().then(flushStaleEntries);
}

function flushStaleEntries(): void {
  flushScheduled = false;
  // An in-flight traversal schedules another flush when it settles
  if (traversing || leavingPage || typeof window === 'undefined') return;

  // The app navigated right after closing and copied our state to its own page
  if (urlAtClose !== undefined && urlAtClose !== window.location.href) {
    staleDepths.delete(getCurrentDepth());
  }
  urlAtClose = undefined;

  const currentDepth = getCurrentDepth();
  const depths: number[] = [];
  while (staleDepths.delete(currentDepth - depths.length)) {
    depths.push(currentDepth - depths.length);
  }
  if (depths.length === 0) return;

  traversing = true;
  traversedDepths = depths;
  pageNavigated = false;
  pageEntryKey = undefined;
  pagePushes = 0;
  if (!watchedNavigation) watchHistoryCalls();
  // In the capture phase, so that it runs before the listeners of routers
  window.addEventListener('popstate', recoverPageNavigation, true);
  window.addEventListener('popstate', settleTraversal);
  startTraversalTimer();

  if (depths.length === 1) {
    window.history.back();
  } else {
    window.history.go(-depths.length);
  }
}

function startTraversalTimer(): void {
  clearTimeout(traversalTimer);
  traversalTimer = setTimeout(settleTraversal, TRAVERSAL_TIMEOUT_MS);
}

/**
 * Go forward to the page the app navigated to.
 * @returns Whether that was needed.
 */
function returnToPageEntry(): boolean {
  if (watchedNavigation) {
    const key = pageEntryKey;
    if (!key || watchedNavigation.currentEntry?.key === key) return false;
    // Not history.go(): right after our traversal, Chrome's idea of the history
    // length is outdated and it ignores jumps that seem too far
    const { committed, finished } = watchedNavigation.traverseTo(key);
    committed.catch(() => {});
    finished.catch(() => {});
    return true;
  }
  // Depending on the browser, the traversal started from the overlay's entry
  // or from the page's new one. In the latter case it ends on one of ours.
  const landedOn = traversedDepths.indexOf(getCurrentDepth());
  const steps =
    pagePushes + (landedOn === -1 ? traversedDepths.length : landedOn);
  if (steps > 0) window.history.go(steps);
  return steps > 0;
}

/**
 * If the app navigated while our traversal was in flight, the traversal has
 * just undone that. Return to the app's page, and hide the detour from routers.
 * (Chrome runs all listeners on `window` in the order they were added, so there
 * a router sees both steps. It still ends up on the right page.)
 */
function recoverPageNavigation(event: Event): void {
  if (!pageNavigated || !returnToPageEntry()) return;

  event.stopImmediatePropagation();
  // The entries we wanted to remove are still there, below the app's page
  traversedDepths.forEach((depth) => staleDepths.add(depth));
  window.removeEventListener('popstate', recoverPageNavigation, true);
  window.removeEventListener('popstate', settleTraversal);
  window.addEventListener('popstate', finishRecovery, true);
  stopWatchingHistoryCalls?.();
  startTraversalTimer();
}

function finishRecovery(event: Event): void {
  event.stopImmediatePropagation();
  // The app may have copied our state to its own page, which must stay
  staleDepths.delete(getCurrentDepth());
  settleTraversal();
}

function settleTraversal(): void {
  if (!traversing) return;
  traversing = false;
  clearTimeout(traversalTimer);
  stopWatchingHistoryCalls?.();
  stopWatchingHistoryCalls = undefined;
  if (typeof window === 'undefined') return;
  window.removeEventListener('popstate', settleTraversal);
  window.removeEventListener('popstate', recoverPageNavigation, true);
  window.removeEventListener('popstate', finishRecovery, true);

  const pushes = pendingPushes;
  pendingPushes = [];
  pushes.forEach((push) => push());

  if (staleDepths.size > 0) scheduleFlush();
}

/**
 * Adapter that uses the History API (pushState / popstate).
 *
 * This is the universal fallback that works in ALL browsers.
 * When activated, it pushes a dummy history entry. When the user
 * presses back, `popstate` fires and we close the overlay.
 *
 * Key design decisions:
 * - Merges with existing `window.history.state` to avoid breaking
 *   framework routers (Next.js, Nuxt, etc.)
 * - Derives its depth from the current history entry, because entries (and
 *   their state) outlive page reloads while the overlay stack does not.
 * - Never pushes while an entry is being removed, so swapping overlays
 *   doesn't close the new one.
 *
 * @internal
 */
export class HistoryAdapter implements Adapter {
  private popstateHandler: (() => void) | null = null;
  private active = false;
  /** Whether our entry was added to the history (it may be queued). */
  private entered = false;
  private depth: number;

  /** @param depth - Position in the overlay stack; the minimum entry depth. */
  constructor(depth: number) {
    this.depth = depth;
  }

  activate(
    onDismiss: () => void,
    onCancel?: () => boolean | Promise<boolean>,
  ): void {
    if (this.active) return;
    if (typeof window === 'undefined') return; // SSR guard

    this.active = true;
    watchNavigation();
    leavingPage = false;

    const enter = () => {
      // The overlay may have closed while waiting for a traversal
      if (this.active) this.enter(onDismiss, onCancel);
    };

    if (traversing) {
      // Pushing now would make the in-flight traversal pop the new entry
      pendingPushes.push(enter);
    } else {
      enter();
    }
  }

  deactivate(): void {
    if (!this.active) return;
    if (typeof window === 'undefined') return; // SSR guard

    this.active = false;
    this.removeListener();

    // If the entry is still in the history at or below the current one, it has
    // to be removed. Otherwise the user already navigated away from it.
    if (this.entered && getCurrentDepth() >= this.depth) {
      staleDepths.add(this.depth);
      urlAtClose = window.location.href;
      scheduleFlush();
    }
  }

  destroy(): void {
    this.deactivate();
  }

  private enter(
    onDismiss: () => void,
    onCancel?: () => boolean | Promise<boolean>,
  ): void {
    const currentDepth = getCurrentDepth();

    if (staleDepths.delete(currentDepth)) {
      this.depth = currentDepth;
    } else {
      this.depth = Math.max(currentDepth + 1, this.depth);
      pushDepth(this.depth);
    }
    this.entered = true;

    const dismiss = () => {
      // The overlay may have closed while an async onCancel was pending
      if (!this.active) return;
      this.active = false;
      this.removeListener();
      // We may have landed on the entry of an overlay that closed earlier
      if (staleDepths.size > 0) scheduleFlush();
      onDismiss();
    };

    // Re-push our entry to "undo" the back navigation
    const undo = () => {
      if (this.active) pushDepth(this.depth);
    };

    this.popstateHandler = () => {
      // Only react when the user went back past our entry
      if (!this.active || getCurrentDepth() >= this.depth) return;

      const result = onCancel?.();

      if (result instanceof Promise) {
        result.then((allowed) => (allowed === false ? undo() : dismiss()));
      } else if (result === false) {
        undo();
      } else {
        dismiss();
      }
    };

    window.addEventListener('popstate', this.popstateHandler);
  }

  private removeListener(): void {
    if (!this.popstateHandler) return;
    window.removeEventListener('popstate', this.popstateHandler);
    this.popstateHandler = null;
  }
}
