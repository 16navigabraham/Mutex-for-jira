// Forge adapter for the store interface (see store.js), on the Custom Entity Store.
//
// Why a custom entity: it is the only Forge store with a conditional write. Plain KVS transactions have no
// conditions (docs/FORGE_NOTES.md section c). A record is { ns, rkey, version, data }:
//   ns      first segment of the key ("claim", "msg", ...), the index partition
//   rkey    the full key, the index range (so list(prefix) is a range query)
//   version integer, typed, so transactions can test it (attributes of type `any` cannot be used in conditions)
//   data    the value, type `any`
//
// The Forge API is injected (`api`) so the same code runs against the real @forge/kvs and against the fake in
// test/support/fake-forge-kvs.js.
//
// What is documented: entity().get is strongly consistent; entity().query is eventually consistent;
// transact().set(..., { conditions }) applies all-or-nothing; set(..., { keyPolicy: 'FAIL_IF_EXISTS' }) creates only.
// What is NOT documented: the error thrown when a condition fails. So every error from a conditional write is
// answered by re-reading the record: if its version moved we lost the race, if not the error is real and is rethrown.

export const ENTITY_NAME = "mutexrec";
export const INDEX_NAME = "by-ns";
export const ENTITY_SCHEMA = {
  name: ENTITY_NAME,
  attributes: { ns: "string", rkey: "string", version: "integer", data: "any" },
  indexes: [{ name: INDEX_NAME, partition: ["ns"], range: ["rkey"] }],
};

const MAX_UNCONDITIONAL_TRIES = 8;
const PAGE = 100;
const nsOf = (key) => key.split(":")[0];

export function createForgeStore({ api, entityName = ENTITY_NAME } = {}) {
  if (!api?.kvs) throw new Error("api.kvs is required (pass the @forge/kvs module)");
  const { kvs, Filter, FilterConditions, WhereConditions } = api;
  const entity = () => kvs.entity(entityName);

  async function read(key) {
    const rec = await entity().get(key);
    return rec ?? null;
  }
  const record = (key, value, version) => ({ ns: nsOf(key), rkey: key, version, data: value });

  async function create(key, value) {
    try {
      await entity().set(key, record(key, value, 1), { keyPolicy: "FAIL_IF_EXISTS" });
      return { ok: true, version: 1 };
    } catch (err) {
      const now = await read(key);
      if (now) return { ok: false, version: now.version };
      throw err; // nothing exists, so the failure was not a lost race
    }
  }

  async function update(key, value, expected) {
    try {
      await kvs
        .transact()
        .set(key, record(key, value, expected + 1), {
          entityName,
          conditions: new Filter().and("version", FilterConditions.equalTo(expected)),
        })
        .execute();
      return { ok: true, version: expected + 1 };
    } catch (err) {
      const now = await read(key);
      if (!now) return { ok: false, version: 0 };
      if (now.version !== expected) return { ok: false, version: now.version };
      throw err;
    }
  }

  return {
    async get(key) {
      const rec = await read(key);
      return rec ? { value: rec.data, version: rec.version } : null;
    },

    async put(key, value, { ifVersion } = {}) {
      if (ifVersion === 0) return create(key, value);
      if (ifVersion !== undefined) {
        if (ifVersion < 0 || !Number.isInteger(ifVersion)) throw new Error("ifVersion must be a non-negative integer");
        return update(key, value, ifVersion);
      }
      // Unconditional: last writer wins, but versions must still only move forward, so loop on conflicts.
      for (let i = 0; i < MAX_UNCONDITIONAL_TRIES; i++) {
        const cur = await read(key);
        const r = cur ? await update(key, value, cur.version) : await create(key, value);
        if (r.ok) return r;
      }
      throw new Error(`could not write ${key}: too many concurrent writers`);
    },

    async list(prefix) {
      const out = [];
      let cursor;
      do {
        let q = kvs
          .entity(entityName)
          .query()
          .index(INDEX_NAME, { partition: [nsOf(prefix)] })
          .where(WhereConditions.beginsWith(prefix))
          .limit(PAGE);
        if (cursor) q = q.cursor(cursor);
        const page = await q.getMany();
        for (const r of page.results) out.push({ key: r.value.rkey, value: r.value.data, version: r.value.version });
        cursor = page.nextCursor;
      } while (cursor);
      return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    },

    async delete(key) {
      await entity().delete(key);
    },
  };
}
