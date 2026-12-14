// The human side: Accept, Send back, Hold, Force release, allow-list, and the panel's resolver (run through the
// real @forge/resolver) and view model. Same wiring as production, on the real SDK over a wire fake and a fake Jira.
import test from "node:test";
import assert from "node:assert/strict";
import * as sdk from "@forge/kvs";
import { buildRuntime, LEASE_MS } from "../src/runtime.js";
import { ENTITY_SCHEMA } from "../src/forge-store.js";
import { createPanelDefinitions } from "../src/panel-resolver.js";
import { buildPanelModel, formatCountdown } from "../src/panel-model.js";
import { installWireFake } from "./support/wire-forge.js";
import { createFakeJira, route } from "./support/fake-jira.js";

const kvsApi = { kvs: sdk.kvs, Filter: sdk.Filter, FilterConditions: sdk.FilterConditions, WhereConditions: sdk.WhereConditions };
const A = "claude-main";
const B = "opencode";

function setup(opts = {}) {
  installWireFake({ schemas: [ENTITY_SCHEMA] });
  let t = 1_800_000_000_000;
  const jira = createFakeJira({ issues: [{ key: "SHOP-1", summary: "Badge", labels: ["agent-ready"], status: "To Do" }, { key: "SHOP-2", summary: "Typo", labels: ["agent-ready"], status: "To Do" }], ...opts });
  const rt = buildRuntime({ kvsApi, route, requestJira: jira.request, now: () => t });
  return { ...rt, fake: jira, advance: (ms) => { t += ms; } };
}
async function submitted(rt, issue = "SHOP-1") {
  await rt.tools.claim({ agent: A, issue });
  await rt.tools.note_set({ agent: A, issue, key: "handoff", body: "API done; UI is in src/cart" });
  await rt.tools.complete({ agent: A, issue, summary: "Cart badge added", evidence: "12 tests passed\ncommit abc123" });
}

test("accept moves the issue to Done, adds a comment, and the agent cannot claim it again", async () => {
  const rt = setup(); await submitted(rt);
  const r = await rt.human.accept("SHOP-1", "Ada Lovelace");
  assert.equal(r.ok, true);
  assert.equal(rt.fake.db.get("SHOP-1").status, "Done");
  assert.ok(rt.fake.db.get("SHOP-1").comments.some((c) => /Accepted by Ada Lovelace/.test(c)));
  assert.equal((await rt.tools.claim({ agent: B, issue: "SHOP-1" })).reason, "accepted");
});

test("accept only works on submitted work", async () => {
  const rt = setup();
  await rt.tools.claim({ agent: A, issue: "SHOP-1" });
  assert.equal((await rt.human.accept("SHOP-1", "Ada")).reason, "not_submitted");
  assert.equal(rt.fake.db.get("SHOP-1").status, "In Progress");
});

test("send back needs a reason, tells the agent, reopens the issue and lets it be claimed again", async () => {
  const rt = setup(); await submitted(rt);
  assert.equal((await rt.human.sendBack("SHOP-1", "Ada", "  ")).reason, "reason_required");
  const r = await rt.human.sendBack("SHOP-1", "Ada", "Badge overlaps the cart icon");
  assert.equal(r.ok, true);
  assert.equal(rt.fake.db.get("SHOP-1").status, "In Progress");
  const mail = await rt.tools.inbox({ agent: A });
  assert.match(mail.messages[0].body, /Sent back by Ada: Badge overlaps the cart icon/);
  assert.equal((await rt.tools.claim({ agent: B, issue: "SHOP-1" })).ok, true);
});

test("if Jira refuses the move after Accept, Mutex keeps the decision and warns the human", async () => {
  const rt = setup({ workflow: { "To Do": ["In Progress"], "In Progress": ["In Review"], "In Review": [], Done: [] } });
  await submitted(rt);
  const r = await rt.human.accept("SHOP-1", "Ada");
  assert.equal(r.ok, true);
  assert.match(r.warning, /Move it by hand/);
  assert.equal(rt.fake.db.get("SHOP-1").status, "In Review");
});

test("hold blocks claims, lifting it frees the issue; force release frees a stuck claim and tells the holder", async () => {
  const rt = setup();
  assert.equal((await rt.human.hold("SHOP-2", "Ada", "waiting on design")).ok, true);
  assert.equal((await rt.tools.claim({ agent: A, issue: "SHOP-2" })).reason, "on_hold");
  assert.equal((await rt.human.unhold("SHOP-2", "Ada")).ok, true);
  assert.equal((await rt.tools.claim({ agent: A, issue: "SHOP-2" })).ok, true);
  assert.equal((await rt.human.forceRelease("SHOP-2", "Ada")).ok, true);
  assert.match((await rt.tools.inbox({ agent: A })).messages.at(-1).body, /Ada released your claim/);
  assert.equal((await rt.tools.claim({ agent: B, issue: "SHOP-2" })).ok, true);
});

