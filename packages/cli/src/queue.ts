/**
 * Serialize async work so runs never overlap. While a run is in flight, any
 * number of new requests collapse into a single follow-up run that uses the
 * most recent arguments.
 */
export function createRunQueue<T>(run: (arg: T) => Promise<void>): (arg: T) => Promise<void> {
  let running: Promise<void> | undefined;
  let pending: { arg: T } | undefined;

  async function drain(first: T): Promise<void> {
    let next: { arg: T } | undefined = { arg: first };
    while (next) {
      pending = undefined;
      try {
        // oxlint-disable-next-line no-await-in-loop
        await run(next.arg);
      } catch {
        // errors are the caller’s responsibility; never break the queue
      }
      next = pending;
    }
    running = undefined;
  }

  return function enqueue(arg: T): Promise<void> {
    if (!running) {
      running = drain(arg);
      return running;
    }
    // a run is in flight: replace whatever was waiting with the latest request
    pending = { arg };
    return running;
  };
}
