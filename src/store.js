// A versioned key-value store: the only thing the core needs from storage.
// The Forge adapter implements the same interface on Forge storage; tests use this in-memory one.
//
//   get(key)                      -> { value, version } | null
//   put(key, value, { ifVersion }) -> { ok, version }
//        ifVersion undefined = write unconditionally; 0 = the key must not exist; n = it must be at version n
//   list(prefix)                  -> [{ key, value, version }] sorted by key
//   delete(key)

export function createMemoryStore({ beforePut } = {}) {
  const data = new Map();
  return {
    async get(key) {
      const e = data.get(key);
      return e ? { value: structuredClone(e.value), version: e.version } : null;
    },
    async put(key, value, { ifVersion } = {}) {
      if (beforePut) await beforePut(key, value); // lets tests interleave two writers
      const e = data.get(key);
      const current = e ? e.version : 0;
      if (ifVersion !== undefined && ifVersion !== current) return { ok: false, version: current };
      const version = current + 1;
      data.set(key, { value: structuredClone(value), version });
      return { ok: true, version };
    },
    async list(prefix) {
      return [...data.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, e]) => ({ key, value: structuredClone(e.value), version: e.version }));
    },
    async delete(key) {
      data.delete(key);
    },
  };
}
