// Mutex core: exclusive claims with leases, acknowledged messages and shared notes for AI agents working on Jira issues.
// No Forge imports. Everything goes through a versioned store (see store.js), so it can be tested anywhere
// and the Forge adapter only has to implement that one small interface.

const ISSUE_RE = /^[A-Z][A-Z0-9_]+-\d+$/;
export const AGENT_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const NOTE_KEY_RE = /^[a-z0-9:_.-]{1,64}$/i;
const KINDS = new Set(["message", "task", "context"]);
const CLAIMABLE_AFTER = new Set(["released", "sent_back", "stale"]);

export const normalizeIssueKey = (issue) => {
  const key = String(issue ?? "").trim().toUpperCase();
  return ISSUE_RE.test(key) ? key : null;
};

export function createMutex({
  store,
  now = () => Date.now(),
  leaseMs = 15 * 60_000,
  redeliverMs = 5 * 60_000,
  maxBody = 20_000,
  allowedAgents = null, // null = any valid name; otherwise the only agents that may act
} = {}) {
  if (!store) throw new Error("store is required");
  const allow = allowedAgents ? new Set(allowedAgents) : null;
  let seq = 0;
  const pad = (n) => String(n).padStart(13, "0");
  const newId = () => `${pad(now())}-${(++seq).toString(36).padStart(4, "0")}${Math.random().toString(36).slice(2, 6)}`;
  const bad = (reason, extra = {}) => ({ ok: false, reason, ...extra });
  const claimKey = (issue) => `claim:${issue}`;

  function checkAgent(agent) {
    if (typeof agent !== "string" || !AGENT_RE.test(agent)) return bad("bad_agent_name");
    if (allow && !allow.has(agent)) return bad("not_allowed", { agent });
    return null;
  }
  const normIssue = normalizeIssueKey;

  async function event(type, data = {}) {
    const ts = now();
    // keyed by issue first, so one issue's history is a cheap prefix scan and the log never needs a full read
    await store.put(`evt:${data.issue ?? "-"}:${pad(ts)}:${newId()}`, { type, ts, ...data });
  }

  async function touch(agent, harness) {
    const cur = await store.get(`agent:${agent}`);
    await store.put(`agent:${agent}`, {
      name: agent,
      harness: harness ?? cur?.value.harness ?? null,
      firstSeen: cur?.value.firstSeen ?? now(),
      lastSeen: now(),
    });
  }

  // ---- messages -----------------------------------------------------------------------------------------
  async function deliver({ from, to, kind = "message", issue = null, body, replyTo = null }) {
    if (!KINDS.has(kind)) return bad("bad_kind");
    if (typeof body !== "string" || body.length === 0) return bad("empty_body");
    if (body.length > maxBody) return bad("too_long", { max: maxBody });
    const id = newId();
    await store.put(`msg:${to}:${id}`, { id, from, to, kind, issue, body, replyTo, createdAt: now(), deliveredAt: null, deliveries: 0, ackedAt: null });
    await event("message", { from, to, kind, issue, id });
    return { ok: true, id };
  }

  async function send({ from, to, kind = "message", issue = null, body, replyTo = null, harness }) {
    const a = checkAgent(from);
    if (a) return a;
    const r = checkAgent(to);
    if (r) return r;
    const key = issue ? normIssue(issue) : null;
    if (issue && !key) return bad("bad_issue");
    await touch(from, harness);
    return deliver({ from, to, kind, issue: key, body, replyTo });
  }

  // Returns undelivered messages, plus ones delivered but never acknowledged for redeliverMs (at-least-once).
  async function inbox(agent, { kinds = null, limit = 20, harness } = {}) {
    const a = checkAgent(agent);
    if (a) return a;
    await touch(agent, harness);
    const t = now();
    const out = [];
    for (const row of await store.list(`msg:${agent}:`)) {
      const m = row.value;
      if (m.ackedAt) continue;
      if (kinds && !kinds.includes(m.kind)) continue;
      if (m.deliveredAt && t - m.deliveredAt < redeliverMs) continue;
      const updated = { ...m, deliveredAt: t, deliveries: m.deliveries + 1 };
      const res = await store.put(row.key, updated, { ifVersion: row.version });
      if (!res.ok) continue; // another call took it first
      out.push(updated);
      if (out.length >= limit) break;
    }
    return { ok: true, messages: out };
  }

  async function ack(agent, ids) {
    const a = checkAgent(agent);
    if (a) return a;
    let acked = 0;
    for (const id of ids ?? []) {
      const cur = await store.get(`msg:${agent}:${id}`);
      if (!cur || cur.value.ackedAt) continue;
      const res = await store.put(`msg:${agent}:${id}`, { ...cur.value, ackedAt: now() }, { ifVersion: cur.version });
      if (res.ok) acked++;
    }
    return { ok: true, acked };
  }

  async function unread(agent) {
    const rows = await store.list(`msg:${agent}:`);
    return rows.filter((r) => !r.value.ackedAt).length;
  }

  // ---- claims -------------------------------------------------------------------------------------------
  async function claim(issueRaw, agent, { harness } = {}) {
    const a = checkAgent(agent);
    if (a) return a;
    const issue = normIssue(issueRaw);
    if (!issue) return bad("bad_issue");
    await touch(agent, harness);
    for (let attempt = 0; attempt < 4; attempt++) {
      const cur = await store.get(claimKey(issue));
      const c = cur?.value ?? null;
      const t = now();
      if (c) {
        if (c.state === "claimed" && c.leaseUntil > t) {
          if (c.owner !== agent) return bad("held", { holder: c.owner, leaseUntil: c.leaseUntil });
          const renewed = { ...c, leaseUntil: t + leaseMs };
          const r = await store.put(claimKey(issue), renewed, { ifVersion: cur.version });
          if (r.ok) return { ok: true, claim: renewed, renewed: true };
          continue;
        }
        if (c.state === "submitted") return bad("in_review", { holder: c.owner });
        if (c.state === "on_hold") return bad("on_hold", { by: c.heldBy, note: c.holdReason ?? null });
        if (c.state === "accepted") return bad("accepted", { by: c.acceptedBy });
      }
      const from = c && (c.state === "claimed" || c.state === "stale") && c.owner !== agent ? c.owner : null;
      const next = {
        issue, owner: agent, state: "claimed", claimedAt: t, leaseUntil: t + leaseMs,
        attempts: (c?.attempts ?? 0) + 1, previousOwner: from ?? c?.previousOwner ?? null,
      };
      const r = await store.put(claimKey(issue), next, { ifVersion: cur ? cur.version : 0 });
      if (!r.ok) continue; // lost the race: loop, re-read, and report who holds it
      await event(from ? "takeover" : "claimed", { issue, agent, from });
      if (from) await deliver({ from: "mutex", to: from, kind: "context", issue, body: `Your lease on ${issue} expired and ${agent} took it over.` });
      return { ok: true, claim: next, takenOverFrom: from };
    }
    return bad("contended");
  }

  async function ownedClaim(issueRaw, agent) {
    const a = checkAgent(agent);
    if (a) return { err: a };
    const issue = normIssue(issueRaw);
    if (!issue) return { err: bad("bad_issue") };
    const cur = await store.get(claimKey(issue));
    const c = cur?.value ?? null;
    // the owner may still act on an expired lease if nobody has taken the issue over yet
    if (!c || c.owner !== agent || !(c.state === "claimed" || c.state === "stale")) {
      return { err: bad("lost_claim", { holder: c?.owner ?? null, state: c?.state ?? null }) };
    }
    return { issue, cur, c };
  }

  async function heartbeat(issueRaw, agent) {
    for (let i = 0; i < 3; i++) {
      const o = await ownedClaim(issueRaw, agent);
      if (o.err) return o.err;
      const next = { ...o.c, state: "claimed", leaseUntil: now() + leaseMs };
      const r = await store.put(claimKey(o.issue), next, { ifVersion: o.cur.version });
      if (r.ok) return { ok: true, claim: next };
    }
    return bad("contended");
  }

  async function release(issueRaw, agent) {
    const o = await ownedClaim(issueRaw, agent);
    if (o.err) return o.err;
    const r = await store.put(claimKey(o.issue), { ...o.c, state: "released" }, { ifVersion: o.cur.version });
    if (!r.ok) return bad("contended");
    await event("released", { issue: o.issue, agent });
    return { ok: true };
  }

  async function complete(issueRaw, agent, { summary, evidence = [] } = {}) {
    const o = await ownedClaim(issueRaw, agent);
    if (o.err) return o.err;
    if (typeof summary !== "string" || summary.trim() === "") return bad("summary_required");
    if (summary.length > maxBody) return bad("too_long", { max: maxBody });
    const ev = (Array.isArray(evidence) ? evidence : [evidence]).slice(0, 20).map((e) => String(e).slice(0, 500));
    const next = { ...o.c, state: "submitted", submittedAt: now(), summary };
    const r = await store.put(claimKey(o.issue), next, { ifVersion: o.cur.version });
    if (!r.ok) return bad("contended");
    await store.put(`note:${o.issue}:result`, { body: summary, evidence: ev, author: agent, updatedAt: now() });
    await event("submitted", { issue: o.issue, agent, evidence: ev.length });
    return { ok: true, claim: next };
  }

  // ---- human decisions ----------------------------------------------------------------------------------
  async function withClaim(issueRaw, fn) {
    const issue = normIssue(issueRaw);
    if (!issue) return bad("bad_issue");
    for (let i = 0; i < 3; i++) {
      const cur = await store.get(claimKey(issue));
      const out = await fn(issue, cur);
      if (out !== "retry") return out;
    }
    return bad("contended");
  }

  const accept = (issueRaw, by) => withClaim(issueRaw, async (issue, cur) => {
    if (!cur || cur.value.state !== "submitted") return bad("not_submitted", { state: cur?.value.state ?? null });
    const next = { ...cur.value, state: "accepted", acceptedBy: by, acceptedAt: now() };
    if (!(await store.put(claimKey(issue), next, { ifVersion: cur.version })).ok) return "retry";
    await event("accepted", { issue, by });
    return { ok: true, claim: next };
  });

  const sendBack = (issueRaw, by, reason) => withClaim(issueRaw, async (issue, cur) => {
    if (!cur || cur.value.state !== "submitted") return bad("not_submitted", { state: cur?.value.state ?? null });
    const next = { ...cur.value, state: "sent_back", sentBackBy: by, sentBackReason: reason ?? null };
    if (!(await store.put(claimKey(issue), next, { ifVersion: cur.version })).ok) return "retry";
    await event("sent_back", { issue, by, reason });
    await deliver({ from: "mutex", to: cur.value.owner, kind: "context", issue, body: `Sent back by ${by}: ${reason || "no reason given"}` });
    return { ok: true, claim: next };
  });

  const hold = (issueRaw, by, reason) => withClaim(issueRaw, async (issue, cur) => {
    if (cur?.value.state === "accepted") return bad("accepted");
    if (cur?.value.state === "on_hold") return { ok: true, claim: cur.value };
    const base = cur?.value ?? { issue, owner: null, attempts: 0 };
    const next = { ...base, state: "on_hold", heldFrom: base.state ?? null, heldBy: by, holdReason: reason ?? null };
    if (!(await store.put(claimKey(issue), next, { ifVersion: cur ? cur.version : 0 })).ok) return "retry";
    await event("hold", { issue, by, reason });
    return { ok: true, claim: next };
  });

  const unhold = (issueRaw, by) => withClaim(issueRaw, async (issue, cur) => {
    if (!cur || cur.value.state !== "on_hold") return bad("not_on_hold");
    const next = { ...cur.value, state: "released" };
    if (!(await store.put(claimKey(issue), next, { ifVersion: cur.version })).ok) return "retry";
    await event("unhold", { issue, by });
    return { ok: true, claim: next };
  });

  const forceRelease = (issueRaw, by) => withClaim(issueRaw, async (issue, cur) => {
    const c = cur?.value;
    if (!c || !["claimed", "stale", "submitted"].includes(c.state)) return bad("nothing_to_release", { state: c?.state ?? null });
    const next = { ...c, state: "released" };
    if (!(await store.put(claimKey(issue), next, { ifVersion: cur.version })).ok) return "retry";
    await event("force_release", { issue, by, owner: c.owner });
    if (c.owner) await deliver({ from: "mutex", to: c.owner, kind: "context", issue, body: `${by} released your claim on ${issue}.` });
    return { ok: true, claim: next };
  });

  // ---- housekeeping and views ---------------------------------------------------------------------------
  async function sweep() {
    const expired = [];
    for (const row of await store.list("claim:")) {
      const c = row.value;
      if (c.state === "claimed" && c.leaseUntil <= now()) {
        const r = await store.put(row.key, { ...c, state: "stale" }, { ifVersion: row.version });
        if (r.ok) {
          expired.push(c.issue);
          await event("lease_expired", { issue: c.issue, agent: c.owner });
        }
      }
    }
    return expired;
  }

  async function listAvailable(issues) {
    const out = [];
    for (const raw of issues ?? []) {
      const issue = normIssue(raw);
      if (!issue) continue;
      const cur = await store.get(claimKey(issue));
      const c = cur?.value;
      if (!c || CLAIMABLE_AFTER.has(c.state) || (c.state === "claimed" && c.leaseUntil <= now())) out.push(issue);
    }
    return out;
  }

  async function overview() {
    const t = now();
    return (await store.list("claim:")).map(({ value: c }) => ({
      ...c,
      leaseActive: c.state === "claimed" && c.leaseUntil > t,
      secondsLeft: c.state === "claimed" ? Math.max(0, Math.round((c.leaseUntil - t) / 1000)) : null,
    }));
  }

  async function peers({ activeWithinMs = 10 * 60_000 } = {}) {
    const claims = await overview();
    const out = [];
    for (const { value: p } of await store.list("agent:")) {
      out.push({
        ...p,
        active: now() - p.lastSeen <= activeWithinMs,
        holding: claims.filter((c) => c.owner === p.name && c.state === "claimed").map((c) => c.issue),
        unread: await unread(p.name),
      });
    }
    return out;
  }

  async function noteSet(issueRaw, key, body, author, { ifVersion } = {}) {
    const issue = normIssue(issueRaw);
    if (!issue) return bad("bad_issue");
    if (!NOTE_KEY_RE.test(String(key))) return bad("bad_note_key");
    if (typeof body !== "string" || body.length > maxBody) return bad("too_long", { max: maxBody });
    const r = await store.put(`note:${issue}:${key}`, { body, author, updatedAt: now() }, { ifVersion });
    return r.ok ? { ok: true, version: r.version } : bad("version_conflict", { version: r.version });
  }

  async function noteGet(issueRaw, key) {
    const issue = normIssue(issueRaw);
    if (!issue) return bad("bad_issue");
    const cur = await store.get(`note:${issue}:${key}`);
    return { ok: true, note: cur ? cur.value : null, version: cur?.version ?? 0 };
  }

  async function events({ issue = null, limit = 50 } = {}) {
    const key = issue ? normIssue(issue) : null;
    if (issue && !key) return [];
    const rows = (await store.list(key ? `evt:${key}:` : "evt:")).map((r) => r.value);
    rows.sort((a, b) => a.ts - b.ts);
    return rows.slice(-limit);
  }

  async function whoami(agent, { harness } = {}) {
    const a = checkAgent(agent);
    if (a) return a;
    await touch(agent, harness);
    return { ok: true, agent, unread: await unread(agent), leaseMs };
  }

  return {
    whoami, peers, claim, heartbeat, release, complete, send, inbox, ack, unread,
    noteSet, noteGet, events, overview, listAvailable, sweep,
    accept, sendBack, hold, unhold, forceRelease,
  };
}
