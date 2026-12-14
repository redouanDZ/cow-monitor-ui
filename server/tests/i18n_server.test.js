/**
 * يتحقق أن كل رسالة خطأ/نجاح عربية في الخادم لها ترجمة فرنسية، وأن الوسيط يعمل فعلياً.
 * التشغيل: npm run test:i18n
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { translateMessage, localizeResponses } from '../middleware/i18n.js';
import { FR_MESSAGES } from '../i18n/fr.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(__dirname, '..');
let passed = 0, failed = 0;
const ok = (c, name, extra = '') => { if (c) { console.log(`  ✅ PASSED: ${name}`); passed++; } else { console.error(`  ❌ FAILED: ${name} ${extra}`); failed++; } };

const AR = /[\u0600-\u06FF]/;
const files = ['routes', 'middleware', 'auth'].flatMap(d =>
  fs.readdirSync(path.join(serverDir, d)).filter(f => f.endsWith('.js')).map(f => path.join(serverDir, d, f))
).concat(path.join(serverDir, 'index.js'));

const found = new Set();
const re1 = /(?:error|message)\s*:\s*(?:[^'"`\n]*?)(['"`])((?:\\.|(?!\1).)*?)\1/g;
const re2 = /handleRouteError\([^,]+,[^,]+,\s*(['"`])((?:\\.|(?!\1).)*?)\1/g;
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  for (const re of [re1, re2]) {
    re.lastIndex = 0;
    for (const m of s.matchAll(re)) if (AR.test(m[2])) found.add(m[2]);
  }
}

console.log('🌐 [i18n Server] فحص تغطية الترجمة الفرنسية\n');
const missing = [];
for (const msg of found) {
  const tr = translateMessage(msg.replace(/\$\{[^}]+\}/g, 'X'), 'fr');
  const plain = msg.replace(/\$\{[^}]+\}/g, 'X');
  if (tr === plain) missing.push(msg);
}
ok(found.size > 100, `تم العثور على ${found.size} رسالة عربية في الخادم`);
ok(missing.length === 0, `كل الرسائل مترجمة (${found.size - missing.length}/${found.size})`, '\n   ' + missing.join('\n   '));

// الترجمة تحافظ على بادئة الرمز وتترجم القوالب الديناميكية
ok(translateMessage('SESSION_EXPIRED: انتهت صلاحية الجلسة', 'fr') === 'SESSION_EXPIRED: Session expirée', 'بادئة الرمز محفوظة');
ok(translateMessage('تم التبديل بنجاح إلى مزرعة الشمال', 'fr') === 'Basculement réussi vers مزرعة الشمال', 'القالب الديناميكي يحافظ على القيمة');
ok(translateMessage('شيء غير معروف', 'fr') === 'شيء غير معروف', 'نص غير معروف يبقى كما هو');
ok(translateMessage('الجلسة', 'ar') === 'الجلسة', 'العربية لا تُمسّ');
ok(FR_MESSAGES.size > 100, 'القاموس يحوي أكثر من 100 مدخل');
// لا تُترك محارف عربية في أي ترجمة
const leaked = [...FR_MESSAGES.values()].filter(v => AR.test(v));
ok(leaked.length === 0, 'لا محارف عربية داخل الترجمات الفرنسية', leaked.join(' | '));

// اختبار تشغيلي عبر HTTP
const app = express();
app.use(localizeResponses);
app.get('/x', (_req, res) => res.status(404).json({ success: false, error: 'VALIDATION_ERROR: حالة البقرة غير صالحة' }));
const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const url = `http://127.0.0.1:${srv.address().port}/x`;
const frBody = await (await fetch(url, { headers: { 'X-Lang': 'fr' } })).json();
const arBody = await (await fetch(url)).json();
const acceptFr = await (await fetch(url, { headers: { 'Accept-Language': 'fr-FR' } })).json();
srv.close();
ok(frBody.error === 'VALIDATION_ERROR: Statut de la vache invalide', 'X-Lang: fr → استجابة فرنسية', frBody.error);
ok(arBody.error.includes('حالة البقرة'), 'بدون الترويسة → عربية');
ok(acceptFr.error.includes('حالة البقرة'), 'Accept-Language وحده لا يغيّر اللغة');

console.log(`\n🏁 [i18n Server Results] ${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
