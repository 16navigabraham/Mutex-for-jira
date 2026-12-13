// The twelve MCP tools. Each is a plain async function (payload) -> JSON, so tests call them directly and
// src/index.js only wires real Forge APIs around them. Agents never mark work Done: `complete` moves the
// issue to In Review and a human accepts it (see human.js).
//
// Identity: the agent name is SELF-DECLARED in every call. Agents sign in to the MCP server as the human,
// and nothing documented tells Forge which client is calling (docs/FORGE_NOTES.md section a). The per-project
// allow-list below limits which declared names may act, nothing more. Do not describe it as authentication.

import { normalizeIssueKey } from "./mutex.js";

const PROJECT_RE = /^[A-Z][A-Z0-9_]+$/;
const HINT_POLL = "Do not poll. Call inbox at task boundaries: before starting, after finishing, and when you are blocked.";

export const allowKey = (project) => `cfg:allow:${project}`;

/**
 * Forge asks each person to approve an app once before it may call Jira on their behalf (the "Allow access"
 * prompt in the Mutex panel). Until then the first Jira call throws "Authentication Required". That is a setup
 * step for a human, not an error in the agent's request, so it gets its own reason and a plain fix.
 */
export function isAuthorizationRequired(err) {
  const text = `${err?.name ?? ""} ${err?.message ?? err ?? ""}`;
  return /authenticat(?:ion|e)\s+required|authori[sz]ation\s+required|requires?\s+(?:user\s+)?(?:consent|authori[sz]ation)|not\s+(?:been\s+)?authori[sz]ed/i.test(text) || err?.status === 401;
}

