/**
 * Whether a switch in force keeps the screen awake (#1347).
 *
 * The screen's schedule (useScreenSchedule) is the single writer: it turns
 * this on while a switch that stays awake is in force. The idle timer
 * (useIdleDetection) reads it: while it is on the screen does not go idle,
 * and when it comes on while the screen is idle the screen wakes, as a touch
 * would. When it goes off the idle countdown starts again from then.
 *
 * A module-level store, like useDisplayIdle and useEditing: the writer and
 * the reader sit in different parts of the tree.
 */
let awake = false;
// Fork: other things that keep the screen awake for a while, such as the
// in-app TV player while a channel plays (src/app/tv/watch).
const holds = new Set<symbol>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** Keep the screen awake, or let it idle again. Called by useScreenSchedule. */
export function setStayAwake(next: boolean): void {
  if (next === awake) return;
  const before = isStayingAwake();
  awake = next;
  if (isStayingAwake() !== before) notify();
}

/**
 * Fork: keep the screen awake until the returned function is called, on top
 * of whatever the schedule says. Each caller's hold is its own.
 */
export function holdAwake(): () => void {
  const token = Symbol('stay-awake');
  const before = isStayingAwake();
  holds.add(token);
  if (!before) notify();
  return () => {
    if (!holds.delete(token)) return;
    if (!isStayingAwake()) notify();
  };
}

/** Whether a switch (or a fork hold) is keeping the screen awake right now. */
export function isStayingAwake(): boolean {
  return awake || holds.size > 0;
}

export function subscribeStayAwake(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
