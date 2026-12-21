/**
 * Unit & integration tests for per-cow telemetry charting:
 * 1. Pure chart math helpers (src/utils/telemetryChart.js)
 * 2. Real Express endpoint GET /api/telemetry/cow/:cowId?hours=... (isolation & filtering)
 */

import assert from 'assert';
import express from 'express';
import db, { initDatabase } from '../database.js';
import { createTelemetryRouter } from '../routes/telemetry.js';
import {
  computeChartGeometry,
  computeMetricStats,
  formatTelemetryLabel,
  normalizeTelemetryPoints,
  parseTelemetryTime
} from '../../src/utils/telemetryChart.js';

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

async function asyncTest(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ ${name}`);
    console.error(`     ${err.message}`);
    failed++;
  }
}

console.log('=== Per-Cow Telemetry Chart Test Suite ===\n');

// --- 1. Pure utility unit tests ---
test('parseTelemetryTime parses SQLite UTC datetime and ISO strings', () => {
  const sqliteDate = parseTelemetryTime('2026-12-20 14:30:00');
  assert.ok(sqliteDate instanceof Date);
  assert.strictEqual(sqliteDate.toISOString(), '2026-12-20T14:30:00.000Z');

  const isoDate = parseTelemetryTime('2026-12-20T14:30:00.000Z');
  assert.ok(isoDate instanceof Date);
  assert.strictEqual(isoDate.getTime(), sqliteDate.getTime());

  assert.strictEqual(parseTelemetryTime('14:30'), null);
  assert.strictEqual(parseTelemetryTime(''), null);
  assert.strictEqual(parseTelemetryTime('not-a-date'), null);
});

test('formatTelemetryLabel preserves HH:MM fallback and formats dates for >24h', () => {
  assert.strictEqual(formatTelemetryLabel('09:15', 24, 'ar'), '09:15');
  const label24 = formatTelemetryLabel('2026-12-20T14:30:00.000Z', 24, 'fr');
  assert.match(label24, /^\d{2}:\d{2}$/);
  const label7d = formatTelemetryLabel('2026-12-20T14:30:00.000Z', 168, 'fr');
  assert.match(label7d, /\d{2}\/\d{2} \d{2}:\d{2}/);
});

test('normalizeTelemetryPoints preserves nulls and drops non-numeric junk', () => {
  const pts = normalizeTelemetryPoints([
    { time: '2026-12-20 10:00:00', temp: 38.6, ambientTemp: null, activity: '140', rumination: 420 },
    { time: '2026-12-20 11:00:00', temp: 'bad', ambientTemp: 24.5, activity: undefined, rumination: NaN }
  ]);
  assert.strictEqual(pts.length, 2);
  assert.strictEqual(pts[0].temp, 38.6);
  assert.strictEqual(pts[0].ambientTemp, null);
  assert.strictEqual(pts[0].activity, 140);
  assert.strictEqual(pts[1].temp, null);
  assert.strictEqual(pts[1].ambientTemp, 24.5);
  assert.strictEqual(pts[1].activity, null);
  assert.strictEqual(pts[1].rumination, null);
});

test('computeChartGeometry handles empty history cleanly', () => {
  const geo = computeChartGeometry([], 'temp');
  assert.strictEqual(geo.hasData, false);
  assert.strictEqual(geo.primaryPath, '');
  assert.strictEqual(geo.thresholdY, null);
  assert.strictEqual(geo.stats.count, 0);
});

test('computeChartGeometry handles single-point and flat-line datasets', () => {
  const single = normalizeTelemetryPoints([
    { time: '2026-12-20 12:00:00', temp: 38.8, ambientTemp: 22, activity: 100, rumination: 390 }
  ]);
  const geoSingle = computeChartGeometry(single, 'temp');
  assert.strictEqual(geoSingle.hasData, true);
  assert.strictEqual(geoSingle.primaryPoints.length, 1);
  assert.ok(Number.isFinite(geoSingle.primaryPoints[0].x));
  assert.ok(Number.isFinite(geoSingle.primaryPoints[0].y));
  assert.strictEqual(geoSingle.primaryPath, ''); // single point -> no line segment
  assert.ok(geoSingle.thresholdY !== null);

  const flat = normalizeTelemetryPoints([
    { time: '2026-12-20 12:00:00', activity: 120 },
    { time: '2026-12-20 13:00:00', activity: 120 }
  ]);
  const geoFlat = computeChartGeometry(flat, 'activity');
  assert.strictEqual(geoFlat.hasData, true);
  assert.strictEqual(geoFlat.stats.min, 120);
  assert.strictEqual(geoFlat.stats.max, 120);
  assert.ok(geoFlat.primaryPath.startsWith('M '));
  assert.strictEqual(geoFlat.thresholdY, null);
});

test('computeChartGeometry breaks SVG path on null gaps instead of inventing zeros', () => {
  const pts = normalizeTelemetryPoints([
    { time: '2026-12-20 10:00:00', temp: 38.5, ambientTemp: 22.0 },
    { time: '2026-12-20 11:00:00', temp: 38.7, ambientTemp: 22.5 },
    { time: '2026-12-20 12:00:00', temp: null, ambientTemp: null },
    { time: '2026-12-20 13:00:00', temp: 39.5, ambientTemp: 23.0 },
    { time: '2026-12-20 14:00:00', temp: 39.6, ambientTemp: 23.2 }
  ]);
  const geo = computeChartGeometry(pts, 'temp');
  const moveCommands = (geo.primaryPath.match(/M /g) || []).length;
  assert.strictEqual(moveCommands, 2, 'Expected 2 disconnected segments around null gap');
  const secondaryMoves = (geo.secondaryPath.match(/M /g) || []).length;
  assert.strictEqual(secondaryMoves, 2, 'Expected 2 disconnected secondary segments around null gap');
  assert.ok(geo.thresholdY >= geo.pad.top && geo.thresholdY <= geo.pad.top + geo.innerHeight);
});

test('computeMetricStats calculates exact min, max, avg, latest', () => {
  const pts = normalizeTelemetryPoints([
    { temp: 38.0 },
    { temp: 39.0 },
    { temp: 40.0 },
    { temp: null }
  ]);
  const stats = computeMetricStats(pts, 'temp');
  assert.strictEqual(stats.count, 3);
  assert.strictEqual(stats.min, 38.0);
  assert.strictEqual(stats.max, 40.0);
  assert.strictEqual(stats.avg, 39.0);
  assert.strictEqual(stats.latest, 40.0);
});

// --- 2. Integration tests against GET /api/telemetry/cow/:cowId ---
const TEST_COW_ID = 'cow-chart-test-1';
const TEST_OTHER_COW_ID = 'cow-chart-test-other';
const TEST_FARM = 'farm-default';
const OTHER_FARM = 'farm-chart-isolated';

function cleanup() {
  db.prepare('DELETE FROM telemetry_records WHERE cow_id IN (?, ?)').run(TEST_COW_ID, TEST_OTHER_COW_ID);
  db.prepare('DELETE FROM cows WHERE id IN (?, ?)').run(TEST_COW_ID, TEST_OTHER_COW_ID);
  db.prepare('DELETE FROM farms WHERE id = ?').run(OTHER_FARM);
}

cleanup();

db.prepare('INSERT OR IGNORE INTO farms (id, name, location) VALUES (?, ?, ?)').run(OTHER_FARM, 'Isolated Farm', 'Test');
db.prepare(`
  INSERT INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id)
  VALUES (?, 'CHT-01', 'Chart Test Cow', 'Holstein', 'A', 'lactating', 'حلوب', ?)
