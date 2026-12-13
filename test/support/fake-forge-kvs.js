// A fake of the parts of @forge/kvs that Mutex uses, written from the documented behaviour
// (docs/FORGE_NOTES.md section c). It is deliberately strict so the adapter cannot lean on behaviour
// that Forge does not promise:
//  - every call yields to the event loop first, so concurrent callers really interleave;
//  - a transaction checks its conditions and applies its writes in one synchronous step (atomic);
//  - keys, value size, attribute types and 32-bit integers are validated;
//  - conditions on `any` attributes are rejected (422), as documented;
//  - query reads a snapshot that can lag behind writes (eventual consistency); get is always current;
//  - query pages are limited to 100 and use opaque cursors;
//  - a failed condition throws a plain Error with a deliberately uninformative message (the docs do not say).
// What this cannot prove: that real Forge behaves like this. That needs a deploy (docs/RUNBOOK.md).

const KEY_RE = /^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/;
const MAX_VALUE_BYTES = 240 * 1024;
const tick = () => new Promise((r) => setImmediate(r));

export class Filter {
  constructor() { this.clauses = []; this.mode = "and"; }
  and(attr, cond) { this.clauses.push({ attr, cond }); return this; }
  or(attr, cond) { this.mode = "or"; this.clauses.push({ attr, cond }); return this; }
}
export const FilterConditions = {
  equalTo: (value) => ({ op: "equalTo", value }),
  notEqualTo: (value) => ({ op: "notEqualTo", value }),
  beginsWith: (value) => ({ op: "beginsWith", value }),
};
export const WhereConditions = {
  beginsWith: (value) => ({ op: "beginsWith", value }),
  equalTo: (value) => ({ op: "equalTo", value }),
};

function matches(cond, actual) {
  if (cond.op === "equalTo") return actual === cond.value;
  if (cond.op === "notEqualTo") return actual !== cond.value;
  if (cond.op === "beginsWith") return typeof actual === "string" && actual.startsWith(cond.value);
  throw new Error(`unsupported condition ${cond.op}`);
}

