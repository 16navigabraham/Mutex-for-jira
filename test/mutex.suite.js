import nodeTest from "node:test";
import assert from "node:assert/strict";
import { createMutex } from "../src/mutex.js";

// The whole core behaviour suite, run once per store implementation.
export function runMutexSuite(label, makeStore) {
const test = (title, fn) => nodeTest(`[${label}] ${title}`, fn);

function setup({ store: storeOpts, ...mutexOpts } = {}) {
  let t = 1_800_000_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const store = makeStore(storeOpts);
  const m = createMutex({ store, now: clock.now, leaseMs: 60_000, redeliverMs: 30_000, ...mutexOpts });
  return { m, store, clock };
}
const A = "claude-main";
const B = "opencode";

test("a free issue can be claimed, and a second agent is told who holds it", async () => {
  const { m } = setup();
  const first = await m.claim("shop-12", A);
  assert.equal(first.ok, true);
  assert.equal(first.claim.issue, "SHOP-12");
  const second = await m.claim("SHOP-12", B);
  assert.equal(second.ok, false);
  assert.equal(second.reason, "held");
  assert.equal(second.holder, A);
  assert.ok(second.leaseUntil > 0);
});

test("two agents racing for the same issue: exactly one wins", async () => {
  for (let i = 0; i < 40; i++) {
    // both read before either writes
    const { m } = setup({ store: { beforePut: () => new Promise((r) => setImmediate(r)) } });
    const [x, y] = await Promise.all([m.claim(`RACE-${i + 1}`, A), m.claim(`RACE-${i + 1}`, B)]);
    assert.equal([x, y].filter((r) => r.ok).length, 1, `round ${i}`);
    const loser = [x, y].find((r) => !r.ok);
    assert.equal(loser.reason, "held");
  }
});

test("claiming again as the holder renews the lease instead of failing", async () => {
  const { m, clock } = setup();
  const a = await m.claim("SHOP-1", A);
  clock.advance(30_000);
  const again = await m.claim("SHOP-1", A);
  assert.equal(again.ok, true);
  assert.equal(again.renewed, true);
  assert.ok(again.claim.leaseUntil > a.claim.leaseUntil);
});

test("a heartbeat keeps a claim alive past the original lease", async () => {
  const { m, clock } = setup();
  await m.claim("SHOP-2", A);
  for (let i = 0; i < 4; i++) {
    clock.advance(50_000);
    assert.equal((await m.heartbeat("SHOP-2", A)).ok, true);
  }
  assert.equal((await m.claim("SHOP-2", B)).reason, "held");
});

test("an expired lease can be taken over, and the old holder is told and loses its rights", async () => {
  const { m, clock } = setup();
  await m.claim("SHOP-3", A);
  clock.advance(61_000);
  const taken = await m.claim("SHOP-3", B);
  assert.equal(taken.ok, true);
  assert.equal(taken.takenOverFrom, A);
  assert.equal((await m.heartbeat("SHOP-3", A)).reason, "lost_claim");
  assert.equal((await m.complete("SHOP-3", A, { summary: "done" })).reason, "lost_claim");
  assert.equal((await m.release("SHOP-3", A)).reason, "lost_claim");
  const { messages } = await m.inbox(A);
  assert.equal(messages.length, 1);
  assert.match(messages[0].body, /took it over/);
});

test("the sweeper marks lapsed claims stale; the original holder can still revive one nobody took", async () => {
  const { m, clock } = setup();
  await m.claim("SHOP-4", A);
  clock.advance(61_000);
  assert.deepEqual(await m.sweep(), ["SHOP-4"]);
  assert.deepEqual(await m.sweep(), []); // idempotent
  assert.equal((await m.overview())[0].state, "stale");
  const revived = await m.heartbeat("SHOP-4", A);
  assert.equal(revived.ok, true);
  assert.equal(revived.claim.state, "claimed");
  assert.equal((await m.claim("SHOP-4", B)).reason, "held");
});

test("a stale claim can be taken by someone else", async () => {
  const { m, clock } = setup();
  await m.claim("SHOP-5", A);
  clock.advance(61_000);
  await m.sweep();
  const r = await m.claim("SHOP-5", B);
  assert.equal(r.ok, true);
  assert.equal(r.takenOverFrom, A);
});

test("submit, review and accept: nobody else can claim while it is in review", async () => {
  const { m } = setup();
  await m.claim("SHOP-6", A);
  const done = await m.complete("SHOP-6", A, { summary: "Added retry", evidence: ["test: retry.spec.js passes", "PR #12"] });
  assert.equal(done.ok, true);
  assert.equal(done.claim.state, "submitted");
  assert.equal((await m.claim("SHOP-6", B)).reason, "in_review");
  const note = await m.noteGet("SHOP-6", "result");
  assert.equal(note.note.evidence.length, 2);
  assert.equal((await m.accept("SHOP-6", "reviewer-1")).ok, true);
  assert.equal((await m.claim("SHOP-6", B)).reason, "accepted");
});

test("sent back: the agent is told why and the issue can be claimed again", async () => {
  const { m } = setup();
  await m.claim("SHOP-7", A);
  await m.complete("SHOP-7", A, { summary: "first try" });
  await m.sendBack("SHOP-7", "reviewer-1", "no test for the empty case");
  const { messages } = await m.inbox(A, { kinds: ["context"] });
  assert.equal(messages.length, 1);
  assert.match(messages[0].body, /no test for the empty case/);
  assert.equal((await m.claim("SHOP-7", A)).ok, true);
});

test("completing needs a summary", async () => {
  const { m } = setup();
  await m.claim("SHOP-8", A);
  assert.equal((await m.complete("SHOP-8", A, { summary: "  " })).reason, "summary_required");
});

test("a human hold blocks claims until it is lifted", async () => {
  const { m } = setup();
  await m.claim("SHOP-9", A);
  assert.equal((await m.hold("SHOP-9", "reviewer-1", "waiting for design")).ok, true);
  const blocked = await m.claim("SHOP-9", B);
  assert.equal(blocked.reason, "on_hold");
  assert.equal(blocked.by, "reviewer-1");
  assert.equal((await m.hold("SHOP-9", "reviewer-1")).ok, true); // idempotent
  assert.equal((await m.unhold("SHOP-9", "reviewer-1")).ok, true);
  assert.equal((await m.claim("SHOP-9", B)).ok, true);
});

test("a hold can be placed on an issue nobody has claimed", async () => {
  const { m } = setup();
  assert.equal((await m.hold("SHOP-10", "reviewer-1")).ok, true);
  assert.equal((await m.claim("SHOP-10", A)).reason, "on_hold");
});

test("a human can force-release a claim and the holder is told", async () => {
  const { m } = setup();
  await m.claim("SHOP-11", A);
  assert.equal((await m.forceRelease("SHOP-11", "reviewer-1")).ok, true);
  assert.equal((await m.inbox(A)).messages.length, 1);
  assert.equal((await m.claim("SHOP-11", B)).ok, true);
  assert.equal((await m.forceRelease("SHOP-99", "reviewer-1")).reason, "nothing_to_release");
});

test("release lets another agent in", async () => {
  const { m } = setup();
  await m.claim("SHOP-13", A);
  assert.equal((await m.release("SHOP-13", A)).ok, true);
  assert.equal((await m.claim("SHOP-13", B)).ok, true);
});

test("messages: delivered once, redelivered if never acknowledged, never again once acknowledged", async () => {
  const { m, clock } = setup();
  const sent = await m.send({ from: A, to: B, kind: "task", issue: "SHOP-14", body: "please do the migration" });
  assert.equal(sent.ok, true);
  const first = await m.inbox(B);
  assert.equal(first.messages.length, 1);
  assert.equal(first.messages[0].deliveries, 1);
  assert.equal((await m.inbox(B)).messages.length, 0); // not redelivered yet
  clock.advance(31_000);
  const again = await m.inbox(B);
  assert.equal(again.messages.length, 1); // never acknowledged, so it comes back
  assert.equal(again.messages[0].deliveries, 2);
  assert.equal((await m.ack(B, [again.messages[0].id])).acked, 1);
  clock.advance(120_000);
  assert.equal((await m.inbox(B)).messages.length, 0);
  assert.equal(await m.unread(B), 0);
});

test("inbox only returns the agent's own messages and honours the kind filter", async () => {
  const { m } = setup();
  await m.send({ from: A, to: B, kind: "task", body: "t" });
  await m.send({ from: A, to: B, kind: "context", body: "c" });
  await m.send({ from: B, to: A, kind: "message", body: "for A" });
  const tasks = await m.inbox(B, { kinds: ["task"] });
  assert.deepEqual(tasks.messages.map((x) => x.body), ["t"]);
  const rest = await m.inbox(B);
  assert.deepEqual(rest.messages.map((x) => x.body), ["c"]);
  assert.deepEqual((await m.inbox(A)).messages.map((x) => x.body), ["for A"]);
});

test("two inbox calls at the same moment never hand out the same message twice", async () => {
  const { m } = setup({ store: { beforePut: () => new Promise((r) => setImmediate(r)) } });
  await m.send({ from: A, to: B, body: "only once" });
  const [x, y] = await Promise.all([m.inbox(B), m.inbox(B)]);
  assert.equal(x.messages.length + y.messages.length, 1);
});

test("validation: bad names, bad issues, empty and oversized bodies", async () => {
  const { m } = setup({ maxBody: 50 });
  assert.equal((await m.claim("SHOP-1", "Bad Name!")).reason, "bad_agent_name");
  assert.equal((await m.claim("not-an-issue", A)).reason, "bad_issue");
  assert.equal((await m.send({ from: A, to: B, body: "" })).reason, "empty_body");
  assert.equal((await m.send({ from: A, to: B, body: "x".repeat(51) })).reason, "too_long");
  assert.equal((await m.send({ from: A, to: B, kind: "weird", body: "x" })).reason, "bad_kind");
});

test("the allow-list blocks agents that are not registered", async () => {
  const { m } = setup({ allowedAgents: [A, B] });
  assert.equal((await m.claim("SHOP-1", "intruder")).reason, "not_allowed");
  assert.equal((await m.send({ from: A, to: "intruder", body: "hi" })).reason, "not_allowed");
  assert.equal((await m.claim("SHOP-1", A)).ok, true);
});

test("notes: set, get, and a stale write is refused", async () => {
  const { m } = setup();
  const w1 = await m.noteSet("SHOP-15", "plan", "step 1", A);
  assert.equal(w1.ok, true);
  const got = await m.noteGet("SHOP-15", "plan");
  assert.equal(got.note.body, "step 1");
  assert.equal((await m.noteSet("SHOP-15", "plan", "step 2", B, { ifVersion: got.version })).ok, true);
  assert.equal((await m.noteSet("SHOP-15", "plan", "stale", A, { ifVersion: got.version })).reason, "version_conflict");
  assert.equal((await m.noteGet("SHOP-15", "missing")).note, null);
  assert.equal((await m.noteSet("SHOP-15", "bad key!", "x", A)).reason, "bad_note_key");
});

test("listAvailable hides held, submitted and accepted work but offers free, stale and expired issues", async () => {
  const { m, clock } = setup();
  await m.claim("SHOP-20", A); // held
  await m.claim("SHOP-21", A); await m.complete("SHOP-21", A, { summary: "x" }); // in review
  await m.claim("SHOP-22", A); await m.complete("SHOP-22", A, { summary: "x" }); await m.accept("SHOP-22", "r"); // accepted
  await m.claim("SHOP-23", A); // will expire
  clock.advance(61_000);
  await m.claim("SHOP-20", A); // renewed after expiry
  const list = await m.listAvailable(["SHOP-20", "SHOP-21", "SHOP-22", "SHOP-23", "SHOP-24", "junk"]);
  assert.deepEqual(list, ["SHOP-23", "SHOP-24"]);
});

test("peers shows who is active, what they hold and how much is unread", async () => {
  const { m, clock } = setup();
  await m.claim("SHOP-30", A, { harness: "claude-code" });
  await m.send({ from: A, to: B, body: "hello" });
  const before = await m.peers();
  const a = before.find((p) => p.name === A);
  assert.deepEqual(a.holding, ["SHOP-30"]);
  assert.equal(a.harness, "claude-code");
  assert.equal(before.find((p) => p.name === B)?.unread ?? 1, 1);
  clock.advance(11 * 60_000);
  assert.equal((await m.peers()).find((p) => p.name === A).active, false);
});

test("the audit log records what happened, in order, and can be filtered by issue", async () => {
  const { m, clock } = setup();
  await m.claim("SHOP-40", A);
  clock.advance(1000);
  await m.complete("SHOP-40", A, { summary: "done", evidence: ["e1"] });
  clock.advance(1000);
  await m.accept("SHOP-40", "reviewer-1");
  await m.claim("SHOP-41", B);
  const log = await m.events({ issue: "SHOP-40" });
  assert.deepEqual(log.map((e) => e.type), ["claimed", "submitted", "accepted"]);
  assert.ok((await m.events()).length >= 4);
});

test("whoami registers the agent and reports unread messages", async () => {
  const { m } = setup();
  await m.send({ from: A, to: B, body: "hi" });
  const me = await m.whoami(B, { harness: "opencode" });
  assert.equal(me.ok, true);
  assert.equal(me.unread, 1);
});

}
