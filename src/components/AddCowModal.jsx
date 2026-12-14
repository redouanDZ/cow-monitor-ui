import React, { useState, useRef, useEffect } from 'react';
import { X, Plus, AlertCircle, Loader2, CheckCircle2, Copy, Check } from 'lucide-react';
import { useModalAccessibility } from '../hooks/useModalAccessibility';
import { useAuth } from '../context/useAuth';
import { useLanguage } from '../context/useLanguage';

export default function AddCowModal({ onClose, onAddCow }) {
  const { hasPermission } = useAuth();
  const { lang, dir, tr } = useLanguage();
  const canPairCollar = hasPermission('pair_collar');

  const modalRef = useRef(null);
  useModalAccessibility({ isOpen: true, onClose, modalRef });

  const [tagNumber, setTagNumber] = useState('');
  const [name, setName] = useState('');
  const [breed, setBreed] = useState('هولشتاين (Holstein)');
  const [group, setGroup] = useState('حظيرة الحليب (أ)');
  const [deviceId, setDeviceId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState(null);
  const [copiedField, setCopiedField] = useState('');
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopy = async (value, field) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedField((prev) => (prev === field ? '' : prev));
      }, 1800);
    } catch {
      setErrorMsg(tr('تعذر النسخ التلقائي، يرجى النسخ يدوياً', 'Copie automatique impossible, copiez manuellement'));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanTag = tagNumber.trim();
    const cleanName = name.trim();
    const cleanDev = deviceId.trim();

    if (!cleanTag || !cleanName) {
      setErrorMsg(tr('رقم القرط واسم البقرة مطلوبان', 'Le numéro de boucle et le nom sont requis'));
      return;
    }
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(cleanTag)) {
      setErrorMsg(tr('رقم القرط يجب أن يحتوي على أحرف إنجليزية أو أرقام فقط (1 إلى 20 محرفاً)', 'Le numéro de boucle doit contenir 1 à 20 caractères alphanumériques'));
      return;
    }
    if (cleanName.length > 50) {
      setErrorMsg(tr('اسم البقرة يجب ألا يتجاوز 50 حرفاً', 'Le nom ne doit pas dépasser 50 caractères'));
      return;
    }
    if (cleanDev && !/^[A-Za-z0-9_-]{3,30}$/.test(cleanDev)) {
      setErrorMsg(tr('معرّف الطوق غير صالح (3 إلى 30 محرفاً إنجليزياً أو رقماً أو - أو _)', 'Identifiant collier invalide (3 à 30 caractères alphanumériques, - ou _)'));
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMsg('');

      const payload = {
        tagNumber: tagNumber.trim(),
        name: name.trim(),
        breed: breed.trim(),
        group: group.trim(),
        deviceId: deviceId.trim() || undefined
      };

      const result = await onAddCow(payload);
      if (result && result.success) {
        if (result.deviceId || result.secretKey) {
          setCreatedCredentials({
            tagNumber: tagNumber.trim(),
            name: name.trim(),
            deviceId: result.deviceId,
            secretKey: result.secretKey
          });
        } else {
          onClose();
        }
      } else {
        setErrorMsg(result?.error || tr('حدث خطأ أثناء تسجيل البقرة في الخادم', 'Erreur lors de l’enregistrement sur le serveur'));
      }
    } catch (err) {
      setErrorMsg(err.message || tr('تعذر إتمام عملية التسجيل', 'Échec de l’enregistrement'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-cow-title"
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '520px', direction: dir }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h3 id="add-cow-title" style={{ fontSize: '18px', fontWeight: '800', margin: 0 }}>
            {createdCredentials
              ? tr('تم تسجيل البقرة وربط طوق ESP32', 'Vache enregistrée et collier ESP32 associé')
              : tr('تسجيل بقرة جديدة وتعيين طوق ESP32', 'Nouvelle vache & collier ESP32')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="action-btn"
            aria-label={tr('إغلاق النافذة', 'Fermer')}
            style={{ minHeight: '44px', minWidth: '44px', padding: '10px' }}
          >
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 14px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--critical-light)',
            border: '1px solid var(--critical-border)',
            color: 'var(--critical-text)',
            fontSize: '13px',
            fontWeight: '600',
            marginBottom: '16px'
          }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{errorMsg}</span>
          </div>
        )}

        {createdCredentials ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '12px 14px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--primary-light)',
              color: 'var(--primary)',
              fontSize: '14px',
              fontWeight: '700'
            }}>
              <CheckCircle2 size={20} style={{ flexShrink: 0 }} />
              <span>{tr(`تمت إضافة البقرة #${createdCredentials.tagNumber} (${createdCredentials.name}) وتوليد بيانات الطوق.`, `Vache #${createdCredentials.tagNumber} (${createdCredentials.name}) ajoutée avec identifiants générés.`)}</span>
            </div>

            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              padding: '12px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--surface-subtle)',
              border: '1px solid var(--border-subtle)'
            }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-muted)', marginBottom: '4px' }}>
                  {tr('معرّف الطوق (DEVICE_ID)', 'Identifiant du collier (DEVICE_ID)')}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <code style={{ fontFamily: 'var(--font-latin)', fontSize: '13px', direction: 'ltr', wordBreak: 'break-all' }}>
                    {createdCredentials.deviceId}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(createdCredentials.deviceId, 'deviceId')}
                    className="action-btn"
                    style={{ minHeight: '36px', padding: '6px 10px' }}
                  >
                    {copiedField === 'deviceId' ? <Check size={14} color="var(--primary)" /> : <Copy size={14} />}
                    <span>{copiedField === 'deviceId' ? tr('تم النسخ', 'Copié') : tr('نسخ', 'Copier')}</span>
                  </button>
                </div>
              </div>

              {createdCredentials.secretKey && (
                <div>
                  <div style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    {tr('المفتاح السري (SECRET_KEY)', 'Clé secrète (SECRET_KEY)')}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <code
                      style={{
                        fontFamily: 'var(--font-latin)',
                        fontSize: '12px',
                        direction: 'ltr',
                        textAlign: 'left',
                        wordBreak: 'break-all',
                        overflowWrap: 'anywhere'
                      }}
                    >
                      {createdCredentials.secretKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopy(createdCredentials.secretKey, 'secretKey')}
                      className="action-btn"
                      style={{ minHeight: '36px', padding: '6px 10px', flexShrink: 0 }}
                    >
                      {copiedField === 'secretKey' ? <Check size={14} color="var(--primary)" /> : <Copy size={14} />}
                      <span>{copiedField === 'secretKey' ? tr('تم النسخ', 'Copié') : tr('نسخ', 'Copier')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
              {createdCredentials.secretKey
                ? tr('انسخ DEVICE_ID و SECRET_KEY وضعهما في كود ESP32 داخل Arduino IDE. يمكنك أيضاً رؤيتهما لاحقاً من صفحة الأجهزة.', 'Copiez DEVICE_ID et SECRET_KEY dans secrets.h (Arduino IDE). Disponibles aussi dans la page Colliers.')
                : (canPairCollar
                    ? tr('تم ربط الطوق بنجاح. يمكنك استعراض المفتاح السري لاحقاً من صفحة الأجهزة.', 'Collier associé. La clé secrète reste accessible depuis la page Colliers.')
                    : tr('تم تسجيل البقرة وربط معرّف الطوق بنجاح. يمكن لمالك المزرعة استخراج المفتاح السري للطوق من صفحة الأجهزة.', 'Vache enregistrée et collier lié. Le propriétaire peut récupérer la clé secrète.'))}
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={onClose}
                className="action-btn action-btn-primary"
                style={{ minHeight: '44px', minWidth: '110px' }}
              >
                {tr('تم — إغلاق', 'Terminé — Fermer')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label htmlFor="cow-tag-number" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                {tr('رقم القرط (Tag Number) *', 'Numéro de boucle (Tag) *')}
              </label>
              <input
                id="cow-tag-number"
                type="text"
                required
                maxLength={20}
                placeholder={tr('مثال: 1099', 'Ex : 1099')}
                value={tagNumber}
                onChange={(e) => setTagNumber(e.target.value)}
                disabled={isSubmitting}
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label htmlFor="cow-name" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                {tr('اسم أو لقب البقرة *', 'Nom de la vache *')}
              </label>
              <input
                id="cow-name"
                type="text"
                required
                maxLength={50}
                placeholder={tr('مثال: ياسمينة', 'Ex : Marguerite')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isSubmitting}
                style={{ width: '100%' }}
              />
            </div>

            <div className="grid-2col">
              <div>
                <label htmlFor="cow-breed" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                  {tr('السلالة', 'Race')}
                </label>
                <select
                  id="cow-breed"
                  value={breed}
                  onChange={(e) => setBreed(e.target.value)}
                  disabled={isSubmitting}
                  style={{ width: '100%' }}
                >
                  <option value="هولشتاين (Holstein)">{tr('هولشتاين (Holstein)', 'Holstein')}</option>
                  <option value="مونتبليارد (Montbéliarde)">{tr('مونتبليارد (Montbéliarde)', 'Montbéliarde')}</option>
                  <option value="جيرسي (Jersey)">{tr('جيرسي (Jersey)', 'Jersey')}</option>
                  <option value="براون سويس (Brown Swiss)">{tr('براون سويس (Brown Swiss)', 'Brown Swiss')}</option>
                  <option value="سيمينتال (Simmental)">{tr('سيمينتال (Simmental)', 'Simmental')}</option>
                  <option value="بلدي محلي">{tr('بلدي محلي', 'Race locale (Baladi)')}</option>
                </select>
              </div>

              <div>
                <label htmlFor="cow-group" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                  {tr('الحظيرة / المجموعة', 'Étable / Lot')}
                </label>
                <select
                  id="cow-group"
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  disabled={isSubmitting}
                  style={{ width: '100%' }}
                >
                  <option value="حظيرة الحليب (أ)">{tr('حظيرة الحليب (أ)', 'Étable laitière (A)')}</option>
                  <option value="حظيرة الحليب (ب)">{tr('حظيرة الحليب (ب)', 'Étable laitière (B)')}</option>
                  <option value="حظيرة العزل الصحي">{tr('حظيرة العزل الصحي', 'Étable d’isolement sanitaire')}</option>
                  <option value="حظيرة التجفيف">{tr('حظيرة التجفيف', 'Étable de tarissement')}</option>
                  <option value="حظيرة الأمهات الحوامل">{tr('حظيرة الأمهات الحوامل', 'Étable des gestantes')}</option>
                  <option value="حظيرة حديثي الولادة">{tr('حظيرة حديثي الولادة', 'Étable des nouveau-nés')}</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="cow-device-id" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                {tr('معرف طوق التتبع ESP32 (اختياري)', 'Identifiant du collier ESP32 (optionnel)')}
              </label>
              <input
                id="cow-device-id"
                type="text"
                maxLength={30}
                placeholder={tr('مثال: ESP32-CM-9A4B (يُولد تلقائياً إن تُرك فارغاً)', 'Ex : ESP32-CM-9A4B (généré auto si vide)')}
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                disabled={isSubmitting}
                style={{ width: '100%', direction: 'ltr', textAlign: lang === 'fr' ? 'left' : 'right' }}
              />
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                {tr('لا يتطلب مسح QR — يمكنك إدخال معرّف الـ ESP32 يدوياً أو تركه فارغاً لتوليده تلقائياً.', 'Aucun QR requis — saisissez l’ID ESP32 ou laissez vide pour génération automatique.')}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '14px' }}>
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="action-btn"
                style={{ minHeight: '44px', minWidth: '80px' }}
              >
                {tr('إلغاء', 'Annuler')}
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="action-btn action-btn-primary"
                style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: '44px' }}
              >
                {isSubmitting ? <Loader2 size={16} className="spin-icon" /> : <Plus size={16} />}
                <span>{isSubmitting ? tr('جاري التسجيل...', 'Enregistrement...') : tr('تسجيل وتعيين', 'Enregistrer')}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