export function createFakeForge({ schemas, indexLag = 0, failNextWrites = 0 } = {}) {
  const entities = new Map(); // name -> Map(key -> attrs)
  const snapshots = []; // for lagging queries: array of { at, entities }
  let writes = 0;
  const stats = { gets: 0, sets: 0, transactions: 0, queries: 0, injectedFailures: 0 };
  let injected = failNextWrites;

  const schemaOf = (name) => {
    const s = schemas.find((x) => x.name === name);
    if (!s) throw new Error(`entity ${name} is not declared in the manifest`);
    return s;
  };
  const table = (name) => { schemaOf(name); if (!entities.has(name)) entities.set(name, new Map()); return entities.get(name); };

  function checkKey(key) {
    if (typeof key !== "string" || key.length < 1 || key.length > 500 || !KEY_RE.test(key)) throw new Error(`invalid key: ${key}`);
  }
  function checkValue(name, value) {
    const s = schemaOf(name);
    if (JSON.stringify(value).length > MAX_VALUE_BYTES) throw new Error("value too large");
    for (const [attr, type] of Object.entries(s.attributes)) {
      const v = value[attr];
      if (v === undefined) continue;
      if (type === "string" && (typeof v !== "string" || !v.trim())) throw new Error(`attribute ${attr} must be a non-empty string`);
      if (type === "integer" && !(Number.isInteger(v) && v >= -2147483648 && v <= 2147483647)) throw new Error(`attribute ${attr} must be a 32-bit integer`);
    }
    for (const attr of Object.keys(value)) if (!(attr in s.attributes)) throw new Error(`unknown attribute ${attr}`);
  }
  function checkConditions(name, filter) {
    const s = schemaOf(name);
    for (const c of filter.clauses) {
      if (!(c.attr in s.attributes)) throw new Error(`unknown attribute ${c.attr}`);
      if (s.attributes[c.attr] === "any") throw new Error("422 Unprocessable Entity: conditions on `any` attributes are not supported");
    }
  }
  function conditionsHold(name, key, filter) {
    const cur = table(name).get(key);
    if (!cur) return false; // ASSUMPTION encoded: a condition on a missing key does not hold
    const results = filter.clauses.map((c) => matches(c.cond, cur[c.attr]));
    return filter.mode === "or" ? results.some(Boolean) : results.every(Boolean);
  }
  const snapshotAfterWrite = () => {
    writes++;
    if (indexLag > 0) {
      snapshots.push({ at: writes, data: new Map([...entities].map(([n, t]) => [n, new Map([...t].map(([k, v]) => [k, structuredClone(v)]))])) });
    }
  };
  function maybeInjectFailure() {
    if (injected > 0) { injected--; stats.injectedFailures++; const e = new Error("TOO_MANY_REQUESTS"); throw e; }
  }

  function entity(name) {
    return {
      async get(key) {
        await tick(); stats.gets++; checkKey(key);
        const v = table(name).get(key);
        return v ? structuredClone(v) : undefined;
      },
      async set(key, value, options = {}) {
        await tick(); stats.sets++; checkKey(key); checkValue(name, value); maybeInjectFailure();
        const t = table(name);
        if (options.keyPolicy === "FAIL_IF_EXISTS" && t.has(key)) throw new Error("key already exists");
        t.set(key, structuredClone(value)); snapshotAfterWrite();
      },
      async delete(key) { await tick(); checkKey(key); table(name).delete(key); snapshotAfterWrite(); },
      query() {
        const q = { _index: null, _part: null, _where: null, _limit: 10, _cursor: null };
        const api = {
          index(idx, { partition } = {}) { q._index = idx; q._part = partition; return api; },
          where(cond) { q._where = cond; return api; },
          limit(n) { if (n > 100) throw new Error("limit max is 100"); q._limit = n; return api; },
          cursor(c) { q._cursor = c; return api; },
          async getMany() {
            await tick(); stats.queries++;
            const s = schemaOf(name);
            const idx = s.indexes.find((i) => i.name === q._index);
            if (!idx) throw new Error(`no such index ${q._index}`);
            if (!q._part || q._part.length !== idx.partition.length) throw new Error("partition values required, in order");
            let source = table(name);
            if (indexLag > 0 && snapshots.length) { // eventually consistent: read a snapshot `indexLag` writes old
              const target = writes - indexLag;
              const snap = [...snapshots].reverse().find((x) => x.at <= target);
              source = snap?.data.get(name) ?? new Map();
            }
            let rows = [...source.values()].filter((v) => idx.partition.every((a, i) => v[a] === q._part[i]));
            if (q._where) rows = rows.filter((v) => matches(q._where, v[idx.range[0]]));
            rows.sort((a, b) => (a[idx.range[0]] < b[idx.range[0]] ? -1 : 1));
            const start = q._cursor ? Number(Buffer.from(q._cursor, "base64").toString()) : 0;
            const page = rows.slice(start, start + q._limit);
            const next = start + q._limit < rows.length ? Buffer.from(String(start + q._limit)).toString("base64") : undefined;
            return { results: page.map((v) => ({ key: v.rkey, value: structuredClone(v) })), nextCursor: next };
          },
        };
        return api;
      },
    };
  }

  function transact() {
    const ops = [];
    const b = {
      set(key, value, opts = {}) { ops.push({ type: "set", key, value, ...opts }); return b; },
      check(key, opts) { ops.push({ type: "check", key, ...opts }); return b; },
      delete(key, opts = {}) { ops.push({ type: "delete", key, ...opts }); return b; },
      async execute() {
        await tick(); stats.transactions++;
        if (ops.length > 25) throw new Error("max 25 operations");
        if (new Set(ops.map((o) => o.key)).size !== ops.length) throw new Error("each key can be used once");
        for (const o of ops) {
          checkKey(o.key);
          if (!o.entityName) throw new Error("KVS transactions on entities need entityName");
          if (o.type === "check" && !o.conditions) throw new Error("check needs conditions");
          if (o.conditions) checkConditions(o.entityName, o.conditions);
          if (o.type === "set") checkValue(o.entityName, o.value);
        }
        maybeInjectFailure();
        // atomic section: no awaits from here to the end
        for (const o of ops) if (o.conditions && !conditionsHold(o.entityName, o.key, o.conditions)) throw new Error("transaction failed");
        for (const o of ops) {
          if (o.type === "set") table(o.entityName).set(o.key, structuredClone(o.value));
          if (o.type === "delete") table(o.entityName).delete(o.key);
        }
        snapshotAfterWrite();
      },
    };
    return b;
  }

  return {
    kvs: { entity, transact },
    Filter, FilterConditions, WhereConditions,
    _stats: stats,
    _raw: (name, key) => table(name).get(key),
  };
}
