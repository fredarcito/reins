// Temporary folders: always removed, also when the run fails or is interrupted.

/**
 * Runs `use` and then `remove`, whatever happens: a result, an error, Ctrl+C or a termination signal.
 * @template T
 * @param {() => void} remove
 * @param {() => Promise<T> | T} use
 * @returns {Promise<T>}
 */
export async function cleaningUp(remove, use) {
  const handlers = ['SIGINT', 'SIGTERM', 'SIGHUP'].map((signal) => [signal, () => { remove(); process.kill(process.pid, signal); }]);
  for (const [signal, handler] of handlers) process.once(signal, handler);
  try {
    return await use();
  } finally {
    for (const [signal, handler] of handlers) process.removeListener(signal, handler);
    remove();
  }
}
