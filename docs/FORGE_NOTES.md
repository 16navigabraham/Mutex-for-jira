# Forge notes: what the docs say

Read on 13 Dec 2026 from developer.atlassian.com. Every claim has its source.
**VERIFIED** = I read it on that page. **ASSUMED** = not stated in the docs; the design must tolerate being wrong.
Docs are Preview in places and change; recheck before the final submission.

Base URL for `/platform/forge/...` paths: `https://developer.atlassian.com`

## (a) `rovo:mcp` and third-party clients

Source: `/platform/forge/manifest-reference/modules/rovo-mcp/` and `/platform/forge/build-a-hello-world-rovo-mcp/`

- VERIFIED: `rovo:mcp` is **Preview**. One `rovo:mcp` module per app. Fields: `key`, `name` (max 30 chars), `tools` (list of **action** keys; each key < 64 chars; at most 50).
- VERIFIED: tools are ordinary `action` modules (`key`, `name`, `function`, `actionVerb`, `description`, `inputs`) backed by a Forge `function`. The same actions can also be given to a `rovo:agent`.
- VERIFIED: tools are usable by Rovo Studio agents **and** can be connected to third-party MCP clients (Preview).
- VERIFIED: external exposure is **off by default**. A site/org admin must go to Atlassian Administration > Apps > Sites > *site* > Connected apps > the app > turn on each tool. Per installation.
  **This is a required install step for judges.** Guide: `https://support.atlassian.com/organization-administration/docs/configure-tools-for-an-external-mcp-server/` (page is client-rendered; I read the developer-site description of it, not the page body).
- VERIFIED: endpoint is per app: `https://mcp.atlassian.com/forge/<appId>` where `<appId>` is the UUID after `ari:cloud:ecosystem::app/` in `manifest.yml`. This is **not** the general Atlassian remote MCP server; Claude Code connects with `claude mcp add --transport http <name> https://mcp.atlassian.com/forge/<appId>` then `/mcp` to sign in.
- VERIFIED: auth is **OAuth 2.1 consent in a browser**: the user picks the site, reviews scopes and tools, approves. Tools run "subject to the invoking user's own permissions on that site".
- VERIFIED: from 5 Jan 2027, apps with `rovo:mcp` must also define `app.rovo` metadata or deployments get blocked. After our deadline, but the manifest should include it if the shape can be confirmed (`/platform/forge/manifest-reference/#rovo`, not yet read: ASSUMED needed later).
- VERIFIED: action handler receives `payload` = the declared inputs plus `payload.context` (`cloudId`, `moduleKey`, and a `jira`/`confluence` object when invoked from a page). Example in the hello-world page.
- VERIFIED (action page): "The `context` contains the user's `accountId`." and inputs "are subject to hallucination", so never use inputs for authorisation. Source: `/platform/forge/manifest-reference/modules/rovo-action/`.
- NOT FOUND: whether the MCP **client** (Claude Code vs OpenCode) is visible to the handler. Nothing documented. => Agent identity must be **self-declared** (an `agent` input), checked against a per-project allow-list, and documented as such. All agents signed in as one human look the same to Forge.
- NOT FOUND: MCP call **rate limits**. => Design: agents call `inbox` at task boundaries, never poll. Keep each tool to few storage calls.
- ASSUMED: whether the `accountId` is present in the MCP path (it is documented for the Rovo action path). Code reads `context.accountId` defensively and does not depend on it.

## (b) `rovo:agent` and `rovo:action`

Sources: `/platform/forge/manifest-reference/modules/rovo-agent/`, `.../rovo-action/`

- VERIFIED agent fields: `key`, `name` (max 30), `description`, `icon`, `prompt` (required), `conversationStarters[]`, `actions[]` (action keys), `skills[]`, `followUpPrompt`.
- VERIFIED action `inputs` types: `string`, `integer`, `number`, `boolean` only. **No arrays or objects.** => `evidence` is a plain string (JSON-encode lists).
- VERIFIED: `actionVerb` is one of `GET`, `CREATE`, `UPDATE`, `DELETE`, `TRIGGER`. Agents triggered by automation rules will not call CREATE/UPDATE/DELETE/TRIGGER actions.
- VERIFIED: action data limit 5 MB. Function returns a string or JSON object.
- VERIFIED: Rovo APIs fall under the Atlassian Acceptable Use Policy, and Atlassian may screen agents.
- Inputs docs list `description` as required in the table, though the structure says optional: **always provide it**.

