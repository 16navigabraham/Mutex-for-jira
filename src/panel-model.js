// Turns the data behind the issue panel into what the screen shows. Pure, so it is tested without a browser;
// the UI Kit file only renders this.

const STATE_LABEL = {
  claimed: ["In progress", "inprogress"],
  stale: ["Lease lapsed", "moved"],
  submitted: ["Waiting for your review", "new"],
  sent_back: ["Sent back", "removed"],
  released: ["Free", "default"],
  accepted: ["Accepted", "success"],
  on_hold: ["On hold", "removed"],
};

// What to say in front of the agent's name. The claim record keeps its owner after the work is submitted, sent
// back, accepted or released, so "Held by" would be wrong for those states.
const HOLDER_PREFIX = {
  claimed: "Held by",
  stale: "Last held by",
  on_hold: "Last held by",
  submitted: "Submitted by",
  sent_back: "Sent back to",
  accepted: "Work by",
};

export function formatCountdown(ms) {
  if (ms <= 0) return "expired";
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  if (m >= 60) return `${Math.floor(m / 60)} h ${m % 60} min left`;
  if (m >= 1) return `${m} min ${s % 60} s left`;
  return `${s} s left`;
}

export function describeEvent(e) {
  const who = e.agent ?? e.by ?? "";
  switch (e.type) {
    case "claimed": return `${who} claimed it`;
    case "takeover": return `${who} took it over from ${e.from}`;
    case "released": return `${who} released it`;
    case "lease_expired": return `${e.agent}'s lease expired`;
    case "submitted": return `${who} submitted it for review${e.evidence ? ` (${e.evidence} evidence item${e.evidence === 1 ? "" : "s"})` : ""}`;
    case "accepted": return `${e.by} accepted it`;
    case "sent_back": return `${e.by} sent it back${e.reason ? `: ${e.reason}` : ""}`;
    case "hold": return `${e.by} put it on hold${e.reason ? `: ${e.reason}` : ""}`;
    case "unhold": return `${e.by} lifted the hold`;
    case "force_release": return `${e.by} released ${e.owner ?? "the claim"}`;
    default: return e.type;
  }
}

export function buildPanelModel(view) {
  const c = view.claim;
  const state = c?.state ?? "released";
  const [label, appearance] = STATE_LABEL[state] ?? [state, "default"];
  const leaseLive = state === "claimed" && c.leaseUntil > view.now;
  const lapsed = state === "claimed" && c.leaseUntil <= view.now;
  return {
    issue: view.issue,
    project: view.project,
    statusLabel: lapsed ? "Lease lapsed" : label,
    appearance: lapsed ? "moved" : appearance,
    holder: c?.owner ?? null,
    holderPrefix: c?.owner ? HOLDER_PREFIX[state] ?? null : null,
    heldBy: state === "on_hold" ? c.heldBy ?? null : null,
    countdown: leaseLive ? formatCountdown(c.leaseUntil - view.now) : lapsed ? "expired" : null,
    summary: view.result?.body ?? null,
    evidence: view.result?.evidence ?? [],
    resultAuthor: view.result?.author ?? null,
    handoff: view.handoff?.body ?? null,
    handoffAuthor: view.handoff?.author ?? null,
    history: (view.events ?? []).slice().reverse().map((e) => ({ at: e.ts, text: describeEvent(e) })),
    allowList: view.allowList ?? [],
    jiraStatus: view.jiraStatus,
    // Which buttons make sense right now. The server enforces the same rules; this only hides dead ends.
    actions: {
      accept: state === "submitted",
      sendBack: state === "submitted",
      hold: state !== "accepted" && state !== "on_hold",
      unhold: state === "on_hold",
      forceRelease: ["claimed", "stale", "submitted"].includes(state),
    },
  };
}
