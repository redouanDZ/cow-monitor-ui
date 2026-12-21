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
import { useLanguage } from '../context/useLanguage';
import { getCowEstrusStage } from '../utils/estrusStages';

const CameraScannerModal = React.lazy(() => import('./CameraScannerModal'));

export default function FarmerView({ cows, alerts = [], farmStats = null, onSelectCow }) {
  const { dir, tr, tLabel } = useLanguage();
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [vetPhoneNotice, setVetPhoneNotice] = useState('');

  const sickCows = cows.filter(c => c.status === 'treatment');
  const heatCows = cows.filter(c => c.status === 'estrus');
  const healthyCount = Math.max(0, cows.length - sickCows.length - heatCows.length);

  const thiValue = typeof farmStats?.thiIndex === 'number' ? farmStats.thiIndex : null;
  const thiTitle = thiValue === null
    ? tr('حالة القطيع الميدانية: المتابعة اليومية نشطة', 'État du troupeau : suivi quotidien actif')
    : thiValue >= 72
      ? tr(`تنبيه إجهاد حراري (مؤشر THI: ${thiValue})`, `Alerte stress thermique (Indice THI : ${thiValue})`)
      : tr(`مناخ الحظائر معتدل (مؤشر THI: ${thiValue})`, `Climat de l’étable modéré (Indice THI : ${thiValue})`);
  const thiAdvice = farmStats?.thiStatus || (
    thiValue !== null && thiValue >= 72
      ? tr('يُرجى تشغيل مراوح الحظائر وتوفير مياه شرب باردة لتفادي انخفاض إنتاج الحليب.', 'Activez les ventilateurs et fournissez de l’eau fraîche pour éviter la baisse laitière.')
      : tr('الظروف الحرارية مناسبة؛ واصل المراقبة الروتينية والتأكد من نظافة المعالف والمشارب.', 'Conditions thermiques optimales ; poursuivez la surveillance habituelle.')
  );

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
            background: 'var(--success-light)',
            color: 'var(--success-text)',
            border: '1px solid var(--success-border)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            marginInlineStart: '6px'
          }}
        >
          {tr('✓ تم تأكيده من الطبيب', '✓ Confirmé par le vétérinaire')}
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
            background: 'var(--critical-light)',
            color: 'var(--critical-text)',
            border: '1px solid var(--critical-border)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            marginInlineStart: '6px'
          }}
        >
          {tr('✗ إنذار كاذب', '✗ Fausse alerte')}
        </span>
      );
    }

    return null;
  };

  return (
    <div className="content-body farmer-container" style={{ direction: dir, padding: '16px' }}>
      <div className="farmer-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: 'var(--warning-light)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--warning-text)', flexShrink: 0 }}>
            <Sun size={32} />
          </div>
          <div>
            <h2 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--warning-text)' }}>
              {thiTitle}
            </h2>
            <p style={{ fontSize: '15px', color: 'var(--warning-text)', marginTop: '4px', fontWeight: '600' }}>
              {thiAdvice}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button 
            onClick={() => setIsScannerOpen(true)}
            className="action-btn farmer-btn-large action-btn-primary"
            aria-label={tr('مسح قرط البقرة بالكاميرا', 'Scanner la boucle par caméra')}
            style={{ fontSize: '15px', minHeight: '44px' }}
          >
            <Camera size={20} />
            <span>{tr('مسح قرط البقرة بالكاميرا', 'Scanner boucle / QR')}</span>
          </button>

          {farmStats?.vetPhone ? (
            <a 
              href={`tel:${farmStats.vetPhone}`} 
              className="action-btn farmer-btn-large" 
              aria-label={tr('اتصال بالطبيب البيطري', 'Appeler le vétérinaire')}
              style={{ background: 'var(--on-accent)', color: 'var(--critical-text)', borderColor: 'var(--critical-border)', textDecoration: 'none', minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Phone size={20} />
              <span>{tr('اتصال بالطبيب البيطري', 'Appeler le vétérinaire')}</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setVetPhoneNotice(tr('لم يتم ضبط رقم هاتف الطبيب البيطري في إعدادات المزرعة بعد.', 'Le numéro du vétérinaire n’est pas encore configuré dans les paramètres.'))}
              className="action-btn farmer-btn-large"
              aria-label={tr('معلومات الاتصال بالطبيب البيطري', 'Contact vétérinaire')}
              style={{ background: 'var(--on-accent)', color: 'var(--critical-text)', borderColor: 'var(--critical-border)', minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Phone size={20} />
              <span>{tr('اتصال بالطبيب البيطري', 'Appeler le vétérinaire')}</span>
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
            <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: 'var(--critical)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <AlertTriangle size={24} />
            </div>
            <div>
              <h3 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--critical-text)' }}>
                {tr(`أبقار مريضة تحتاج معاينة فورية (${sickCows.length} أبقار)`, `Vaches malades à examiner (${sickCows.length})`)}
              </h3>
              <p style={{ fontSize: '14px', color: 'var(--critical-text)', fontWeight: '600' }}>
                {tr('ظهرت عليها علامات حمى أو قلة الأكل؛ يُرجى فحصها في الحظيرة فوراً.', 'Signes de fièvre ou baisse d’activité détectés ; examen rapide requis.')}
              </p>
            </div>
          </div>
          <span style={{ background: 'var(--on-accent)', color: 'var(--critical-text)', padding: '6px 14px', borderRadius: 'var(--radius-full)', fontWeight: '800', fontSize: '14px', border: '1.5px solid var(--critical)' }}>
            {tr('مطلوب تدخل عاجل', 'Intervention urgente')}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '14px', marginTop: '16px' }}>
          {sickCows.map(cow => (
            <div key={cow.id} className="farmer-cow-item" style={{ borderInlineStart: '6px solid var(--critical)', padding: '14px', background: 'var(--on-accent)', borderRadius: '12px' }}>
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
                    <div style={{ fontSize: '13px', color: 'var(--critical-text)', fontWeight: '700', marginTop: '2px' }}>
                      {tr(`حرارة مرتفعة ${cow.temperature}°C (حمى)`, `Fièvre élevée ${cow.temperature}°C`)}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                      <MapPin size={13} />
                      <span>{tr('مكانها:', 'Lot :')} {tLabel(cow.group)}</span>
                    </div>
                  </div>
                </div>

                <button 
                  onClick={() => onSelectCow(cow)} 
                  className="action-btn action-btn-primary"
                  aria-label={tr(`افحص البقرة #${cow.tagNumber}`, `Examiner la vache #${cow.tagNumber}`)}
                  style={{ padding: '10px 16px', fontSize: '13.5px', background: 'var(--critical)', minHeight: '44px' }}
                >
                  {tr('افحص البقرة', 'Examiner')}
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
            <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: 'var(--warning)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Flame size={24} />
            </div>
            <div>
              <h3 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--warning-text)' }}>
                {tr(`أبقار جاهزة للتلقيح اليوم (${heatCows.length} أبقار)`, `Vaches prêtes pour insémination (${heatCows.length})`)}
              </h3>
              <p style={{ fontSize: '14px', color: 'var(--warning-text)', fontWeight: '600' }}>
                {tr('في قمة فترة الشبق والنشاط؛ لقّحها اليوم لضمان الحمل والإخصاب الناجح.', 'Pic d’activité et de chaleurs ; inséminer aujourd’hui pour optimiser la fécondation.')}
              </p>
            </div>
          </div>
          <span style={{ background: 'var(--on-accent)', color: 'var(--warning-text)', padding: '6px 14px', borderRadius: 'var(--radius-full)', fontWeight: '800', fontSize: '14px', border: '1.5px solid var(--warning-border)' }}>
            {tr('موعد التلقيح متاح الآن', 'Fenêtre d’IA ouverte')}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '14px', marginTop: '16px' }}>
          {heatCows.map(cow => {
            const stage = getCowEstrusStage(cow);
            const borderColor = stage ? stage.colorVar : 'var(--warning)';
            const bgTint = stage ? stage.bgVar : 'var(--warning-light)';
            const textColor = stage ? stage.textVar : 'var(--warning-text)';
            const borderTint = stage ? stage.borderVar : 'var(--warning-border)';
            return (
            <div key={cow.id} className="farmer-cow-item" style={{ borderInlineStart: `6px solid ${borderColor}`, padding: '14px', background: 'var(--on-accent)', borderRadius: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div className="farmer-tag-badge" style={{ background: bgTint, color: textColor, border: `1.5px solid ${borderTint}` }}>
                    #{cow.tagNumber}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <h4 style={{ fontSize: '17px', fontWeight: '800', color: '#0f172a', margin: 0 }}>{cow.name}</h4>
                      {stage && (
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: '800',
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: bgTint,
                            color: textColor,
                            border: `1px solid ${borderTint}`
                          }}
                        >
                          {tr(stage.arShort, stage.frShort)} ({stage.rangeLabel})
                        </span>
                      )}
                      {getCowReviewBadge(cow, 'estrus')}
                    </div>
                    <div style={{ fontSize: '13px', color: textColor, fontWeight: '700', marginTop: '2px' }}>
                      {stage
                        ? `${tr(stage.arAction, stage.frAction)}${stage.key !== 'expired' ? ` • ${tr('متبقي', 'Restant')} ${stage.hoursRemaining}h` : ''}`
                        : tr('وقت التلقيح الأنسب: خلال 6 ساعات القادمة', 'Moment optimal d’IA : dans les 6 prochaines heures')}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                      <MapPin size={13} />
                      <span>{tr('مكانها:', 'Lot :')} {tLabel(cow.group)}</span>
                    </div>
                  </div>
                </div>

                <button 
                  onClick={() => onSelectCow(cow)} 
                  className="action-btn"
                  aria-label={tr(`تفاصيل تلقيح البقرة #${cow.tagNumber}`, `Détails IA vache #${cow.tagNumber}`)}
                  style={{ padding: '10px 16px', fontSize: '13.5px', background: bgTint, color: textColor, borderColor: borderTint, minHeight: '44px' }}
                >
                  {tr('تفاصيل التلقيح', 'Détails IA')}
                </button>
              </div>
            </div>
            );
          })}
        </div>
      </div>

      {/* 3. GREEN SECTION: HEALTHY HERD STATUS */}
      <div className="farmer-big-card farmer-green-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: 'var(--success)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <CheckCircle2 size={32} />
            </div>
            <div>
              <h3 style={{ fontSize: '22px', fontWeight: '800', color: 'var(--success-text)' }}>
                {tr(`باقي القطيع سليم وبصحة ممتازة (${healthyCount} بقرة)`, `Le reste du troupeau est en bonne santé (${healthyCount})`)}
              </h3>
              <p style={{ fontSize: '15px', color: 'var(--success-text)', fontWeight: '600', marginTop: '4px' }}>
                {tr('جميع الأبقار تتحرك وبدرجة حرارة طبيعية ممتازة، ولا توجد أي بلاغات طارئة أخرى.', 'Activité et températures corporelles normales ; aucune autre alerte urgente.')}
              </p>
            </div>
          </div>

          <div style={{ background: 'var(--on-accent)', padding: '12px 24px', borderRadius: 'var(--radius-md)', border: `1.5px solid ${sickCows.length > 0 ? 'var(--critical-border)' : 'var(--success-border)'}`, textAlign: 'center' }}>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontWeight: 'bold' }}>{tr('الحالة العامة للمزرعة', 'État général de la ferme')}</div>
            <div style={{ fontSize: '20px', fontWeight: '900', color: sickCows.length > 0 ? 'var(--critical-text)' : 'var(--success-text)' }}>
              {sickCows.length > 0
                ? tr(`تحتاج متابعة (${sickCows.length} مريضة)`, `Suivi requis (${sickCows.length} malade(s))`)
                : tr('مستقرة 100%', 'Stable 100%')}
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
              <div>{tr('جاري تحميل الكاميرا والماسح الضوئي...', 'Chargement de la caméra et du scanner...')}</div>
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