## (c) Storage: what supports an atomic version-checked write

Sources: `/platform/forge/storage-reference/kvs-transactions/`, `.../entities-transactions/`, `.../entities-api/` (via `/runtime-reference/storage-api-custom-entities/`), `.../entities/`, `.../entities-manifest/`, `.../entities-api-query/`, `/platform/forge/limits-kvs-ce`

- VERIFIED: **plain KVS** transactions (`kvs.transact().set().delete().execute()`) have **no conditions and no check**. Plain `kvs.set` is last-write-wins; its only guard is `keyPolicy: 'FAIL_IF_EXISTS'` (create-if-absent), which also exists on `entity().set`.
- VERIFIED: **Custom Entity Store** transactions are conditional: `kvs.transact().set(key, value, { entityName, conditions: new Filter().and('attr', FilterConditions.equalTo(x)) }).execute()`. All conditions must hold or the whole transaction fails. There is also `.check(key, { entityName, conditions })` (conditions mandatory). Max 25 ops per transaction, each key once, 4 MB payload; counts as one write against rate limits.
- VERIFIED: filter conditions work only on typed attributes (`string`, `integer`, `float`, `boolean`); **`any` attributes are rejected (422)**. `equalTo` supports integer. Integers are 32-bit signed.
- **DESIGN (decided):** one custom entity `mutexrec` with typed attribute `version` (integer) and `data` (type `any`). Compare-and-set = `transact().set(key, {version: n+1, ...}, { entityName, conditions: version == n })`. Create (ifVersion 0) = `entity().set(key, ..., { keyPolicy: 'FAIL_IF_EXISTS' })`. Both are documented atomic primitives.
- ASSUMED: what a failed condition throws (error class/message are not documented). The adapter therefore treats **any error from the transaction as "maybe lost"**: it re-reads the key with `get`; if the version moved, it returns `{ok:false}`; if not, it rethrows. This is correct whatever the error shape is.
- ASSUMED: a transaction condition on a key that does not exist fails (so it cannot be used to create). Not relied on: creation uses FAIL_IF_EXISTS.
- VERIFIED: `entity().get` is **strictly consistent**; `entity().query` is **eventually consistent** (`/platform/forge/storage-reference/entities/`, "Data consistency"). => `claim` correctness depends only on `get` + conditional write. `list`-based reads (`list_available`, `overview`, `inbox`, `sweep`) may be briefly stale; acceptable, and `inbox` re-checks each row with its version-checked write.
- VERIFIED: queries run on a declared **index**; max 7 indexes/entity, 50 attributes. Default page 10 rows, max 100 (`limit`), cursor-based. `where` on the index range supports `beginsWith` for strings. Cursors may be unstable if persisted: do not store them.
- **DESIGN:** index `by-ns` with partition `[ns]` and range `[k]`, where `ns` = first segment of the key (`claim`, `msg`, `evt`, `note`, `agent`) and `k` = full key. `list(prefix)` = query partition `ns(prefix)` with `where(k beginsWith prefix)`, following cursors.
- VERIFIED limits: value 240 KiB, key length 500, key regex `/^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/`, object depth 31, per-installation 1000 RPS and 4000 read / 4000 write (10 KB units) per minute. Requests are rounded up to 10 KB.
- VERIFIED: TTL option exists on `set` (max 1 year; deletion lazy, up to 48h). Could cap event growth; not used yet. Events are unbounded for now.
- Scope needed: `storage:app` (VERIFIED, entities-api page).

## (d) `jira:issuePanel` and calling Jira

Sources: `/platform/forge/manifest-reference/modules/jira-issue-panel/`, `/platform/forge/runtime-reference/product-fetch-api/`

