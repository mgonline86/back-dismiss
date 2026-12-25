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

let flushScheduled = false;
let traversing = false;
let traversalTimer: ReturnType<typeof setTimeout> | undefined;

/** The parts of the Navigation API we use (not in TypeScript's DOM lib yet). */
interface NavigateEventLike extends Event {
  destination: { sameDocument: boolean };
  downloadRequest: string | null;
}

let watchedNavigation: EventTarget | undefined;

/** Whether the page is navigating to another document. */
let leavingPage = false;

/** Track navigations to other documents, where the browser supports it. */
function watchNavigation(): void {
  const { navigation } = window as { navigation?: EventTarget };
  if (navigation === watchedNavigation) return;
  watchedNavigation = navigation;
  if (!navigation) return;

  navigation.addEventListener('navigate', (event) => {
    const { destination, downloadRequest } = event as NavigateEventLike;
    if (!destination.sameDocument && downloadRequest === null) {
      leavingPage = true;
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

  const currentDepth = getCurrentDepth();
  let count = 0;
  while (staleDepths.delete(currentDepth - count)) count++;
  if (count === 0) return;

  traversing = true;
  window.addEventListener('popstate', settleTraversal);
  traversalTimer = setTimeout(settleTraversal, TRAVERSAL_TIMEOUT_MS);

  if (count === 1) {
    window.history.back();
  } else {
    window.history.go(-count);
  }
}

function settleTraversal(): void {
  if (!traversing) return;
  traversing = false;
  clearTimeout(traversalTimer);
  if (typeof window === 'undefined') return;
  window.removeEventListener('popstate', settleTraversal);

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
