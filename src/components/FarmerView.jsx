import React, { useState } from 'react';
import { 
  AlertTriangle, 
  Flame, 
  CheckCircle2, 
  Phone, 
  Camera, 
  MapPin, 
  Sun
} from 'lucide-react';

const CameraScannerModal = React.lazy(() => import('./CameraScannerModal'));

export default function FarmerView({ cows, alerts = [], farmStats = null, onSelectCow }) {
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [vetPhoneNotice, setVetPhoneNotice] = useState('');

  const sickCows = cows.filter(c => c.status === 'treatment');
  const heatCows = cows.filter(c => c.status === 'estrus');
  const healthyCount = Math.max(0, cows.length - sickCows.length - heatCows.length);

  const thiValue = typeof farmStats?.thiIndex === 'number' ? farmStats.thiIndex : null;
  const thiTitle = thiValue === null
    ? 'حالة القطيع الميدانية: المتابعة اليومية نشطة'
    : thiValue >= 72
      ? `تنبيه إجهاد حراري (مؤشر THI: ${thiValue}) ☀️`
      : `مناخ الحظائر معتدل (مؤشر THI: ${thiValue}) 🌿`;
  const thiAdvice = farmStats?.thiStatus || (
    thiValue !== null && thiValue >= 72
      ? 'يُرجى تشغيل مراوح الحظائر وتوفير مياه شرب باردة لتفادي انخفاض إنتاج الحليب.'
      : 'الظروف الحرارية مناسبة؛ واصل المراقبة الروتينية والتأكد من نظافة المعالف والمشارب.'
  );

  // Helper to render small clear badge if latest non-shadow alert was reviewed by vet
  const getCowReviewBadge = (cow, alertType) => {
    const alert = alerts.find(a =>
      !a.isShadow &&
      (a.cowId === cow.id || a.tagNumber === cow.tagNumber) &&
      (!alertType || a.type === alertType)
    );
    const review = alert?.latestReview;
    if (!review) return null;

    if (review.verdict === 'confirmed') {
      return (
        <span 
          style={{
            fontSize: '11.5px',
            fontWeight: '800',
            padding: '3px 8px',
            borderRadius: '12px',
            background: '#dcfce7',
            color: '#15803d',
            border: '1px solid #86efac',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            marginRight: '6px'
          }}
        >
          ✓ تم تأكيده من الطبيب
        </span>
      );
    }

    if (review.verdict === 'false_positive') {
      return (
        <span 
          style={{
            fontSize: '11.5px',
            fontWeight: '800',
            padding: '3px 8px',
            borderRadius: '12px',
            background: '#fee2e2',
            color: '#b91c1c',
            border: '1px solid #fca5a5',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            marginRight: '6px'
          }}
        >
          ✗ إنذار كاذب
        </span>
      );
    }

    return null;
  };

  return (
    <div className="content-body farmer-container" style={{ direction: 'rtl', padding: '16px' }}>
      {/* Top Friendly Farmer Weather Alert */}
      <div className="farmer-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706', flexShrink: 0 }}>
            <Sun size={32} />
          </div>
          <div>
            <h2 style={{ fontSize: '20px', fontWeight: '800', color: '#92400e' }}>
              {thiTitle}
            </h2>
            <p style={{ fontSize: '15px', color: '#78350f', marginTop: '4px', fontWeight: '600' }}>
              {thiAdvice}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button 
            onClick={() => setIsScannerOpen(true)}
            className="action-btn farmer-btn-large action-btn-primary"
            aria-label="مسح قرط البقرة بالكاميرا"
            style={{ fontSize: '15px', minHeight: '44px' }}
          >
            <Camera size={20} />
            <span>مسح قرط البقرة بالكاميرا 📷</span>
          </button>

          {farmStats?.vetPhone ? (
            <a 
              href={`tel:${farmStats.vetPhone}`} 
              className="action-btn farmer-btn-large" 
              aria-label="اتصال بالطبيب البيطري"
              style={{ background: '#ffffff', color: '#dc2626', borderColor: '#fca5a5', textDecoration: 'none', minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Phone size={20} />
              <span>اتصال بالطبيب البيطري 📞</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setVetPhoneNotice('لم يتم ضبط رقم هاتف الطبيب البيطري في إعدادات المزرعة بعد.')}
              className="action-btn farmer-btn-large"
              aria-label="معلومات الاتصال بالطبيب البيطري"
              style={{ background: '#ffffff', color: '#dc2626', borderColor: '#fca5a5', minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Phone size={20} />
              <span>اتصال بالطبيب البيطري 📞</span>
            </button>
          )}
        </div>
      </div>

      {vetPhoneNotice && (
        <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'var(--info-light)', border: '1px solid var(--info-border)', color: 'var(--info-text)', fontSize: '13px', fontWeight: '700' }}>
          {vetPhoneNotice}
        </div>
      )}

      {/* 1. RED SECTION: SICK COWS NEEDING CHECKUP */}
      <div className="farmer-big-card farmer-red-card" style={{ marginBottom: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: '#dc2626', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <AlertTriangle size={24} />
            </div>
            <div>
              <h3 style={{ fontSize: '20px', fontWeight: '800', color: '#991b1b' }}>
                🔴 أبقار مريضة تحتاج معاينة فورية ({sickCows.length} أبقار)
              </h3>
              <p style={{ fontSize: '14px', color: '#7f1d1d', fontWeight: '600' }}>
                ظهرت عليها علامات حمى أو قلة الأكل؛ يُرجى فحصها في الحظيرة فوراً.
              </p>
            </div>
          </div>
          <span style={{ background: '#ffffff', color: '#dc2626', padding: '6px 14px', borderRadius: 'var(--radius-full)', fontWeight: '800', fontSize: '14px', border: '1.5px solid #f87171' }}>
            مطلوب تدخل عاجل
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '14px', marginTop: '16px' }}>
          {sickCows.map(cow => (
            <div key={cow.id} className="farmer-cow-item" style={{ borderRight: '6px solid #dc2626', padding: '14px', background: '#ffffff', borderRadius: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div className="farmer-tag-badge farmer-tag-red">
                    #{cow.tagNumber}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <h4 style={{ fontSize: '17px', fontWeight: '800', color: '#0f172a', margin: 0 }}>{cow.name}</h4>
                      {getCowReviewBadge(cow, 'fever')}
                    </div>
                    <div style={{ fontSize: '13px', color: '#dc2626', fontWeight: '700', marginTop: '2px' }}>
                      حرارة مرتفعة {cow.temperature}°C (حمى)
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                      <MapPin size={13} />
                      <span>مكانها: {cow.group}</span>
                    </div>
                  </div>
                </div>

                <button 
                  onClick={() => onSelectCow(cow)} 
                  className="action-btn action-btn-primary"
                  aria-label={`افحص البقرة #${cow.tagNumber}`}
                  style={{ padding: '10px 16px', fontSize: '13.5px', background: '#dc2626', minHeight: '44px' }}
                >
                  افحص البقرة 🔍
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 2. AMBER SECTION: HEAT & INSEMINATION TODAY */}
      <div className="farmer-big-card farmer-amber-card" style={{ marginBottom: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: '#d97706', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Flame size={24} />
            </div>
            <div>
              <h3 style={{ fontSize: '20px', fontWeight: '800', color: '#92400e' }}>
                🟡 أبقار جاهزة للتلقيح اليوم ({heatCows.length} أبقار)
              </h3>
              <p style={{ fontSize: '14px', color: '#78350f', fontWeight: '600' }}>
                في قمة فترة الشبق والنشاط؛ لقّحها اليوم لضمان الحمل والإخصاب الناجح.
              </p>
            </div>
          </div>
          <span style={{ background: '#ffffff', color: '#d97706', padding: '6px 14px', borderRadius: 'var(--radius-full)', fontWeight: '800', fontSize: '14px', border: '1.5px solid #fbbf24' }}>
            موعد التلقيح متاح الآن
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '14px', marginTop: '16px' }}>
          {heatCows.map(cow => (
            <div key={cow.id} className="farmer-cow-item" style={{ borderRight: '6px solid #d97706', padding: '14px', background: '#ffffff', borderRadius: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div className="farmer-tag-badge farmer-tag-amber">
                    #{cow.tagNumber}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <h4 style={{ fontSize: '17px', fontWeight: '800', color: '#0f172a', margin: 0 }}>{cow.name}</h4>
                      {getCowReviewBadge(cow, 'estrus')}
                    </div>
                    <div style={{ fontSize: '13px', color: '#d97706', fontWeight: '700', marginTop: '2px' }}>
                      وقت التلقيح الأنسب: خلال 6 ساعات القادمة
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                      <MapPin size={13} />
                      <span>مكانها: {cow.group}</span>
                    </div>
                  </div>
                </div>

                <button 
                  onClick={() => onSelectCow(cow)} 
                  className="action-btn"
                  aria-label={`تفاصيل تلقيح البقرة #${cow.tagNumber}`}
                  style={{ padding: '10px 16px', fontSize: '13.5px', background: '#fef3c7', color: '#92400e', borderColor: '#fcd34d', minHeight: '44px' }}
                >
                  تفاصيل التلقيح 🐄
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3. GREEN SECTION: HEALTHY HERD STATUS */}
      <div className="farmer-big-card farmer-green-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#059669', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <CheckCircle2 size={32} />
            </div>
            <div>
              <h3 style={{ fontSize: '22px', fontWeight: '800', color: '#065f46' }}>
                🟢 باقي القطيع سليم وبصحة ممتازة ({healthyCount} بقرة)
              </h3>
              <p style={{ fontSize: '15px', color: '#047857', fontWeight: '600', marginTop: '4px' }}>
                جميع الأبقار تتحرك وبدرجة حرارة طبيعية ممتازة، ولا توجد أي بلاغات طارئة أخرى.
              </p>
            </div>
          </div>

          <div style={{ background: '#ffffff', padding: '12px 24px', borderRadius: 'var(--radius-md)', border: `1.5px solid ${sickCows.length > 0 ? '#fca5a5' : '#86efac'}`, textAlign: 'center' }}>
            <div style={{ fontSize: '13px', color: '#475569', fontWeight: 'bold' }}>الحالة العامة للمزرعة</div>
            <div style={{ fontSize: '20px', fontWeight: '900', color: sickCows.length > 0 ? '#dc2626' : '#059669' }}>
              {sickCows.length > 0 ? `تحتاج متابعة (${sickCows.length} مريضة)` : 'مستقرة 100% 👍'}
            </div>
          </div>
        </div>
      </div>

      {/* Real Camera Scanner Modal */}
      {isScannerOpen && (
        <React.Suspense fallback={
          <div className="modal-backdrop" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="glass-card" style={{ padding: '24px', textAlign: 'center', color: 'var(--text-main)' }}>
              <div className="loading-spinner" style={{ margin: '0 auto 12px auto' }} />
              <div>جاري تحميل الكاميرا والماسح الضوئي...</div>
            </div>
          </div>
        }>
          <CameraScannerModal
            cows={cows}
            onClose={() => setIsScannerOpen(false)}
            onSelectCow={onSelectCow}
          />
        </React.Suspense>
      )}
    </div>
  );
}
