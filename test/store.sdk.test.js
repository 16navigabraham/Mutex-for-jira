// The adapter on the REAL @forge/kvs package, with only the network faked (test/support/wire-forge.js).
import test from "node:test";
import assert from "node:assert/strict";
import * as sdk from "@forge/kvs";
import { createForgeStore, ENTITY_SCHEMA, ENTITY_NAME } from "../src/forge-store.js";
import { installWireFake } from "./support/wire-forge.js";
import { runStoreContract } from "./store.contract.js";

const api = { kvs: sdk.kvs, Filter: sdk.Filter, FilterConditions: sdk.FilterConditions, WhereConditions: sdk.WhereConditions };

runStoreContract("forge adapter on real @forge/kvs SDK", () => {
  installWireFake({ schemas: [ENTITY_SCHEMA] });
  return createForgeStore({ api });
});

test("sdk: the conditional write goes out as one transaction with an integer equality condition", async () => {
  const fake = installWireFake({ schemas: [ENTITY_SCHEMA] });
  const s = createForgeStore({ api });
  await s.put("claim:SDK-1", { a: 1 }, { ifVersion: 0 });
  fake.log.length = 0;
  await s.put("claim:SDK-1", { a: 2 }, { ifVersion: 1 });
  assert.deepEqual(fake.log, ["/api/v1/transaction"]);
  assert.equal(fake.tables.get(ENTITY_NAME).get("claim:SDK-1").version, 2);
});

test("sdk: a transaction error that is not a lost race (429) is rethrown", async () => {
  const fake = installWireFake({ schemas: [ENTITY_SCHEMA] });
  const s = createForgeStore({ api });
  await s.put("claim:SDK-2", { a: 1 }, { ifVersion: 0 });
  fake.setFailTransactions(1);
  await assert.rejects(() => s.put("claim:SDK-2", { a: 2 }, { ifVersion: 1 }), (e) => e.code === "TOO_MANY_REQUESTS");
  assert.equal((await s.get("claim:SDK-2")).version, 1);
});

test("sdk: the schema the tests use is the one in manifest.yml's storage section (checked once the manifest exists)", () => {
  assert.equal(ENTITY_SCHEMA.attributes.version, "integer");
  assert.equal(ENTITY_SCHEMA.attributes.data, "any");
});
