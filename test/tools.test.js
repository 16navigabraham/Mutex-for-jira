// The MCP tools, wired exactly like production (buildRuntime) but on the real @forge/kvs SDK over a wire-level
// fake and a strict fake Jira.
import test from "node:test";
import assert from "node:assert/strict";
import * as sdk from "@forge/kvs";
import { buildRuntime, LEASE_MS, statusesFromEnv } from "../src/runtime.js";
import { ENTITY_SCHEMA } from "../src/forge-store.js";
import { allowKey } from "../src/tools.js";
import { installWireFake } from "./support/wire-forge.js";
import { createFakeJira, route } from "./support/fake-jira.js";

const kvsApi = { kvs: sdk.kvs, Filter: sdk.Filter, FilterConditions: sdk.FilterConditions, WhereConditions: sdk.WhereConditions };
const A = "claude-main";
const B = "opencode";

function setup({ issues } = {}) {
  installWireFake({ schemas: [ENTITY_SCHEMA] });
  let t = 1_800_000_000_000;
  const jira = createFakeJira({
    issues: issues ?? [
      { key: "SHOP-1", summary: "Add cart badge", labels: ["agent-ready"], status: "To Do", priority: "High" },
      { key: "SHOP-2", summary: "Fix checkout typo", labels: ["agent-ready"], status: "To Do" },
      { key: "SHOP-3", summary: "Human-only task", labels: [], status: "To Do" },
      { key: "SHOP-4", summary: "Already finished", labels: ["agent-ready"], status: "Done" },
      { key: "OTHER-1", summary: "Other project", labels: ["agent-ready"], status: "To Do" },
    ],
  });
  const rt = buildRuntime({ kvsApi, route, requestJira: jira.request, now: () => t });
  return { ...rt, jira: jira, fake: jira, advance: (ms) => { t += ms; }, tools: rt.tools };
}

test("whoami registers the agent, explains the rules, and says identity is self-declared", async () => {
  const { tools } = setup();
  const r = await tools.whoami({ agent: A, harness: "claude-code", context: { accountId: "acc-1" } });
  assert.equal(r.ok, true);
  assert.equal(r.signedInHuman, "acc-1");
  assert.match(r.identityNote, /self-declared/);
  assert.match(r.workflow, /never mark work Done/);
  assert.equal((await tools.whoami({ agent: "Bad Name!" })).reason, "bad_agent_name");
});

test("list_available uses the documented convention and hides what another agent holds", async () => {
  const { tools, fake } = setup();
  const before = await tools.list_available({ agent: A, project: "shop" });
  assert.deepEqual(before.issues.map((i) => i.key), ["SHOP-1", "SHOP-2"]);
  assert.match(before.convention, /label "agent-ready"/);
  const post = fake.calls.find((c) => c.url === "/rest/api/3/search/jql");
  assert.equal(post.body.jql, 'project = "SHOP" AND labels = "agent-ready" AND statusCategory != Done ORDER BY priority DESC, created ASC');
  await tools.claim({ agent: B, issue: "SHOP-1" });
  const after = await tools.list_available({ agent: A, project: "SHOP" });
  assert.deepEqual(after.issues.map((i) => i.key), ["SHOP-2"]);
  assert.equal((await tools.list_available({ agent: A, project: "bad key" })).reason, "bad_project");
});

test("claim: one agent wins and the issue moves to In Progress; the other is told who holds it", async () => {
  const { tools, fake } = setup();
  const [x, y] = await Promise.all([tools.claim({ agent: A, issue: "SHOP-1" }), tools.claim({ agent: B, issue: "shop-1" })]);
  assert.equal([x, y].filter((r) => r.ok).length, 1);
  const loser = [x, y].find((r) => !r.ok);
  assert.equal(loser.reason, "held");
  assert.ok([A, B].includes(loser.holder));
  assert.equal(fake.db.get("SHOP-1").status, "In Progress");
});

test("claim a second issue as the same agent, and renewing does not touch Jira again", async () => {
  const { tools, fake } = setup();
  await tools.claim({ agent: A, issue: "SHOP-1" });
  const callsBefore = fake.calls.length;
  const again = await tools.claim({ agent: A, issue: "SHOP-1" });
  assert.equal(again.renewed, true);
  assert.equal(fake.calls.length, callsBefore);
});

