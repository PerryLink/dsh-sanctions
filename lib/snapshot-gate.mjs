/**
 * Tier 1 Gate: `dsh-sanctions` snapshot freshness gate (`snapshotDate`).
 * Rejects or flags stale sanctions lists exceeding `maxAgeDays` (default 30 days)
 * so compliance screenings never silently run against outdated snapshots.
 */

/**
 * Evaluate sanctions snapshot freshness against `asOfDate`.
 *
 * @param {{ snapshotDate?: string | null, maxAgeDays?: number, asOfDate?: string | Date }} input
 * @returns {{ ok: boolean, status: 'FRESH' | 'STALE' | 'MISSING_SNAPSHOT_DATE', ageDays: number | null, maxAgeDays: number, reason: string }}
 */
export function checkSnapshotFreshness(input) {
  const maxAgeDays =
    typeof input?.maxAgeDays === 'number' && input.maxAgeDays > 0 ? input.maxAgeDays : 30
  const raw = input?.snapshotDate
  if (typeof raw !== 'string' || raw.trim().length === 0 || Number.isNaN(Date.parse(raw))) {
    return {
      ok: false,
      status: 'MISSING_SNAPSHOT_DATE',
      ageDays: null,
      maxAgeDays,
      reason: 'Sanctions list snapshotDate is missing or unparseable; refuse silent PASS.',
    }
  }
  const snapMs = Date.parse(raw)
  const asOfMs =
    input?.asOfDate instanceof Date
      ? input.asOfDate.getTime()
      : typeof input?.asOfDate === 'string'
        ? Date.parse(input.asOfDate)
        : Date.now()
  const ageDays = Math.floor((asOfMs - snapMs) / (24 * 3600 * 1000))
  if (ageDays > maxAgeDays) {
    return {
      ok: false,
      status: 'STALE',
      ageDays,
      maxAgeDays,
      reason: `Sanctions snapshot (${raw}) is ${ageDays} days old, exceeding maxAgeDays=${maxAgeDays}.`,
    }
  }
  return {
    ok: true,
    status: 'FRESH',
    ageDays: Math.max(0, ageDays),
    maxAgeDays,
    reason: `Sanctions snapshot (${raw}) is within ${maxAgeDays}-day freshness window.`,
  }
}
