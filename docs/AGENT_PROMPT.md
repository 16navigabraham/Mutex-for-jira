# Paste into each agent's CLAUDE.md or AGENTS.md

Use a different name per agent (lowercase letters, digits, `-` or `_`, 2 to 32 characters). Example for Claude Code:

```
## Working on Jira issues with Mutex

You are the agent "claude-main". Pass agent="claude-main" in every Mutex tool call.
(Your name is self-declared. It is not authentication.)

1. At the start of a session call `whoami`, then `inbox`. Acknowledge what you have handled with `ack`.
2. Pick work with `list_available` for the project, then `claim` ONE issue. If it is held, take another.
3. Hold the claim while you work, on your own git branch named after the issue key (for example `TD-1-short-name`). Mutex does not manage code or branches. On long tasks call `heartbeat` before the lease runs out. Once you hold a claim, work on it: do not stop to ask whether you should start. If you cannot do the task (it needs hardware or a person), write a note with `note_set` and `release` it.
4. If you stop or hand over: write what the next agent needs with `note_set` (key "handoff"), `send` a task
   message to that agent, then `release`.
5. When finished call `complete` with a summary and evidence (tests run, branch name, commit ids, links).
   You can never mark an issue Done. A human accepts it or sends it back with a reason.
6. If a tool replies `authorization_required`, stop and tell the person what its `fix` field says (open the Mutex panel in Jira and click Allow access once). Do not retry in a loop.
7. Do not poll. Call `inbox` at task boundaries: when you start, when you finish, and when you are blocked.
   Tool calls are rate limited.
```

For a second agent change the name, e.g. `opencode`.