test("an expired lease can be taken over, and the old holder is told", async () => {
  const { tools, advance } = setup();
  await tools.claim({ agent: A, issue: "SHOP-1" });
  advance(LEASE_MS + 1000);
  const r = await tools.claim({ agent: B, issue: "SHOP-1" });
  assert.equal(r.ok, true);
  assert.equal(r.takenOverFrom, A);
  const mail = await tools.inbox({ agent: A });
  assert.match(mail.messages[0].body, /took it over/);
  assert.equal((await tools.heartbeat({ agent: A, issue: "SHOP-1" })).reason, "lost_claim");
});

test("complete: Jira goes to In Review with a comment, never to Done, and nobody else can claim it", async () => {
  const { tools, fake } = setup();
  await tools.claim({ agent: A, issue: "SHOP-1" });
  const r = await tools.complete({ agent: A, issue: "SHOP-1", summary: "Badge added", evidence: "tests: 12 passed\ncommit abc123" });
  assert.equal(r.ok, true);
  assert.equal(r.jira.transition.ok, true);
  const issue = fake.db.get("SHOP-1");
  assert.equal(issue.status, "In Review");
  assert.ok(!issue.history.some((h) => h.to === "Done"));
  assert.match(issue.comments[0], /Badge added/);
  assert.match(issue.comments[0], /- commit abc123/);
  const other = await tools.claim({ agent: B, issue: "SHOP-1" });
  assert.equal(other.reason, "in_review");
  assert.equal((await tools.complete({ agent: A, issue: "SHOP-2", summary: "x" })).reason, "lost_claim");
});

test("complete needs a summary and accepts evidence as a JSON array", async () => {
  const { tools, fake } = setup();
  await tools.claim({ agent: A, issue: "SHOP-1" });
  assert.equal((await tools.complete({ agent: A, issue: "SHOP-1", summary: "  " })).reason, "summary_required");
  const r = await tools.complete({ agent: A, issue: "SHOP-1", summary: "ok", evidence: JSON.stringify(["a", "b"]) });
  assert.equal(r.ok, true);
  assert.match(fake.db.get("SHOP-1").comments[0], /- a\n- b/);
});

test("if Jira has no route to In Review the submission still stands and the problem is reported", async () => {
  installWireFake({ schemas: [ENTITY_SCHEMA] });
  const jira = createFakeJira({
    issues: [{ key: "SHOP-9", summary: "Odd workflow", labels: ["agent-ready"], status: "To Do" }],
    workflow: { "To Do": ["In Progress"], "In Progress": ["Done"], Done: [] },
  });
  const rt = buildRuntime({ kvsApi, route, requestJira: jira.request });
  await rt.tools.claim({ agent: A, issue: "SHOP-9" });
  const r = await rt.tools.complete({ agent: A, issue: "SHOP-9", summary: "done" });
  assert.equal(r.ok, true);
  assert.equal(r.jira.transition.ok, false);
  assert.equal(r.jira.transition.reason, "no_transition");
  assert.deepEqual(r.jira.transition.available, ["Done"]);
  assert.match(r.jira.fix, /MUTEX_STATUS_IN_REVIEW/);
  assert.match(r.jira.fix, /Done/);
  assert.equal(jira.db.get("SHOP-9").status, "In Progress", "it must not jump to Done just because that is the only way out");
});

test("an issue Jira does not know is still claimable in Mutex, and the Jira failure is reported", async () => {
  const { tools } = setup();
  const missing = await tools.claim({ agent: A, issue: "SHOP-404" });
  assert.equal(missing.ok, true);
  assert.equal(missing.jira.ok, false);
});

test("allow-list: with one set, unknown names are refused with a hint; without one, a warning says so", async () => {
  const { tools, store } = setup();
  const open = await tools.claim({ agent: A, issue: "SHOP-1" });
  assert.match(open.warning, /No allow-list is set for project SHOP/);
  await store.put(allowKey("SHOP"), { agents: [A] });
  const refused = await tools.claim({ agent: B, issue: "SHOP-2" });
  assert.equal(refused.reason, "not_allowed");
  assert.deepEqual(refused.allowed, [A]);
  assert.match(refused.hint, /allow-list/);
  assert.equal((await tools.claim({ agent: A, issue: "SHOP-2" })).ok, true);
  assert.equal((await tools.list_available({ agent: B, project: "SHOP" })).reason, "not_allowed");
  assert.equal((await tools.claim({ agent: B, issue: "OTHER-1" })).ok, true, "the list is per project");
});

