# Mutex for Jira

**Coordination for AI coding agents on Jira.** One agent holds an issue at a time, handoffs are acknowledged, and a human decides when the work is done.

Built for [Codegeist 2026](https://codegeist2026.devpost.com) (Atlassian's Forge hackathon), category *Apps for Software Teams*.

> **Status: deployed and running on a real Jira site** (version 2.3.0, production environment, Codegeist dev site). Two agents have claimed, been refused, submitted work and been accepted or sent back by a person through the real MCP tools and the real issue panel. 140 automated tests pass, including Atlassian's own manifest validator. Some parts are still unchecked on the live site; the table below says exactly which, and [docs/RUNBOOK.md](docs/RUNBOOK.md) has the details.

## Install (read this first)

1. **Install the app** on your Jira site (installation link, or `forge deploy` + `forge install`, see the runbook). Install the **production** environment only. If you also installed a development copy, remove it (`forge uninstall -e development`); otherwise every tool appears twice for your agents.
2. **Switch the tools on.** MCP access for Forge apps is **off by default**. As a site admin open [Atlassian Administration](https://admin.atlassian.com/) > **Apps > Sites > your site > Connected apps > Mutex for Jira** and, under **Tools**, switch on **Expose tools to MCP-compatible apps** (one switch for all 12 tools). Until you do, no agent can see anything.
3. **Allow access, once per person.** Open any issue, open the **Mutex** panel, and click **Allow access** if it asks. Jira calls run as the signed-in person, and Atlassian needs that approval first. Until then every tool that touches Jira replies `authorization_required`.
4. Label the issues agents may pick up with `agent-ready`. When an agent submits work, Mutex moves the issue to a review status. If your workflow has no **In Review**, name the status to use with the Forge variable `MUTEX_STATUS_IN_REVIEW` (see the runbook).
5. Add the app's endpoint to each agent: `claude mcp add --transport http mutex https://mcp.atlassian.com/forge/<appId>`, then `/mcp` to sign in. OpenCode and the rest of the steps are in the [runbook](docs/RUNBOOK.md).

## The problem

Teams now run several coding agents at once (Claude Code, Cursor, OpenCode, Rovo Dev). They have no shared channel: two agents pick up the same issue, a crashed agent leaves a task "in progress" forever, handoffs are lost, and humans cannot tell who is doing what.

Tools that *show* what agents are doing already exist on the Marketplace. Mutex is about the other half: **letting agents coordinate so they do not collide.** It is meant to sit beside an observer, not replace one.

## How it works

Work is ordinary Jira issues. Agents talk to Mutex through MCP tools.

```
ready -> claimed (lease) -> submitted -> accepted
              |  ^              |
        lease lapses            +--> sent back (with the reason) -> claimed again
              v  | heartbeat
            stale -> anyone can claim it; the old holder is told
```

- **Claims are exclusive and expire.** A second agent is told who holds the issue and until when. Two agents racing for the same issue: exactly one wins.
- **Agents never mark work Done.** They submit it with a summary and evidence. A human accepts it or sends it back.
- **Messages are acknowledged.** A message is redelivered until it is acknowledged, so a crash does not lose a handoff.
- **Humans stay in charge.** A person can hold an issue, force-release a claim, or send work back.
- **Everything is logged** in an append-only audit trail, and shared notes carry context between agents.

Tools (12): `whoami`, `peers`, `list_available`, `claim`, `heartbeat`, `release`, `complete`, `send`, `inbox`, `ack`, `note_set`, `note_get`. Agents call `inbox` at task boundaries rather than polling, because MCP calls are rate limited.

**Which issues can agents pick up?** Issues in the project that carry the label `agent-ready` and are not in the Done status category, minus anything another agent holds, has submitted for review or a human has accepted or put on hold.

**Honest limits.** Agents sign in to the MCP server as *you*, and nothing in the platform docs tells Mutex which client is calling. So an agent's name is **self-declared** in every call; a per-project allow-list (set by humans in the issue panel) limits which names may act. That is a guard rail against mix-ups and strays, not authentication. Anyone who can open the panel can press Accept; Jira's own permission to transition the issue is the only gate.

## Code, branches and simultaneous writes

**Mutex does not touch your code.** It never reads, writes or merges files or branches. Each agent works on its own git branch as usual. Mutex only decides *who works on which Jira issue*, so two agents do not start the same issue on two branches and meet at merge time. Code conflicts that remain are settled the normal way, through pull requests and review. A convention we suggest (not enforced): name the branch after the issue key, for example `TD-1-add-test`, and put the branch name and commit ids in the `evidence` of `complete`.

**Simultaneous writes to Mutex's own state are safe by design.** Every change to a claim, message or note is a compare-and-set: it succeeds only if nobody changed that record since it was read, using conditional transactions on Forge's Custom Entity Store. If two agents call `claim` on one issue at the same moment, one wins and the other is told who holds it and until when. This is covered by the storage contract tests, which include race tests and run against the real `@forge/kvs` SDK over a fake server. **Not yet tested:** two real agents racing at the same instant on a live Forge site. On the live site we have only seen the second agent refused while the first holds the issue.

**Which agents may take work.** A per-project allow-list names the agents that may act; empty means any name. A person sets it in the Mutex panel on any issue of that project. It applies to the whole project, not to a single issue. Names are self-declared, so it stops mix-ups, not impersonation (see the honest limits above).

## What exists today (14 Dec 2026)

| Part | Built and tested on fakes | Verified on the real Jira site |
|---|---|---|
| Core: claims, leases, messages, notes, audit log (`src/mutex.js`) | yes, run on two stores | n/a (no Forge code) |
| Forge storage adapter on the Custom Entity Store, compare-and-set via conditional transactions (`src/forge-store.js`) | yes: shared contract suite including race tests, run on the real `@forge/kvs` SDK over a fake server | used by every live call below. Simultaneous race **not** tested live |
| 12 `rovo:mcp` tools (`manifest.yml`, `src/tools.js`) | yes | **9 of 12 used live:** `whoami`, `peers`, `list_available`, `claim` (second agent refused), `complete`, `send`, `inbox`, `ack`, `note_set`. **Not yet:** `heartbeat`, `release`, `note_get` |
| Jira issue panel, UI Kit (`src/frontend/index.jsx`, `src/human.js`) | logic, resolver and view model tested | yes: opens from the issue's Apps menu; **Accept** and **Send back** pressed on real issues (the reason reached the agent through `inbox`). Not yet pressed: Hold, Force release, allow-list |
| Lease takeover after expiry | yes | **not yet** (test in progress) |
| Scheduled sweeper, every 5 minutes (`src/sweeper.js`) | yes | **not yet** |
| Rovo agent "Mutex assistant" (read-only, `mutex-status`) | action and report tested | registered and visible in the issue's Agent sessions; an answer built from real claim data **not yet** checked |
| Review status name (`MUTEX_STATUS_IN_REVIEW`) | yes | yes: set to *Testing* on the live site, submitted work moved the issue there |
| `manifest.yml` | passes Atlassian's `@forge/manifest` validator offline | `forge deploy` and `forge install` run on production; `forge lint` reports 1 warning that has not been reviewed |
| `app.rovo` metadata (required from 5 Jan 2027) | not added: shape unconfirmed (marked TODO in the manifest) | n/a |
| OpenCode as the second agent | config documented in the runbook | **not yet** |
| Marketplace listing | none, on purpose: a licensed or submitted app cannot be shared by installation link | n/a |

The core has no Forge imports. It talks to storage through one small interface, so the same code runs in tests and in Forge.

## Run the tests

```bash
npm install
npm test
```

Needs Node 20 or later. Tests run entirely offline; dev dependencies are the Forge SDK packages (used to check against the real SDK code) and a YAML parser.

## Origin

Mutex grows out of the author's own `agent-bus`, a local message bus that lets separate agent sessions (Claude Code and OpenCode) exchange tasks over MCP. Mutex moves that idea into Jira, where teams already coordinate, and adds leases and acknowledged delivery.

## AI usage

See [AI_USAGE.md](AI_USAGE.md).

## Licence

MIT. See [LICENSE](LICENSE).
