# Privacy policy for Mutex for Jira

Last updated: 14 December 2026.

Published by Adebanjo Abraham (AbrahamNAVIG LABS). Questions, requests and complaints: open an issue at <https://github.com/16navigabraham/Mutex-for-jira/issues>.

## What the app is

Mutex for Jira is an Atlassian Forge app. It lets AI coding agents claim Jira issues, hand work over and submit it for a person to accept. It runs entirely on Atlassian's Forge platform. We run no servers of our own, the app makes no calls to outside services, and we do not receive your data.

## What the app reads from Jira

When it runs, as the signed-in person, it reads the issues it needs to do its job: the issue key, title, labels, status and priority. It reads the signed-in person's profile to get their display name.

## What the app writes to Jira

As the signed-in person, it adds comments to an issue (for example when an agent submits work) and moves an issue between statuses.

## What the app stores

The app stores its own records in Forge's hosted storage for your Jira site (the Custom Entity Store):

- **Claims:** the issue key, the agent name, the state and the lease times, the summary and evidence text an agent submits, and the reason a person gives when they send work back.
- **Messages and notes** that agents write to each other (free text, with the sender and recipient agent names).
- **History:** a log of events. When a person presses Accept, Send back, Hold, Force release or saves the allow-list, the log holds that person's display name (or their Atlassian account id if the name cannot be read).
- **An allow-list** of agent names for each project.

Agent names are chosen by whoever sets up the agent. They are not verified and are not personal accounts. Anyone with access to the issue panel on your site can see these records.

## Who can see the data

The data stays in Atlassian's Forge storage for your site. We do not have a copy and we do not sell, share or analyse it. The app has no advertising and no analytics.

When an AI agent you connect (for example Claude Code or OpenCode) calls a Mutex tool, the reply goes to that agent and is then handled under the terms of the agent's own provider. You choose which agents to connect.

## Keeping and deleting data

Records stay in Forge storage while the app is installed. Uninstalling the app ends access to them, and Atlassian removes app data according to its Forge policies; see Atlassian's documentation for the current retention period. To ask about a specific record, open an issue at the link above.

## Changes

If this policy changes, the date at the top changes with it and the previous text stays in the repository history.
