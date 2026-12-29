// Bounded LRU, shared in-flight reads and explicit invalidation. An old read
// may finish after clear(), but cannot put stale data back into the cache.
function createTtlCache({ ttlMs, maxEntries = 100, maxBytes = Infinity, sizeOf = () => 0, now = Date.now }) {
  const entries = new Map();
  const inFlight = new Map();
  let bytes = 0;
  function remove(key) {
    const entry = entries.get(key);
    if (entry) bytes -= entry.bytes;
    entries.delete(key);
  }
  function clear() { entries.clear(); inFlight.clear(); bytes = 0; }
  function getOrLoad(key, load) {
    if (inFlight.has(key)) return inFlight.get(key);
    const entry = entries.get(key);
    if (entry && entry.expires > now()) {
      entries.delete(key);
      entries.set(key, entry);
      return entry.promise;
    }
    remove(key);
    const promise = Promise.resolve().then(load).then(value => {
      if (inFlight.get(key) === promise) {
        const loaded = { promise, bytes: sizeOf(value), expires: now() + ttlMs };
        entries.set(key, loaded);
        bytes += loaded.bytes;
        while (bytes > maxBytes || entries.size > maxEntries) remove(entries.keys().next().value);
      }
      return value;
    }).finally(() => {
      if (inFlight.get(key) === promise) inFlight.delete(key);
    });
    inFlight.set(key, promise);
    return promise;
  }
  return { getOrLoad, clear };
}

module.exports = { createTtlCache };