export function createTools({ mutex, store, jira, now = () => Date.now() }) {
  const bad = (reason, extra = {}) => ({ ok: false, reason, ...extra });
  const projectOf = (issue) => issue.split("-")[0];

  // Per-project allow-list of agent names, set by humans in the issue panel. Not set => any valid name works
  // and every issue-scoped reply says so, so the gap is visible instead of silent.
  async function gate(agent, project) {
    const cfg = await store.get(allowKey(project));
    const list = cfg?.value?.agents ?? [];
    if (list.length === 0) return { warning: `No allow-list is set for project ${project}: any agent name is accepted. A human can set one in the Mutex panel on any ${project} issue.` };
    if (!list.includes(agent)) return { error: bad("not_allowed", { agent, project, allowed: list, hint: `Ask a human to add "${agent}" to the allow-list for ${project} in the Mutex issue panel.` }) };
    return {};
  }

  async function issueScoped(payload, fn) {
    const issue = normalizeIssueKey(payload.issue);
    if (!issue) return bad("bad_issue", { hint: "Use a Jira key such as SHOP-12." });
    const g = await gate(payload.agent, projectOf(issue));
    if (g.error) return g.error;
    const out = await fn(issue);
    return g.warning && out && typeof out === "object" ? { ...out, warning: g.warning } : out;
  }

  const splitList = (v) => (typeof v === "string" ? v.split(/[\n,]/).map((s) => s.trim()).filter(Boolean) : Array.isArray(v) ? v : []);
  function parseEvidence(v) {
    if (typeof v !== "string" || !v.trim()) return [];
    try { const j = JSON.parse(v); if (Array.isArray(j)) return j.map(String); } catch { /* plain text */ }
    return v.split("\n").map((s) => s.trim()).filter(Boolean);
  }

  const tools = {
    async whoami(p) {
      const r = await mutex.whoami(p.agent, { harness: p.harness });
      if (!r.ok) return r;
      return {
        ...r,
        signedInHuman: p.context?.accountId ?? null,
        identityNote: "Your agent name is self-declared and is not authenticated. You act with the signed-in human's Jira permissions.",
        workflow: "list_available -> claim -> (work; heartbeat on long tasks) -> complete. A human accepts or sends it back. You never mark work Done.",
        hint: HINT_POLL,
      };
    },

    async peers(p) {
      const me = await mutex.whoami(p.agent, { harness: p.harness });
      if (!me.ok) return me;
      return { ok: true, peers: await mutex.peers(), claims: await mutex.overview() };
    },

    async list_available(p) {
      const me = await mutex.whoami(p.agent, { harness: p.harness });
      if (!me.ok) return me;
      const project = String(p.project ?? "").trim().toUpperCase();
      if (!PROJECT_RE.test(project)) return bad("bad_project", { hint: "Use the Jira project key, e.g. SHOP." });
      const g = await gate(p.agent, project);
      if (g.error) return g.error;
      const found = await jira.searchCandidates(project, p.limit ?? 50);
      if (!found.ok) return found;
      const free = new Set(await mutex.listAvailable(found.issues.map((i) => i.key)));
      return {
        ok: true, project,
        convention: `Issues in ${project} with the label "${jira.label}" that are not Done and not held by another agent.`,
        issues: found.issues.filter((i) => free.has(i.key)),
        ...(g.warning ? { warning: g.warning } : {}),
      };
    },

    claim: (p) => issueScoped(p, async (issue) => {
      const r = await mutex.claim(issue, p.agent, { harness: p.harness });
      if (!r.ok) return r;
      const out = { ...r, hint: `Call heartbeat before the lease runs out if the work takes long. ${HINT_POLL}` };
      if (!r.renewed) out.jira = await jira.transitionTo(issue, jira.statuses.inProgress);
      return out;
    }),

    heartbeat: (p) => issueScoped(p, (issue) => mutex.heartbeat(issue, p.agent)),
    release: (p) => issueScoped(p, (issue) => mutex.release(issue, p.agent)),

    complete: (p) => issueScoped(p, async (issue) => {
      const evidence = parseEvidence(p.evidence);
      const r = await mutex.complete(issue, p.agent, { summary: p.summary, evidence });
      if (!r.ok) return r;
      const lines = [`Mutex: ${p.agent} submitted this for review.`, "", p.summary, ...(evidence.length ? ["", "Evidence:", ...evidence.map((e) => `- ${e}`)] : [])];
      const comment = await jira.comment(issue, lines.join("\n"));
      // Never Done. A human accepts in the Mutex panel.
      const moved = await jira.transitionTo(issue, jira.statuses.inReview);
      const fix = moved.ok === false && moved.reason === "no_transition"
        ? { fix: `This project's workflow has no status called "${jira.statuses.inReview}". The work is still submitted for review in Mutex. A person can add that status, or set the Forge variable MUTEX_STATUS_IN_REVIEW to one of: ${(moved.available ?? []).join(", ") || "(none reachable)"}.` }
        : {};
      return { ...r, jira: { comment, transition: moved, ...fix }, next: "A human will accept this or send it back with a reason. Call inbox at your next task boundary." };
    }),

    async send(p) {
      const to = p.to;
      return mutex.send({ from: p.agent, to, kind: p.kind || "message", issue: p.issue ? normalizeIssueKey(p.issue) : null, body: p.body, harness: p.harness });
    },

    async inbox(p) {
      const kinds = splitList(p.kinds);
      return { ...(await mutex.inbox(p.agent, { kinds: kinds.length ? kinds : null, limit: p.limit ?? 20, harness: p.harness })), hint: HINT_POLL };
    },

    async ack(p) {
      return mutex.ack(p.agent, splitList(p.ids));
    },

    note_set: (p) => issueScoped(p, (issue) => mutex.noteSet(issue, p.key, p.body, p.agent, p.ifVersion === undefined || p.ifVersion === null ? {} : { ifVersion: p.ifVersion })),
    note_get: (p) => issueScoped(p, (issue) => mutex.noteGet(issue, p.key)),
  };

  // Last line of defence: a thrown error becomes a readable tool result instead of an opaque failure.
  const safe = {};
  for (const [name, fn] of Object.entries(tools)) {
    safe[name] = async (payload = {}) => {
      try {
        return await fn(payload);
      } catch (err) {
        if (isAuthorizationRequired(err)) {
          return bad("authorization_required", {
            tool: name,
            message: "Jira has not yet been told that this person allows Mutex to act for them.",
            fix: "Ask the person to open any Jira issue, open the Mutex panel, and click Allow access (once). Then call this tool again. This is not a fault in your request.",
          });
        }
        return bad("internal_error", { tool: name, message: String(err?.message ?? err).slice(0, 300) });
      }
    };
  }
  return safe;
}
