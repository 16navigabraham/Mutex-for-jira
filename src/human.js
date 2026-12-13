// What a human can do from the Jira issue panel. Agents cannot reach any of this: it is not exposed as an MCP
// tool. `by` is the signed-in person (resolver context), so the audit log names a human, not an agent.
//
// Accept and Send back change Jira too. Mutex decides first (the state machine only allows them on submitted
// work); then Jira is moved as the same person (asUser). If Jira refuses (permissions, workflow), the Mutex
// decision stands and the result says plainly that Jira still needs a manual move.

import { AGENT_RE, normalizeIssueKey } from "./mutex.js";
import { allowKey } from "./tools.js";

const MAX_AGENTS = 20;
const MAX_REASON = 500;

export function createHuman({ mutex, store, jira, now = () => Date.now() }) {
  const bad = (reason, extra = {}) => ({ ok: false, reason, ...extra });

  async function jiraStep(issue, statusName, comment) {
    const commented = comment ? await jira.comment(issue, comment) : null;
    const transition = await jira.transitionTo(issue, statusName);
    return { transition, comment: commented };
  }
  const withJiraNote = (r, j) => (j.transition.ok ? { ...r, jira: j } : { ...r, jira: j, warning: `Saved in Mutex, but Jira did not move the issue (${j.transition.reason}). Move it by hand.` });
  const cleanReason = (r) => String(r ?? "").trim().slice(0, MAX_REASON);

  return {
    async view(issueRaw) {
      const issue = normalizeIssueKey(issueRaw);
      if (!issue) return bad("bad_issue");
      const project = issue.split("-")[0];
      const claimRow = await store.get(`claim:${issue}`);
      const [result, handoff, events, allow, jiraIssue] = await Promise.all([
        mutex.noteGet(issue, "result"),
        mutex.noteGet(issue, "handoff"),
        mutex.events({ issue, limit: 12 }),
        store.get(allowKey(project)),
        jira.getIssue(issue),
      ]);
      return {
        ok: true, issue, project, now: now(),
        claim: claimRow?.value ?? null,
        result: result.note, handoff: handoff.note,
        events,
        allowList: allow?.value?.agents ?? [],
        jiraStatus: jiraIssue.ok ? jiraIssue.status : null,
      };
    },

    async accept(issue, by) {
      const r = await mutex.accept(issue, by);
      if (!r.ok) return r;
      return withJiraNote(r, await jiraStep(r.claim.issue, jira.statuses.done, `Accepted by ${by}.`));
    },

    async sendBack(issue, by, reason) {
      const why = cleanReason(reason);
      if (!why) return bad("reason_required", { hint: "Say what needs to change: the agent reads this." });
      const r = await mutex.sendBack(issue, by, why);
      if (!r.ok) return r;
      return withJiraNote(r, await jiraStep(r.claim.issue, jira.statuses.inProgress, `Sent back by ${by}: ${why}`));
    },

    async hold(issue, by, reason) {
      return mutex.hold(issue, by, cleanReason(reason) || null);
    },
    unhold: (issue, by) => mutex.unhold(issue, by),
    forceRelease: (issue, by) => mutex.forceRelease(issue, by),

    async setAllowList(projectRaw, agents, by) {
      const project = String(projectRaw ?? "").toUpperCase();
      if (!/^[A-Z][A-Z0-9_]+$/.test(project)) return bad("bad_project");
      const list = [...new Set((Array.isArray(agents) ? agents : String(agents ?? "").split(/[\s,]+/)).map((s) => String(s).trim()).filter(Boolean))];
      if (list.length > MAX_AGENTS) return bad("too_many_agents", { max: MAX_AGENTS });
      const invalid = list.filter((n) => !AGENT_RE.test(n));
      if (invalid.length) return bad("bad_agent_name", { invalid, hint: "Names are 2-32 characters: lowercase letters, digits, - or _." });
      const r = await store.put(allowKey(project), { agents: list, updatedBy: by, updatedAt: now() });
      return r.ok ? { ok: true, project, agents: list } : bad("contended");
    },

    // Project-level view: every claim in one project, newest lease first.
    async projectClaims(projectRaw) {
      const project = String(projectRaw ?? "").toUpperCase();
      const all = await mutex.overview();
      return all.filter((c) => c.issue.startsWith(`${project}-`));
    },
  };
}
