// Jira side of Mutex. Everything goes through one injected `request(route, init)` (in production
// asUser().requestJira from @forge/api) and the real `route` template tag, so tests can fake Jira faithfully.
//
// Convention for what agents may pick up (documented for users in the README):
//   the issue has the label `agent-ready` (configurable) and is not in the Done status category.
//   Mutex's own claim state then hides what is held, in review or accepted.
//
// Endpoints used (standard Jira Cloud REST v3; NOT read on developer.atlassian.com in this project, so
// ASSUMED until a real deploy: see docs/FORGE_NOTES.md section d):
//   POST /rest/api/3/search/jql                  { jql, fields, maxResults }
//   GET  /rest/api/3/issue/{key}/transitions
//   POST /rest/api/3/issue/{key}/transitions     { transition: { id } }
//   POST /rest/api/3/issue/{key}/comment         { body: <ADF> }
//   GET  /rest/api/3/issue/{key}?fields=summary,status,labels

export const DEFAULTS = {
  label: "agent-ready",
  statuses: { inProgress: "In Progress", inReview: "In Review", done: "Done" },
};

const PROJECT_RE = /^[A-Z][A-Z0-9_]+$/;
const KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

export function createJira({ request, route, config = {} }) {
  if (!request || !route) throw new Error("request and route are required");
  const label = config.label ?? DEFAULTS.label;
  const statuses = { ...DEFAULTS.statuses, ...(config.statuses ?? {}) };
  const json = { headers: { Accept: "application/json", "Content-Type": "application/json" } };

  async function call(r, init) {
    const res = await request(r, init);
    if (!res.ok) {
      let detail = "";
      try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
      return { ok: false, status: res.status, detail };
    }
    let body = null;
    try { const t = await res.text(); body = t ? JSON.parse(t) : null; } catch { /* no body */ }
    return { ok: true, status: res.status, body };
  }

  const adf = (text) => ({
    type: "doc", version: 1,
    content: String(text).split("\n").map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })),
  });

  return {
    label,
    statuses,
    jqlFor(project) {
      if (!PROJECT_RE.test(project)) throw new Error("bad project key");
      return `project = "${project}" AND labels = "${label}" AND statusCategory != Done ORDER BY priority DESC, created ASC`;
    },

    async searchCandidates(project, limit = 50) {
      const jql = this.jqlFor(project);
      const r = await call(route`/rest/api/3/search/jql`, {
        method: "POST", ...json,
        body: JSON.stringify({ jql, fields: ["summary", "status", "priority"], maxResults: Math.min(Math.max(limit, 1), 100) }),
      });
      if (!r.ok) return { ok: false, reason: "jira_search_failed", status: r.status, detail: r.detail, jql };
      const issues = (r.body?.issues ?? []).map((i) => ({
        key: i.key, summary: i.fields?.summary ?? "", status: i.fields?.status?.name ?? null, priority: i.fields?.priority?.name ?? null,
      }));
      return { ok: true, issues, jql };
    },

    async getIssue(key) {
      if (!KEY_RE.test(key)) return { ok: false, reason: "bad_issue" };
      const r = await call(route`/rest/api/3/issue/${key}?fields=summary,status,labels`, { headers: json.headers });
      if (!r.ok) return { ok: false, reason: "jira_get_failed", status: r.status, detail: r.detail };
      return { ok: true, key, summary: r.body?.fields?.summary ?? "", status: r.body?.fields?.status?.name ?? null, labels: r.body?.fields?.labels ?? [] };
    },

    // Move an issue to the status with this NAME using whichever workflow transition leads there.
    async transitionTo(key, statusName) {
      if (!KEY_RE.test(key)) return { ok: false, reason: "bad_issue" };
      const cur = await this.getIssue(key);
      if (cur.ok && cur.status && cur.status.toLowerCase() === statusName.toLowerCase()) return { ok: true, already: true, status: cur.status };
      const list = await call(route`/rest/api/3/issue/${key}/transitions`, { headers: json.headers });
      if (!list.ok) return { ok: false, reason: "jira_transitions_failed", status: list.status, detail: list.detail };
      const options = list.body?.transitions ?? [];
      const hit = options.find((t) => (t.to?.name ?? "").toLowerCase() === statusName.toLowerCase());
      if (!hit) return { ok: false, reason: "no_transition", wanted: statusName, available: options.map((t) => t.to?.name).filter(Boolean) };
      const done = await call(route`/rest/api/3/issue/${key}/transitions`, { method: "POST", ...json, body: JSON.stringify({ transition: { id: hit.id } }) });
      if (!done.ok) return { ok: false, reason: "jira_transition_failed", status: done.status, detail: done.detail };
      return { ok: true, status: statusName };
    },

    async comment(key, text) {
      if (!KEY_RE.test(key)) return { ok: false, reason: "bad_issue" };
      const r = await call(route`/rest/api/3/issue/${key}/comment`, { method: "POST", ...json, body: JSON.stringify({ body: adf(text) }) });
      return r.ok ? { ok: true } : { ok: false, reason: "jira_comment_failed", status: r.status, detail: r.detail };
    },
  };
}
