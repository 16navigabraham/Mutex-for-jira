// A fake of the Forge storage *server*, installed under the real @forge/kvs SDK.
// The SDK is the real package: it builds the requests (paths and JSON bodies as written in the SDK source,
// node_modules/@forge/kvs/out). This file plays the server on global.__forge_fetch__, so the SDK's own
// argument handling, condition encoding and error mapping are exercised for real.
//
// Verified from the SDK source: request paths, request bodies, the response shapes the SDK reads
//   ({key,value} for get, {data,cursor} for query, empty body for set/transaction), KEY_NOT_FOUND -> undefined,
//   and that any non-2xx JSON body {code,message} becomes ForgeKvsAPIError.
// Invented (the docs are silent): the error codes returned for "key exists" and "condition failed".
// The adapter must not depend on them, and does not.
// Server rules follow docs/FORGE_NOTES.md: transactions are atomic and conditional; conditions on `any` are
// rejected with 422; get is current while query reads an index that can lag behind writes.

const tick = () => new Promise((r) => setImmediate(r));
const KEY_RE = /^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/;

export function installWireFake({ schemas, indexLag = 0, failTransactions = 0 } = {}) {
  const tables = new Map();
  const log = [];
  const snaps = [];
  let writes = 0;
  let failing = failTransactions;
  const table = (n) => { if (!schemas.find((s) => s.name === n)) throw httpError(400, "ENTITY_NOT_FOUND", n); if (!tables.has(n)) tables.set(n, new Map()); return tables.get(n); };
  const json = (status, body) => new Response(body === undefined ? "" : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  function httpError(status, code, message) { const e = new Error(message); e.http = { status, code, message }; return e; }
  const schema = (n) => schemas.find((s) => s.name === n);

  function validate(entityName, value) {
    const s = schema(entityName);
    if (JSON.stringify(value).length > 240 * 1024) throw httpError(400, "VALUE_TOO_LARGE", "value too large");
    for (const [a, t] of Object.entries(s.attributes)) {
      const v = value[a];
      if (v === undefined) continue;
      if (t === "integer" && !(Number.isInteger(v) && Math.abs(v) <= 2147483647)) throw httpError(400, "INVALID_TYPE", `${a} must be a 32-bit integer`);
      if (t === "string" && (typeof v !== "string" || !v.trim())) throw httpError(400, "INVALID_TYPE", `${a} must be a non-empty string`);
    }
    for (const a of Object.keys(value)) if (!(a in s.attributes)) throw httpError(400, "UNKNOWN_ATTRIBUTE", a);
  }
  function check(key) { if (!KEY_RE.test(key) || key.length > 500) throw httpError(400, "INVALID_KEY", key); }
  const clauseHolds = (c, actual) => {
    const [v] = c.values;
    if (c.condition === "EQUAL_TO") return actual === v;
    if (c.condition === "NOT_EQUAL_TO") return actual !== v;
    if (c.condition === "BEGINS_WITH") return typeof actual === "string" && actual.startsWith(v);
    throw httpError(400, "UNSUPPORTED_CONDITION", c.condition);
  };
  function conditionsHold(entityName, key, conditions) {
    const s = schema(entityName);
    const op = Object.keys(conditions)[0];
    const items = conditions[op];
    for (const it of items) if (s.attributes[it.property] === "any") throw httpError(422, "UNPROCESSABLE_ENTITY", "conditions on any attributes are not supported");
    const cur = table(entityName).get(key);
    if (!cur) return false;
    const rs = items.map((it) => clauseHolds(it, cur[it.property]));
    return op === "or" ? rs.some(Boolean) : rs.every(Boolean);
  }
  const wrote = () => { writes++; if (indexLag) snaps.push({ at: writes, data: new Map([...tables].map(([n, t]) => [n, new Map([...t].map(([k, v]) => [k, structuredClone(v)]))])) }); };

  const routes = {
    async "/api/v1/entity/get"(b) {
      check(b.key);
      const v = table(b.entityName).get(b.key);
      if (!v) throw httpError(404, "KEY_NOT_FOUND", "not found");
      return json(200, { key: b.key, value: structuredClone(v) });
    },
    async "/api/v1/entity/set"(b) {
      check(b.key); validate(b.entityName, b.value);
      const t = table(b.entityName);
      if (b.options?.keyPolicy === "FAIL_IF_EXISTS" && t.has(b.key)) throw httpError(409, "KEY_ALREADY_EXISTS", "exists");
      t.set(b.key, structuredClone(b.value)); wrote();
      return json(200, undefined);
    },
    async "/api/v1/entity/delete"(b) { check(b.key); table(b.entityName).delete(b.key); wrote(); return json(200, undefined); },
    async "/api/v1/entity/query"(b) {
      const s = schema(b.entityName);
      const idx = s?.indexes.find((i) => i.name === b.indexName);
      if (!idx) throw httpError(400, "INDEX_NOT_FOUND", String(b.indexName));
      if (!Array.isArray(b.partition) || b.partition.length !== idx.partition.length) throw httpError(400, "PARTITION_REQUIRED", "partition values required");
      if ((b.limit ?? 10) > 100) throw httpError(400, "LIMIT_TOO_LARGE", "max 100");
      let src = table(b.entityName);
      if (indexLag && snaps.length) { const snap = [...snaps].reverse().find((x) => x.at <= writes - indexLag); src = snap?.data.get(b.entityName) ?? new Map(); }
      let rows = [...src.values()].filter((v) => idx.partition.every((a, i) => v[a] === b.partition[i]));
      const rangeAttr = idx.range[0];
      if (b.range) rows = rows.filter((v) => clauseHolds(b.range, v[rangeAttr]));
      rows.sort((x, y) => (x[rangeAttr] < y[rangeAttr] ? -1 : 1));
      const start = b.cursor ? Number(Buffer.from(b.cursor, "base64").toString()) : 0;
      const limit = b.limit ?? 10;
      const page = rows.slice(start, start + limit);
      const cursor = start + limit < rows.length ? Buffer.from(String(start + limit)).toString("base64") : undefined;
      return json(200, { data: page.map((v) => ({ key: v[rangeAttr], value: structuredClone(v) })), cursor });
    },
    async "/api/v1/transaction"(b) {
      const ops = [...(b.set ?? []).map((o) => ({ ...o, type: "set" })), ...(b.delete ?? []).map((o) => ({ ...o, type: "delete" })), ...(b.check ?? []).map((o) => ({ ...o, type: "check" }))];
      if (ops.length > 25) throw httpError(400, "TOO_MANY_OPERATIONS", "max 25");
      if (new Set(ops.map((o) => o.key)).size !== ops.length) throw httpError(400, "DUPLICATE_KEY", "key used twice");
      for (const o of ops) { check(o.key); if (o.type === "set") validate(o.entityName, o.value); }
      if (failing > 0) { failing--; throw httpError(429, "TOO_MANY_REQUESTS", "slow down"); }
      // atomic section: no awaits
      for (const o of ops) if (o.conditions && !conditionsHold(o.entityName, o.key, o.conditions)) throw httpError(409, "CONDITION_FAILED", "condition not met");
      for (const o of ops) {
        if (o.type === "set") table(o.entityName).set(o.key, structuredClone(o.value));
        if (o.type === "delete") table(o.entityName).delete(o.key);
      }
      wrote();
      return json(200, undefined);
    },
  };

  globalThis.__forge_fetch__ = async (_target, path, options) => {
    await tick();
    const body = options?.body ? JSON.parse(options.body) : {};
    log.push(path);
    try {
      const handler = routes[path];
      if (!handler) throw httpError(404, "NO_SUCH_ENDPOINT", path);
      return await handler(body);
    } catch (e) {
      if (e.http) return json(e.http.status, { code: e.http.code, message: e.http.message });
      throw e;
    }
  };
  return { log, tables, setFailTransactions: (n) => { failing = n; } };
}
