/**
 * Unit & integration tests for 4-stage color-coded Estrus progression:
 * 1. resolveEstrusStage boundary accuracy (0-6h, 6-16h, 16-22h, >22h)
 * 2. analyzeEstrus using real estrus_started_at vs fallback
 * 3. processCowTelemetry onset persistence & recovery reset in SQLite
 * 4. Frontend getCowEstrusStage parity (src/utils/estrusStages.js)
 */

import assert from 'assert';
import db, { initDatabase } from '../database.js';
import { analyzeEstrus, resolveEstrusStage } from '../ai/predictiveEngine.js';
import { processCowTelemetry } from '../services/telemetryProcessor.js';
import { getCowEstrusStage } from '../../src/utils/estrusStages.js';

initDatabase();

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ ${name}`);
    console.error(`     ${err.message}`);
    failed++;
  }
}

console.log('=== Estrus 4-Stage Progression Test Suite ===\n');

const NOW = Date.parse('2026-12-21T20:00:00.000Z');
const hoursAgoIso = (h) => new Date(NOW - h * 3600000).toISOString();

test('resolveEstrusStage maps exact boundaries for all 4 stages', () => {
  assert.strictEqual(resolveEstrusStage({ estrusStartedAt: hoursAgoIso(0), nowMs: NOW }).timingUrgency, 'prepare');
  assert.strictEqual(resolveEstrusStage({ estrusStartedAt: hoursAgoIso(5.9), nowMs: NOW }).timingUrgency, 'prepare');
  assert.strictEqual(resolveEstrusStage({ estrusStartedAt: hoursAgoIso(6.0), nowMs: NOW }).timingUrgency, 'optimal_now');
  assert.strictEqual(resolveEstrusStage({ estrusStartedAt: hoursAgoIso(12.0), nowMs: NOW }).timingUrgency, 'optimal_now');
  assert.strictEqual(resolveEstrusStage({ estrusStartedAt: hoursAgoIso(16.0), nowMs: NOW }).timingUrgency, 'optimal_now');
  assert.strictEqual(resolveEstrusStage({ estrusStartedAt: hoursAgoIso(16.1), nowMs: NOW }).timingUrgency, 'late');
  assert.strictEqual(resolveEstrusStage({ estrusStartedAt: hoursAgoIso(22.0), nowMs: NOW }).timingUrgency, 'late');
  const expired = resolveEstrusStage({ estrusStartedAt: hoursAgoIso(25.0), nowMs: NOW });
  assert.strictEqual(expired.timingUrgency, 'expired');
  assert.strictEqual(expired.hoursRemaining, 0);
  assert.strictEqual(expired.conceptionRate, 20);
});

test('analyzeEstrus computes real elapsed stage from estrus_started_at', () => {
  const twoHoursAgo = new Date(Date.now() - 2 * 3600000).toISOString();
  const nineteenHoursAgo = new Date(Date.now() - 19 * 3600000).toISOString();

  const resPrepare = analyzeEstrus({
    id: 'cow-estrus-unit-1',
    status: 'estrus',
    activity_index: 250,
    temperature: 39.0,
    estrus_started_at: twoHoursAgo
  });
  assert.strictEqual(resPrepare.timingUrgency, 'prepare');
  assert.strictEqual(resPrepare.inseminationWindow.conceptionRate, 45);
  assert.ok(resPrepare.hoursSinceOnset < 6);

  const resLate = analyzeEstrus({
    id: 'cow-estrus-unit-2',
    status: 'estrus',
    activity_index: 250,
    temperature: 39.0,
    estrus_started_at: nineteenHoursAgo
  });
  assert.strictEqual(resLate.timingUrgency, 'late');
  assert.strictEqual(resLate.inseminationWindow.conceptionRate, 58);

  // Backward compatibility when estrus_started_at is absent
  const resFallback = analyzeEstrus({
    id: 'cow-estrus-unit-3',
    status: 'estrus',
    activity_index: 260,
    temperature: 39.1
  });
  assert.strictEqual(resFallback.timingUrgency, 'optimal_now');
  assert.strictEqual(resFallback.inseminationWindow.conceptionRate, 92);
});

test('processCowTelemetry persists estrus_started_at, preserves it, and clears on recovery', () => {
  const COW_ID = 'cow-estrus-stage-lifecycle';
  const DEV_ID = 'ESP32-ESTRUS-STAGE-1';
  const FARM_ID = 'farm-default';

  db.prepare('DELETE FROM alerts WHERE cow_id = ?').run(COW_ID);
  db.prepare('DELETE FROM cows WHERE id = ?').run(COW_ID);

  try {
    db.prepare(`
      INSERT INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id, estrus_started_at)
      VALUES (?, 'EST-STG', 'Stage Test Cow', 'Holstein', 'A', 'lactating', 'حلوب نشطة', ?, NULL)
    `).run(COW_ID, FARM_ID);

    const t1 = '2026-12-21T10:00:00.000Z';
    const t2 = '2026-12-21T14:00:00.000Z';
    const t3 = '2026-12-22T12:00:00.000Z';

    // 1. Enter estrus -> sets estrus_started_at = t1
    let cow = db.prepare('SELECT * FROM cows WHERE id = ?').get(COW_ID);
    const emits1 = [];
    processCowTelemetry({
      cow, deviceId: DEV_ID, tempVal: 38.9, rumVal: 340, actVal: 250, batVal: 90, rssiVal: -60,
      _recordedAt: t1, targetFarmId: FARM_ID, broadcast: (p) => emits1.push(p)
    });
    cow = db.prepare('SELECT * FROM cows WHERE id = ?').get(COW_ID);
    assert.strictEqual(cow.status, 'estrus');
    assert.strictEqual(cow.estrus_started_at, t1);
    const ws1 = emits1.find((e) => e.event === 'TELEMETRY_UPDATE');
    assert.strictEqual(ws1.data.estrusStartedAt, t1);

    // 2. Subsequent estrus reading -> MUST preserve t1 (do not reset clock!)
    processCowTelemetry({
      cow, deviceId: DEV_ID, tempVal: 39.0, rumVal: 330, actVal: 260, batVal: 89, rssiVal: -61,
      _recordedAt: t2, targetFarmId: FARM_ID, broadcast: () => {}
    });
    cow = db.prepare('SELECT * FROM cows WHERE id = ?').get(COW_ID);
    assert.strictEqual(cow.status, 'estrus');
    assert.strictEqual(cow.estrus_started_at, t1, 'Onset timestamp must not be overwritten during active estrus');

    // 3. Recovery -> clears estrus_started_at = NULL
    processCowTelemetry({
      cow, deviceId: DEV_ID, tempVal: 38.5, rumVal: 450, actVal: 100, batVal: 88, rssiVal: -60,
      _recordedAt: t3, targetFarmId: FARM_ID, broadcast: () => {}
    });
    cow = db.prepare('SELECT * FROM cows WHERE id = ?').get(COW_ID);
    assert.strictEqual(cow.status, 'lactating');
    assert.strictEqual(cow.estrus_started_at, null, 'estrus_started_at must reset on recovery');
  } finally {
    db.prepare('DELETE FROM alerts WHERE cow_id = ?').run(COW_ID);
    db.prepare('DELETE FROM cows WHERE id = ?').run(COW_ID);
  }
});

test('frontend getCowEstrusStage matches server stages and handles non-estrus cows', () => {
  assert.strictEqual(getCowEstrusStage({ status: 'lactating' }, NOW), null);
  assert.strictEqual(getCowEstrusStage({ status: 'treatment' }, NOW), null);

  const s1 = getCowEstrusStage({ status: 'estrus', estrusStartedAt: hoursAgoIso(3) }, NOW);
  assert.strictEqual(s1.key, 'prepare');
  assert.strictEqual(s1.colorVar, 'var(--estrus-prepare)');

  const s2 = getCowEstrusStage({ status: 'estrus', estrusStartedAt: '2026-12-21 10:00:00' }, NOW);
  assert.strictEqual(s2.key, 'optimal_now'); // 10h elapsed from 10:00 UTC to 20:00 UTC
  assert.strictEqual(s2.colorVar, 'var(--estrus-optimal)');

  const s3 = getCowEstrusStage({ status: 'estrus', estrusStartedAt: hoursAgoIso(18) }, NOW);
  assert.strictEqual(s3.key, 'late');

  const s4 = getCowEstrusStage({ status: 'estrus', estrusStartedAt: hoursAgoIso(30) }, NOW);
  assert.strictEqual(s4.key, 'expired');
  assert.strictEqual(s4.hoursRemaining, 0);

  // Fallback when timestamp is absent
  const sFallback = getCowEstrusStage({ status: 'estrus', estrusStage: { timingUrgency: 'late', hoursSinceOnset: 17, hoursRemaining: 5 } }, NOW);
  assert.strictEqual(sFallback.key, 'late');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
