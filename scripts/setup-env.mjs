#!/usr/bin/env node
/**
 * يُنشئ ملف .env من .env.example مع توليد أسرار عشوائية قوية (64 hex) بدل القيم النموذجية.
 *
 * الاستخدام:
 *   npm run setup                                   # بيئة تطوير محلية
 *   npm run setup -- --production --origin https://farm.example.com
 *   npm run setup -- --force                        # استبدال .env موجود (يولّد أسراراً جديدة!)
 *
 * بعد ذلك أنشئ حساب المدير:  npm run create-admin -- you@example.com "كلمة-مرور-قوية-10+"
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const examplePath = path.join(root, '.env.example');
const envPath = path.join(root, '.env');

const args = process.argv.slice(2);
const force = args.includes('--force');
const production = args.includes('--production');
const originIdx = args.indexOf('--origin');
const origin = originIdx >= 0 ? args[originIdx + 1] : null;

if (fs.existsSync(envPath) && !force) {
  console.log('ℹ️  ملف .env موجود مسبقاً — لم يتم تغيير شيء. استخدم --force لاستبداله (سيُولّد أسراراً جديدة).');
  process.exit(0);
}
if (!fs.existsSync(examplePath)) {
  console.error('❌ لم يتم العثور على .env.example');
  process.exit(1);
}
if (production && !origin) {
  console.error('❌ في وضع الإنتاج يجب تحديد الأصل: --origin https://your-domain');
  process.exit(1);
}
if (origin) {
  try { new URL(origin); } catch { console.error('❌ قيمة --origin ليست رابطاً صالحاً'); process.exit(1); }
}

const rand = () => crypto.randomBytes(32).toString('hex');
let content = fs.readFileSync(examplePath, 'utf8');
const setVar = (name, value) => {
  const re = new RegExp(`^${name}=.*$`, 'm');
  if (re.test(content)) content = content.replace(re, () => `${name}=${value}`);
  else content += `\n${name}=${value}\n`;
};

for (const name of ['SESSION_SECRET', 'FARM_SECRET_KEY', 'LORA_GATEWAY_SECRET', 'IOT_API_KEY']) setVar(name, rand());
if (production) {
  setVar('NODE_ENV', 'production');
  setVar('COOKIE_SECURE', origin.startsWith('https://') ? 'true' : 'false');
  setVar('ALLOWED_ORIGINS', origin);
}

fs.writeFileSync(envPath, content, { mode: 0o600 });
console.log(`✅ تم إنشاء ${path.relative(process.cwd(), envPath) || '.env'} بأسرار عشوائية جديدة (${production ? 'production' : 'development'}).`);
console.log('➡️  الخطوة التالية:  npm run create-admin -- <email> <password>');
if (production && !origin.startsWith('https://')) {
  console.log('⚠️  الأصل ليس HTTPS: COOKIE_SECURE=false سيمنع بدء الخادم في الإنتاج. استخدم HTTPS (انظر DEPLOYMENT_AND_TLS_GUIDE.md).');
}
