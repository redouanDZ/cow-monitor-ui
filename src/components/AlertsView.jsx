import React, { useState } from 'react';
import { 
  Bell, 
  AlertTriangle, 
  Flame, 
  CheckCircle, 
  Check, 
  X, 
  HelpCircle, 
  Send, 
  UserCheck,
  Cpu
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useLanguage } from '../context/useLanguage';
import { api } from '../services/api';

const DIAGNOSIS_OPTIONS = [
  { value: 'mastitis', ar: 'التهاب الضرع (Mastitis)', fr: 'Mammite (Mastitis)' },
  { value: 'fever_other', ar: 'حمى أو عدوى جهازية أخرى (Fever / Systemic)', fr: 'Fièvre / infection systémique' },
  { value: 'estrus', ar: 'شياع / شبق حقيقي (True Estrus)', fr: 'Chaleurs réelles (True Estrus)' },
  { value: 'lameness', ar: 'عرج أو إصابة حوافر (Lameness / Hoof)', fr: 'Boiterie / lésion du sabot' },
  { value: 'calving', ar: 'مخاض أو اقتراب ولادة (Calving)', fr: 'Vêlage imminent (Calving)' },
  { value: 'digestive', ar: 'اضطراب هضمي / خمول حركي (Digestive / Lethargy)', fr: 'Trouble digestif / léthargie' },
  { value: 'other', ar: 'تشخيص سريري آخر (Other Clinical)', fr: 'Autre diagnostic clinique' }
];

