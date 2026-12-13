// Resolver functions behind the issue panel (called from the UI Kit front end through @forge/bridge `invoke`).
// `context.accountId` is the signed-in person. Not an agent, not a self-declared name.
import ResolverModule from "@forge/resolver";
import { buildPanelModel } from "./panel-model.js";

// Plain Node ESM hands us the CommonJS exports object; the Forge bundler hands us the class. Accept both.
const Resolver = ResolverModule.default ?? ResolverModule;

const ACTIONS = new Set(["accept", "sendBack", "hold", "unhold", "forceRelease"]);

export function createPanelDefinitions({ getHuman, whoIs = async (ctx) => ctx?.accountId ?? "unknown-user" }) {
  const resolver = new Resolver();

  resolver.define("load", async ({ payload, context }) => {
    const human = getHuman();
    const view = await human.view(payload?.issue);
    return view.ok ? { ok: true, model: buildPanelModel(view) } : view;
  });

  resolver.define("act", async ({ payload, context }) => {
    const { issue, action, reason } = payload ?? {};
    if (!ACTIONS.has(action)) return { ok: false, reason: "unknown_action" };
    const human = getHuman();
    const by = await whoIs(context);
    const result = action === "accept" || action === "unhold" || action === "forceRelease" ? await human[action](issue, by) : await human[action](issue, by, reason);
    const view = await human.view(issue);
    return { ...result, model: view.ok ? buildPanelModel(view) : null };
  });

  resolver.define("saveAllowList", async ({ payload, context }) => {
    const human = getHuman();
    const result = await human.setAllowList(payload?.project, payload?.agents, await whoIs(context));
    const view = payload?.issue ? await human.view(payload.issue) : null;
    return { ...result, model: view?.ok ? buildPanelModel(view) : null };
  });

  return resolver.getDefinitions();
}
