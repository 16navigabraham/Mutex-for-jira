# Runbook: deploy, install, connect agents, demo

Everything below runs on **your laptop**. I could not run any of it from the build environment: it needs your Atlassian
account and API token, which are never pasted into chats or committed. What was tested without Jira is listed at the end.

Tags: **VERIFIED** = stated in Atlassian's docs or read from the SDK source (see `docs/FORGE_NOTES.md`). **ASSUMED** = my best
knowledge, not confirmed. If an ASSUMED step fails, that is the first place to look.

## 0. What you need

- Node.js 20 or newer, and git.
- A Jira Cloud site you administer (a free developer site is fine) and an Atlassian API token: <https://id.atlassian.com/manage-profile/security/api-tokens>.
- An Atlassian Rovo-enabled site is needed only for the Rovo chat agent. The MCP tools do not need Rovo chat.

## 1. Get the code and check it

```bash
git clone https://github.com/16navigabraham/mutex-for-jira.git
cd mutex-for-jira
npm install
npm test            # expect: 141 tests, all pass
```

## 2. Log in, register, lint, deploy, install

```bash
npx forge login                 # asks for your email and API token. Type them there, nowhere else.
npx forge register              # creates the app in your account and writes app.id into manifest.yml
npx forge lint                  # Atlassian's own check of manifest.yml
npx forge deploy                # deploys to the development environment
npx forge install               # choose Jira, then your site, e.g. yourname.atlassian.net
```

- `forge register` on a repo that has no `app.id` yet is ASSUMED to work; if it complains, run `npx forge create` in an empty folder, copy the `app.id` line it writes into `manifest.yml`, and continue.
- Do **not** commit `app.id` changes you do not want public. The app id is not a secret, but it is the MCP endpoint (step 4).
- After any change to scopes or modules, run `npx forge deploy` again and `npx forge install --upgrade` if asked.

Optional, for the live demo only: a shorter lease so expiry can be shown in a minute or two (default is 15 minutes).

```bash
npx forge variables set MUTEX_LEASE_SECONDS 90      # accepted range 30 to 14400 seconds
npx forge deploy                                    # ASSUMED: variables take effect after a deploy
```

## 3. FIRST: switch the tools on (admin step)

External MCP access is **off by default** (VERIFIED, `rovo-mcp` docs). Until you do this, no agent sees any tool.

