// Bounded LRU, shared in-flight reads and explicit invalidation. An old read
// may finish after clear(), but cannot put stale data back into the cache.
function createTtlCache({ ttlMs, maxEntries = 100, maxBytes = Infinity, sizeOf = () => 0, now = Date.now }) {
  const entries = new Map();
  let bytes = 0;
  function remove(key) {
    const entry = entries.get(key);
    if (entry) bytes -= entry.bytes;
    entries.delete(key);
  }
  function clear() { entries.clear(); bytes = 0; }
  async function getOrLoad(key, load) {
    let entry = entries.get(key);
    if (entry && entry.expires > now()) {
      entries.delete(key);
      entries.set(key, entry);
      return entry.promise;
    }
    remove(key);
    entry = { expires: Infinity, bytes: 0 };
    entries.set(key, entry);
    while (entries.size > maxEntries) remove(entries.keys().next().value);
    entry.promise = Promise.resolve().then(load).then(value => {
      if (entries.get(key) === entry) {
        entry.bytes = sizeOf(value);
        bytes += entry.bytes;
        entry.expires = now() + ttlMs;
        while (bytes > maxBytes || entries.size > maxEntries) remove(entries.keys().next().value);
      }
      return value;
    }, error => {
      if (entries.get(key) === entry) remove(key);
      throw error;
    });
    return entry.promise;
  }
  return { getOrLoad, clear };
}

module.exports = { createTtlCache };
