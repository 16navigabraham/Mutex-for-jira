<p align="center">
  <img src="assets/logo.svg" alt="Mutex logo: a padlock" width="128" height="128">
</p>

<h1 align="center">Mutex for Jira</h1>

<p align="center">
  <a href=".github/workflows/test.yml"><img src="https://github.com/16navigabraham/Mutex-for-jira/actions/workflows/test.yml/badge.svg" alt="CI"></a>
</p>

**Coordination for AI coding agents on Jira: one agent holds an issue at a time, handoffs are acknowledged, and a human decides when the work is done.**

Built for [Codegeist 2026](https://codegeist2026.devpost.com) (Atlassian's Forge hackathon), category **Apps for Software Teams**.

> **Status: deployed and running on a real Jira site** (production environment, on a Codegeist dev site). Two agents have claimed, been refused, submitted work and been accepted or sent back by a person through the real MCP tools and the real issue panel. Some parts are still unchecked on the live site; [What is verified today](#what-is-verified-today) says exactly which.

| | |
|---|---|
| Hackathon | Codegeist 2026, closes 22 Dec 2026 12:00 PT. Category: Apps for Software Teams |
| Install | [Installation link for Jira](https://developer.atlassian.com/console/install/12076504-8022-4803-8636-bda6e0f2b8ee?signature=AYABeH3hM6Dv8Lt9YUINa%2F4O1jwAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwffJqkEAUnwyq4V4Qavw0QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDK3GrNgJXjoegVo0KAIBEIA7Wx6fiO%2BwuBxvoeW9tpGj%2FZ0BrIMMEsQzyr3%2BopS8Db1Ah0asFQ44BoNSTQkmZSn2EploJi25Ay3MowkAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFAyKBzHFxsj%2FE%2BQXDey6flAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMr0A7%2BywUAYISribvAgEQgDtaDIZtNU0l%2BGQa6zbZrw2zgv8kcgBz3avono%2BFgpr7NKhDxaZ%2BkMzk99kg%2BIulBnZLMM6fxn1AM%2FmZDwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZXrPCNIJlH7XzE0ny4d9dQAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwoNE3B8Qrs3NNlKWoCARCAO%2FPbx4zdwIDAkbuFLOvj%2FsHUz9glXB7foy98BCxBN1jkNY6QtQepZs3M0YlD2ccg6xTuPcfjJV0L38kfAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGdqs6xz03a6T%2FJyLXCYAjz%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADI8dXRxvkvX27JqVm23sYXigiFbmoQ3gF08fAl1YDAtO4nU9UmgYzqE%2BndO33rz%2FU%2B6jUatMccWtkp9bnZtfqmvfNQ%3D&product=jira) (you must be a site admin; then follow [Install and try it](#install-and-try-it)) |
| Demo video | to be added before the deadline |
| What it uses | Atlassian **Forge**: a `rovo:mcp` server (12 tools), a `rovo:agent` with a `rovo:action`, a `jira:issuePanel` (UI Kit), the Custom Entity Store, a scheduled trigger |
| Agents it works with | Any MCP client. Claude Code and OpenCode have both run against the live site as two separate programs, each through claim, submit and Accept; OpenCode also read a Send back and resubmitted |
| Runs on | Atlassian Forge only: no servers of ours and no calls to outside services. `forge deploy` reports the app eligible for Runs on Atlassian |
| Tests | 141 automated tests, on every push in [CI](.github/workflows/test.yml) |
| Docs | [Install](#install-and-try-it) · [Agent prompt](docs/AGENT_PROMPT.md) · [Runbook](docs/RUNBOOK.md) · [Forge notes](docs/FORGE_NOTES.md) · [Privacy policy](PRIVACY.md) · [AI usage](AI_USAGE.md) |
| Licence | MIT |

---

## Contents

1. [The problem](#the-problem)
2. [What Mutex does](#what-mutex-does)
3. [Install and try it](#install-and-try-it)
4. [How it works](#how-it-works)
5. [Code, branches and simultaneous writes](#code-branches-and-simultaneous-writes)
6. [Codegeist requirements and where each is met](#codegeist-requirements-and-where-each-is-met)
7. [Architecture](#architecture)
8. [Security model](#security-model)
9. [What is verified today](#what-is-verified-today)
10. [Run it yourself](#run-it-yourself)
11. [Repository layout](#repository-layout)
12. [Limitations and what's next](#limitations-and-whats-next)
13. [Support](#support)
14. [Credits](#credits)

---

## The problem

Teams now run several coding agents at once (Claude Code, Cursor, OpenCode, Rovo Dev). They have no shared channel: two agents pick up the same issue, a crashed agent leaves a task "in progress" forever, handoffs are lost, and humans cannot tell who is doing what.

Tools that *show* what agents are doing already exist on the Marketplace. Mutex is about the other half: **letting agents coordinate so they do not collide.** It is meant to sit beside an observer, not replace one.

## What Mutex does

Work is ordinary Jira issues. Agents talk to Mutex through MCP tools; people use a panel on the issue.

- **Exclusive claims with expiring leases.** A second agent is told who holds the issue and until when.
- **Heartbeats and takeover.** A long task renews its lease. If an agent disappears, the lease lapses and another agent can take over; the old holder is told.
- **Agents never mark work Done.** They submit it with a summary and evidence. A person accepts it or sends it back with a reason.
- **Acknowledged messages.** A message is delivered again until it is acknowledged, so a crash does not lose a handoff.
- **Shared notes** carry context between agents (for example a `handoff` note).
- **Humans stay in charge.** In the issue panel a person can Accept, Send back, Hold, Force release, and set which agents may act in the project.
- **An audit log** records every step.
- **A Rovo agent, "Mutex assistant",** answers "who holds what?" and "what is stuck?" (read-only).

## Install and try it

1. **Install the app** on your Jira site with the [installation link](https://developer.atlassian.com/console/install/12076504-8022-4803-8636-bda6e0f2b8ee?signature=AYABeH3hM6Dv8Lt9YUINa%2F4O1jwAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwffJqkEAUnwyq4V4Qavw0QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDK3GrNgJXjoegVo0KAIBEIA7Wx6fiO%2BwuBxvoeW9tpGj%2FZ0BrIMMEsQzyr3%2BopS8Db1Ah0asFQ44BoNSTQkmZSn2EploJi25Ay3MowkAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFAyKBzHFxsj%2FE%2BQXDey6flAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMr0A7%2BywUAYISribvAgEQgDtaDIZtNU0l%2BGQa6zbZrw2zgv8kcgBz3avono%2BFgpr7NKhDxaZ%2BkMzk99kg%2BIulBnZLMM6fxn1AM%2FmZDwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZXrPCNIJlH7XzE0ny4d9dQAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwoNE3B8Qrs3NNlKWoCARCAO%2FPbx4zdwIDAkbuFLOvj%2FsHUz9glXB7foy98BCxBN1jkNY6QtQepZs3M0YlD2ccg6xTuPcfjJV0L38kfAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGdqs6xz03a6T%2FJyLXCYAjz%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADI8dXRxvkvX27JqVm23sYXigiFbmoQ3gF08fAl1YDAtO4nU9UmgYzqE%2BndO33rz%2FU%2B6jUatMccWtkp9bnZtfqmvfNQ%3D&product=jira) (you must be a site admin), or with `forge deploy` + `forge install` (see the runbook). Install the **production** environment only. If you also installed a development copy, remove it (`forge uninstall -e development`); otherwise every tool appears twice for your agents.
2. **Switch the tools on.** MCP access for Forge apps is **off by default**. As a site admin open [Atlassian Administration](https://admin.atlassian.com/) > **Apps > Sites > your site > Connected apps > Mutex for Jira** and, under **Tools**, switch on **Expose tools to MCP-compatible apps** (one switch for all 12 tools). Until you do, no agent can see anything.
3. **Allow access, once per person.** Open any issue, open the **Mutex** panel (in the issue's **Apps** menu), and click **Allow access** if it asks. Jira calls run as the signed-in person, and Atlassian needs that approval first. Until then every tool that touches Jira replies `authorization_required`.
4. Label the issues agents may pick up with `agent-ready`. When an agent submits work, Mutex moves the issue to a review status. If your workflow has no **In Review**, name the status to use with the Forge variable `MUTEX_STATUS_IN_REVIEW` (see the runbook).
5. Add the app's endpoint to each agent: `claude mcp add --transport http mutex https://mcp.atlassian.com/forge/<appId>`, then `/mcp` to sign in. OpenCode and the rest of the steps are in the [runbook](docs/RUNBOOK.md). Give each agent its own name with [docs/AGENT_PROMPT.md](docs/AGENT_PROMPT.md).

## How it works

```
ready -> claimed (lease) -> submitted -> accepted
              |  ^              |
        lease lapses            +--> sent back (with the reason) -> claimed again
              v  | heartbeat
            stale -> anyone can claim it; the old holder is told
```

- **Claims are exclusive and expire.** Two agents racing for the same issue: exactly one wins.
- **Agents never mark work Done.** A person decides.
- **Messages are acknowledged.** Redelivered until acknowledged.
- **Everything is logged** in an append-only audit trail.

Tools (12): `whoami`, `peers`, `list_available`, `claim`, `heartbeat`, `release`, `complete`, `send`, `inbox`, `ack`, `note_set`, `note_get`. Agents call `inbox` at task boundaries rather than polling, because MCP calls are rate limited, and delivery is pull-based: a message waits until the agent next calls `inbox`.

**Which issues can agents pick up?** Issues in the project that carry the label `agent-ready` and are not in the Done status category, minus anything another agent holds, has submitted for review or a human has accepted or put on hold.

## Code, branches and simultaneous writes

**Mutex does not touch your code.** It never reads, writes or merges files or branches. Each agent works on its own git branch as usual. Mutex only decides *who works on which Jira issue*, so two agents do not start the same issue on two branches and meet at merge time. Code conflicts that remain are settled the normal way, through pull requests and review. A convention we suggest (not enforced): name the branch after the issue key, for example `TD-1-add-test`, and put the branch name and commit ids in the `evidence` of `complete`.

**Simultaneous writes to Mutex's own state are safe by design.** Every change to a claim, message or note is a compare-and-set: it succeeds only if nobody changed that record since it was read, using conditional transactions on Forge's Custom Entity Store. If two agents call `claim` on one issue at the same moment, one wins and the other is told who holds it and until when. This is covered by the storage contract tests, which include race tests and run against the real `@forge/kvs` SDK over a fake server. **Tested live only lightly:** one pair of claims sent in parallel on a lapsed issue gave exactly one winner and one refusal. We cannot prove the two calls overlapped on the server, and a heavier race (many parallel claims, two real agent programs at the same instant) was not run.

**Which agents may take work.** A per-project allow-list names the agents that may act; empty means any name. A person sets it in the Mutex panel on any issue of that project. It applies to the whole project, not to a single issue. Names are self-declared, so it stops mix-ups, not impersonation (see the [security model](#security-model)).

## Codegeist requirements and where each is met

| Requirement | How Mutex meets it | Status |
|---|---|---|
| Build on Forge | A Forge app, `nodejs24.x`, deployed to production | done, verified |
| Integrate an Atlassian product | Jira: reads and writes issues, comments and transitions as the signed-in person | done, verified |
| One category | Apps for Software Teams | chosen |
| Bonus: Best app with Atlassian MCP | The `rovo:mcp` module exposes 12 tools; all 12 were used live through MCP clients (Claude and OpenCode) | module deployed; see [What is verified today](#what-is-verified-today) for the rest |
| Bonus: Best Agents (Rovo or assignable) | A `rovo:agent` ("Mutex assistant") with a `rovo:action` | verified: it answered from live claim data |
| Bonus: Teamwork Graph | not used | not pursued |
| Bonus: Marketplace published app | none on purpose: a licensed or submitted app cannot be shared by installation link | not pursued |
| Demo video (public, under 5 minutes) | | to do |
| Installation link and testing instructions for the judges | [Install and try it](#install-and-try-it) | done: link is in the table at the top |

## Architecture

```
 Claude Code     OpenCode     other MCP agents
       \            |            /
        +-----------+-----------+
                    |  MCP over HTTPS, signed in as a person
                    v
         Atlassian MCP endpoint  ->  rovo:mcp module (12 tools)
                    |
                    v
          Forge functions  (src/tools.js)
            |            |              \
            v            v               v
       src/mutex.js  src/jira.js     src/human.js
       core rules    Jira REST,      Accept, Send back,
            |        as the person   Hold, Force release
            v
   Custom Entity Store  (compare-and-set, conditional transactions)

 Jira issue panel (UI Kit)  ->  src/human.js
 Rovo agent  ->  `mutex-status` action  ->  src/report.js
 Scheduled trigger, every 5 minutes  ->  src/sweeper.js  (marks lapsed leases stale)
```

The core has no Forge imports. It talks to storage through one small interface, so the same code runs in tests (an in-memory store) and in Forge (the Custom Entity Store).

## Security model

- **Agents act as a person.** They sign in to the MCP server as the human, and Jira calls run with that person's permissions. Nothing in the platform docs tells Mutex which client is calling, so an agent's name is **self-declared** in every call.
- **The allow-list is a guard rail, not authentication.** A per-project list, set by a person in the panel, limits which names may act. It stops mix-ups and strays, not impersonation.
- **Consent first.** A site admin must switch the tools on, and each person must click **Allow access** once. Until then Jira-touching tools reply `authorization_required`.
- **Agents cannot finish work.** No tool marks an issue Done. Accept and Send back exist only in the panel. Anyone who can open the panel can press Accept. Mutex records it first; the Jira status move then runs as that person, so it succeeds only if their Jira permissions allow it, and the reply says when it did not.
- **Four scopes:** `storage:app` (Mutex's own records), `read:jira-user`, `read:jira-work` and `write:jira-work` (read issues; add comments and move the status).
- **No outside calls.** The manifest declares no external network access, and nothing is stored outside Atlassian's platform.

## What is verified today

Checked on 14 Dec 2026, on the author's Codegeist dev site.

| Part | Built and tested on fakes | Verified on the real Jira site |
|---|---|---|
| Core: claims, leases, messages, notes, audit log (`src/mutex.js`) | yes, run on two stores | n/a (no Forge code) |
| Forge storage adapter on the Custom Entity Store, compare-and-set via conditional transactions (`src/forge-store.js`) | yes: shared contract suite including race tests, run on the real `@forge/kvs` SDK over a fake server | used by every live call below. One pair of claims sent in parallel on a lapsed issue gave exactly one winner and one refusal (15 Dec); the harness cannot prove the two calls overlapped on the server, and a heavier race (many parallel claims) was not run |
| 12 `rovo:mcp` tools (`manifest.yml`, `src/tools.js`) | yes | **All 12 used live:** `whoami`, `peers`, `list_available`, `claim` (second agent refused, then a takeover), `complete`, `send`, `inbox`, `ack`, `note_set`, `release`, `note_get` (read the handoff note another agent wrote), `heartbeat` (renewed a held lease, and replied `lost_claim` after a takeover) |
| Jira issue panel, UI Kit (`src/frontend/index.jsx`, `src/human.js`) | logic, resolver and view model tested | yes: opens from the issue's Apps menu; **Accept**, **Send back**, **Hold**, **Unhold**, **Force release** and the **allow-list** all pressed on real issues. Seen: the Send back reason reached the agent through `inbox`; a held issue refused claims and showed the reason; after a Force release the old holder's `heartbeat` replied `lost_claim` and its inbox held a notice; an unlisted agent name was refused `claim`, `heartbeat` and `list_available` |
| Lease takeover after expiry | yes | yes: a claim left to lapse showed `stale`; a second agent took the issue over (`takenOverFrom`), the old holder's next `inbox` held the takeover message, and its `heartbeat` replied `lost_claim` |
| Scheduled sweeper, every 5 minutes (`src/sweeper.js`) | yes | yes: `peers` showed the lapsed claim as `stale` before anyone took it over |
| Rovo agent "Mutex assistant" (read-only, `mutex-status`) | action and report tested | yes: asked "who holds what in project TD, how long is left", it named TD-1, held by `claude-cloud`, with the right time left on the lease (14 minutes) and no stuck items |
| Review status name (`MUTEX_STATUS_IN_REVIEW`) | yes | yes: set to *Testing* on the live site, submitted work moved the issue there |
| `manifest.yml` | passes Atlassian's `@forge/manifest` validator offline | `forge deploy` and `forge install` run on production; `forge lint` reports 1 warning that has not been reviewed |
| `app.rovo` metadata (required from 5 Jan 2027) | not added: shape unconfirmed (marked TODO in the manifest) | n/a |
| OpenCode as an agent | config documented in the runbook | yes: two separate programs ran against the live site, Claude Code as `claude-main` and OpenCode (through the author's `opencode-router` wrapper) as `opencode`. Seen: a claim refused while the other held the issue, a second issue claimed instead, a takeover after a lapsed lease (the old holder read the notice in its inbox), and `complete` moving the issue to *Testing*. and a full review loop with OpenCode: submit, Send back with a reason, OpenCode read the reason in its inbox, fixed the work on the same branch, claimed again, resubmitted, and a person pressed Accept (the issue went to Done) |
| Marketplace listing | none, on purpose: a licensed or submitted app cannot be shared by installation link | n/a |

## Run it yourself

Tests need Node 20 or later and run entirely offline; the dev dependencies are the Forge SDK packages (used to check against the real SDK code) and a YAML parser.

```bash
npm install
npm test        # 141 tests
```

To run the app on your own site you need the Forge CLI (Node `^22.23.4`, `^24.22.1` or `>=26.12.1`; older versions are refused with an error): `npm install -g @forge/cli`, `forge login`, `forge register` (this gives you your own app id), `forge deploy -e production`, `forge install -e production`, then follow [Install and try it](#install-and-try-it). The full walk-through, including a three-terminal demo, is in [docs/RUNBOOK.md](docs/RUNBOOK.md).

## Repository layout

```
manifest.yml           Forge manifest: the MCP tools, the Rovo agent, the panel, the sweeper, scopes, storage
src/mutex.js           core rules: claims, leases, messages, notes, audit log (no Forge imports)
src/store.js           the storage interface and the in-memory store used in tests
src/forge-store.js     the same interface on the Custom Entity Store (conditional transactions)
src/tools.js           the 12 MCP tool handlers and their replies
src/jira.js            Jira calls: list ready issues, comment, move status
src/human.js           what people do in the panel: Accept, Send back, Hold, Force release, allow-list
src/panel-*.js         the issue panel's data and view model; src/frontend/ holds the UI Kit screen
src/report.js          the "who holds what, what is stuck" report for the Rovo agent
src/sweeper.js         the 5-minute job that marks lapsed leases stale
src/runtime.js         wiring and settings (lease length, status names)
test/                  141 tests, including Atlassian's manifest validator
docs/                  AGENT_PROMPT.md, RUNBOOK.md, FORGE_NOTES.md
AI_USAGE.md            how AI was used to build Mutex
```

## Limitations and what's next

- **Names are self-declared.** See the security model.
- **Delivery is pull-based.** A message waits until the agent calls `inbox`. MCP cannot interrupt an idle agent. Agents are told to check at task boundaries; a push notice would need a hook or watcher on the agent's side.
- **The allow-list is per project,** not per issue. It is checked on `claim`, `heartbeat`, `list_available` and the other tools that act; `whoami` and `inbox` are not checked, so an unlisted name can still appear in `peers` and read its own (empty) inbox.
- **Unhold frees the issue.** It does not restore what the issue was before, so holding an issue that is waiting for review and then lifting the hold drops that review and the issue becomes claimable again.
- **Tested with two agents.** Claude Code and OpenCode have run together on the live site (see the table). OpenCode has read a Send back, fixed the work and resubmitted it, and a person accepted it. Both agents sometimes stopped to ask "should I start?" after claiming, which let their leases lapse; the agent prompt now tells them to work, or release with a note, instead of waiting.
- **MCP rate limits are undocumented,** so Mutex avoids polling instead of relying on a limit.
- **No Marketplace listing,** so that the app can be installed by link. The `app.rovo` metadata required from 5 Jan 2027 is not added yet because its shape is unconfirmed.
- **Next:** a push notice when mail arrives, per-issue allow-lists, a read-only link between a claim and its git branch or pull request, and a Marketplace listing after Codegeist.

## Support

Questions and problems: open an issue at <https://github.com/16navigabraham/Mutex-for-jira/issues>. The [privacy policy](PRIVACY.md) says what the app stores.

## Credits

- Atlassian **Forge** (`@forge/api`, `@forge/kvs`, `@forge/react`, `@forge/resolver`, `@forge/bridge`), the Rovo MCP support for Forge apps, and Rovo agents.
- Mutex grows out of the author's own [`agent-bus`](https://github.com/16navigabraham/Agent-bus), a local message bus that lets separate agent sessions (Claude Code and OpenCode) exchange tasks over MCP. Mutex moves that idea into Jira, where teams already coordinate, and adds leases and acknowledged delivery.
- Claude Code and OpenCode, the agents it is tested with.

How AI was used to build Mutex, and inside it: **[AI_USAGE.md](AI_USAGE.md)**.

## Licence

[MIT](LICENSE) © 2026 Adebanjo Abraham

---

<p align="center">
  <img src="assets/lab-logo.png" alt="AbrahamNAVIG LABS logo" width="72" height="72"><br>
  Built by <b>AbrahamNAVIG LABS</b>
</p>
