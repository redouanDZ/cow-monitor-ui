#!/usr/bin/env node
/**
 * يولّد حزمة فيرموير جاهزة لكل طوق: مجلد Sketch يحوي الفيرموير + secrets.h بمعرّف الطوق ومفتاحه السري الصحيحين.
 *
 * المصدر (اختر واحداً):
 *   --server http://192.168.1.100:5000 --email owner@farm.com   (كلمة المرور من --password أو متغير COLLAR_ADMIN_PASSWORD)
 *   --db ./server/cowmonitor.db                                  (قراءة مباشرة من قاعدة البيانات، بدون خادم)
 *
 * الإعدادات المشتركة:
 *   --ssid "WIFI"  --wifi-pass "PASS"                (إلزامية)
 *   --board c3|devkit              (الافتراضي c3)
 *   --transport http|mqtt          (الافتراضي http)
 *   --mqtt-host 192.168.1.100  --mqtt-user U --mqtt-pass P   (عند transport=mqtt)
 *   --fuel adc|max17043            (الافتراضي adc)
 *   --ntp 192.168.1.100            (خادم NTP محلي، اختياري)
 *   --no-mlx                       (تعطيل MLX90614)
 *   --prefix ESP32-CM-             (تصفية الأجهزة بمعرّفها)
 *   --out ./hardware/generated     (مجلد الإخراج)
 *
 * مثال:
 *   COLLAR_ADMIN_PASSWORD='***' npm run collar-secrets -- --server http://192.168.1.100:5000 \
 *     --email owner@farm.com --ssid FarmWiFi --wifi-pass 12345678 --ntp 192.168.1.100
 *
 * ⚠️ الملفات الناتجة تحوي أسراراً (مفاتيح الأطواق وكلمة الواي فاي): لا تُرفع إلى Git ولا تُشارَك.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fwDir = path.join(root, 'hardware', 'firmware');
const SKETCH = 'esp32_smart_collar_firmware';

// ── معالجة الوسائط ─────────────────────────────────────────────
const argv = process.argv.slice(2);
const flags = new Set(['--no-mlx']);
const opt = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) fail(`وسيط غير مفهوم: ${a}`);
  if (flags.has(a)) { opt[a.slice(2)] = true; continue; }
  const v = argv[i + 1];
  if (v === undefined || v.startsWith('--')) fail(`القيمة مفقودة للوسيط ${a}`);
  opt[a.slice(2)] = v; i++;
}
function fail(msg) { console.error(`❌ ${msg}`); process.exit(1); }

const board = (opt.board || 'c3').toLowerCase();
const transport = (opt.transport || 'http').toLowerCase();
const fuel = (opt.fuel || 'adc').toLowerCase();
if (!['c3', 'devkit'].includes(board)) fail('--board يجب أن يكون c3 أو devkit');
if (!['http', 'mqtt'].includes(transport)) fail('--transport يجب أن يكون http أو mqtt');
if (!['adc', 'max17043'].includes(fuel)) fail('--fuel يجب أن يكون adc أو max17043');
if (!opt.ssid || !opt['wifi-pass']) fail('--ssid و --wifi-pass إلزاميان');
if (!opt.server && !opt.db) fail('حدّد مصدر الأجهزة: --server ... --email ...  أو  --db <ملف>');
if (transport === 'mqtt' && !opt['mqtt-host']) fail('--mqtt-host مطلوب عند transport=mqtt');

const cstr = (s) => {
  if (/[\r\n]/.test(String(s))) fail('القيم لا يجوز أن تحوي أسطراً جديدة');
  return `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
};

// ── جلب الأجهزة ────────────────────────────────────────────────
async function fromApi() {
  const base = opt.server.replace(/\/+$/, '');
  const email = opt.email;
  const password = opt.password || process.env.COLLAR_ADMIN_PASSWORD;
  if (!email || !password) fail('--email مطلوب، وكلمة المرور عبر COLLAR_ADMIN_PASSWORD (أو --password)');
  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: new URL(base).origin },
    body: JSON.stringify({ email, password })
  }).catch((e) => fail(`تعذر الاتصال بالخادم: ${e.message}`));
  if (!loginRes.ok) fail(`فشل تسجيل الدخول (HTTP ${loginRes.status})`);
  const cookies = (loginRes.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  if (!cookies) fail('لم يُرجع الخادم كوكي الجلسة');
  const devRes = await fetch(`${base}/api/devices`, { headers: { Cookie: cookies } });
  if (!devRes.ok) fail(`فشل جلب الأجهزة (HTTP ${devRes.status})`);
  const data = await devRes.json();
  return (data.devices || []).map((d) => ({ id: d.deviceId, secret: d.secretKey }));
}

async function fromDb() {
  const { default: Database } = await import('better-sqlite3');
  if (!fs.existsSync(opt.db)) fail(`ملف قاعدة البيانات غير موجود: ${opt.db}`);
  const db = new Database(opt.db, { readonly: true });
  const rows = db.prepare("SELECT device_id, secret_key FROM devices WHERE secret_key IS NOT NULL AND secret_key != ''").all();
  db.close();
  return rows.map((r) => ({ id: r.device_id, secret: r.secret_key }));
}

let devices = opt.db ? await fromDb() : await fromApi();
const skippedNoSecret = devices.filter((d) => !d.secret).length;
devices = devices.filter((d) => d.id && d.secret);
if (opt.prefix) devices = devices.filter((d) => d.id.startsWith(opt.prefix));
devices.sort((a, b) => a.id.localeCompare(b.id));
if (!devices.length) {
  fail('لم يُعثر على أجهزة بمفاتيح.' + (skippedNoSecret ? ' (المفاتيح لا تظهر إلا لحساب المالك/المدير)' : ''));
}

// ── الكتابة ────────────────────────────────────────────────────
const outRoot = path.resolve(opt.out || path.join(root, 'hardware', 'generated'));
if (transport === 'http' && !opt.server) {
  console.warn('⚠️  لم تحدد --server: استُخدم عنوان افتراضي (192.168.1.100:5000) في SERVER_ENDPOINT. عدّله أو مرّر --server.');
}
const serverEndpoint = opt.server ? `${opt.server.replace(/\/+$/, '')}/api/telemetry/ingest` : 'http://192.168.1.100:5000/api/telemetry/ingest';

function buildSecrets(d) {
  const L = [];
  L.push('#ifndef SECRETS_H', '#define SECRETS_H', '', `// مُولَّد آلياً لـ ${d.id} — لا تُشاركه ولا ترفعه إلى Git`, '');
  L.push(board === 'c3' ? '#define BOARD_ESP32_C3_SUPER_MINI' : '#define BOARD_ESP32_DEVKIT');
  L.push(transport === 'mqtt' ? '#define TRANSPORT_MQTT' : '#define TRANSPORT_HTTP');
  L.push(fuel === 'max17043' ? '#define FUEL_GAUGE_MAX17043' : '#define FUEL_GAUGE_ADC');
  L.push(`#define ENABLE_MLX90614 ${opt['no-mlx'] ? 0 : 1}`, '');
  L.push(`#define DEVICE_ID       ${cstr(d.id)}`, `#define SECRET_KEY      ${cstr(d.secret)}`, '');
  L.push(`#define WIFI_SSID       ${cstr(opt.ssid)}`, `#define WIFI_PASS       ${cstr(opt['wifi-pass'])}`, '');
  if (transport === 'mqtt') {
    L.push(`#define MQTT_BROKER_HOST ${cstr(opt['mqtt-host'])}`, '#define MQTT_BROKER_PORT 1883',
      `#define MQTT_USER        ${cstr(opt['mqtt-user'] || '')}`, `#define MQTT_PASS        ${cstr(opt['mqtt-pass'] || '')}`, '');
  } else {
    L.push(`#define SERVER_ENDPOINT ${cstr(serverEndpoint)}`, '');
  }
  if (opt.ntp) L.push(`#define NTP_SERVER_PRIMARY   ${cstr(opt.ntp)}`, '#define NTP_SERVER_SECONDARY "pool.ntp.org"', '');
  L.push('#endif // SECRETS_H', '');
  return L.join('\n');
}

const sketchFiles = [`${SKETCH}.ino`, 'tinyml_behavior_classifier.h'];
for (const f of sketchFiles) if (!fs.existsSync(path.join(fwDir, f))) fail(`ملف الفيرموير مفقود: ${f}`);

for (const d of devices) {
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(d.id)) { console.warn(`⚠️  تخطّي معرّف غير صالح لاسم مجلد: ${d.id}`); continue; }
  const dir = path.join(outRoot, d.id, SKETCH);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of sketchFiles) fs.copyFileSync(path.join(fwDir, f), path.join(dir, f));
  fs.writeFileSync(path.join(dir, 'secrets.h'), buildSecrets(d), { mode: 0o600 });
  console.log(`✅ ${d.id}  →  ${path.relative(process.cwd(), dir)}`);
}
console.log(`\n📦 ${devices.length} طوق. افتح ${SKETCH}.ino من أي مجلد، ترجمه وحمّله على اللوحة المقابلة لمعرّفها.`);
console.log('⚠️  المجلد يحوي أسراراً: لا تشاركه ولا ترفعه إلى Git.');