test("the allow-list is set by a human, validated, and then enforced on agents", async () => {
  const rt = setup();
  assert.equal((await rt.human.setAllowList("shop", "Bad Name", "Ada")).reason, "bad_agent_name");
  assert.equal((await rt.human.setAllowList("shop", `${A}, ${B}, ${A}`, "Ada")).ok, true);
  assert.deepEqual((await rt.human.view("SHOP-1")).allowList, [A, B]);
  assert.equal((await rt.tools.claim({ agent: "rogue-bot", issue: "SHOP-1" })).reason, "not_allowed");
  assert.equal((await rt.human.setAllowList("shop", "", "Ada")).ok, true);
  assert.equal((await rt.tools.claim({ agent: "rogue-bot", issue: "SHOP-1" })).ok, true, "empty list = open, with a warning");
});

test("the panel model shows holder, countdown, summary, evidence, handoff and history, and only offers sensible buttons", async () => {
  const rt = setup();
  await rt.tools.claim({ agent: A, issue: "SHOP-1" });
  let m = buildPanelModel(await rt.human.view("SHOP-1"));
  assert.equal(m.holder, A);
  assert.equal(m.statusLabel, "In progress");
  assert.match(m.countdown, /left/);
  assert.deepEqual(m.actions, { accept: false, sendBack: false, hold: true, unhold: false, forceRelease: true });
  rt.advance(LEASE_MS + 5000);
  m = buildPanelModel(await rt.human.view("SHOP-1"));
  assert.equal(m.statusLabel, "Lease lapsed");
  assert.equal(m.countdown, "expired");
  await rt.mutex.release("SHOP-1", A).catch(() => {});
  const rt2 = setup(); await submitted(rt2);
  m = buildPanelModel(await rt2.human.view("SHOP-1"));
  assert.equal(m.statusLabel, "Waiting for your review");
  assert.equal(m.summary, "Cart badge added");
  assert.deepEqual(m.evidence, ["12 tests passed", "commit abc123"]);
  assert.equal(m.handoff, "API done; UI is in src/cart");
  assert.equal(m.jiraStatus, "In Review");
  assert.equal(m.actions.accept, true);
  assert.match(m.history[0].text, /submitted it for review/);
  assert.match(m.history.at(-1).text, /claimed it/);
});

test("formatCountdown", () => {
  assert.equal(formatCountdown(-1), "expired");
  assert.equal(formatCountdown(45_000), "45 s left");
  assert.equal(formatCountdown(125_000), "2 min 5 s left");
  assert.equal(formatCountdown(3_900_000), "1 h 5 min left");
});

test("panel resolver (real @forge/resolver): load, act and saveAllowList for the signed-in person", async () => {
  const rt = setup(); await submitted(rt);
  const handler = createPanelDefinitions({ getHuman: () => rt.human, whoIs: async (ctx) => `person:${ctx.accountId}` });
  const call = (functionKey, payload) => handler({ call: { functionKey, payload }, context: {} }, { principal: { accountId: "acc-9" } }); // the resolver takes accountId from the 2nd argument (SDK source)

  const loaded = await call("load", { issue: "SHOP-1" });
  assert.equal(loaded.ok, true);
  assert.equal(loaded.model.actions.accept, true);

  assert.equal((await call("act", { issue: "SHOP-1", action: "deleteEverything" })).reason, "unknown_action");
  assert.equal((await call("act", { issue: "SHOP-1", action: "sendBack", reason: "" })).reason, "reason_required");

  const done = await call("act", { issue: "SHOP-1", action: "accept" });
  assert.equal(done.ok, true);
  assert.equal(done.model.statusLabel, "Accepted");
  assert.ok(rt.fake.db.get("SHOP-1").comments.some((c) => c.includes("person:acc-9")));

  const saved = await call("saveAllowList", { issue: "SHOP-1", project: "SHOP", agents: "claude-main" });
  assert.deepEqual(saved.model.allowList, ["claude-main"]);
  assert.equal((await call("load", { issue: "nope" })).reason, "bad_issue");
});

test("the project view lists claims for one project only", async () => {
  const rt = setup();
  await rt.tools.claim({ agent: A, issue: "SHOP-1" });
  await rt.tools.claim({ agent: B, issue: "OTHER-7" });
  const rows = await rt.human.projectClaims("shop");
  assert.deepEqual(rows.map((r) => r.issue), ["SHOP-1"]);
});

test("the panel says what the agent did, not 'Held by', once the work is submitted, sent back, accepted or released", () => {
  const view = (state) => ({ issue: "SHOP-1", project: "SHOP", now: 1000, claim: { state, owner: "claude-cloud", leaseUntil: 5000 } });
  const say = (state) => { const m = buildPanelModel(view(state)); return m.holderPrefix ? `${m.holderPrefix} ${m.holder}` : null; };
  assert.equal(say("claimed"), "Held by claude-cloud");
  assert.equal(say("stale"), "Last held by claude-cloud");
  assert.equal(say("submitted"), "Submitted by claude-cloud");
  assert.equal(say("sent_back"), "Sent back to claude-cloud");
  assert.equal(say("accepted"), "Work by claude-cloud");
  assert.equal(say("on_hold"), "Last held by claude-cloud");
  assert.equal(say("released"), null);
  assert.equal(buildPanelModel({ issue: "SHOP-1", project: "SHOP", now: 1000, claim: null }).holderPrefix, null);
});
