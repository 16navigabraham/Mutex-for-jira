# AI usage

This project is built with the help of an AI assistant (Claude Code). The product itself calls no AI model.

| Area | Author | AI assistant |
|---|---|---|
| Idea and direction | Chose the problem (agents colliding on shared work), the Jira angle, and what to leave out | Researched existing Marketplace apps and developer complaints, and proposed options |
| Design | Based it on the author's own `agent-bus`; decided humans, not agents, mark work done | Drafted the state machine and data model |
| Code and tests | Directs the work and reviews it | Wrote the core logic, the Forge layer (storage adapter, 12 MCP tools, issue panel, sweeper, Rovo agent), the tests and the documentation |
| Checking | Deployed to Forge, installed on a Jira dev site, switched the tools on, clicked Allow access, pressed Accept and Send back, and ran Claude Code and OpenCode against it | Runs the test suite after every change (the tests caught real bugs during development, including a fake-Jira bug and a wrong assumption about where the resolver gets the signed-in user). Later, from a separate Claude session connected over MCP, it called the live tools as an agent to check claims, leases, takeover, messages and notes |

**What the assistant could not do:** log in to Atlassian, deploy, or install. It does not hold the author's credentials. Everything that touched the real site (deploy, install, the admin switch, the panel buttons, the agents run from the author's laptop) was done by the author.

**Other AI used:** OpenCode, running a DeepSeek model through the author's AgentRouter account, was the second agent in the live tests. Another AI assistant was used to search X for developer pain points while choosing the idea.

**AI inside the product:** none of the 12 MCP tools calls a model, and the app makes no outside calls. The only model in the running app is the one Atlassian runs behind the Rovo agent "Mutex assistant". The agents that call the tools (Claude Code, OpenCode) are the user's own.

`docs/FORGE_NOTES.md` marks every claim about the platform as verified or assumed, with its source.
