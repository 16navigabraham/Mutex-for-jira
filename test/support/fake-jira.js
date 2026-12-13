// A fake Jira Cloud for the handful of REST calls Mutex makes. Strict on purpose: it only understands the
// one JQL shape Mutex builds and refuses anything else, rejects unknown transitions, and honours workflow:
// you can only move along the transitions you are offered. Uses the real `route` from @forge/api.
import { route } from "@forge/api";

export { route };

export function createFakeJira({ issues = [], workflow } = {}) {
  // workflow: status name -> list of status names reachable in one transition
  const wf = workflow ?? {
    "To Do": ["In Progress"],
    "In Progress": ["In Review", "To Do", "Done"],
    "In Review": ["Done", "In Progress"],
    Done: ["In Progress"],
  };
  const doneCategory = new Set(["Done"]);
  const db = new Map(issues.map((i) => [i.key, { summary: "", status: "To Do", labels: [], priority: "Medium", comments: [], history: [], ...i }]));
  const calls = [];
  const res = (status, body) => new Response(status === 204 || body === undefined ? null : JSON.stringify(body), { status });

  async function request(r, init = {}) {
    const url = r.value;
    const method = (init.method ?? "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    let m;
    if (method === "POST" && url === "/rest/api/3/search/jql") {
      const q = /^project = "([A-Z0-9_]+)" AND labels = "([^"]+)" AND statusCategory != Done ORDER BY priority DESC, created ASC$/.exec(body.jql);
      if (!q) return res(400, { errorMessages: [`fake Jira does not understand: ${body.jql}`] });
      const rows = [...db.entries()]
        .filter(([k, i]) => k.startsWith(`${q[1]}-`) && i.labels.includes(q[2]) && !doneCategory.has(i.status))
        .slice(0, body.maxResults)
        .map(([key, i]) => ({ key, fields: { summary: i.summary, status: { name: i.status }, priority: { name: i.priority } } }));
      return res(200, { issues: rows });
    }
    if ((m = /^\/rest\/api\/3\/issue\/([A-Z0-9_]+-\d+)\/transitions$/.exec(url))) {
      const issue = db.get(m[1]);
      if (!issue) return res(404, { errorMessages: ["Issue does not exist"] });
      const options = (wf[issue.status] ?? []).map((to, i) => ({ id: String(i + 1), name: `Go to ${to}`, to: { name: to } }));
      if (method === "GET") return res(200, { transitions: options });
      if (method === "POST") {
        const t = options.find((o) => o.id === body?.transition?.id);
        if (!t) return res(400, { errorMessages: ["Transition is not valid"] });
        issue.history.push({ from: issue.status, to: t.to.name }); issue.status = t.to.name;
        return res(204);
      }
    }
    if ((m = /^\/rest\/api\/3\/issue\/([A-Z0-9_]+-\d+)\/comment$/.exec(url)) && method === "POST") {
      const issue = db.get(m[1]);
      if (!issue) return res(404, {});
      if (body?.body?.type !== "doc" || body.body.version !== 1) return res(400, { errorMessages: ["body must be Atlassian Document Format"] });
      issue.comments.push(body.body.content.map((p) => (p.content ?? []).map((t) => t.text).join("")).join("\n"));
      return res(201, { id: String(issue.comments.length) });
    }
    if ((m = /^\/rest\/api\/3\/issue\/([A-Z0-9_]+-\d+)\?fields=/.exec(url)) && method === "GET") {
      const issue = db.get(m[1]);
      if (!issue) return res(404, {});
      return res(200, { key: m[1], fields: { summary: issue.summary, status: { name: issue.status }, labels: issue.labels } });
    }
    return res(404, { errorMessages: [`fake Jira: no route for ${method} ${url}`] });
  }
  return { request, db, calls };
}
