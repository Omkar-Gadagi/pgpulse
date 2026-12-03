/**
 * Run an async task now and then every `intervalMs` after it finishes, until
 * stopped. A run can never overlap the next one.
 *
 * Each start() gets its own generation number. Without it, stop() followed by
 * start() while a run is still awaiting the database leaves the old run alive:
 * when it finishes it sees "running" again and schedules itself, so there are
 * now two loops (then three...), each polling the monitored database.
 *
 * @param {(isCurrent: () => boolean) => Promise<void>} task
 *   `isCurrent()` is false once this run belongs to a stopped loop, so the task
 *   can avoid publishing results nobody asked for any more.
 */
export function createLoop(task, intervalMs) {
  let generation = 0;
  let running = false;
  let timer = null;

  async function run(mine) {
    const isCurrent = () => running && mine === generation;
    try {
      await task(isCurrent);
    } catch (err) {
      console.error('[loop] task failed:', err);
    } finally {
      if (isCurrent()) timer = setTimeout(run, intervalMs, mine);
    }
  }

  return {
    start() {
      if (running) return;
      running = true;
      generation += 1;
      run(generation);
    },
    stop() {
      running = false;
      clearTimeout(timer);
    },
    isRunning: () => running,
  };
}
