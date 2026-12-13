// Builds the whole app from injected parts, so tests can run the exact production wiring on fakes.
//   kvsApi        { kvs, Filter, FilterConditions, WhereConditions }  (the real @forge/kvs in production)
//   requestJira   (route, init) => Response                           (asUser().requestJira in production)
//   route         the @forge/api `route` template tag
import { createForgeStore } from "./forge-store.js";
import { createMutex } from "./mutex.js";
import { createJira } from "./jira.js";
import { createTools } from "./tools.js";
import { createHuman } from "./human.js";

export const LEASE_MS = 15 * 60_000;

export function buildRuntime({ kvsApi, requestJira, route, now = () => Date.now(), jiraConfig = {}, leaseMs = LEASE_MS }) {
  const store = createForgeStore({ api: kvsApi });
  const mutex = createMutex({ store, now, leaseMs });
  const jira = createJira({ request: requestJira, route, config: jiraConfig });
  const tools = createTools({ mutex, store, jira, now });
  const human = createHuman({ mutex, store, jira, now });
  return { store, mutex, jira, tools, human };
}
