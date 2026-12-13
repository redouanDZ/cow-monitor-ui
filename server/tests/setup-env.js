/**
 * يُحمَّل قبل أي اختبار عبر: node --import ./server/tests/setup-env.js <test-file>
 * يضمن (قبل تقييم أي وحدة ESM) أن الاختبارات تعمل على قاعدة بيانات مؤقتة معزولة،
 * وبأسرار اختبار لا تتطابق مع أي أسرار إنتاج.
 */
import os from 'os';
import path from 'path';
import fs from 'fs';

process.env.NODE_ENV = 'test';
if (!process.env.DB_PATH) {
  process.env.DB_PATH = path.join(os.tmpdir(), `cowmonitor-test-${process.pid}-${Date.now()}.db`);
}
const dbFile = process.env.DB_PATH;
process.on('exit', () => {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    try { fs.unlinkSync(dbFile + suffix); } catch { /* ignore */ }
  }
});
// أسرار اختبار ثابتة وطويلة (≥ 32 حرفاً) حتى لا يعتمد الاختبار على ملف .env للمطوّر
const TEST_SECRET = '9f8e7d6c5b4a3928170f1e2d3c4b5a69788796a5b4c3d2e1f001122334455667';
process.env.SESSION_SECRET ||= 'test-session-secret-at-least-32-chars-long';
process.env.FARM_SECRET_KEY ||= TEST_SECRET;
process.env.LORA_GATEWAY_SECRET ||= TEST_SECRET;
process.env.IOT_API_KEY ||= TEST_SECRET;
