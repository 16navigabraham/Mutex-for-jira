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

// Demo and testing: `forge variables set MUTEX_LEASE_SECONDS 90` shortens the lease so expiry can be shown live.
// Out-of-range or non-numeric values are ignored (30 seconds to 4 hours are accepted).
export function leaseFromEnv(env = {}) {
  const n = Number(env.MUTEX_LEASE_SECONDS);
  return Number.isFinite(n) && n >= 30 && n <= 4 * 3600 ? Math.round(n * 1000) : LEASE_MS;
}

// Workflows differ: a project may have no status called "In Review". Set a Forge variable to the name it does have, e.g.
//   forge variables set -e production MUTEX_STATUS_IN_REVIEW "Testing"   (then forge deploy)
// MUTEX_STATUS_IN_PROGRESS and MUTEX_STATUS_DONE work the same way. Empty or very long values are ignored.
export function statusesFromEnv(env = {}) {
  const pick = (name) => { const v = String(env[name] ?? "").trim(); return v && v.length <= 60 ? v : null; };
  const out = {};
  const inProgress = pick("MUTEX_STATUS_IN_PROGRESS");
  const inReview = pick("MUTEX_STATUS_IN_REVIEW");
  const done = pick("MUTEX_STATUS_DONE");
  if (inProgress) out.inProgress = inProgress;
  if (inReview) out.inReview = inReview;
  if (done) out.done = done;
  return out;
}

export function buildRuntime({ kvsApi, requestJira, route, now = () => Date.now(), jiraConfig = {}, leaseMs = LEASE_MS }) {
  const store = createForgeStore({ api: kvsApi });
  const mutex = createMutex({ store, now, leaseMs });
  const jira = createJira({ request: requestJira, route, config: jiraConfig });
  const tools = createTools({ mutex, store, jira, now });
  const human = createHuman({ mutex, store, jira, now });
  return { store, mutex, jira, tools, human };
}
