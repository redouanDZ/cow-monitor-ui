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
import { api } from '../services/api';

const DIAGNOSIS_OPTIONS = [
  { value: 'mastitis', label: 'التهاب الضرع (Mastitis)' },
  { value: 'fever_other', label: 'حمى أو عدوى جهازية أخرى (Fever / Systemic)' },
  { value: 'estrus', label: 'شياع / شبق حقيقي (True Estrus)' },
  { value: 'lameness', label: 'عرج أو إصابة حوافر (Lameness / Hoof)' },
  { value: 'calving', label: 'مخاض أو اقتراب ولادة (Calving)' },
  { value: 'digestive', label: 'اضطراب هضمي / خمول حركي (Digestive / Lethargy)' },
  { value: 'other', label: 'تشخيص سريري آخر (Other Clinical)' }
];

export default function AlertsView({ alerts, onAcknowledgeAlert, onSelectCowTag }) {
  const { role, user } = useAuth();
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
        setReviewError(res?.error || 'تعذر حفظ المراجعة السريرية');
      }
    } catch (err) {
      setReviewError(err.message || 'تعذر حفظ المراجعة السريرية');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const formatFeaturesSnapshot = (features, alertType) => {
    if (!features || typeof features !== 'object') {
      return alertType === 'fever' ? 'تم الرصد عند تجاوز عتبة الحرارة المحددة' : 'رصد تلقائي بناءً على خوارزميات القياس اللحظي';
    }

    const parts = [];
    if (features.temperature !== undefined) {
      parts.push(`حرارة: ${features.temperature}°C${features.threshold ? ` (عتبة: ${features.threshold}°C)` : ''}`);
    }
    if (features.activity !== undefined || features.activityIndex !== undefined) {
      parts.push(`حركة: ${features.activity ?? features.activityIndex}`);
    }
    if (features.battery !== undefined) {
      parts.push(`بطارية: ${features.battery}%`);
    }
    if (features.networkMode) {
      parts.push(`بث: ${features.networkMode}`);
    }

    return parts.length > 0 ? parts.join(' | ') : 'لقطة قياسات حيوية معتمدة';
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
    <div className="content-body" style={{ direction: 'rtl', padding: '20px 16px', maxWidth: '1100px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
        <div>
          <h2 style={{ fontSize: '24px', fontWeight: '800' }}>مركز التنبيهات والإنذار المبكر</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            {isVet 
              ? 'مراجعة سريرية ميدانية سريعة بنقرتين لتوثيق الحقيقة المرجعية (Ground Truth)'
              : 'متابعة لحظية للحالات الصحية ومواسم الشياع وبث أطواق الأبقار'}
          </p>
        </div>

        {/* Filter Controls */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          {isVet && (
            <div className="filter-pill-group">
              <button
                onClick={() => setFilterStatus('unreviewed')}
                className={`filter-pill-btn ${filterStatus === 'unreviewed' ? 'active' : ''}`}
                aria-label="تصفية التنبيهات بانتظار المراجعة"
              >
                بانتظار المراجعة
              </button>
              <button
                onClick={() => setFilterStatus('reviewed')}
                className={`filter-pill-btn ${filterStatus === 'reviewed' ? 'active' : ''}`}
                aria-label="تصفية التنبيهات المراجعة"
              >
                تمت مراجعتها
              </button>
              <button
                onClick={() => setFilterStatus('all')}
                className={`filter-pill-btn ${filterStatus === 'all' ? 'active' : ''}`}
                aria-label="عرض جميع التنبيهات"
              >
                الكل ({alerts.length})
              </button>
            </div>
          )}

          {isVet && (
            <div className="filter-pill-group">
              <button
                onClick={() => setFilterShadow('all')}
                className={`filter-pill-btn ${filterShadow === 'all' ? 'active' : ''}`}
                aria-label="جميع القواعد"
              >
                كافة القواعد
              </button>
              <button
                onClick={() => setFilterShadow('production')}
                className={`filter-pill-btn ${filterShadow === 'production' ? 'active' : ''}`}
                aria-label="قواعد الإنتاج الفعلي"
              >
                الإنتاج
              </button>
              <button
                onClick={() => setFilterShadow('shadow')}
                className={`filter-pill-btn ${filterShadow === 'shadow' ? 'active' : ''}`}
                aria-label="تنبيهات الوضع الصامت"
              >
                وضع صامت
              </button>
            </div>
          )}

          <div style={{ display: 'flex', gap: '6px' }}>
            <button 
              onClick={() => setFilterSeverity('all')}
              className={`action-btn ${filterSeverity === 'all' ? 'action-btn-primary' : ''}`}
              aria-label="جميع درجات التنبيه"
              style={{ minHeight: '44px', padding: '8px 14px', fontSize: '13px' }}
            >
              كافة الدرجات
            </button>
            <button 
              onClick={() => setFilterSeverity('critical')}
              className={`action-btn ${filterSeverity === 'critical' ? 'action-btn-primary' : ''}`}
              aria-label="تصفية الحالات الحرجة"
              style={{ minHeight: '44px', padding: '8px 14px', fontSize: '13px', color: filterSeverity === 'critical' ? '#fff' : 'var(--critical)' }}
            >
              حرجة
            </button>
          </div>
        </div>
      </div>

      {/* Alerts List */}
      <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {filteredAlerts.length === 0 ? (
          <div className="glass-card empty-state-box">
            <CheckCircle size={36} color="var(--primary)" style={{ margin: '0 auto 12px auto' }} />
            <h3 style={{ fontSize: '18px', fontWeight: '800', color: 'var(--text-main)' }}>لا توجد تنبيهات مطابقة لهذا الفلتر</h3>
            <p style={{ fontSize: '14px', marginTop: '4px' }}>جميع المؤشرات الحيوية للقطيع في النطاق المستقر</p>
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
                  borderRadius: '14px',
                  borderRight: alert.severity === 'critical' ? '5px solid var(--critical)' : alert.severity === 'warning' ? '5px solid var(--warning)' : '5px solid var(--cyan)',
                  background: activeRev?.verdict === 'false_positive' ? 'rgba(255,255,255,0.015)' : 'var(--bg-card)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '14px' }}>
                  {/* Left Alert Info */}
                  <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start', flex: '1 1 320px' }}>
                    <div style={{
                      width: '46px',
                      height: '46px',
                      borderRadius: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: alert.severity === 'critical' ? 'rgba(239,68,68,0.15)' : alert.severity === 'warning' ? 'rgba(245,158,11,0.15)' : 'rgba(6,182,212,0.15)',
                      color: alert.severity === 'critical' ? 'var(--critical)' : alert.severity === 'warning' ? 'var(--warning)' : 'var(--cyan)',
                      flexShrink: 0
                    }}>
                      {alert.severity === 'critical' ? <AlertTriangle size={24} /> : alert.severity === 'warning' ? <Flame size={24} /> : <Bell size={24} />}
                    </div>

                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <h3 style={{ fontSize: '17px', fontWeight: '800' }}>{alert.title}</h3>

                        {/* Shadow Mode Badge */}
                        {alert.isShadow && (
                          <span
                            className="badge"
                            style={{
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontWeight: '800',
                              background: 'var(--purple-light)',
                              color: 'var(--purple)',
                              border: '1px solid rgba(139, 92, 246, 0.35)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            وضع صامت ({alert.ruleVersion || 'تجريبي'})
                          </span>
                        )}

                        {/* Verified badge or Farmer simple badge */}
                        {activeRev && (
                          <span 
                            className="badge" 
                            style={{
                              padding: '4px 10px',
                              borderRadius: '20px',
                              fontSize: '12px',
                              fontWeight: '800',
                              background: activeRev.verdict === 'confirmed' ? 'rgba(16, 185, 129, 0.15)' : activeRev.verdict === 'false_positive' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                              color: activeRev.verdict === 'confirmed' ? '#059669' : activeRev.verdict === 'false_positive' ? '#dc2626' : '#d97706',
                              border: '1px solid currentColor',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            {activeRev.verdict === 'confirmed' && '✓ مؤكد سريرياً من الطبيب'}
                            {activeRev.verdict === 'false_positive' && '✗ إنذار كاذب (فحص سلبي)'}
                            {activeRev.verdict === 'uncertain' && '؟ غير مؤكد / قيد المتابعة'}
                          </span>
                        )}
                      </div>

                      <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
                        البقرة: <button 
                          type="button"
                          onClick={() => alert.tagNumber && onSelectCowTag && onSelectCowTag(alert.tagNumber)} 
                          style={{ background: 'none', border: 'none', color: 'var(--primary)', fontWeight: '800', cursor: alert.tagNumber ? 'pointer' : 'default', padding: 0 }}
                          aria-label={`عرض تفاصيل البقرة #${alert.tagNumber || alert.cowId || ''}`}
                        >
                          {alert.tagNumber ? `#${alert.tagNumber}` : (alert.cowId || 'غير محدد')} ({alert.cowName || 'بقرة'})
                        </button> | التوقيت: {alert.time || 'الآن'}
                      </div>

                      {/* features_snapshot readable display */}
                      <div style={{
                        marginTop: '8px',
                        fontSize: '12.5px',
                        color: 'var(--cyan)',
                        fontFamily: 'var(--font-latin)',
                        background: 'rgba(6,182,212,0.06)',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        border: '1px solid rgba(6,182,212,0.15)'
                      }}>
                        <Cpu size={14} />
                        <span><strong>ما بُني عليه القرار:</strong> {formatFeaturesSnapshot(alert.featuresSnapshot, alert.type)}</span>
                      </div>

                      {alert.actionTip && (
                        <div style={{ marginTop: '8px', fontSize: '13px', background: 'rgba(255,255,255,0.02)', padding: '8px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-card)' }}>
                          <strong>الإرشاد الميداني:</strong> {alert.actionTip}
                        </div>
                      )}

                      {/* Display reviewer details if reviewed */}
                      {activeRev && (
                        <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <UserCheck size={14} color="#059669" />
                          <span>
                            راجعه: <strong style={{ color: 'var(--text-main)' }}>{activeRev.reviewer}</strong> | التشخيص: {activeRev.diagnosis} | زمن الاستجابة: {activeRev.responseMinutes} دقيقة
                            {activeRev.notes && ` (ملاحظة: ${activeRev.notes})`}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Review Controls for Veterinarian / Admin */}
                  {isVet && !isReviewBoxOpen && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <button 
                        onClick={() => handleStartReview(alert, 'confirmed')}
                        aria-label="تأكيد التنبيه سريرياً"
                        style={{
                          minHeight: '44px',
                          minWidth: '90px',
                          padding: '10px 14px',
                          borderRadius: '8px',
                          fontSize: '13px',
                          fontWeight: '800',
                          border: '1.5px solid #10b981',
                          background: activeRev?.verdict === 'confirmed' ? '#10b981' : 'rgba(16,185,129,0.1)',
                          color: activeRev?.verdict === 'confirmed' ? '#ffffff' : '#059669',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <Check size={16} />
                        <span>مؤكَّد ✓</span>
                      </button>

                      <button 
                        onClick={() => handleStartReview(alert, 'false_positive')}
                        aria-label="تسجيل التنبيه كإنذار كاذب"
                        style={{
                          minHeight: '44px',
                          minWidth: '95px',
                          padding: '10px 14px',
                          borderRadius: '8px',
                          fontSize: '13px',
                          fontWeight: '800',
                          border: '1.5px solid #ef4444',
                          background: activeRev?.verdict === 'false_positive' ? '#ef4444' : 'rgba(239,68,68,0.1)',
                          color: activeRev?.verdict === 'false_positive' ? '#ffffff' : '#dc2626',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <X size={16} />
                        <span>إنذار كاذب ✗</span>
                      </button>

                      <button 
                        onClick={() => handleStartReview(alert, 'uncertain')}
                        aria-label="تسجيل التنبيه كغير متأكد"
                        style={{
                          minHeight: '44px',
                          minWidth: '90px',
                          padding: '10px 14px',
                          borderRadius: '8px',
                          fontSize: '13px',
                          fontWeight: '800',
                          border: '1.5px solid #f59e0b',
                          background: activeRev?.verdict === 'uncertain' ? '#f59e0b' : 'rgba(245,158,11,0.1)',
                          color: activeRev?.verdict === 'uncertain' ? '#ffffff' : '#d97706',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <HelpCircle size={16} />
                        <span>غير متأكد ؟</span>
                      </button>

                      {!alert.acknowledged && (
                        <button
                          onClick={() => onAcknowledgeAlert && onAcknowledgeAlert(alert.id)}
                          className="action-btn"
                          aria-label="تأكيد الاطلاع وإغلاق التنبيه"
                          style={{ minHeight: '44px', padding: '10px 14px', fontSize: '13px' }}
                        >
                          <Check size={16} />
                          <span>تأكيد الاطلاع</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Farmer view acknowledgment only */}
                  {isFarmer && !alert.acknowledged && (
                    <button 
                      onClick={() => onAcknowledgeAlert && onAcknowledgeAlert(alert.id)}
                      className="action-btn action-btn-primary"
                      aria-label="تأكيد الاطلاع على التنبيه"
                      style={{ minHeight: '44px', padding: '10px 18px', fontSize: '13px' }}
                    >
                      <Check size={16} />
                      <span>تأكيد المشاهدة</span>
                    </button>
                  )}
                </div>

                {/* Inline Fast Review Box (Doctor in the Field: 2-3 Clicks Max) */}
                {isReviewBoxOpen && (
                  <div style={{
                    marginTop: '16px',
                    padding: '16px',
                    background: 'rgba(255,255,255,0.04)',
                    borderRadius: '10px',
                    border: '1.5px solid var(--primary)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '14px', fontWeight: '800', color: 'var(--text-main)' }}>
                        تسجيل القرار السريري: {reviewVerdict === 'confirmed' ? '✓ تأكيد الحالة' : reviewVerdict === 'false_positive' ? '✗ إنذار كاذب' : '؟ غير متأكد'}
                      </span>
                      <button 
                        onClick={() => setActiveReviewAlertId(null)} 
                        aria-label="إلغاء المراجعة"
                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', minHeight: '44px', minWidth: '44px' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <label style={{ fontSize: '13px', fontWeight: '700', minWidth: '90px' }}>
                        التشخيص الطبي:
                      </label>
                      <select
                        value={reviewDiagnosis}
                        onChange={(e) => setReviewDiagnosis(e.target.value)}
                        aria-label="اختيار التشخيص الطبي"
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
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>

                      <input
                        type="text"
                        placeholder="ملاحظات سريرية اختيارية..."
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        aria-label="ملاحظة الطبيب الاختيارية"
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
                        aria-label="حفظ المراجعة السريرية"
                        style={{ minHeight: '44px', padding: '10px 20px', fontSize: '13px', fontWeight: '800' }}
                      >
                        <Send size={15} />
                        <span>{isSubmittingReview ? 'جاري الحفظ...' : 'حفظ المراجعة ✓'}</span>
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
