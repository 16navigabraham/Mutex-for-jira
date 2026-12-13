// Scheduled trigger body. Runs every five minutes (the platform minimum, docs/FORGE_NOTES.md section e).
// It only marks lapsed leases stale. It is idempotent and safe to run twice (the docs warn that duplicate
// invocations can happen): each change is a version-checked write, so a second run finds nothing to do.
// Takeover does not wait for the sweep: claim checks expiry itself. The sweep exists so the panel, the Rovo
// agent and `peers` show lapsed claims as stale instead of looking alive.
export async function sweep({ mutex }) {
  const expired = await mutex.sweep();
  return { expired };
}
