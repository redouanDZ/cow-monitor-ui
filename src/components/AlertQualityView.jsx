import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Download, 
  TrendingUp, 
  Thermometer, 
  Activity, 
  Battery, 
  Flame,
  RefreshCw
} from 'lucide-react';
import { api } from '../services/api';
import { useLanguage } from '../context/useLanguage';

export default function AlertQualityView() {
  const { dir, tr } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState(null);
  const [timeRange, setTimeRange] = useState('30d'); // '7d' | '30d' | '90d' | 'all'
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  useEffect(() => {
    let ignore = false;

    async function loadMetrics() {
      try {
        let from = null;
        const now = new Date();
        if (timeRange === '7d') {
          from = new Date(now.getTime() - 7 * 86400000).toISOString();
        } else if (timeRange === '30d') {
          from = new Date(now.getTime() - 30 * 86400000).toISOString();
        } else if (timeRange === '90d') {
          from = new Date(now.getTime() - 90 * 86400000).toISOString();
        }

        const res = await api.getAccuracyAnalytics({ from, to: now.toISOString() });
        if (!ignore) {
          if (res && res.success) {
            setMetrics(res);
            setError(null);
          } else {
            setError(tr('تعذر تحميل مقاييس الجودة من الخادم', 'Impossible de charger les métriques qualité'));
          }
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message || tr('حدث خطأ أثناء جلب مؤشرات الجودة', 'Erreur lors du chargement des métriques'));
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    loadMetrics();
    return () => {
      ignore = true;
    };
  }, [timeRange, refreshTrigger, tr]);

  const handleRefresh = () => {
    setLoading(true);
    setRefreshTrigger(prev => prev + 1);
  };

  const handleExportCsv = async () => {
    const res = await api.exportDatasetCsv();
    if (!res?.success) {
      setError(res?.error || tr('تعذر تصدير حزمة البيانات CSV', 'Impossible d’exporter le CSV'));
    }
  };

  const getAlertIcon = (type) => {
    switch (type) {
      case 'fever': return <Thermometer size={20} color="var(--critical)" />;
      case 'estrus': return <Flame size={20} color="var(--warning)" />;
      case 'mastitis': return <Activity size={20} color="var(--icon-neutral)" />;
      case 'battery': return <Battery size={20} color="var(--text-dim)" />;
      default: return <ShieldCheck size={20} color="var(--primary)" />;
    }
  };

  const getTypeLabel = (type) => {
    switch (type) {
      case 'fever': return tr('تنبيهات الحمى والعدوى', 'Alertes Fièvre & Infection');
      case 'estrus': return tr('كشف الشبق والشياع', 'Détection des Chaleurs');
      case 'mastitis': return tr('التهاب الضرع المجهري', 'Mammite subclinique');
      case 'lameness': return tr('رصد اضطرابات الحوافر والعرج', 'Détection Boiterie');
      case 'calving': return tr('إنذار اقتراب الولادة', 'Alerte Vêlage');
      case 'battery': return tr('تنبيهات بطاريات الأطواق', 'Batterie des colliers');
      default: return type;
    }
  };

  return (
    <div className="content-body" style={{ direction: dir, padding: '24px 16px', maxWidth: '1200px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '24px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, var(--primary) 0%, var(--success) 100%)',
              color: 'var(--on-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 12px rgba(16, 185, 129, 0.25)'
            }}>
              <ShieldCheck size={26} />
            </div>
            <div>
              <h2 style={{ fontSize: '22px', fontWeight: '800', color: 'var(--text-main)' }}>
                {tr('جودة وكفاءة التنبيهات (Ground Truth & Accuracy)', 'Qualité & Précision des Alertes (Ground Truth)')}
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginTop: '2px' }}>
                {tr('المقاييس الإحصائية المعتمدة سريرياً مع فواصل ثقة Wilson 95% وحماية من التضليل الإحصائي (n < 20)', 'Métriques cliniques avec intervalles de confiance Wilson 95% (seuil min. n ≥ 20)')}
              </p>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Time range filter */}
          <div className="filter-pill-group">
            <button
              onClick={() => { setLoading(true); setTimeRange('7d'); }}
              aria-label={tr('عرض آخر 7 أيام', '7 derniers jours')}
              className={`filter-pill-btn ${timeRange === '7d' ? 'active' : ''}`}
            >
              {tr('7 أيام', '7 jours')}
            </button>
            <button
              onClick={() => { setLoading(true); setTimeRange('30d'); }}
              aria-label={tr('عرض آخر 30 يوماً', '30 derniers jours')}
              className={`filter-pill-btn ${timeRange === '30d' ? 'active' : ''}`}
            >
              {tr('30 يوماً', '30 jours')}
            </button>
            <button
              onClick={() => { setLoading(true); setTimeRange('90d'); }}
              aria-label={tr('عرض آخر 90 يوماً', '90 derniers jours')}
              className={`filter-pill-btn ${timeRange === '90d' ? 'active' : ''}`}
            >
              {tr('90 يوماً', '90 jours')}
            </button>
          </div>

          <button
            onClick={handleRefresh}
            className="action-btn"
            aria-label={tr('تحديث المؤشرات', 'Actualiser')}
            style={{ minHeight: '44px', padding: '10px 16px' }}
          >
            <RefreshCw size={16} />
            <span>{tr('تحديث', 'Actualiser')}</span>
          </button>

          <button
            onClick={handleExportCsv}
            className="action-btn action-btn-primary"
            aria-label={tr('تصدير حزمة البيانات CSV', 'Exporter CSV')}
            style={{ minHeight: '44px', padding: '10px 18px', background: 'var(--primary)', borderColor: 'var(--primary)' }}
          >
            <Download size={18} />
            <span>{tr('تصدير حزمة التدريب (CSV)', 'Exporter le dataset (CSV)')}</span>
          </button>
        </div>
      </div>

      {loading && !metrics && (
        <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-muted)' }}>
          {tr('جاري احتساب المقاييس الإحصائية من سجلات المراجعات...', 'Calcul des statistiques à partir des évaluations...')}
        </div>
      )}

      {error && (
        <div style={{ padding: '14px 18px', background: 'var(--critical-light)', color: 'var(--critical-text)', borderRadius: '10px', marginBottom: '20px', fontWeight: '600' }}>
          {error}
        </div>
      )}

      {metrics && (
        <>
          {/* Top Overview Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '14px', marginBottom: '24px' }}>
            <div className="glass-card" style={{ padding: '18px', borderInlineStart: '4px solid var(--primary)' }}>
              <div className="stat-metric-title">{tr('إجمالي التنبيهات المسجلة', 'Total des alertes')}</div>
              <div className="stat-val-main">
                {metrics.summary?.totalAlerts ?? 0}
              </div>
              <div className="stat-metric-sub">
                {tr(`تمت مراجعة ${metrics.summary?.reviewedAlerts ?? 0} | بانتظار ${metrics.summary?.unreviewedAlerts ?? 0}`, `Vérifiées : ${metrics.summary?.reviewedAlerts ?? 0} | En attente : ${metrics.summary?.unreviewedAlerts ?? 0}`)}
              </div>
            </div>

            <div className="glass-card" style={{ padding: '18px', borderInlineStart: '4px solid var(--success)' }}>
              <div className="stat-metric-title">{tr('الدقة الإجمالية (Precision)', 'Précision globale (Precision)')}</div>
              {metrics.summary?.overallPrecision?.hasSufficientData ? (
                <>
                  <div className="stat-val-green">
                    {metrics.summary.overallPrecision.value}%
                  </div>
                  <div className="stat-metric-sub">
                    {tr('فاصل الثقة 95%:', 'IC 95% :')} {metrics.summary.overallPrecision.wilson?.formatted}
                  </div>
                </>
              ) : (
                <>
                  <div className="stat-sample-warning">
                    {tr('قيد القياس', 'En cours')}
                  </div>
                  <div className="stat-sample-sub">
                    {tr(`حجم العينة الحالي (n = ${metrics.summary?.overallPrecision?.n}) أقل من الحد الأدنى الموثوق (20)`, `Échantillon (n = ${metrics.summary?.overallPrecision?.n}) < 20`)}
                  </div>
                </>
              )}
            </div>

            <div className="glass-card" style={{ padding: '18px', borderInlineStart: '4px solid var(--chart-secondary)' }}>
              <div className="stat-metric-title">{tr('الحساسية الإجمالية (Sensitivity)', 'Sensibilité globale (Recall)')}</div>
              {metrics.summary?.overallSensitivity?.hasSufficientData ? (
                <>
                  <div className="stat-val-cyan">
                    {metrics.summary.overallSensitivity.value}%
                  </div>
                  <div className="stat-metric-sub">
                    {tr('فاصل الثقة 95%:', 'IC 95% :')} {metrics.summary.overallSensitivity.wilson?.formatted}
                  </div>
                </>
              ) : (
                <>
                  <div className="stat-sample-warning">
                    {tr('قيد القياس', 'En cours')}
                  </div>
                  <div className="stat-sample-sub">
                    {tr(`حجم العينة الحالي (n = ${metrics.summary?.overallSensitivity?.n}) غير كافٍ لتقدير موثوق`, `Échantillon (n = ${metrics.summary?.overallSensitivity?.n}) insuffisant`)}
                  </div>
                </>
              )}
            </div>

            <div className="glass-card" style={{ padding: '18px', borderInlineStart: '4px solid var(--border-strong, var(--border-card))' }}>
              <div className="stat-metric-title">{tr('وسيط سرعة استجابة الطبيب', 'Temps médian de réponse')}</div>
              <div style={{ fontSize: '28px', fontWeight: '900', marginTop: '6px', color: 'var(--text-main)' }}>
                {metrics.summary?.medianResponseMinutes != null ? `${metrics.summary.medianResponseMinutes} ${tr('د', 'min')}` : '—'}
              </div>
              <div className="stat-metric-sub">
                {tr('الزمن بين إطلاق التنبيه والمراجعة السريرية', 'Délai entre alerte et évaluation clinique')}
              </div>
            </div>
          </div>

          {/* Rule Versions & Shadow Mode Comparison */}
          {metrics.byRuleVersion && Object.keys(metrics.byRuleVersion).length > 0 && (
            <div style={{ marginBottom: '28px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
                <div>
                  <h3 style={{ fontSize: '18px', fontWeight: '800', color: 'var(--text-main)' }}>
                    {tr('مقارنة إصدارات القواعد والوضع الصامت (Rule Versions & Shadow Mode)', 'Comparaison des règles & Mode Shadow')}
                  </h3>
                  <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {tr('مقارنة دقة قواعد الإنتاج الفعلي مقابل القواعد التجريبية التي تعمل بالخفاء دون إزعاج المربي', 'Comparaison précision Production vs règles expérimentales en arrière-plan')}
                  </p>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '16px' }}>
                {Object.values(metrics.byRuleVersion).map(rv => (
                  <div 
                    key={rv.version}
                    className="glass-card" 
                    style={{ 
                      padding: '20px', 
                      borderRadius: '14px',
                      borderInlineStart: rv.isShadow ? '5px solid var(--text-dim)' : '5px solid var(--primary)',
                      background: rv.isShadow ? 'rgba(168, 85, 247, 0.03)' : 'var(--bg-card)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '16px', fontWeight: '800' }}>{rv.name}</span>
                          <span 
                            style={{ 
                              padding: '2px 8px', 
                              borderRadius: '6px', 
                              fontSize: '11px', 
                              fontWeight: '700',
                              background: rv.isShadow ? 'rgba(168, 85, 247, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                              color: rv.isShadow ? 'var(--text-dim)' : 'var(--success-text)',
                              border: rv.isShadow ? '1px solid rgba(168,85,247,0.3)' : '1px solid rgba(16,185,129,0.3)'
                            }}
                          >
                            {rv.isShadow ? tr('وضع صامت (Shadow Mode)', 'Mode Shadow') : tr('إنتاج فعلي (Production)', 'Production')}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', fontFamily: 'var(--font-latin)' }}>
                          {tr('إصدار:', 'Version :')} {rv.version}
                        </div>
                      </div>
                    </div>

                    {/* Precision comparison */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '14px' }}>
                      <div className="stat-mini-box">
                        <div className="stat-mini-label">{tr('الدقة (Precision)', 'Précision')}</div>
                        {rv.precision?.hasSufficientData ? (
                          <>
                            <div style={{ fontSize: '20px', fontWeight: '900', color: rv.isShadow ? 'var(--text-dim)' : 'var(--success-text)', marginTop: '4px' }}>
                              {rv.precision.value}%
                            </div>
                            <div className="stat-mini-hint">
                              95% CI: [{rv.precision.wilson.lower}% - {rv.precision.wilson.upper}%]
                            </div>
                          </>
                        ) : (
                          <>
                            <div style={{ fontSize: '14px', fontWeight: '800', color: 'var(--warning-text)', marginTop: '4px' }}>
                              {tr('قيد القياس', 'En cours')}
                            </div>
                            <div className="stat-mini-hint">
                              n = {rv.precision?.n} &lt; 20
                            </div>
                          </>
                        )}
                      </div>

                      <div className="stat-mini-box">
                        <div className="stat-mini-label">{tr('إحصاءات المراجعة', 'Bilan évaluations')}</div>
                        <div style={{ fontSize: '12px', marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <span>{tr('مؤكد:', 'Confirmé :')} <strong className="text-success">{rv.tp}</strong></span>
                          <span>{tr('كاذب:', 'Faux :')} <strong className="text-critical">{rv.fp}</strong></span>
                          <span>{tr('غير مؤكد:', 'Incertain :')} <strong className="text-warning">{rv.uncertain}</strong></span>
                        </div>
                      </div>
                    </div>

                    <div style={{ marginTop: '10px', fontSize: '11px', color: 'var(--text-muted)' }}>
                      {tr('إجمالي التنبيهات:', 'Total :')} <strong>{rv.totalAlerts}</strong> | {tr('روجع منها:', 'Vérifiées :')} <strong>{rv.reviewedAlerts}</strong> ({rv.totalAlerts > 0 ? Math.round((rv.reviewedAlerts / rv.totalAlerts) * 100) : 0}%)
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Type-by-Type Quality Cards */}
          <h3 style={{ fontSize: '18px', fontWeight: '800', marginBottom: '14px', color: 'var(--text-main)' }}>
            {tr('تحليل الدقة حسب نوع الخوارزمية', 'Précision par type d’alerte')}
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '16px', marginBottom: '28px' }}>
            {Object.values(metrics.byType || {}).map(typeData => {
              const { type, totalAlerts, reviewedAlerts, tp, fp, uncertain, fn, precision, sensitivity, falseAlertsPerCowPerWeek, medianResponseMinutes, estrusConception } = typeData;

              return (
                <div key={type} className="glass-card" style={{ padding: '20px', borderRadius: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: 'rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {getAlertIcon(type)}
                      </div>
                      <h4 style={{ fontSize: '16px', fontWeight: '800' }}>{getTypeLabel(type)}</h4>
                    </div>

                    <span style={{ fontSize: '12px', color: 'var(--text-muted)', background: 'rgba(255,255,255,0.05)', padding: '4px 10px', borderRadius: '12px' }}>
                      {reviewedAlerts} / {totalAlerts} {tr('تمت مراجعتها', 'vérifiées')}
                    </span>
                  </div>

                  {/* Stats Grid */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '14px' }}>
                    {/* Precision */}
                    <div className="stat-mini-box">
                      <div className="stat-mini-label">{tr('الدقة (Precision)', 'Précision')}</div>
                      {precision?.hasSufficientData ? (
                        <>
                          <div style={{ fontSize: '20px', fontWeight: '900', color: 'var(--success)', marginTop: '2px' }}>
                            {precision.value}%
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            CI 95%: {precision.wilson?.formatted}
                          </div>
                        </>
                      ) : (
                        <div style={{ marginTop: '4px' }}>
                          <span style={{ background: 'var(--warning-light)', color: 'var(--warning-text)', padding: '2px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: '800' }}>
                            {tr('قيد القياس', 'En cours')}
                          </span>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            n = {precision?.n} (&lt; 20)
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Sensitivity */}
                    <div className="stat-mini-box">
                      <div className="stat-mini-label">{tr('الحساسية (Sensitivity)', 'Sensibilité')}</div>
                      {sensitivity?.hasSufficientData ? (
                        <>
                          <div style={{ fontSize: '20px', fontWeight: '900', color: 'var(--chart-secondary)', marginTop: '2px' }}>
                            {sensitivity.value}%
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            CI 95%: {sensitivity.wilson?.formatted}
                          </div>
                        </>
                      ) : (
                        <div style={{ marginTop: '4px' }}>
                          <span style={{ background: 'var(--warning-light)', color: 'var(--warning-text)', padding: '2px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: '800' }}>
                            {tr('قيد القياس', 'En cours')}
                          </span>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            n = {sensitivity?.n} (&lt; 20)
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Ground Truth Breakdown */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: '8px', marginBottom: '10px' }}>
                    <span style={{ color: 'var(--success)' }}>{tr('✓ مؤكد (TP):', '✓ VP :')} <strong>{tp}</strong></span>
                    <span style={{ color: 'var(--critical)' }}>{tr('✗ كاذب (FP):', '✗ FP :')} <strong>{fp}</strong></span>
                    <span style={{ color: 'var(--warning)' }}>{tr('؟ غير متأكد:', '? Inc. :')} <strong>{uncertain}</strong></span>
                    <span style={{ color: 'var(--text-dim)' }}>{tr('حالات فائتة (FN):', 'FN :')} <strong>{fn}</strong></span>
                  </div>

                  {/* Secondary Metrics */}
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div>
                      • {tr('معدل الإنذارات الكاذبة:', 'Taux fausses alertes :')} <strong style={{ color: 'var(--text-main)' }}>{falseAlertsPerCowPerWeek}</strong> {tr('تنبيه / بقرة / أسبوع', 'alerte / vache / sem.')}
                    </div>
                    {medianResponseMinutes != null && (
                      <div>
                        • {tr('وسيط زمن استجابة الطبيب:', 'Délai médian :')} <strong style={{ color: 'var(--text-main)' }}>{medianResponseMinutes}</strong> {tr('دقيقة', 'min')}
                      </div>
                    )}
                    {estrusConception && (
                      <div style={{ marginTop: '4px', padding: '8px', background: 'rgba(245,158,11,0.08)', borderRadius: '6px', border: '1px solid rgba(245,158,11,0.2)' }}>
                        <strong>{tr('نسبة الحمل عند التلقيح بعد تنبيه النظام: ', 'Taux de conception post-alerte : ')}</strong>
                        {estrusConception.hasSufficientData ? (
                          <span style={{ color: 'var(--warning-text)', fontWeight: '800' }}>{estrusConception.wilson?.proportion}% (n={estrusConception.sampleSize})</span>
                        ) : (
                          <span style={{ color: 'var(--warning-text)', fontWeight: '700' }}>{tr('قيد القياس', 'En cours')} (n={estrusConception.sampleSize} &lt; 20)</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Weekly Accuracy Evolution Timeline */}
          <div className="glass-card" style={{ padding: '22px', borderRadius: '14px', marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <TrendingUp size={22} color="var(--primary)" />
              <h3 style={{ fontSize: '17px', fontWeight: '800' }}>
                {tr('رسم بياني زمني لتطور دقة التنبيهات أسبوعياً (آخر 6 أسابيع)', 'Évolution hebdomadaire de la précision (6 dernières semaines)')}
              </h3>
            </div>

            <div style={{ overflowX: 'auto', paddingBottom: '8px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '12px', alignItems: 'flex-end', minHeight: '160px', minWidth: '340px', padding: '16px 0' }}>
              {(metrics.weeklyTrends || []).map((w, idx) => {
                const heightPercent = w.precision !== null ? Math.max(15, w.precision) : 10;
                const isSufficient = w.hasSufficientData;

                return (
                  <div key={idx} style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}>
                    <div style={{ fontSize: '12px', fontWeight: '800', marginBottom: '6px', color: isSufficient ? 'var(--success)' : 'var(--text-muted)' }}>
                      {isSufficient ? `${w.precision}%` : (w.n > 0 ? `${w.precision}%*` : '—')}
                    </div>
                    <div style={{ width: '100%', height: '110px', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                      <div
                        style={{
                          width: '100%',
                          maxWidth: '44px',
                          height: `${heightPercent}%`,
                          background: isSufficient 
                            ? 'linear-gradient(180deg, var(--success) 0%, var(--success-text) 100%)' 
                            : (w.n > 0 ? 'linear-gradient(180deg, var(--warning) 0%, var(--warning-text) 100%)' : 'var(--surface-subtle)'),
                          borderRadius: '6px 6px 0 0',
                          minHeight: '10px',
                          transition: 'height 0.4s ease'
                        }}
                        title={`${w.weekLabel}: ${w.tp} ${tr('مؤكد', 'confirmées')} / ${w.n} ${tr('مراجع', 'revues')}`}
                      />
                    </div>
                    <div style={{ fontSize: '11px', fontWeight: '700', marginTop: '8px', color: 'var(--text-main)' }}>
                      {w.weekLabel}
                    </div>
                    <div className="stat-mini-hint">
                      (n = {w.n})
                    </div>
                  </div>
                );
              })}
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-card)', paddingTop: '8px' }}>
              {tr('* العلامة (*) تشير إلى أن حجم العينة في ذلك الأسبوع أقل من 20 عينة، لذا يُعامل مؤشر الدقة كقيمة استرشادية قيد القياس.', '* L’astérisque (*) indique que la taille de l’échantillon de cette semaine est inférieure à 20 ; l’indice de précision est donc indicatif.')}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
