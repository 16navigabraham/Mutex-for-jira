// Behaviour every store must have. Run against the in-memory store and the Forge adapter (on a fake Forge API).
import test from "node:test";
import assert from "node:assert/strict";

export function runStoreContract(name, makeStore) {
  const t = (title, fn) => test(`[${name}] ${title}`, async () => fn(await makeStore()));

  t("get on a missing key is null", async (s) => {
    assert.equal(await s.get("claim:ABC-1"), null);
  });

  t("create with ifVersion 0 gives version 1; creating again fails and reports the current version", async (s) => {
    assert.deepEqual(await s.put("claim:ABC-1", { a: 1 }, { ifVersion: 0 }), { ok: true, version: 1 });
    assert.deepEqual(await s.put("claim:ABC-1", { a: 2 }, { ifVersion: 0 }), { ok: false, version: 1 });
    assert.deepEqual(await s.get("claim:ABC-1"), { value: { a: 1 }, version: 1 });
  });

  t("ifVersion n succeeds only at version n and bumps it", async (s) => {
    await s.put("k:x", { n: 1 }, { ifVersion: 0 });
    assert.deepEqual(await s.put("k:x", { n: 2 }, { ifVersion: 1 }), { ok: true, version: 2 });
    assert.deepEqual(await s.put("k:x", { n: 3 }, { ifVersion: 1 }), { ok: false, version: 2 });
    assert.deepEqual(await s.get("k:x"), { value: { n: 2 }, version: 2 });
  });

  t("ifVersion n on a missing key fails with version 0", async (s) => {
    assert.deepEqual(await s.put("k:missing", { n: 1 }, { ifVersion: 3 }), { ok: false, version: 0 });
    assert.equal(await s.get("k:missing"), null);
  });

  t("an unconditional put creates or overwrites and always moves the version forward", async (s) => {
    assert.deepEqual(await s.put("k:u", { n: 1 }), { ok: true, version: 1 });
    assert.deepEqual(await s.put("k:u", { n: 2 }), { ok: true, version: 2 });
    assert.deepEqual(await s.get("k:u"), { value: { n: 2 }, version: 2 });
  });

  t("values are copied: changing what you read or wrote does not change the store", async (s) => {
    const v = { list: [1] };
    await s.put("k:c", v);
    v.list.push(2);
    const got = await s.get("k:c");
    got.value.list.push(3);
    assert.deepEqual((await s.get("k:c")).value, { list: [1] });
  });

  t("delete removes a key and is harmless when it is already gone", async (s) => {
    await s.put("k:d", { n: 1 });
    await s.delete("k:d");
    await s.delete("k:d");
    assert.equal(await s.get("k:d"), null);
    assert.deepEqual(await s.put("k:d", { n: 2 }, { ifVersion: 0 }), { ok: true, version: 1 });
  });

  t("list returns the keys with a prefix, sorted, with versions, and nothing else", async (s) => {
    await s.put("claim:B-2", { v: "b" });
    await s.put("claim:A-1", { v: "a" });
    await s.put("claim:A-1", { v: "a2" });
    await s.put("msg:agent-a:1", { v: "m" });
    await s.put("msg:agent-b:1", { v: "m2" });
    assert.deepEqual(await s.list("claim:"), [
      { key: "claim:A-1", value: { v: "a2" }, version: 2 },
      { key: "claim:B-2", value: { v: "b" }, version: 1 },
    ]);
    assert.deepEqual((await s.list("msg:agent-a:")).map((r) => r.key), ["msg:agent-a:1"]);
    assert.deepEqual(await s.list("nothing:"), []);
  });

  t("list follows paging: 250 rows all come back, in order", async (s) => {
    for (let i = 0; i < 250; i++) await s.put(`evt:${String(i).padStart(5, "0")}:x`, { i });
    const rows = await s.list("evt:");
    assert.equal(rows.length, 250);
    assert.equal(rows[0].key, "evt:00000:x");
    assert.equal(rows[249].key, "evt:00249:x");
  });

  t("RACE: two creates at the same moment, exactly one wins", async (s) => {
    const [a, b] = await Promise.all([
      s.put("claim:RACE-1", { holder: "a" }, { ifVersion: 0 }),
      s.put("claim:RACE-1", { holder: "b" }, { ifVersion: 0 }),
    ]);
    assert.equal([a, b].filter((r) => r.ok).length, 1);
    const loser = [a, b].find((r) => !r.ok);
    assert.equal(loser.version, 1);
    const stored = await s.get("claim:RACE-1");
    assert.equal(stored.version, 1);
    assert.equal(stored.value.holder, a.ok ? "a" : "b");
  });

  t("RACE: two updates from the same version, exactly one wins and the version moves once", async (s) => {
    await s.put("claim:RACE-2", { holder: "none" }, { ifVersion: 0 });
    const [a, b] = await Promise.all([
      s.put("claim:RACE-2", { holder: "a" }, { ifVersion: 1 }),
      s.put("claim:RACE-2", { holder: "b" }, { ifVersion: 1 }),
    ]);
    assert.equal([a, b].filter((r) => r.ok).length, 1);
    assert.equal((await s.get("claim:RACE-2")).version, 2);
  });

  t("RACE: ten writers from the same version, exactly one wins", async (s) => {
    await s.put("claim:RACE-3", { holder: "none" }, { ifVersion: 0 });
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => s.put("claim:RACE-3", { holder: `w${i}` }, { ifVersion: 1 })));
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal((await s.get("claim:RACE-3")).version, 2);
  });

  t("RACE: concurrent unconditional writers never lose a version number", async (s) => {
    await Promise.all(Array.from({ length: 5 }, (_, i) => s.put("k:many", { i })));
    assert.equal((await s.get("k:many")).version, 5);
  });
}
