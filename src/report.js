// "Who holds what, and what is stuck?" as data, shared by the Rovo agent action and tests.
// Stuck means a human or another agent probably needs to act:
//   - lease lapsed (claimed but past its lease), or marked stale by the sweeper
//   - submitted and waiting for a human review longer than reviewAfterMs
//   - on hold
//   - sent back and nobody has picked it up again
//   - lease about to end (within warnMs)

const MIN = 60_000;

export function buildReport(claims, { now, reviewAfterMs = 30 * MIN, warnMs = 5 * MIN } = {}) {
  const holding = [];
  const stuck = [];
  for (const c of claims) {
    const row = { issue: c.issue, agent: c.owner, state: c.state };
    if (c.state === "claimed" && c.leaseUntil > now) {
      holding.push({ ...row, leaseMinutesLeft: Math.max(0, Math.round((c.leaseUntil - now) / MIN)) });
      if (c.leaseUntil - now <= warnMs) stuck.push({ ...row, why: `lease ends in ${Math.max(1, Math.round((c.leaseUntil - now) / MIN))} min and has not been renewed` });
    } else if (c.state === "claimed" || c.state === "stale") {
      stuck.push({ ...row, why: `${c.owner}'s lease lapsed ${Math.max(1, Math.round((now - c.leaseUntil) / MIN))} min ago; another agent can take it over or a human can release it` });
    } else if (c.state === "submitted") {
      const waited = now - (c.submittedAt ?? now);
      if (waited >= reviewAfterMs) stuck.push({ ...row, why: `waiting for human review for ${Math.round(waited / MIN)} min` });
      holding.push({ ...row, awaitingReview: true });
    } else if (c.state === "on_hold") {
      stuck.push({ ...row, why: `on hold${c.heldBy ? ` (by ${c.heldBy})` : ""}${c.holdReason ? `: ${c.holdReason}` : ""}` });
    } else if (c.state === "sent_back") {
      stuck.push({ ...row, why: `sent back${c.sentBackReason ? ` ("${c.sentBackReason}")` : ""} and nobody has picked it up` });
    }
  }
  const lines = [];
  lines.push(holding.length ? `Holding: ${holding.map((h) => `${h.issue} (${h.agent}${h.awaitingReview ? ", in review" : `, ${h.leaseMinutesLeft} min left`})`).join("; ")}.` : "Nothing is held right now.");
  lines.push(stuck.length ? `Needs attention: ${stuck.map((s) => `${s.issue}: ${s.why}`).join("; ")}.` : "Nothing looks stuck.");
  return { holding, stuck, summary: lines.join("\n") };
}
