// Forge entry point. Everything here is thin glue around real Forge APIs; the behaviour lives in
// runtime.js, tools.js, human.js, panel.js and is tested on fakes. This file itself can only be exercised
// by a real deploy (see docs/RUNBOOK.md). Handler names must match manifest.yml (checked by test/manifest.test.js).
import { kvs, Filter, FilterConditions, WhereConditions } from "@forge/kvs";
import { asUser, route } from "@forge/api";
import { buildRuntime } from "./runtime.js";
import { createPanelDefinitions } from "./panel-resolver.js";

const kvsApi = { kvs, Filter, FilterConditions, WhereConditions };

// Jira calls run as the signed-in human (asUser), so Jira's own audit trail shows who authorised the agent.
function runtime() {
  return buildRuntime({
    kvsApi,
    route,
    requestJira: (r, init) => asUser().requestJira(r, init),
  });
}

const tool = (name) => async (payload) => runtime().tools[name](payload);

export const whoami = tool("whoami");
export const peers = tool("peers");
export const listAvailable = tool("list_available");
export const claim = tool("claim");
export const heartbeat = tool("heartbeat");
export const release = tool("release");
export const complete = tool("complete");
export const send = tool("send");
export const inbox = tool("inbox");
export const ack = tool("ack");
export const noteSet = tool("note_set");
export const noteGet = tool("note_get");

// Issue panel: the viewer's own Jira permissions apply to the transitions (asUser).
export const panel = createPanelDefinitions({
  getHuman: () => runtime().human,
  whoIs: async (ctx) => {
    // Display name for the audit log; falls back to the account id if Jira will not tell us.
    try {
      const res = await asUser().requestJira(route`/rest/api/3/myself`, { headers: { Accept: "application/json" } });
      if (res.ok) return (await res.json()).displayName ?? ctx?.accountId ?? "unknown-user";
    } catch { /* fall through */ }
    return ctx?.accountId ?? "unknown-user";
  },
});
