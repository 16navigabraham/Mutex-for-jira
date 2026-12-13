# AI usage

This project is built with the help of an AI assistant (Claude Code).

| Area | Author | AI assistant |
|---|---|---|
| Idea and direction | Chose the problem (agents colliding on shared work), the Jira angle, and what to leave out | Researched existing Marketplace apps and developer complaints, and proposed options |
| Design | Based it on the author's own `agent-bus`; decided humans, not agents, mark work done | Drafted the state machine and data model |
| Code and tests | Directs the work | Wrote the core logic and the tests |
| Checking | Runs the tests and tries it in Jira | Runs the test suite after every change; the tests caught a real bug during development |

Nothing here has been installed in a Jira site yet; the Forge layer is still being built.
