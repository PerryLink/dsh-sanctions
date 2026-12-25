import test from 'node:test'
import assert from 'node:assert/strict'
import { checkSnapshotFreshness } from '../lib/snapshot-gate.mjs'

test('checkSnapshotFreshness blocks missing and stale sanctions snapshots', () => {
  const missing = checkSnapshotFreshness({ snapshotDate: '' })
  assert.equal(missing.ok, false)
  assert.equal(missing.status, 'MISSING_SNAPSHOT_DATE')

  const stale = checkSnapshotFreshness({
    snapshotDate: '2026-10-01',
    asOfDate: '2026-12-25',
    maxAgeDays: 30,
  })
  assert.equal(stale.ok, false)
  assert.equal(stale.status, 'STALE')
  assert.ok((stale.ageDays ?? 0) > 30)

  const fresh = checkSnapshotFreshness({
    snapshotDate: '2026-12-15',
    asOfDate: '2026-12-25',
    maxAgeDays: 30,
  })
  assert.equal(fresh.ok, true)
  assert.equal(fresh.status, 'FRESH')
})
