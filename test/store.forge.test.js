import test from "node:test";
import assert from "node:assert/strict";
import { createForgeStore, ENTITY_SCHEMA, ENTITY_NAME } from "../src/forge-store.js";
import { createFakeForge } from "./support/fake-forge-kvs.js";
import { runStoreContract } from "./store.contract.js";

const fresh = (opts) => createFakeForge({ schemas: [ENTITY_SCHEMA], ...opts });

runStoreContract("forge adapter on fake Forge", () => createForgeStore({ api: fresh() }));

test("forge adapter: a real failure (not a lost race) is rethrown, not reported as a conflict", async () => {
  const api = fresh();
  const s0 = createForgeStore({ api });
  await s0.put("k:a", { n: 1 }, { ifVersion: 0 });
  // a transaction that fails for a reason other than a lost race: the version has not moved, so it must throw
  const broken = { ...api, kvs: { ...api.kvs, transact: () => ({ set() { return this; }, async execute() { throw new Error("TOO_MANY_REQUESTS"); } }) } };
  await assert.rejects(() => createForgeStore({ api: broken }).put("k:a", { n: 2 }, { ifVersion: 1 }), /TOO_MANY_REQUESTS/);
  assert.equal((await s0.get("k:a")).version, 1);
});

test("forge adapter: the conditional write uses a typed integer attribute (conditions on `any` are rejected by Forge)", async () => {
  const api = fresh();
  const s = createForgeStore({ api });
  await s.put("k:t", { n: 1 }, { ifVersion: 0 });
  const raw = api._raw(ENTITY_NAME, "k:t");
  assert.equal(raw.ns, "k");
  assert.equal(raw.rkey, "k:t");
  assert.equal(Number.isInteger(raw.version), true);
  assert.equal(ENTITY_SCHEMA.attributes.version, "integer");
});

test("forge adapter: list may lag behind writes (eventual consistency) but get never does", async () => {
  const api = fresh({ indexLag: 2 });
  const s = createForgeStore({ api });
  for (let i = 0; i < 5; i++) await s.put(`claim:L-${i}`, { i }, { ifVersion: 0 });
  assert.deepEqual((await s.get("claim:L-4")).value, { i: 4 });
  const listed = await s.list("claim:");
  assert.ok(listed.length <= 5);
  assert.ok(listed.length >= 1, "an older view, but not an empty one");
});

test("forge adapter: a claim costs few storage calls (rate limits are per minute)", async () => {
  const api = fresh();
  const s = createForgeStore({ api });
  await s.put("claim:C-1", { a: 1 }, { ifVersion: 0 });
  await s.get("claim:C-1");
  await s.put("claim:C-1", { a: 2 }, { ifVersion: 1 });
  assert.equal(api._stats.transactions, 1);
  assert.equal(api._stats.sets, 1);
});
