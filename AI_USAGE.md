# AI usage

This project is built with the help of an AI assistant (Claude Code).

| Area | Author | AI assistant |
|---|---|---|
| Idea and direction | Chose the problem (agents colliding on shared work), the Jira angle, and what to leave out | Researched existing Marketplace apps and developer complaints, and proposed options |
| Design | Based it on the author's own `agent-bus`; decided humans, not agents, mark work done | Drafted the state machine and data model |
| Code and tests | Directs the work | Wrote the core logic and the tests |
| Checking | Runs the tests, deploys, and tries it in Jira (not done yet) | Runs the test suite after every change (the tests caught real bugs during development, including a fake-Jira bug and a wrong assumption about where the resolver gets the signed-in user); cannot run anything against real Atlassian services |

Nothing here has been installed in a Jira site yet. The Forge layer (storage adapter, 12 MCP tools, issue panel, sweeper, Rovo agent) is written and tested only against fakes of the Forge platform and Jira, so it is unproven until the author deploys it. The assistant read Atlassian's documentation and the installed `@forge/*` package source to build those fakes; `docs/FORGE_NOTES.md` marks every claim as verified or assumed, with its source. The assistant could not log in to Atlassian, deploy, or install, and does not hold the author's credentials.