`).run(TEST_COW_ID, TEST_FARM);
db.prepare(`
  INSERT INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id)
  VALUES (?, 'CHT-02', 'Other Farm Cow', 'Holstein', 'B', 'lactating', 'حلوب', ?)
`).run(TEST_OTHER_COW_ID, OTHER_FARM);

const insertRec = db.prepare(`
  INSERT INTO telemetry_records (cow_id, device_id, temperature, ambient_temperature, activity_index, rumination, battery, rssi, farm_id, recorded_at)
  VALUES (?, 'ESP32-CHART-01', ?, ?, ?, ?, 90, -60, ?, datetime('now', ?))
`);

insertRec.run(TEST_COW_ID, 38.4, 21.0, 110, 410, TEST_FARM, '-400 hours'); // > 7d, inside 30d
insertRec.run(TEST_COW_ID, 38.8, 22.0, 140, 420, TEST_FARM, '-72 hours');  // inside 7d
insertRec.run(TEST_COW_ID, 39.4, 23.0, 190, 395, TEST_FARM, '-6 hours');   // inside 24h
insertRec.run(TEST_COW_ID, 39.6, 23.5, 200, 380, TEST_FARM, '-1 hours');   // inside 24h
insertRec.run(TEST_OTHER_COW_ID, 38.5, 20.0, 100, 400, OTHER_FARM, '-1 hours');

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.farmId = TEST_FARM;
  next();
});
app.use('/api/telemetry', createTelemetryRouter(() => {}));

const server = app.listen(0);
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}/api/telemetry`;

