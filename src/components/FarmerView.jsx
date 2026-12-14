import React, { useState } from 'react';
import { 
  AlertTriangle, 
  Flame, 
  CheckCircle2, 
  Phone, 
  Camera, 
  MapPin, 
  Sun,
  Check,
  X,
  Search
} from 'lucide-react';
import { useLanguage } from '../context/useLanguage';

const CameraScannerModal = React.lazy(() => import('./CameraScannerModal'));

export default function FarmerView({ cows, alerts = [], farmStats = null, onSelectCow }) {
  const { dir, tr, tLabel } = useLanguage();
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [vetPhoneNotice, setVetPhoneNotice] = useState('');

  const sickCows = cows.filter(c => c.status === 'treatment');
  const heatCows = cows.filter(c => c.status === 'estrus');
  const healthyCount = Math.max(0, cows.length - sickCows.length - heatCows.length);

  const thiValue = typeof farmStats?.thiIndex === 'number' ? farmStats.thiIndex : null;
  const isHeatStress = thiValue !== null && thiValue >= 72;
  const thiTitle = thiValue === null
    ? tr('حالة القطيع الميدانية: المتابعة اليومية نشطة', 'État du troupeau : suivi quotidien actif')
    : isHeatStress
      ? tr(`تنبيه إجهاد حراري (مؤشر THI: ${thiValue})`, `Alerte stress thermique (Indice THI : ${thiValue})`)
      : tr(`مناخ الحظائر معتدل (مؤشر THI: ${thiValue})`, `Climat de l’étable modéré (Indice THI : ${thiValue})`);
  const thiAdvice = farmStats?.thiStatus || (
    isHeatStress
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
            background: 'var(--farmer-ok-tag-bg)',
            color: 'var(--status-ok-text)',
            border: '1px solid var(--farmer-ok-tag-border)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            marginInlineStart: '6px'
          }}
        >
          <Check size={12} />
          <span>{tr('تم تأكيده من الطبيب', 'Confirmé par le vétérinaire')}</span>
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
            background: 'var(--farmer-critical-tag-bg)',
            color: 'var(--status-critical-text)',
            border: '1px solid var(--farmer-critical-tag-border)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            marginInlineStart: '6px'
          }}
        >
          <X size={12} />
          <span>{tr('إنذار كاذب', 'Fausse alerte')}</span>
        </span>
      );
    }

    return null;
  };

  return (
    <div className="content-body farmer-container" style={{ direction: dir }}>
      <div className="farmer-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{
            width: '50px',
            height: '50px',
            borderRadius: '50%',
            background: isHeatStress ? 'var(--farmer-warn-tag-bg)' : 'var(--farmer-surface)',
            border: `1.5px solid ${isHeatStress ? 'var(--farmer-warn-tag-border)' : 'var(--status-ok-border)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: isHeatStress ? 'var(--status-warn-text)' : 'var(--status-ok-text)',
            flexShrink: 0
          }}>
            <Sun size={28} />
          </div>
          <div>
            <h2 style={{ fontSize: '18px', fontWeight: '800', color: isHeatStress ? 'var(--status-warn-text)' : 'var(--status-ok-text)' }}>
              {thiTitle}
            </h2>
            <p style={{ fontSize: '14px', color: 'var(--farmer-ink-muted)', marginTop: '4px', fontWeight: '600' }}>
              {thiAdvice}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button 
            onClick={() => setIsScannerOpen(true)}
            className="action-btn farmer-btn-large action-btn-primary"
            aria-label={tr('مسح قرط البقرة بالكاميرا', 'Scanner la boucle par caméra')}
            style={{ fontSize: '15px', minHeight: '48px' }}
          >
            <Camera size={20} />
            <span>{tr('مسح قرط البقرة بالكاميرا', 'Scanner boucle / QR')}</span>
          </button>

          {farmStats?.vetPhone ? (
            <a 
              href={`tel:${farmStats.vetPhone}`} 
              className="action-btn farmer-btn-large" 
              aria-label={tr('اتصال بالطبيب البيطري', 'Appeler le vétérinaire')}
              style={{ background: 'var(--farmer-surface)', color: 'var(--farmer-ink)', borderColor: 'var(--border-strong)', textDecoration: 'none', minHeight: '48px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Phone size={20} color="var(--status-critical)" />
              <span>{tr('اتصال بالطبيب البيطري', 'Appeler le vétérinaire')}</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setVetPhoneNotice(tr('لم يتم ضبط رقم هاتف الطبيب البيطري في إعدادات المزرعة بعد.', 'Le numéro du vétérinaire n’est pas encore configuré dans les paramètres.'))}
              className="action-btn farmer-btn-large"
              aria-label={tr('معلومات الاتصال بالطبيب البيطري', 'Contact vétérinaire')}
              style={{ background: 'var(--farmer-surface)', color: 'var(--farmer-ink)', borderColor: 'var(--border-strong)', minHeight: '48px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Phone size={20} color="var(--ink-muted)" />
              <span>{tr('اتصال بالطبيب البيطري', 'Appeler le vétérinaire')}</span>
            </button>
          )}
        </div>
      </div>

      {vetPhoneNotice && (
        <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--ink)', fontSize: '13px', fontWeight: '700' }}>
          {vetPhoneNotice}
        </div>
      )}

      {/* 1. RED SECTION: SICK COWS NEEDING CHECKUP (Vivid red only when > 0; calm neutral strip when 0) */}
      {sickCows.length > 0 ? (
        <div className="farmer-big-card farmer-red-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: 'var(--status-critical-solid)', color: 'var(--ink-on-solid)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <AlertTriangle size={24} />
              </div>
              <div>
                <h3 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--status-critical-text)' }}>
                  {tr(`أبقار مريضة تحتاج معاينة فورية (${sickCows.length})`, `Vaches malades à examiner (${sickCows.length})`)}
                </h3>
                <p style={{ fontSize: '14px', color: 'var(--status-critical-text)', fontWeight: '600' }}>
                  {tr('ظهرت عليها علامات حمى أو قلة الأكل؛ يُرجى فحصها في الحظيرة فوراً.', 'Signes de fièvre ou baisse d’activité détectés ; examen rapide requis.')}
                </p>
              </div>
            </div>
            <span style={{ background: 'var(--farmer-surface)', color: 'var(--status-critical-text)', padding: '6px 14px', borderRadius: 'var(--radius-full)', fontWeight: '800', fontSize: '14px', border: '1.5px solid var(--status-critical-border)' }}>
              {tr('مطلوب تدخل عاجل', 'Intervention urgente')}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '14px', marginTop: '12px' }}>
            {sickCows.map(cow => (
              <div key={cow.id} className="farmer-cow-item" style={{ borderInlineStart: '6px solid var(--status-critical-solid)', padding: '14px', background: 'var(--farmer-surface)', borderRadius: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div className="farmer-tag-badge farmer-tag-red" dir="ltr">
                      #{cow.tagNumber}
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <h4 style={{ fontSize: '17px', fontWeight: '800', color: 'var(--farmer-ink)', margin: 0 }}>{cow.name}</h4>
                        {getCowReviewBadge(cow, 'fever')}
                      </div>
                      <div style={{ fontSize: '13px', color: 'var(--status-critical-text)', fontWeight: '700', marginTop: '2px' }}>
                        {tr(`حرارة مرتفعة ${cow.temperature}°C (حمى)`, `Fièvre élevée ${cow.temperature}°C`)}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--farmer-ink-dim)', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                        <MapPin size={13} />
                        <span>{tr('مكانها:', 'Lot :')} {tLabel(cow.group)}</span>
                      </div>
                    </div>
                  </div>

                  <button 
                    onClick={() => onSelectCow(cow)} 
                    className="action-btn action-btn-primary"
                    aria-label={tr(`افحص البقرة #${cow.tagNumber}`, `Examiner la vache #${cow.tagNumber}`)}
                    style={{ padding: '10px 16px', fontSize: '14px', background: 'var(--status-critical-solid)', borderColor: 'var(--status-critical-solid)', minHeight: '48px' }}
                  >
                    <Search size={16} />
                    <span>{tr('افحص البقرة', 'Examiner')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="farmer-cow-item" style={{ padding: '14px 18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <CheckCircle2 size={20} color="var(--status-ok)" />
            <span style={{ fontSize: '15px', fontWeight: '800', color: 'var(--farmer-ink)' }}>
              {tr('أبقار مريضة تحتاج معاينة: 0', 'Vaches malades à examiner : 0')}
            </span>
          </div>
          <span className="badge badge-neutral" style={{ whiteSpace: 'nowrap' }}>{tr('لا طوارئ', 'Aucune urgence')}</span>
        </div>
      )}

      {/* 2. AMBER SECTION: HEAT & INSEMINATION TODAY */}
      {heatCows.length > 0 ? (
        <div className="farmer-big-card farmer-amber-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: 'var(--status-warn-solid)', color: 'var(--ink-on-solid)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Flame size={24} />
              </div>
              <div>
                <h3 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--status-warn-text)' }}>
                  {tr(`أبقار جاهزة للتلقيح اليوم (${heatCows.length})`, `Vaches prêtes pour insémination (${heatCows.length})`)}
                </h3>
                <p style={{ fontSize: '14px', color: 'var(--status-warn-text)', fontWeight: '600' }}>
                  {tr('في قمة فترة الشبق والنشاط؛ لقّحها اليوم لضمان الحمل والإخصاب الناجح.', 'Pic d’activité et de chaleurs ; inséminer aujourd’hui pour optimiser la fécondation.')}
                </p>
              </div>
            </div>
            <span style={{ background: 'var(--farmer-surface)', color: 'var(--status-warn-text)', padding: '6px 14px', borderRadius: 'var(--radius-full)', fontWeight: '800', fontSize: '14px', border: '1.5px solid var(--status-warn-border)' }}>
              {tr('موعد التلقيح متاح الآن', 'Fenêtre d’IA ouverte')}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '14px', marginTop: '12px' }}>
            {heatCows.map(cow => (
              <div key={cow.id} className="farmer-cow-item" style={{ borderInlineStart: '6px solid var(--status-warn-solid)', padding: '14px', background: 'var(--farmer-surface)', borderRadius: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div className="farmer-tag-badge farmer-tag-amber" dir="ltr">
                      #{cow.tagNumber}
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <h4 style={{ fontSize: '17px', fontWeight: '800', color: 'var(--farmer-ink)', margin: 0 }}>{cow.name}</h4>
                        {getCowReviewBadge(cow, 'estrus')}
                      </div>
                      <div style={{ fontSize: '13px', color: 'var(--status-warn-text)', fontWeight: '700', marginTop: '2px' }}>
                        {tr('وقت التلقيح الأنسب: خلال 6 ساعات القادمة', 'Moment optimal d’IA : dans les 6 prochaines heures')}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--farmer-ink-dim)', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                        <MapPin size={13} />
                        <span>{tr('مكانها:', 'Lot :')} {tLabel(cow.group)}</span>
                      </div>
                    </div>
                  </div>

                  <button 
                    onClick={() => onSelectCow(cow)} 
                    className="action-btn"
                    aria-label={tr(`تفاصيل تلقيح البقرة #${cow.tagNumber}`, `Détails IA vache #${cow.tagNumber}`)}
                    style={{ padding: '10px 16px', fontSize: '14px', background: 'var(--status-warn-solid)', color: 'var(--ink-on-solid)', borderColor: 'var(--status-warn-solid)', minHeight: '48px' }}
                  >
                    <Flame size={16} />
                    <span>{tr('تفاصيل التلقيح', 'Détails IA')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="farmer-cow-item" style={{ padding: '14px 18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Flame size={20} color="var(--ink-muted)" />
            <span style={{ fontSize: '15px', fontWeight: '800', color: 'var(--farmer-ink)' }}>
              {tr('أبقار جاهزة للتلقيح اليوم: 0', 'Vaches prêtes pour insémination : 0')}
            </span>
          </div>
          <span className="badge badge-neutral">{tr('لا توجد حالات شبق', 'Aucune chaleur')}</span>
        </div>
      )}

      {/* 3. GREEN SECTION: HEALTHY HERD STATUS */}
      <div className="farmer-big-card farmer-green-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ width: '54px', height: '54px', borderRadius: '50%', background: 'var(--status-ok-solid)', color: 'var(--ink-on-solid)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <CheckCircle2 size={30} />
            </div>
            <div>
              <h3 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--status-ok-text)' }}>
                {tr(`باقي القطيع سليم وبصحة ممتازة (${healthyCount} بقرة)`, `Le reste du troupeau est en bonne santé (${healthyCount})`)}
              </h3>
              <p style={{ fontSize: '14.5px', color: 'var(--status-ok-text)', fontWeight: '600', marginTop: '4px' }}>
                {tr('جميع الأبقار تتحرك وبدرجة حرارة طبيعية ممتازة، ولا توجد أي بلاغات طارئة أخرى.', 'Activité et températures corporelles normales ; aucune autre alerte urgente.')}
              </p>
            </div>
          </div>

          <div style={{ background: 'var(--farmer-surface)', padding: '12px 22px', borderRadius: 'var(--radius-md)', border: `1.5px solid ${sickCows.length > 0 ? 'var(--status-critical-border)' : 'var(--status-ok-border)'}`, textAlign: 'center' }}>
            <div style={{ fontSize: '13px', color: 'var(--farmer-ink-muted)', fontWeight: 'bold' }}>{tr('الحالة العامة للمزرعة', 'État général de la ferme')}</div>
            <div style={{ fontSize: '19px', fontWeight: '900', color: sickCows.length > 0 ? 'var(--status-critical-text)' : 'var(--status-ok-text)' }}>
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
            <div className="glass-card" style={{ padding: '24px', textAlign: 'center', color: 'var(--ink)' }}>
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
