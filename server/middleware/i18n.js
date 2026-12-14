/**
 * 🌐 ترجمة رسائل الاستجابة (error / message) إلى الفرنسية عند الطلب.
 * الواجهة ترسل ترويسة X-Lang: fr (انظر src/services/api.js). الافتراضي العربية بلا أي تغيير.
 * نستخدم ترويسة صريحة بدل Accept-Language حتى لا يتلقى مستخدم بمتصفح فرنسي وواجهة عربية رسائل فرنسية.
 */
import { FR_MESSAGES, FR_PATTERNS } from '../i18n/fr.js';

const CODE_PREFIX = /^([A-Z_]+): ([\s\S]*)$/;

export function translateMessage(text, lang) {
  if (lang !== 'fr' || typeof text !== 'string') return text;
  let code = '';
  let body = text;
  const m = CODE_PREFIX.exec(text);
  if (m) { code = `${m[1]}: `; body = m[2]; }
  let out = FR_MESSAGES.get(body);
  if (out === undefined) {
    for (const [re, fn] of FR_PATTERNS) {
      const mm = re.exec(body);
      if (mm) { out = fn(mm); break; }
    }
  }
  return out === undefined ? text : code + out;
}

export function localizeResponses(req, res, next) {
  const lang = String(req.headers['x-lang'] || '').toLowerCase() === 'fr' ? 'fr' : 'ar';
  if (lang !== 'fr') return next();
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const copy = { ...body };
      if (typeof copy.error === 'string') copy.error = translateMessage(copy.error, lang);
      if (typeof copy.message === 'string') copy.message = translateMessage(copy.message, lang);
      return originalJson(copy);
    }
    return originalJson(body);
  };
  return next();
}