await asyncTest('GET /api/telemetry/cow/:cowId filters strictly by hours=24, 168, 720', async () => {
  const r24 = await fetch(`${baseUrl}/cow/${TEST_COW_ID}?hours=24`).then((r) => r.json());
  assert.strictEqual(r24.success, true);
  assert.strictEqual(r24.hours, 24);
  assert.strictEqual(r24.history.length, 2);
  assert.strictEqual(r24.history[0].temp, 39.4);
  assert.strictEqual(r24.history[1].temp, 39.6);
  assert.strictEqual(r24.history[1].ambientTemp, 23.5);

  const r7d = await fetch(`${baseUrl}/cow/${TEST_COW_ID}?hours=168`).then((r) => r.json());
  assert.strictEqual(r7d.history.length, 3);

  const r30d = await fetch(`${baseUrl}/cow/${TEST_COW_ID}?hours=720`).then((r) => r.json());
  assert.strictEqual(r30d.history.length, 4);
  assert.strictEqual(r30d.history[0].temp, 38.4);
});

await asyncTest('GET /api/telemetry/cow/:cowId caps excessive hours to 720 and defaults invalid to 24', async () => {
  const rCap = await fetch(`${baseUrl}/cow/${TEST_COW_ID}?hours=9999`).then((r) => r.json());
  assert.strictEqual(rCap.hours, 720);
  const rInvalid = await fetch(`${baseUrl}/cow/${TEST_COW_ID}?hours=-5`).then((r) => r.json());
  assert.strictEqual(rInvalid.hours, 24);
});

await asyncTest('GET /api/telemetry/cow/:cowId isolates farms and returns 404 for cross-farm cow', async () => {
  const res = await fetch(`${baseUrl}/cow/${TEST_OTHER_COW_ID}?hours=24`);
  assert.strictEqual(res.status, 404);
});

await asyncTest('GET /api/telemetry/cow/:cowId downsamples >500 records keeping full 30d window and latest readings', async () => {
  const BULK_COW_ID = 'cow-chart-bulk-500';
  db.prepare('DELETE FROM telemetry_records WHERE cow_id = ?').run(BULK_COW_ID);
  db.prepare('DELETE FROM cows WHERE id = ?').run(BULK_COW_ID);
  db.prepare(`
    INSERT INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id)
    VALUES (?, 'CHT-BLK', 'Bulk Test Cow', 'Holstein', 'A', 'lactating', 'حلوب', ?)
  `).run(BULK_COW_ID, TEST_FARM);

  const insertTx = db.transaction(() => {
    // 700 rows spread across ~29 days (both boundary points in distinct buckets)
    for (let i = 699; i >= 0; i--) {
      const minutesAgo = i === 0 ? 10 : i === 699 ? 42000 : 120 + i * 58;
      const temp = i === 0 ? 40.1 : i === 699 ? 38.1 : 38.6;
      const ambient = i % 2 === 0 ? 22.5 : null; // verify NULL-safe AVG
      insertRec.run(BULK_COW_ID, temp, ambient, 150, 400, TEST_FARM, `-${minutesAgo} minutes`);
    }
  });
  insertTx();

  try {
    const res = await fetch(`${baseUrl}/cow/${BULK_COW_ID}?hours=720`).then((r) => r.json());
    assert.strictEqual(res.success, true);
    assert.ok(res.history.length > 100 && res.history.length <= 500, `Expected <=500 bucketed points, got ${res.history.length}`);

    // Chronological ASC order check
    for (let i = 1; i < res.history.length; i++) {
      const prev = parseTelemetryTime(res.history[i - 1].time).getTime();
      const curr = parseTelemetryTime(res.history[i].time).getTime();
      assert.ok(curr >= prev, `Expected ascending order at index ${i}`);
    }

    // Earliest and latest readings are both preserved in the window
    const first = res.history[0];
    const last = res.history[res.history.length - 1];
    assert.strictEqual(first.temp, 38.1, 'Earliest 30d reading should be present');
    assert.strictEqual(last.temp, 40.1, 'Latest fever reading must not be truncated');
    assert.strictEqual(last.ambientTemp, 22.5, 'NULL-safe ambientTemp average should be preserved');
  } finally {
    db.prepare('DELETE FROM telemetry_records WHERE cow_id = ?').run(BULK_COW_ID);
    db.prepare('DELETE FROM cows WHERE id = ?').run(BULK_COW_ID);
  }
});

server.close();
cleanup();

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
