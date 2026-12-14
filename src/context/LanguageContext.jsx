import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { LanguageContext } from './languageContextDef.js';

const STORAGE_KEY = 'cowmonitor_lang';

// السلالات والحظائر القياسية (تُخزَّن بالعربية في قاعدة البيانات)
const LABELS_FR = {
  'هولشتاين (Holstein)': 'Holstein',
  'مونتبليارد (Montbéliarde)': 'Montbéliarde',
  'جيرسي (Jersey)': 'Jersey',
  'براون سويس (Brown Swiss)': 'Brown Swiss',
  'سيمينتال (Simmental)': 'Simmental',
  'بلدي محلي': 'Race locale (Baladi)',
  'حظيرة الحليب (أ)': 'Étable laitière (A)',
  'حظيرة الحليب (ب)': 'Étable laitière (B)',
  'حظيرة العزل الصحي': 'Étable d’isolement sanitaire',
  'حظيرة التجفيف': 'Étable de tarissement',
  'حظيرة الأمهات الحوامل': 'Étable des gestantes',
  'حظيرة حديثي الولادة': 'Étable des nouveau-nés'
};

const STATUS_FR = {
  lactating: 'En lactation',
  dry: 'Tarissement',
  estrus: 'Chaleurs (IA prête)',
  treatment: 'Sous traitement',
  pregnant: 'Gestante confirmée'
};

const STATUS_AR = {
  lactating: 'حلوب نشطة',
  dry: 'فترة تجفيف',
  estrus: 'فترة شبق (جاهزة للتلقيح)',
  treatment: 'تحت العلاج',
  pregnant: 'عشار مؤكد'
};

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === 'fr' ? 'fr' : 'ar';
    } catch {
      return 'ar';
    }
  });

  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const isFr = lang === 'fr';

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
    document.title = lang === 'fr'
      ? 'BOVIMOOVE | Plateforme IoT de suivi du troupeau'
      : 'BOVIMOOVE | منصة الرعاية الذكية للماشية والأجهزة الذكية';
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // ignore storage error
    }
  }, [lang, dir]);

  const setLang = useCallback((nextLang) => {
    setLangState(nextLang === 'fr' ? 'fr' : 'ar');
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => (prev === 'ar' ? 'fr' : 'ar'));
  }, []);

  const tr = useCallback((arText, frText) => (lang === 'fr' ? frText : arText), [lang]);

  const tStatus = useCallback((status, fallbackLabel) => {
    if (lang === 'fr') return STATUS_FR[status] || fallbackLabel || status;
    return fallbackLabel || STATUS_AR[status] || status;
  }, [lang]);

  // ترجمة عرضية للسلالات والحظائر القياسية المخزَّنة بالعربية (القيم المُدخلة يدوياً تبقى كما هي)
  const tLabel = useCallback((val) => {
    if (lang !== 'fr' || typeof val !== 'string') return val;
    return LABELS_FR[val] || val;
  }, [lang]);

  const tLastCheck = useCallback((val) => {
    if (!val) return lang === 'fr' ? 'À l’instant' : 'الآن';
    if (lang !== 'fr') return val;
    if (val === 'الآن') return 'À l’instant';
    return val.replace(/^الآن/, 'À l’instant');
  }, [lang]);

  const value = useMemo(() => ({
    lang,
    dir,
    isFr,
    setLang,
    toggleLang,
    tr,
    tStatus,
    tLabel,
    tLastCheck
  }), [lang, dir, isFr, setLang, toggleLang, tr, tStatus, tLabel, tLastCheck]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}