test("messages: sent, delivered, redelivered until acknowledged; ids can be a comma list", async () => {
  const { tools, advance } = setup();
  await tools.send({ agent: A, to: B, kind: "task", body: "please review SHOP-1", issue: "shop-1" });
  const first = await tools.inbox({ agent: B });
  assert.equal(first.messages.length, 1);
  assert.match(first.hint, /Do not poll/);
  assert.equal((await tools.inbox({ agent: B })).messages.length, 0);
  advance(6 * 60_000);
  const again = await tools.inbox({ agent: B, kinds: "task,context" });
  assert.equal(again.messages.length, 1);
  assert.deepEqual(await tools.ack({ agent: B, ids: again.messages[0].id }), { ok: true, acked: 1 });
  advance(6 * 60_000);
  assert.equal((await tools.inbox({ agent: B })).messages.length, 0);
  assert.equal((await tools.send({ agent: A, to: "Nope!", body: "x" })).reason, "bad_agent_name");
});

test("notes: the handoff note passes between agents and a stale write is refused", async () => {
  const { tools } = setup();
  const w1 = await tools.note_set({ agent: A, issue: "SHOP-1", key: "handoff", body: "API done, UI left", ifVersion: 0 });
  assert.equal(w1.ok, true);
  const read = await tools.note_get({ agent: B, issue: "SHOP-1", key: "handoff" });
  assert.equal(read.note.body, "API done, UI left");
  assert.equal(read.version, 1);
  assert.equal((await tools.note_set({ agent: B, issue: "SHOP-1", key: "handoff", body: "mine", ifVersion: 0 })).reason, "version_conflict");
  assert.equal((await tools.note_set({ agent: B, issue: "SHOP-1", key: "handoff", body: "mine", ifVersion: 1 })).ok, true);
});

test("peers shows who holds what", async () => {
  const { tools } = setup();
  await tools.whoami({ agent: B });
  await tools.claim({ agent: A, issue: "SHOP-1" });
  const r = await tools.peers({ agent: A });
  assert.deepEqual(r.peers.find((p) => p.name === A).holding, ["SHOP-1"]);
  assert.equal(r.claims.length, 1);
});

test("a thrown error becomes a readable result, not a crash", async () => {
  const { tools, fake } = setup();
  fake.request = async () => { throw new Error("network down"); };
  const rt = buildRuntime({ kvsApi, route, requestJira: async () => { throw new Error("network down"); } });
  const r = await rt.tools.list_available({ agent: A, project: "SHOP" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "internal_error");
  assert.match(r.message, /network down/);
});

test("Forge's first-time 'Authentication Required' becomes a clear instruction for the human", async () => {
  for (const make of [() => new Error("Authentication Required"), () => Object.assign(new Error("denied"), { status: 401 })]) {
    const rt = buildRuntime({ kvsApi, route, requestJira: async () => { throw make(); } });
    const r = await rt.tools.list_available({ agent: A, project: "SHOP" });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "authorization_required");
    assert.match(r.fix, /Mutex panel/);
    assert.match(r.fix, /Allow access/);
  }
  // an ordinary failure is still reported as itself
  const rt = buildRuntime({ kvsApi, route, requestJira: async () => { throw new Error("network down"); } });
  assert.equal((await rt.tools.list_available({ agent: A, project: "SHOP" })).reason, "internal_error");
});

test("the review status can be renamed with a Forge variable", async () => {
  installWireFake({ schemas: [ENTITY_SCHEMA] });
  const jira = createFakeJira({
    issues: [{ key: "SHOP-8", summary: "Custom workflow", labels: ["agent-ready"], status: "To Do" }],
    workflow: { "To Do": ["In Progress"], "In Progress": ["Testing"], Testing: ["Done"], Done: [] },
  });
  const statuses = statusesFromEnv({ MUTEX_STATUS_IN_REVIEW: "  Testing  " });
  assert.deepEqual(statuses, { inReview: "Testing" });
  const rt = buildRuntime({ kvsApi, route, requestJira: jira.request, jiraConfig: { statuses } });
  await rt.tools.claim({ agent: A, issue: "SHOP-8" });
  const r = await rt.tools.complete({ agent: A, issue: "SHOP-8", summary: "done" });
  assert.equal(r.jira.transition.ok, true);
  assert.equal(jira.db.get("SHOP-8").status, "Testing");
});

test("status variables ignore empty and absurd values", () => {
  assert.deepEqual(statusesFromEnv({}), {});
  assert.deepEqual(statusesFromEnv({ MUTEX_STATUS_DONE: "   " }), {});
  assert.deepEqual(statusesFromEnv({ MUTEX_STATUS_DONE: "x".repeat(61) }), {});
  assert.deepEqual(statusesFromEnv({ MUTEX_STATUS_IN_PROGRESS: "Doing", MUTEX_STATUS_DONE: "Finished" }), { inProgress: "Doing", done: "Finished" });
});