1. Open <https://admin.atlassian.com/> as a site/org admin.
2. **Apps > Sites > your site > Connected apps**, open **Mutex for Jira**.
3. Under **Tools**, switch on **Expose tools to MCP-compatible apps** (VERIFIED on a real site, 13 Dec 2026: it is one switch for the whole app and covers all 12 tools: `whoami`, `peers`, `list_available`, `claim`, `heartbeat`, `release`, `complete`, `send`, `inbox`, `ack`, `note_set`, `note_get`). The earlier idea of one switch per tool was wrong for this release.
4. **Remove the development installation** if you also deployed to production (`forge uninstall`, choose development, or Connected apps > the DEV entry > Uninstall). With both installed the server shows every tool twice (`mutex-claim` and `mutex-claim_development`) and agents can pick the wrong one.
5. **Allow access, once per person** (VERIFIED on a real site): open any issue, open the **Mutex** panel, and click **Allow access** if it asks. Jira calls run as the signed-in person, and Atlassian needs this approval first. Until then every tool that touches Jira replies `authorization_required` with these same instructions (`whoami` was seen working before approval; `peers`, `send`, `inbox` and `ack` only use Mutex's own storage in the code, so they should too, but that was not tested before approval).
6. Admin guide: <https://support.atlassian.com/organization-administration/docs/configure-tools-for-an-external-mcp-server/>.

## 4. Your Jira project

1. Create (or use) a software project, e.g. key `SHOP`.
2. The workflow needs statuses named **In Progress**, **In Review** and **Done**. Many default boards have no *In Review*: add it (Project settings > Board/Workflow) and allow In Progress to In Review to Done. If it is missing, `complete` still works and reports `no_transition` with the statuses it did find. It never falls back to Done.
   Seen on the real Tally Dev site (13 Dec 2026): its workflow has *To Do, In Progress, Done, Architecture Review, Testing, Accepted* and no *In Review*, so `complete` submitted the work in Mutex, commented on the issue, left the status alone, and said so. Easiest fix without touching the workflow: name the status you want used for review in a Forge variable, e.g. `forge variables set -e production MUTEX_STATUS_IN_REVIEW "Testing"` and then `forge deploy -e production` (`forge variables set --help` shows the exact flags; the deploy step is ASSUMED to be needed). `MUTEX_STATUS_IN_PROGRESS` and `MUTEX_STATUS_DONE` work the same way.
3. Create three issues and give each the label **`agent-ready`**. That label, plus "not Done", is the whole convention for what agents may pick up.
4. Open one issue: the **Mutex** panel (issue panel) appears. If it is hidden, use the issue's panel menu (`...`) to show it. Optionally set the **Agents allowed in SHOP** list there, e.g. `claude-main, opencode`. Empty means any name works, and every reply says so.

## 5. Connect the agents (each client adds OUR app's endpoint)

Get your app id: it is the UUID in `manifest.yml` after `ari:cloud:ecosystem::app/`.

```bash
APP_ID=$(grep -o 'app/[0-9a-f-]*' manifest.yml | head -1 | cut -d/ -f2)
echo "https://mcp.atlassian.com/forge/$APP_ID"
```

**Claude Code** (VERIFIED command, from the Atlassian hello-world guide):

```bash
claude mcp add --transport http mutex https://mcp.atlassian.com/forge/$APP_ID
# then, inside a Claude Code session:  /mcp   and complete the browser sign-in (OAuth 2.1).
# In the consent screen pick your site; approve.
```

**OpenCode** (ASSUMED: from memory of OpenCode's config format, not read in this project; check <https://opencode.ai/docs/mcp-servers/> if it differs). In `opencode.json` in your project or `~/.config/opencode/opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "mutex": {
      "type": "remote",
      "url": "https://mcp.atlassian.com/forge/<APP_ID>",
      "enabled": true
    }
  }
}
```

then `opencode mcp auth mutex` (ASSUMED command) to sign in.

Both agents sign in **as you**. Mutex cannot tell them apart except by the name each one declares in every call. Put `docs/AGENT_PROMPT.md` in each project's `CLAUDE.md` / `AGENTS.md` with a different name per agent.

If the client connects but lists no tools: re-check step 3, then check the development vs production question below.

> ASSUMED: tools from a **development**-environment install are exposed the same way as production. If the client cannot see them, deploy and install to production: `npx forge deploy -e production` and `npx forge install -e production`, then redo step 3 for that installation.

## 6. Three-terminal demo (about 6 minutes, with the 90 s lease)

Terminal A: Claude Code, name `claude-main`. Terminal B: OpenCode, name `opencode`. Browser: the Jira issue and Rovo chat.
Start each agent with the instructions from `docs/AGENT_PROMPT.md`.

| # | Where | Say / do | You should see |
|---|---|---|---|
| 1 | Jira | Three issues labelled `agent-ready` (the "planner" step; any agent with the Atlassian MCP can also create them). | The Mutex panel: "No agent holds this issue." |
| 2 | A | "Call whoami as claude-main, list_available for SHOP, and claim the first issue." | Claim OK; issue moves to *In Progress*; panel shows *Held by claude-main* and a lease countdown. |
| 3 | B | "Call whoami as opencode, list_available for SHOP, then claim SHOP-1." | `held`, with holder `claude-main` and when the lease ends. B is told to take another issue. SHOP-1 is no longer in B's `list_available`. |
| 4 | B | "Claim SHOP-2." | Succeeds. Two agents, two issues, no collision. |
| 5 | A | Stop Claude Code (Ctrl+C) and wait out the lease (90 s). | After the lease: panel says *Lease lapsed*; within 5 minutes the sweeper marks it stale (the panel and `peers` update). |
| 6 | B | "Claim SHOP-1." | `takenOverFrom: claude-main`. |
| 7 | A (restart) | "Call inbox as claude-main." | The message "Your lease on SHOP-1 expired and opencode took it over". `heartbeat` on SHOP-1 now fails with `lost_claim`. |
| 8 | B | "Write a handoff note on SHOP-1 with note_set, then send a task message to claude-main, then complete SHOP-1 with a summary and evidence." | Panel: *Waiting for your review*, the summary, the evidence list, the handoff note and history. Jira status: *In Review*. A comment is on the issue. It is **not** Done. |
| 9 | A | "Check inbox as claude-main, read the handoff note, ack the message." | The message arrives once, again if not acknowledged, never after the ack. |
| 10 | Jira | In the panel press **Send back**, type a reason. | B is told the reason in `inbox`; issue back to *In Progress*; SHOP-1 is claimable again. |
| 11 | B/Jira | Re-submit, then press **Accept**. | Issue moves to *Done*, as you. History shows the person, not an agent. |
| 12 | Jira | Rovo chat: open the **Mutex assistant** agent, ask "What is stuck?" and "Who holds what?" | A plain-language answer from the live data. Read-only. |

If you have no Rovo or no second agent, steps 3 to 10 can be shown with one agent using two names: it is self-declared on purpose.

## 7. Judges' installation link (do this last)

1. `npx forge deploy -e production` then `npx forge install -e production` on your own site (so you can test the link target).
2. <https://developer.atlassian.com/console/myapps/> > your app > **Distribution** > **Edit** > **Sharing** > fill in the details > **Save changes** > choose **Jira** > copy the **installation link** (VERIFIED, `distribute-your-apps`).
3. Do **not** add `app.licensing` or submit to the Marketplace before the contest ends: licensed or submitted apps cannot be shared by link (VERIFIED). See "Marketplace bonus vs installation link" in `docs/FORGE_NOTES.md`.
4. A judge must be a **site admin** to install, and must also do step 3 above (switch the tools on), click **Allow access** in the Mutex panel once (step 5), and label an issue `agent-ready` (section 4). Put those four lines in your Devpost testing instructions.

## What was and was not tested

Tested here (141 automated tests, `npm test`):

- The coordination core, including races ("exactly one of two simultaneous claims wins").
- The storage adapter on the **real `@forge/kvs` SDK** over a wire-level fake server, and on a second fake; the same contract suite runs on the in-memory store too.
- All 12 tools, the human panel actions, the resolver (real `@forge/resolver`), the sweeper, the report, on those fakes plus a strict fake Jira (workflow, ADF comments, transitions).
- `manifest.yml` against Atlassian's own validator (`@forge/manifest`), with a negative control.

**Not verified until you run it** (the fakes encode the docs, not Atlassian's servers):

- That the real storage server evaluates transaction conditions atomically, as documented. This is the property the claim race rests on.
- Jira REST shapes: `POST /rest/api/3/search/jql`, transitions, comments (ASSUMED standard Jira Cloud).
- Verified on a real site (13 Dec 2026): the OAuth sign-in from Claude Code, the Connected apps switch, `whoami`, `peers`, `send`, `inbox` and `ack` from two agents, and `list_available` after Allow access. Still unverified: claims against real issues, `complete` and the Jira transitions, the panel buttons, the sweeper firing, and the Rovo agent chat.
- `src/frontend/index.jsx` (the panel) has never been rendered; `forge lint` and `forge deploy` have never been run.
- The Rovo agent, the 5-minute trigger actually firing, `MUTEX_LEASE_SECONDS` taking effect.
- The OpenCode configuration above.
- MCP rate limits: not documented anywhere I could read. Agents are told to call `inbox` at task boundaries, not to poll.

Quick checks after install, in order: `forge logs` while an agent calls `whoami`; the panel renders; `claim` twice from two names; `forge logs` for `sweep:` lines after 5 minutes.
