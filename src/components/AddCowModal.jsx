import React, { useState, useRef } from 'react';
import { X, Plus, AlertCircle, Loader2 } from 'lucide-react';
import { useModalAccessibility } from '../hooks/useModalAccessibility';

export default function AddCowModal({ onClose, onAddCow }) {
  const modalRef = useRef(null);
  useModalAccessibility({ isOpen: true, onClose, modalRef });

  const [tagNumber, setTagNumber] = useState('');
  const [name, setName] = useState('');
  const [breed, setBreed] = useState('هولشتاين (Holstein)');
  const [group, setGroup] = useState('حظيرة الحليب (أ)');
  const [deviceId, setDeviceId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!tagNumber.trim() || !name.trim()) {
      setErrorMsg('رقم القرط واسم البقرة مطلوبان');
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
        onClose();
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
            تسجيل بقرة جديدة وتعيين طوق ESP32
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

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label htmlFor="cow-tag-number" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
              رقم القرط (Tag Number) *
            </label>
            <input 
              id="cow-tag-number"
              type="text" 
              required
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
                <option value="سيمينتال (Simmental)">سيمينتال (Simmental)</option>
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
              placeholder="مثال: ESP32-CM-9A4B (يُولد تلقائياً إن تُرك فارغاً)" 
              value={deviceId} 
              onChange={(e) => setDeviceId(e.target.value)} 
              disabled={isSubmitting}
              style={{ width: '100%', direction: 'ltr', textAlign: 'right' }}
            />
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
      </div>
    </div>
  );
}