export default function AlertsView({ alerts, onAcknowledgeAlert, onSelectCowTag }) {
  const { role, user } = useAuth();
  const { dir, tr } = useLanguage();
  const isVet = role === 'vet' || role === 'owner' || user?.isSystemAdmin;
  const isFarmer = role === 'farmer';

  // Default filter: 'unreviewed' for veterinarians and farm owners, 'all' for others
  const [filterStatus, setFilterStatus] = useState(isVet ? 'unreviewed' : 'all');
  const [filterSeverity, setFilterSeverity] = useState('all');
  const [filterShadow, setFilterShadow] = useState('all'); // 'all' | 'production' | 'shadow'

  // Review interaction state (Inline quick review)
  const [activeReviewAlertId, setActiveReviewAlertId] = useState(null);
  const [reviewVerdict, setReviewVerdict] = useState('confirmed');
  const [reviewDiagnosis, setReviewDiagnosis] = useState('mastitis');
  const [reviewNotes, setReviewNotes] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [localReviews, setLocalReviews] = useState({});
  const [reviewError, setReviewError] = useState('');

  // Map alert type to default diagnosis recommendation
  const getDefaultDiagnosis = (alertType) => {
    switch (alertType) {
      case 'fever': return 'fever_other';
      case 'estrus': return 'estrus';
      case 'mastitis': return 'mastitis';
      case 'lameness': return 'lameness';
      case 'calving': return 'calving';
      case 'rumination_drop': return 'digestive';
      default: return 'other';
    }
  };

  const handleStartReview = (alert, verdict) => {
    setActiveReviewAlertId(alert.id);
    setReviewVerdict(verdict);
    setReviewDiagnosis(getDefaultDiagnosis(alert.type));
    setReviewNotes('');
    setReviewError('');
  };

  const handleSubmitReview = async (alertId) => {
    try {
      setIsSubmittingReview(true);
      setReviewError('');
      const res = await api.reviewAlert(alertId, {
        verdict: reviewVerdict,
        diagnosis: reviewDiagnosis,
        notes: reviewNotes
      });

      if (res && res.success) {
        setLocalReviews(prev => ({
          ...prev,
          [alertId]: res.review
        }));
        setActiveReviewAlertId(null);
        if (onAcknowledgeAlert && (reviewVerdict === 'confirmed' || reviewVerdict === 'false_positive')) {
          onAcknowledgeAlert(alertId);
        }
      } else {
        setReviewError(res?.error || tr('تعذر حفظ المراجعة السريرية', 'Impossible d’enregistrer l’évaluation'));
      }
    } catch (err) {
      setReviewError(err.message || tr('تعذر حفظ المراجعة السريرية', 'Impossible d’enregistrer l’évaluation'));
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const formatFeaturesSnapshot = (features, alertType) => {
    if (!features || typeof features !== 'object') {
      return alertType === 'fever'
        ? tr('تم الرصد عند تجاوز عتبة الحرارة المحددة', 'Détecté lors du dépassement du seuil thermique')
        : tr('رصد تلقائي بناءً على خوارزميات القياس اللحظي', 'Détection automatique temps réel');
    }

    const parts = [];
    if (features.temperature !== undefined) {
      parts.push(tr(
        `حرارة: ${features.temperature}°C${features.threshold ? ` (عتبة: ${features.threshold}°C)` : ''}`,
        `Temp : ${features.temperature}°C${features.threshold ? ` (seuil : ${features.threshold}°C)` : ''}`
      ));
    }
    if (features.activity !== undefined || features.activityIndex !== undefined) {
      parts.push(tr('حركة: ', 'Activité : ') + `${features.activity ?? features.activityIndex}`);
    }
    if (features.battery !== undefined) {
      parts.push(tr('بطارية: ', 'Batterie : ') + `${features.battery}%`);
    }
    if (features.networkMode) {
      parts.push(tr('بث: ', 'Réseau : ') + `${features.networkMode}`);
    }

    return parts.length > 0 ? parts.join(' | ') : tr('لقطة قياسات حيوية معتمدة', 'Capture biométrique validée');
  };

  const filteredAlerts = alerts.filter(a => {
    const rev = localReviews[a.id] || a.latestReview;
    const isReviewed = Boolean(rev);

    if (filterStatus === 'unreviewed' && isReviewed) return false;
    if (filterStatus === 'reviewed' && !isReviewed) return false;
    if (filterSeverity !== 'all' && a.severity !== filterSeverity) return false;
    if (filterShadow === 'production' && a.isShadow) return false;
    if (filterShadow === 'shadow' && !a.isShadow) return false;

    return true;
  });

  return (
    <div className="content-body" style={{ direction: dir, maxWidth: '1100px' }}>
      {/* Filter Controls (Page title lives in Top Bar - no duplicate title) */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          {isVet && (
            <div className="filter-pill-group">
              <button
                onClick={() => setFilterStatus('unreviewed')}
                className={`filter-pill-btn ${filterStatus === 'unreviewed' ? 'active' : ''}`}
                aria-label={tr('تصفية التنبيهات بانتظار المراجعة', 'Alertes à vérifier')}
              >
                {tr('بانتظار المراجعة', 'À vérifier')}
              </button>
              <button
                onClick={() => setFilterStatus('reviewed')}
                className={`filter-pill-btn ${filterStatus === 'reviewed' ? 'active' : ''}`}
                aria-label={tr('تصفية التنبيهات المراجعة', 'Alertes vérifiées')}
              >
                {tr('تمت مراجعتها', 'Vérifiées')}
              </button>
              <button
                onClick={() => setFilterStatus('all')}
                className={`filter-pill-btn ${filterStatus === 'all' ? 'active' : ''}`}
                aria-label={tr('عرض جميع التنبيهات', 'Toutes les alertes')}
              >
                {tr('الكل', 'Tout')} ({alerts.length})
              </button>
            </div>
          )}

          {isVet && (
            <div className="filter-pill-group">
              <button
                onClick={() => setFilterShadow('all')}
                className={`filter-pill-btn ${filterShadow === 'all' ? 'active' : ''}`}
                aria-label={tr('جميع القواعد', 'Toutes les règles')}
              >
                {tr('كافة القواعد', 'Toutes règles')}
              </button>
              <button
                onClick={() => setFilterShadow('production')}
                className={`filter-pill-btn ${filterShadow === 'production' ? 'active' : ''}`}
                aria-label={tr('قواعد الإنتاج الفعلي', 'Production')}
              >
                {tr('الإنتاج', 'Production')}
              </button>
              <button
                onClick={() => setFilterShadow('shadow')}
                className={`filter-pill-btn ${filterShadow === 'shadow' ? 'active' : ''}`}
                aria-label={tr('تنبيهات الوضع الصامت', 'Mode Shadow')}
              >
                {tr('وضع صامت', 'Mode Shadow')}
              </button>
            </div>
          )}

          <div className="filter-pill-group">
            <button 
              onClick={() => setFilterSeverity('all')}
              className={`filter-pill-btn ${filterSeverity === 'all' ? 'active' : ''}`}
              aria-label={tr('جميع درجات التنبيه', 'Toutes sévérités')}
            >
              {tr('كافة الدرجات', 'Toutes')}
            </button>
            <button 
              onClick={() => setFilterSeverity('critical')}
              className={`filter-pill-btn ${filterSeverity === 'critical' ? 'active' : ''}`}
              aria-label={tr('تصفية الحالات الحرجة', 'Critiques')}
            >
              {tr('حرجة', 'Critiques')}
            </button>
          </div>
        </div>
      </div>

      {/* Alerts List */}
      <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {filteredAlerts.length === 0 ? (
          <div className="glass-card empty-state-box">
            <CheckCircle size={36} color="var(--primary)" style={{ margin: '0 auto 12px auto' }} />
            <h3 style={{ fontSize: '18px', fontWeight: '800', color: 'var(--text-main)' }}>{tr('لا توجد تنبيهات مطابقة لهذا الفلتر', 'Aucune alerte pour ce filtre')}</h3>
            <p style={{ fontSize: '14px', marginTop: '4px' }}>{tr('جميع المؤشرات الحيوية للقطيع في النطاق المستقر', 'Toutes les constantes du troupeau sont stables')}</p>
          </div>
        ) : (
          filteredAlerts.map(alert => {
            const activeRev = localReviews[alert.id] || alert.latestReview;
            const isReviewBoxOpen = activeReviewAlertId === alert.id;

            return (
              <div 
                key={alert.id}
                className="glass-card"
                style={{
                  padding: '18px 20px',
                  borderRadius: 'var(--radius-md)',
                  borderInlineStart: alert.severity === 'critical' ? '4px solid var(--status-critical)' : alert.severity === 'warning' ? '4px solid var(--status-warn)' : '4px solid var(--border-strong)',
                  background: activeRev?.verdict === 'false_positive' ? 'var(--surface-subtle)' : 'var(--surface)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '14px' }}>
                  {/* Left Alert Info */}
                  <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start', flex: '1 1 320px' }}>
                    <div style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: alert.severity === 'critical' ? 'var(--status-critical-bg)' : alert.severity === 'warning' ? 'var(--status-warn-bg)' : 'var(--surface-subtle)',
                      color: alert.severity === 'critical' ? 'var(--status-critical)' : alert.severity === 'warning' ? 'var(--status-warn)' : 'var(--ink-muted)',
                      flexShrink: 0
                    }}>
                      {alert.severity === 'critical' ? <AlertTriangle size={22} /> : alert.severity === 'warning' ? <Flame size={22} /> : <Bell size={22} />}
                    </div>

                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <h3 style={{ fontSize: '17px', fontWeight: '800', color: 'var(--ink)' }}>{alert.title}</h3>

                        {/* Shadow Mode Badge (Neutral) */}
                        {alert.isShadow && (
                          <span
                            className="badge"
                            style={{
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontWeight: '700',
                              background: 'var(--surface-subtle)',
                              color: 'var(--ink-muted)',
                              border: '1px solid var(--border-strong)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            {tr('وضع صامت', 'Shadow')} ({alert.ruleVersion || tr('تجريبي', 'exp.')})
                          </span>
                        )}

                        {/* Verified badge (Icon + Text, no duplicate symbol) */}
                        {activeRev && (
                          <span 
                            className="badge" 
                            style={{
                              padding: '4px 10px',
                              borderRadius: '20px',
                              fontSize: '12px',
                              fontWeight: '800',
                              background: activeRev.verdict === 'confirmed' ? 'var(--status-ok-bg)' : activeRev.verdict === 'false_positive' ? 'var(--status-critical-bg)' : 'var(--status-warn-bg)',
                              color: activeRev.verdict === 'confirmed' ? 'var(--status-ok-text)' : activeRev.verdict === 'false_positive' ? 'var(--status-critical-text)' : 'var(--status-warn-text)',
                              border: `1px solid ${activeRev.verdict === 'confirmed' ? 'var(--status-ok-border)' : activeRev.verdict === 'false_positive' ? 'var(--status-critical-border)' : 'var(--status-warn-border)'}`,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px'
                            }}
                          >
                            {activeRev.verdict === 'confirmed' && <><Check size={13} /><span>{tr('مؤكد سريرياً من الطبيب', 'Confirmé cliniquement')}</span></>}
                            {activeRev.verdict === 'false_positive' && <><X size={13} /><span>{tr('إنذار كاذب (فحص سلبي)', 'Fausse alerte')}</span></>}
                            {activeRev.verdict === 'uncertain' && <><HelpCircle size={13} /><span>{tr('غير مؤكد / قيد المتابعة', 'Incertain / En suivi')}</span></>}
                          </span>
                        )}
                      </div>

                      <div style={{ fontSize: '13px', color: 'var(--ink-muted)', marginTop: '4px' }}>
                        {tr('البقرة:', 'Vache :')} <button 
                          type="button"
                          onClick={() => alert.tagNumber && onSelectCowTag && onSelectCowTag(alert.tagNumber)} 
                          style={{ background: 'none', border: 'none', color: 'var(--status-ok-text)', fontWeight: '800', cursor: alert.tagNumber ? 'pointer' : 'default', padding: 0, textDecoration: alert.tagNumber ? 'underline' : 'none' }}
                          aria-label={tr(`عرض تفاصيل البقرة #${alert.tagNumber || alert.cowId || ''}`, `Voir fiche #${alert.tagNumber || alert.cowId || ''}`)}
                        >
                          {alert.tagNumber ? `#${alert.tagNumber}` : (alert.cowId || tr('غير محدد', 'Inconnu'))} ({alert.cowName || tr('بقرة', 'Vache')})
                        </button> | {tr('التوقيت:', 'Heure :')} {alert.time || tr('الآن', 'À l’instant')}
                      </div>

                      {/* features_snapshot readable display (Neutral) */}
                      <div style={{
                        marginTop: '8px',
                        fontSize: '12.5px',
                        color: 'var(--ink-muted)',
                        fontFamily: 'var(--font-latin)',
                        background: 'var(--surface-subtle)',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        border: '1px solid var(--border)'
                      }}>
                        <Cpu size={14} color="var(--ink-muted)" />
                        <span><strong>{tr('ما بُني عليه القرار:', 'Base décisionnelle :')}</strong> {formatFeaturesSnapshot(alert.featuresSnapshot, alert.type)}</span>
                      </div>

                      {alert.actionTip && (
                        <div style={{ marginTop: '8px', fontSize: '13px', background: 'var(--surface-subtle)', padding: '8px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', color: 'var(--ink)' }}>
                          <strong>{tr('الإرشاد الميداني:', 'Conduite à tenir :')}</strong> {alert.actionTip}
                        </div>
                      )}

                      {/* Display reviewer details if reviewed */}
                      {activeRev && (
                        <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--ink-muted)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <UserCheck size={14} color="var(--status-ok)" />
                          <span>
                            {tr('راجعه:', 'Évalué par :')} <strong style={{ color: 'var(--ink)' }}>{activeRev.reviewer}</strong> | {tr('التشخيص:', 'Diagnostic :')} {activeRev.diagnosis} | {tr('زمن الاستجابة:', 'Réponse :')} {activeRev.responseMinutes} {tr('دقيقة', 'min')}
                            {activeRev.notes && ` (${tr('ملاحظة:', 'Note :')} ${activeRev.notes})`}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Review Controls for Veterinarian / Admin (Secondary/outline unless selected) */}
                  {isVet && !isReviewBoxOpen && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <button 
                        onClick={() => handleStartReview(alert, 'confirmed')}
                        aria-label={tr('تأكيد التنبيه سريرياً', 'Confirmer l’alerte cliniquement')}
                        style={{
                          minHeight: '44px',
                          padding: '8px 14px',
                          borderRadius: '8px',
                          fontSize: '13px',
                          fontWeight: '700',
                          border: activeRev?.verdict === 'confirmed' ? '1px solid var(--status-ok-solid)' : '1px solid var(--border-strong)',
                          background: activeRev?.verdict === 'confirmed' ? 'var(--status-ok-solid)' : 'var(--surface)',
                          color: activeRev?.verdict === 'confirmed' ? 'var(--ink-on-solid)' : 'var(--status-ok-text)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <Check size={16} />
                        <span>{tr('مؤكَّد', 'Confirmé')}</span>
                      </button>

                      <button 
                        onClick={() => handleStartReview(alert, 'false_positive')}
                        aria-label={tr('تسجيل التنبيه كإنذار كاذب', 'Marquer fausse alerte')}
                        style={{
                          minHeight: '44px',
                          padding: '8px 14px',
                          borderRadius: '8px',
                          fontSize: '13px',
                          fontWeight: '700',
                          border: activeRev?.verdict === 'false_positive' ? '1px solid var(--status-critical-solid)' : '1px solid var(--border-strong)',
                          background: activeRev?.verdict === 'false_positive' ? 'var(--status-critical-solid)' : 'var(--surface)',
                          color: activeRev?.verdict === 'false_positive' ? 'var(--ink-on-solid)' : 'var(--status-critical-text)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <X size={16} />
                        <span>{tr('إنذار كاذب', 'Faux positif')}</span>
                      </button>

                      <button 
                        onClick={() => handleStartReview(alert, 'uncertain')}
                        aria-label={tr('تسجيل التنبيه كغير متأكد', 'Marquer incertain')}
                        style={{
                          minHeight: '44px',
                          padding: '8px 14px',
                          borderRadius: '8px',
                          fontSize: '13px',
                          fontWeight: '700',
                          border: activeRev?.verdict === 'uncertain' ? '1px solid var(--status-warn-solid)' : '1px solid var(--border-strong)',
                          background: activeRev?.verdict === 'uncertain' ? 'var(--status-warn-solid)' : 'var(--surface)',
                          color: activeRev?.verdict === 'uncertain' ? 'var(--ink-on-solid)' : 'var(--status-warn-text)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <HelpCircle size={16} />
                        <span>{tr('غير متأكد', 'Incertain')}</span>
                      </button>

                      {!alert.acknowledged && (
                        <button
                          onClick={() => onAcknowledgeAlert && onAcknowledgeAlert(alert.id)}
                          className="action-btn action-btn-ghost"
                          aria-label={tr('تأكيد الاطلاع وإغلاق التنبيه', 'Acquitter l’alerte')}
                          style={{ minHeight: '44px', padding: '8px 12px', fontSize: '13px' }}
                        >
                          <Check size={16} />
                          <span>{tr('تأكيد الاطلاع', 'Acquitter')}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Farmer view acknowledgment only */}
                  {isFarmer && !alert.acknowledged && (
                    <button 
                      onClick={() => onAcknowledgeAlert && onAcknowledgeAlert(alert.id)}
                      className="action-btn action-btn-primary"
                      aria-label={tr('تأكيد الاطلاع على التنبيه', 'Confirmer la lecture')}
                      style={{ minHeight: '44px', padding: '10px 18px', fontSize: '13px' }}
                    >
                      <Check size={16} />
                      <span>{tr('تأكيد المشاهدة', 'Vu')}</span>
                    </button>
                  )}
                </div>

                {/* Inline Fast Review Box (Doctor in the Field: 2-3 Clicks Max) */}
                {isReviewBoxOpen && (
                  <div style={{
                    marginTop: '16px',
                    padding: '16px',
                    background: 'var(--surface-subtle)',
                    borderRadius: '10px',
                    border: '1.5px solid var(--status-ok)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '14px', fontWeight: '800', color: 'var(--ink)' }}>
                        {tr('تسجيل القرار السريري:', 'Décision clinique :')}{' '}
                        {reviewVerdict === 'confirmed'
                          ? tr('تأكيد الحالة', 'Cas confirmé')
                          : reviewVerdict === 'false_positive'
                            ? tr('إنذار كاذب', 'Fausse alerte')
                            : tr('غير متأكد', 'Incertain')}
                      </span>
                      <button 
                        onClick={() => setActiveReviewAlertId(null)} 
                        aria-label={tr('إلغاء المراجعة', 'Annuler')}
                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', minHeight: '44px', minWidth: '44px' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <label style={{ fontSize: '13px', fontWeight: '700', minWidth: '90px' }}>
                        {tr('التشخيص الطبي:', 'Diagnostic :')}
                      </label>
                      <select
                        value={reviewDiagnosis}
                        onChange={(e) => setReviewDiagnosis(e.target.value)}
                        aria-label={tr('اختيار التشخيص الطبي', 'Choisir le diagnostic')}
                        style={{
                          minHeight: '44px',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          background: 'var(--bg-card)',
                          color: 'var(--text-main)',
                          border: '1px solid var(--border-card)',
                          fontSize: '13px',
                          fontWeight: '700',
                          flex: '1 1 200px'
                        }}
                      >
                        {DIAGNOSIS_OPTIONS.map(opt => (
                          <option key={opt.value} value={opt.value}>{tr(opt.ar, opt.fr)}</option>
                        ))}
                      </select>

                      <input
                        type="text"
                        placeholder={tr('ملاحظات سريرية اختيارية...', 'Notes cliniques optionnelles...')}
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        aria-label={tr('ملاحظة الطبيب الاختيارية', 'Note vétérinaire')}
                        style={{
                          minHeight: '44px',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          background: 'var(--bg-card)',
                          color: 'var(--text-main)',
                          border: '1px solid var(--border-card)',
                          fontSize: '13px',
                          flex: '2 1 240px'
                        }}
                      />

                      <button
                        onClick={() => handleSubmitReview(alert.id)}
                        disabled={isSubmittingReview}
                        className="action-btn action-btn-primary"
                        aria-label={tr('حفظ المراجعة السريرية', 'Enregistrer l’évaluation')}
                        style={{ minHeight: '44px', padding: '10px 20px', fontSize: '13px', fontWeight: '800' }}
                      >
                        <Send size={15} />
                        <span>{isSubmittingReview ? tr('جاري الحفظ...', 'Enregistrement...') : tr('حفظ المراجعة', 'Enregistrer')}</span>
                      </button>
                    </div>
                    {reviewError && (
                      <div style={{ fontSize: '12.5px', fontWeight: '700', color: 'var(--critical)' }}>
                        {reviewError}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
