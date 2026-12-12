import React, { useState, useRef, useEffect } from 'react';
import { X, Plus, AlertCircle, Loader2, CheckCircle2, Copy, Check } from 'lucide-react';
import { useModalAccessibility } from '../hooks/useModalAccessibility';
import { useAuth } from '../context/useAuth';

export default function AddCowModal({ onClose, onAddCow }) {
  const { hasPermission } = useAuth();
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
      setErrorMsg('تعذر النسخ التلقائي، يرجى النسخ يدوياً');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanTag = tagNumber.trim();
    const cleanName = name.trim();
    const cleanDev = deviceId.trim();

    if (!cleanTag || !cleanName) {
      setErrorMsg('رقم القرط واسم البقرة مطلوبان');
      return;
    }
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(cleanTag)) {
      setErrorMsg('رقم القرط يجب أن يحتوي على أحرف إنجليزية أو أرقام فقط (1 إلى 20 محرفاً)');
      return;
    }
    if (cleanName.length > 50) {
      setErrorMsg('اسم البقرة يجب ألا يتجاوز 50 حرفاً');
      return;
    }
    if (cleanDev && !/^[A-Za-z0-9_-]{3,30}$/.test(cleanDev)) {
      setErrorMsg('معرّف الطوق غير صالح (3 إلى 30 محرفاً إنجليزياً أو رقماً أو - أو _)');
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
        setErrorMsg(result?.error || 'حدث خطأ أثناء تسجيل البقرة في الخادم');
      }
    } catch (err) {
      setErrorMsg(err.message || 'تعذر إتمام عملية التسجيل');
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
        style={{ maxWidth: '520px', direction: 'rtl' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h3 id="add-cow-title" style={{ fontSize: '18px', fontWeight: '800', margin: 0 }}>
            {createdCredentials ? 'تم تسجيل البقرة وربط طوق ESP32' : 'تسجيل بقرة جديدة وتعيين طوق ESP32'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="action-btn"
            aria-label="إغلاق النافذة"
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
              <span>تمت إضافة البقرة #{createdCredentials.tagNumber} ({createdCredentials.name}) وتوليد بيانات الطوق.</span>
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
                  معرّف الطوق (DEVICE_ID)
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
                    <span>{copiedField === 'deviceId' ? 'تم النسخ' : 'نسخ'}</span>
                  </button>
                </div>
              </div>

              {createdCredentials.secretKey && (
                <div>
                  <div style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    المفتاح السري (SECRET_KEY)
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
                      <span>{copiedField === 'secretKey' ? 'تم النسخ' : 'نسخ'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
              {createdCredentials.secretKey
                ? 'انسخ DEVICE_ID و SECRET_KEY وضعهما في كود ESP32 داخل Arduino IDE. يمكنك أيضاً رؤيتهما لاحقاً من صفحة الأجهزة.'
                : (canPairCollar
                    ? 'تم ربط الطوق بنجاح. يمكنك استعراض المفتاح السري لاحقاً من صفحة الأجهزة.'
                    : 'تم تسجيل البقرة وربط معرّف الطوق بنجاح. يمكن لمالك المزرعة استخراج المفتاح السري للطوق من صفحة الأجهزة.')}
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={onClose}
                className="action-btn action-btn-primary"
                style={{ minHeight: '44px', minWidth: '110px' }}
              >
                تم — إغلاق
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label htmlFor="cow-tag-number" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                رقم القرط (Tag Number) *
              </label>
              <input
                id="cow-tag-number"
                type="text"
                required
                maxLength={20}
                placeholder="مثال: 1099"
                value={tagNumber}
                onChange={(e) => setTagNumber(e.target.value)}
                disabled={isSubmitting}
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label htmlFor="cow-name" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                اسم أو لقب البقرة *
              </label>
              <input
                id="cow-name"
                type="text"
                required
                maxLength={50}
                placeholder="مثال: ياسمينة"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isSubmitting}
                style={{ width: '100%' }}
              />
            </div>

            <div className="grid-2col">
              <div>
                <label htmlFor="cow-breed" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                  السلالة
                </label>
                <select
                  id="cow-breed"
                  value={breed}
                  onChange={(e) => setBreed(e.target.value)}
                  disabled={isSubmitting}
                  style={{ width: '100%' }}
                >
                  <option value="هولشتاين (Holstein)">هولشتاين (Holstein)</option>
                  <option value="مونتبليارد (Montbéliarde)">مونتبليارد (Montbéliarde)</option>
                  <option value="جيرسي (Jersey)">جيرسي (Jersey)</option>
                  <option value="براون سويس (Brown Swiss)">براون سويس (Brown Swiss)</option>
                  <option value="سيمينتال (Simmental)">سيمينتال (Simmental)</option>
                  <option value="بلدي محلي">بلدي محلي</option>
                </select>
              </div>

              <div>
                <label htmlFor="cow-group" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                  الحظيرة / المجموعة
                </label>
                <select
                  id="cow-group"
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  disabled={isSubmitting}
                  style={{ width: '100%' }}
                >
                  <option value="حظيرة الحليب (أ)">حظيرة الحليب (أ)</option>
                  <option value="حظيرة الحليب (ب)">حظيرة الحليب (ب)</option>
                  <option value="حظيرة العزل الصحي">حظيرة العزل الصحي</option>
                  <option value="حظيرة التجفيف">حظيرة التجفيف</option>
                  <option value="حظيرة الأمهات الحوامل">حظيرة الأمهات الحوامل</option>
                  <option value="حظيرة حديثي الولادة">حظيرة حديثي الولادة</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="cow-device-id" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                معرف طوق التتبع ESP32 (اختياري)
              </label>
              <input
                id="cow-device-id"
                type="text"
                maxLength={30}
                placeholder="مثال: ESP32-CM-9A4B (يُولد تلقائياً إن تُرك فارغاً)"
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                disabled={isSubmitting}
                style={{ width: '100%', direction: 'ltr', textAlign: 'right' }}
              />
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                لا يتطلب مسح QR — يمكنك إدخال معرّف الـ ESP32 يدوياً أو تركه فارغاً لتوليده تلقائياً.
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
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="action-btn action-btn-primary"
                style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: '44px' }}
              >
                {isSubmitting ? <Loader2 size={16} className="spin-icon" /> : <Plus size={16} />}
                <span>{isSubmitting ? 'جاري التسجيل...' : 'تسجيل وتعيين'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