- VERIFIED: manifest shape uses `resolver: { function: resolver }` and `render: native` (UI Kit). Extension context includes `issueKey`, `issueId`, `projectKey`, `projectId`, issue type fields. Read with `useProductContext`.
- VERIFIED: `requestJira` is exported from `@forge/api` for calling Jira REST (`asUser()` / `asApp()`). The page lists it; I did **not** read its page for the exact call shape.
- VERIFIED live on the real site (13 to 14 Dec 2026; standard Jira Cloud REST v3, not read in the docs): `GET /rest/api/3/search/jql` for JQL search; `GET /rest/api/3/issue/{key}/transitions` then `POST` with `{transition:{id}}` to move an issue; transitions are looked up **by target status name**, not hard-coded ids. Scopes `read:jira-work`, `write:jira-work`.
- VERIFIED live: `asUser()` in an MCP handler acts as the signed-in human (comments and status moves were made as the person), but only after that person clicks Allow access in the panel; until then it fails with `Authentication Required`. `asApp()` was not needed. Decision: use `asUser()` for transitions so the Jira audit log shows the human who authorised the agent.

## (e) Scheduled triggers

Source: `/platform/forge/manifest-reference/modules/scheduled-trigger/`

- VERIFIED: `interval` is one of `fiveMinute`, `hour`, `day`, `week`. **Minimum is 5 minutes.** Up to 5 triggers per app. First run is about 5 minutes after deploy. Runs have **no user context** (no principal), return value ignored, no retry on error, and there is "a small chance of duplicated invocations" so `sweep()` must be idempotent (it is: version-checked writes).
- VERIFIED: default function timeout 55 s; `timeoutSeconds` up to 900.
- Consequence: a lease can lapse up to ~5 minutes before the sweep marks it stale. Claims also check expiry **at claim time** (core logic), so a takeover never waits for the sweep.

## (f) Installation link and Remote Agents

Sources: `/platform/forge/distribute-your-apps/`, `/platform/forge/manifest-reference/modules/rovo-agent-connector/`

- VERIFIED: deploy to **production** with the CLI first (`/platform/forge/staging-and-production-apps/`), then developer console > the app > **Distribution** > Edit > choose **Sharing** (or *Sharing within organization*) > fill in app details > Save > pick Jira > copy the installation link.
- VERIFIED: the installing user must be a **site admin**. An app that has Marketplace licensing in the manifest or a Marketplace submission **cannot** be shared by link: do not add licensing until after the hackathon.
- VERIFIED: "Generate new link" disables the previous link.
- VERIFIED: `rovo:agentConnector` is for **external agents reached over A2A 1.0** that users assign work to or chat with from Jira (sync timeout 55 s, streaming 900 s, push notifications). That is the opposite direction to Mutex (our agents call us). **Not used.** The `/platform/forge/remote-agents-in-jira/` guide exists but I did not read it end to end.

## (g) Codegeist resources

- NOT READ: `codegeist.devpost.com` is blocked in this environment. Read the rules and resources page yourself and tell me if anything contradicts these notes (especially: whether judges need the installation link, and whether a Marketplace listing is required).

## What changes the design

1. **Storage must be a Custom Entity** (not plain KVS) to get a real compare-and-set. Done in the adapter design above.
2. **Admin step on install**: tools must be switched on under Connected apps before any MCP client can see them. This goes first in the install instructions and the README.
3. **Identity is self-declared.** Nothing documented lets the app tell Claude Code from OpenCode.
4. **Action inputs are scalars only.** `evidence` is a string.
5. **5-minute sweep floor**; takeover relies on expiry-at-claim-time, not on the sweep.
6. **MCP rate limits unknown**: inbox-at-boundaries stays the rule.
7. Eventually consistent `list`: only the correctness-critical paths use `get` + conditional write.

## Marketplace bonus vs installation link

Sources: `/platform/forge/distribute-your-apps/` (read 13 Dec 2026), `/platform/marketplace/listing-forge-apps/` (read 13 Dec 2026).
What the docs say, and nothing more:

- VERIFIED: "Apps that already have a license in the app manifest or have been submitted for listing on Marketplace can't be shared via installation link; in order to share and test these apps, you'll need to copy the app's code, create a new, unlicensed version of the app, and share this version via installation link." (distribute-your-apps)
- VERIFIED: licensing is switched on only by `app.licensing.enabled: true` in the manifest. After deploying it "you won't be able to install the app from the production environment until your Marketplace listing is approved." (listing-forge-apps)
- VERIFIED: the installation link is created by setting the app's distribution to **Sharing** in the developer console; the installing user must be a site admin.
- NOT READ: whether a Codegeist submission requires a Marketplace listing, or what the "Marketplace" stretch prize requires. The Devpost page is blocked from this environment.
- **Decision (until the user decides otherwise):** NO Marketplace listing and NO `app.licensing` in the manifest, so the installation link keeps working for judges. If a listing is wanted later, the docs say to keep a separate, unlicensed copy of the app for link sharing.

