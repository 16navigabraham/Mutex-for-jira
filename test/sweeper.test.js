import test from "node:test";
import assert from "node:assert/strict";
import * as sdk from "@forge/kvs";
import { buildRuntime, LEASE_MS } from "../src/runtime.js";
import { ENTITY_SCHEMA } from "../src/forge-store.js";
import { sweep } from "../src/sweeper.js";
import { buildReport } from "../src/report.js";
import { installWireFake } from "./support/wire-forge.js";
import { createFakeJira, route } from "./support/fake-jira.js";

const kvsApi = { kvs: sdk.kvs, Filter: sdk.Filter, FilterConditions: sdk.FilterConditions, WhereConditions: sdk.WhereConditions };
const A = "claude-main";
const B = "opencode";

function setup() {
  installWireFake({ schemas: [ENTITY_SCHEMA] });
  let t = 1_800_000_000_000;
  const jira = createFakeJira({ issues: ["SHOP-1", "SHOP-2", "SHOP-3", "SHOP-4"].map((key) => ({ key, labels: ["agent-ready"], status: "To Do" })) });
  const rt = buildRuntime({ kvsApi, route, requestJira: jira.request, now: () => t });
  return { ...rt, fake: jira, advance: (ms) => { t += ms; }, now: () => t };
}

test("sweeper marks only lapsed leases stale, and a second run does nothing", async () => {
  const rt = setup();
  await rt.tools.claim({ agent: A, issue: "SHOP-1" });
  rt.advance(LEASE_MS / 2);
  await rt.tools.claim({ agent: B, issue: "SHOP-2" });
  rt.advance(LEASE_MS / 2 + 1000); // SHOP-1 has lapsed, SHOP-2 has not
  assert.deepEqual((await sweep({ mutex: rt.mutex })).expired, ["SHOP-1"]);
  assert.deepEqual((await sweep({ mutex: rt.mutex })).expired, [], "idempotent: a duplicate invocation finds nothing");
  const view = await rt.human.view("SHOP-1");
  assert.equal(view.claim.state, "stale");
  assert.equal((await rt.human.view("SHOP-2")).claim.state, "claimed");
});

test("two sweepers at the same moment mark each claim once", async () => {
  const rt = setup();
  await rt.tools.claim({ agent: A, issue: "SHOP-1" });
  rt.advance(LEASE_MS + 1);
  const [x, y] = await Promise.all([sweep({ mutex: rt.mutex }), sweep({ mutex: rt.mutex })]);
  assert.equal(x.expired.length + y.expired.length, 1);
  const lapsed = (await rt.mutex.events({ issue: "SHOP-1" })).filter((e) => e.type === "lease_expired");
  assert.equal(lapsed.length, 1);
});

test("a stale claim can still be taken over, and the old holder can revive one nobody took", async () => {
  const rt = setup();
  await rt.tools.claim({ agent: A, issue: "SHOP-1" });
  await rt.tools.claim({ agent: A, issue: "SHOP-2" });
  rt.advance(LEASE_MS + 1);
  await sweep({ mutex: rt.mutex });
  assert.equal((await rt.tools.claim({ agent: B, issue: "SHOP-1" })).takenOverFrom, A);
  assert.equal((await rt.tools.heartbeat({ agent: A, issue: "SHOP-2" })).ok, true);
});

test("report: who holds what and what is stuck", async () => {
  const rt = setup();
  await rt.tools.claim({ agent: A, issue: "SHOP-1" });                 // will lapse
  await rt.tools.claim({ agent: B, issue: "SHOP-2" });                 // will be submitted and wait
  await rt.tools.complete({ agent: B, issue: "SHOP-2", summary: "done" });
  rt.advance(LEASE_MS / 2);
  await rt.tools.claim({ agent: B, issue: "SHOP-3" });                 // healthy
  await rt.human.hold("SHOP-4", "Ada", "waiting on design");
  rt.advance(LEASE_MS / 2 + 40 * 60_000);
  await sweep({ mutex: rt.mutex });
  const r = buildReport(await rt.mutex.overview(), { now: rt.now() });
  const why = Object.fromEntries(r.stuck.map((s) => [s.issue, s.why]));
  assert.match(why["SHOP-1"], /lease lapsed/);
  assert.match(why["SHOP-2"], /waiting for human review/);
  assert.match(why["SHOP-4"], /on hold \(by Ada\): waiting on design/);
  assert.match(r.summary, /Needs attention:/);
  const healthy = buildReport([{ issue: "SHOP-9", owner: A, state: "claimed", leaseUntil: rt.now() + 10 * 60_000 }], { now: rt.now() });
  assert.deepEqual(healthy.stuck, []);
  assert.match(healthy.summary, /Nothing looks stuck/);
  assert.match(buildReport([], { now: 0 }).summary, /Nothing is held right now/);
});

test("report warns when a lease is about to end", () => {
  const r = buildReport([{ issue: "SHOP-9", owner: A, state: "claimed", leaseUntil: 1_000_000 + 2 * 60_000 }], { now: 1_000_000 });
  assert.match(r.stuck[0].why, /lease ends in 2 min/);
});

test("the exported Forge handlers for the sweeper and the Rovo status action exist and run on the fake platform", async () => {
  installWireFake({ schemas: [ENTITY_SCHEMA] });
  const entry = await import("../src/index.js");
  const out = await entry.status({ project: "shop" });
  assert.equal(out.project, "SHOP");
  assert.match(out.summary, /Nothing is held right now/);
  await entry.sweeper();
});

test("the lease can be shortened for demos with MUTEX_LEASE_SECONDS, within sane limits", async () => {
  const { leaseFromEnv, LEASE_MS: DEFAULT } = await import("../src/runtime.js");
  assert.equal(leaseFromEnv({}), DEFAULT);
  assert.equal(leaseFromEnv({ MUTEX_LEASE_SECONDS: "90" }), 90_000);
  assert.equal(leaseFromEnv({ MUTEX_LEASE_SECONDS: "5" }), DEFAULT, "too short is ignored");
  assert.equal(leaseFromEnv({ MUTEX_LEASE_SECONDS: "abc" }), DEFAULT);
  assert.equal(leaseFromEnv({ MUTEX_LEASE_SECONDS: "999999" }), DEFAULT);
});
