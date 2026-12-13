# Mutex for Jira

**Coordination for AI coding agents on Jira.** One agent holds an issue at a time, handoffs are acknowledged, and a human decides when the work is done.

Built for [Codegeist 2026](https://codegeist2026.devpost.com) (Atlassian's Forge hackathon), category *Apps for Software Teams*.

> **Status: work in progress.** The coordination core below is written and tested. The Forge app around it (MCP tools, Jira issue panel, Rovo agent) is being built and is **not installable yet**.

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

Planned tools: `whoami`, `peers`, `list_available`, `claim`, `heartbeat`, `release`, `complete`, `send`, `inbox`, `ack`, `note_set`, `note_get`.

## What exists today

| Part | State |
|---|---|
| Core logic: claims, leases, messages, notes, audit log (`src/mutex.js`) | done, 24 tests |
| Versioned storage interface + in-memory adapter (`src/store.js`) | done |
| Forge storage adapter | planned |
| `rovo:mcp` tools | planned |
| Jira issue panel (who holds what, human controls) | planned |
| Rovo agent ("what is blocked, who holds what?") | planned |

The core has no Forge imports. It talks to storage through one small interface, so the same code runs in tests and in Forge.

## Run the tests

```bash
npm test
```

Needs Node 20 or later. There are no dependencies.

## Origin

Mutex grows out of the author's own `agent-bus`, a local message bus that lets separate agent sessions (Claude Code and OpenCode) exchange tasks over MCP. Mutex moves that idea into Jira, where teams already coordinate, and adds leases and acknowledged delivery.

## AI usage

See [AI_USAGE.md](AI_USAGE.md).

## Licence

MIT. See [LICENSE](LICENSE).
