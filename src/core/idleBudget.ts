/**
 * Centralized post-boot idle task coordinator.
 *
 * Character anatomy builds, gore stump/limb pre-cuts, and lazy viewmodel builds used to register
 * independent `requestIdleCallback(..., { timeout: 600 })` loops. During 60fps combat those timers
 * all timed out together (`didTimeout = true`), stacking 20–100 ms of synchronous main-thread work
 * onto active frames. Funneling them through one shared queue executes at most one micro-step per
 * frame and yields cleanly whenever the browser has no spare frame budget.
 */

type IdleTask = () => void;

const highQueue: IdleTask[] = [];
const normalQueue: IdleTask[] = [];
let scheduled = false;

const IDLE_TIMEOUT_MS = 1800;
const MIN_REMAINING_MS = 5.0;

const ric = (globalThis as {
  requestIdleCallback?: (cb: (deadline: IdleDeadline) => void, opts?: { timeout: number }) => number;
}).requestIdleCallback;

const raf = (globalThis as {
  requestAnimationFrame?: (cb: () => void) => number;
}).requestAnimationFrame;

function nextTask(): IdleTask | undefined {
  return highQueue.length > 0 ? highQueue.shift() : normalQueue.shift();
}

function hasTasks(): boolean {
  return highQueue.length > 0 || normalQueue.length > 0;
}

function scheduleNext(afterFrame = false): void {
  if (scheduled || !hasTasks()) return;
  scheduled = true;
  const arm = () => {
    if (typeof ric === 'function') {
      ric(pump, { timeout: IDLE_TIMEOUT_MS });
    } else {
      setTimeout(() => pump(), 48);
    }
  };
  if (afterFrame && typeof raf === 'function') {
    // Space forced or multi-step work across separate frames so consecutive spikes never stack.
    raf(() => arm());
  } else {
    arm();
  }
}

function pump(deadline?: IdleDeadline): void {
  scheduled = false;
  const forced = !deadline || deadline.didTimeout;
  // On forced wakeups run strictly one micro-step, then yield a full animation frame before re-arming.
  if (forced) {
    const task = nextTask();
    if (task) {
      try { task(); } catch { /* background warm errors never break gameplay */ }
    }
    if (hasTasks()) scheduleNext(true);
    return;
  }

  // Real browser idle gap: run micro-steps while we have comfortable headroom, capped at 2.0 ms per gap.
  const start = performance.now();
  while (hasTasks()) {
    if (deadline.timeRemaining() < MIN_REMAINING_MS) break;
    const task = nextTask();
    if (!task) break;
    try { task(); } catch { /* background warm errors never break gameplay */ }
    if (performance.now() - start >= 2.0) break;
  }
  if (hasTasks()) scheduleNext(true);
}

/** Enqueues a single background warm micro-step to run strictly within idle frame headroom. */
export function enqueueIdle(task: IdleTask, priority: 'high' | 'normal' = 'normal'): void {
  if (priority === 'high') highQueue.push(task);
  else normalQueue.push(task);
  scheduleNext(false);
}
