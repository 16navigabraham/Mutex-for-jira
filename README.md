# Mutex for Jira

**Coordination for AI coding agents on Jira.** One agent holds an issue at a time, handoffs are acknowledged, and a human decides when the work is done.

Built for [Codegeist 2026](https://codegeist2026.devpost.com) (Atlassian's Forge hackathon), category *Apps for Software Teams*.

> **Status: code complete, not yet deployed or installed by the author.** Everything is built and tested against fakes of the Forge platform and Jira (137 automated tests, including Atlassian's own manifest validator). It has **not** been run in a real Jira yet; see the table below and [docs/RUNBOOK.md](docs/RUNBOOK.md) for exactly what is and is not verified.

## Install (read this first)

1. **Install the app** on your Jira site (installation link, or `forge deploy` + `forge install`, see the runbook).
2. **Switch the tools on.** MCP access for Forge apps is **off by default**. As a site admin open [Atlassian Administration](https://admin.atlassian.com/) > **Apps > Sites > your site > Connected apps > Mutex for Jira** and, under **Tools**, switch on **Expose tools to MCP-compatible apps** (one switch for all 12 tools). Until you do, no agent can see anything.
3. **Allow access, once per person.** Open any issue, open the **Mutex** panel, and click **Allow access** if it asks. Jira calls run as the signed-in person, and Atlassian needs that approval first. Until then every tool that touches Jira replies `authorization_required`.
4. Label the issues agents may pick up with `agent-ready`. Add an **In Review** status to the workflow if it has none.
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

## What exists today

| Part | Built and tested on fakes | Verified in a real Jira |
|---|---|---|
| Core: claims, leases, messages, notes, audit log (`src/mutex.js`) | yes, 24 tests, run on two stores | n/a (no Forge code) |
| Forge storage adapter on the Custom Entity Store, compare-and-set via conditional transactions (`src/forge-store.js`) | yes: shared contract suite incl. race tests, run on the real `@forge/kvs` SDK over a fake server | **no** |
| 12 `rovo:mcp` tools (`manifest.yml`, `src/tools.js`) | yes | **no** |
| Jira issue panel, UI Kit (`src/frontend/index.jsx`, `src/human.js`) | logic, resolver and view model tested; the screen itself was never rendered | **no** |
| Scheduled sweeper, every 5 minutes (`src/sweeper.js`) | yes | **no** |
| Rovo agent "Mutex assistant" (read-only, `mutex-status`) | action and report tested | **no** |
| `manifest.yml` | passes Atlassian's `@forge/manifest` validator offline | `forge lint` and `forge deploy` not run yet |
| `app.rovo` metadata (required from 5 Jan 2027) | not added: shape unconfirmed (marked TODO in the manifest) | n/a |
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