## Verified from the SDK source (`@forge/kvs` 2.1.4, installed from npm)

Read directly from `node_modules/@forge/kvs/out` on 13 Dec 2026. Stronger than the docs pages because it is the code that runs.

- VERIFIED: `transact().set(key, value, { entityName, conditions }, options?)` : conditions go in the **third** argument, TTL in the fourth. `conditions` is a `Filter`; `FilterConditions.equalTo(n)` exists. Wire format: `{ and: [ { property, condition: 'EQUAL_TO', values: [n] } ] }`.
- VERIFIED: `entity().get(key)` returns the stored object or `undefined` (`KEY_NOT_FOUND` is mapped to `undefined`).
- VERIFIED: `entity().set(key, value, { keyPolicy: 'FAIL_IF_EXISTS' })`.
- VERIFIED: `entity().query().index(name, { partition: [...] }).where(WhereConditions.beginsWith(x)).limit(n).cursor(c).getMany()` returns `{ results: [{ key, value }], nextCursor }`.
- VERIFIED: errors are `ForgeKvsAPIError` with `code` (string) and `responseDetails.status`. The code for a failed transaction condition is **not** defined anywhere in the SDK. The adapter does not depend on it.
- VERIFIED: the SDK talks to the platform through `global.__forge_fetch__` with paths `/api/v1/entity/get|set|delete|query` and `/api/v1/transaction`. `test/support/wire-forge.js` plays the server on that hook, so tests run the real SDK.
- PARTLY VERIFIED: on the real site every claim, heartbeat, takeover and note used the conditional writes and behaved as designed, one call at a time. STILL ASSUMED (only one pair of parallel claims was tried live, with one winner; see the runbook): the server's behaviour (that a transaction condition really is evaluated atomically against the stored `version`, and that a condition on a missing key does not hold). The docs say transactions are atomic and conditional; that is what the design relies on.

## Verified from the SDK source: panel resolver (`@forge/resolver` 2.0.2, `@forge/react` 12.6.1)

- VERIFIED: `new Resolver().define(key, ({ payload, context }) => ...)` and `resolver.getDefinitions()` is the handler Forge calls as `(({ call: { functionKey, payload }, context }, backendRuntimePayload))`. `context.accountId` is filled from `backendRuntimePayload.principal.accountId`, i.e. the **signed-in human** viewing the panel.
- VERIFIED: `@forge/resolver` is CommonJS; plain Node ESM sees the exports object, so `src/panel-resolver.js` accepts `ResolverModule.default ?? ResolverModule`.
- VERIFIED: UI Kit components used exist in `@forge/react`: `Box Button Heading Inline Lozenge SectionMessage Spinner Stack Strong Text Textfield`, plus `useProductContext` and the default `ForgeReconciler`.
- VERIFIED live (the panel opens on real issues and its buttons work): `useProductContext().extension.issue.key` is the issue key (matches the documented extension context for `jira:issuePanel`); `invoke` from `@forge/bridge` reaches the resolver. `@forge/bridge` cannot be imported outside Jira, so `src/frontend/index.jsx` was never executed in the build environment; it has since been rendered in the real panel.
- VERIFIED live: `GET /rest/api/3/myself` works with scope `read:jira-user` (the panel history shows the person's display name).
- Anyone who can open the panel can press Accept. Jira's own permission to transition the issue (we call as the viewer) is the only gate. The panel says so; stricter control (e.g. only project admins) is not built.

## Verified: the manifest passes Atlassian's own validator (offline)

- VERIFIED: `@forge/manifest` 13.10.0 (the package behind `forge lint`) validates `manifest.yml` offline: `test/forge-validate.test.js` runs it on a temp copy with a throwaway `app.id`, and a negative control proves it rejects a bad `actionVerb`. `forge lint` itself needs a login (checked: "Not logged in"), so run it on your laptop too.
- NOT CONFIRMED: `app.rovo` metadata. That version's schema has no `app.rovo` key, so adding it blind would fail validation. Left as a marked TODO in `manifest.yml`. Re-check after `npm update @forge/manifest`, before 5 Jan 2027 (after the contest deadline).
