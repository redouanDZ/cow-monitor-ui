/**
 * 🔐 CowMonitor Cryptographic Password Engine
 * --------------------------------------------
 * استخدام scrypt مع salt عشوائي، معاملات تكلفة أمنية عالية (N=2^15)،
 * مقارنة آمنة زمنياً timingSafeEqual، ومحاكاة التحقق الوهمي لمنع هجمات التوقيت.
 */

import crypto from 'crypto';

const SCRYPT_N = 32768; // 2^15 Cost Parameter
const SCRYPT_R = 8;     // Block size
const SCRYPT_P = 1;     // Parallelization
const KEY_LEN = 64;     // 64 bytes = 512 bits derived key
const MAX_MEM = 64 * 1024 * 1024; // 64 MB

// قائمة محلية بكلمات المرور الشائعة المحظورة
export const FORBIDDEN_PASSWORDS = new Set([
  '1234567890',
  'password123',
  'password1234',
  'admin12345',
  'qwertyuiop',
  'cowmonitor123',
  '12345678910',
  'welcome1234',
  'pass12345678',
  'iloveyou123'
]);

/**
 * التحقق من معايير قوة كلمة المرور
 */
export function validatePasswordStrength(password) {
  if (!password || typeof password !== 'string') {
    return { valid: false, error: 'كلمة المرور مطلوبة' };
  }
  if (password.length < 10) {
    return { valid: false, error: 'يجب ألا تقل كلمة المرور عن 10 أحرف' };
  }
  if (FORBIDDEN_PASSWORDS.has(password.toLowerCase())) {
    return { valid: false, error: 'كلمة المرور هذه شائعة جداً وسهلة التخمين، يرجى اختيار كلمة مرور أقوى' };
  }
  return { valid: true };
}

/**
 * تجزئة كلمة المرور باستخدام scrypt
 */
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      KEY_LEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: MAX_MEM },
      (err, derivedKey) => {
        if (err) return reject(err);
        resolve(`scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derivedKey.toString('hex')}`);
      }
    );
  });
}

/**
 * التحقق من صحة كلمة المرور بمقارنة آمنة زمنياً
 */
export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || !storedHash || typeof storedHash !== 'string' || !storedHash.startsWith('scrypt$')) {
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 6) return false;

  const [, nStr, rStr, pStr, salt, expectedHex] = parts;
  const N = parseInt(nStr, 10);
  const r = parseInt(rStr, 10);
  const p = parseInt(pStr, 10);

  return new Promise((resolve) => {
    crypto.scrypt(
      password,
      salt,
      KEY_LEN,
      { N, r, p, maxmem: MAX_MEM },
      (err, derivedKey) => {
        if (err) return resolve(false);

        const expectedBuf = Buffer.from(expectedHex, 'hex');
        if (derivedKey.length !== expectedBuf.length) {
          return resolve(false);
        }

        const isValid = crypto.timingSafeEqual(derivedKey, expectedBuf);
        resolve(isValid);
      }
    );
  });
}

// عينة تجزئة وهمية لتنفيذ scrypt بزمن متطابق حتى لو كان المستخدم غير موجود
const DUMMY_HASH = `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$0123456789abcdef0123456789abcdef$${'0'.repeat(KEY_LEN * 2)}`;

/**
 * تشغيل scrypt وهمي لحماية الخادم من هجمات كشف وجود الحسابات عبر قياس زمن الاستجابة (Timing Attacks)
 */
export async function runDummyPasswordVerification(password) {
  return verifyPassword(password || 'dummy-password-sample', DUMMY_HASH);
}
