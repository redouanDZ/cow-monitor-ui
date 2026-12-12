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

export default function AlertQualityView() {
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
            setError('تعذر تحميل مقاييس الجودة من الخادم');
          }
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message || 'حدث خطأ أثناء جلب مؤشرات الجودة');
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
  }, [timeRange, refreshTrigger]);

  const handleRefresh = () => {
    setLoading(true);
    setRefreshTrigger(prev => prev + 1);
  };

  const handleExportCsv = async () => {
    const res = await api.exportDatasetCsv();
    if (!res?.success) {
      setError(res?.error || 'تعذر تصدير حزمة البيانات CSV');
    }
  };

  const getAlertIcon = (type) => {
    switch (type) {
      case 'fever': return <Thermometer size={20} color="var(--critical)" />;
      case 'estrus': return <Flame size={20} color="var(--warning)" />;
      case 'mastitis': return <Activity size={20} color="#ec4899" />;
      case 'battery': return <Battery size={20} color="#64748b" />;
      default: return <ShieldCheck size={20} color="var(--primary)" />;
    }
  };

  const getTypeLabel = (type) => {
    switch (type) {
      case 'fever': return 'تنبيهات الحمى والعدوى';
      case 'estrus': return 'كشف الشبق والشياع';
      case 'mastitis': return 'التهاب الضرع المجهري';
      case 'lameness': return 'رصد اضطرابات الحوافر والعرج';
      case 'calving': return 'إنذار اقتراب الولادة';
      case 'battery': return 'تنبيهات بطاريات الأطواق';
      default: return type;
    }
  };

  return (
    <div className="content-body" style={{ direction: 'rtl', padding: '24px 16px', maxWidth: '1200px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '24px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #059669 0%, #10b981 100%)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 12px rgba(16, 185, 129, 0.25)'
            }}>
              <ShieldCheck size={26} />
            </div>
            <div>
              <h2 style={{ fontSize: '22px', fontWeight: '800', color: 'var(--text-main)' }}>
                جودة وكفاءة التنبيهات (Ground Truth & Accuracy)
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginTop: '2px' }}>
                المقاييس الإحصائية المعتمدة سريرياً مع فواصل ثقة Wilson 95% وحماية من التضليل الإحصائي (n &lt; 20)
              </p>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Time range filter */}
          <div className="filter-pill-group">
            <button
              onClick={() => { setLoading(true); setTimeRange('7d'); }}
              aria-label="عرض آخر 7 أيام"
              className={`filter-pill-btn ${timeRange === '7d' ? 'active' : ''}`}
            >
              7 أيام
            </button>
            <button
              onClick={() => { setLoading(true); setTimeRange('30d'); }}
              aria-label="عرض آخر 30 يوماً"
              className={`filter-pill-btn ${timeRange === '30d' ? 'active' : ''}`}
            >
              30 يوماً
            </button>
            <button
              onClick={() => { setLoading(true); setTimeRange('90d'); }}
              aria-label="عرض آخر 90 يوماً"
              className={`filter-pill-btn ${timeRange === '90d' ? 'active' : ''}`}
            >
              90 يوماً
            </button>
          </div>

          <button
            onClick={handleRefresh}
            className="action-btn"
            aria-label="تحديث المؤشرات"
            style={{ minHeight: '44px', padding: '10px 16px' }}
          >
            <RefreshCw size={16} />
            <span>تحديث</span>
          </button>

          <button
            onClick={handleExportCsv}
            className="action-btn action-btn-primary"
            aria-label="تصدير حزمة البيانات CSV"
            style={{ minHeight: '44px', padding: '10px 18px', background: '#0284c7', borderColor: '#0369a1' }}
          >
            <Download size={18} />
            <span>تصدير حزمة التدريب (CSV)</span>
          </button>
        </div>
      </div>

      {loading && !metrics && (
        <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-muted)' }}>
          جاري احتساب المقاييس الإحصائية من سجلات المراجعات...
        </div>
      )}

      {error && (
        <div style={{ padding: '14px 18px', background: '#fee2e2', color: '#991b1b', borderRadius: '10px', marginBottom: '20px', fontWeight: '600' }}>
          {error}
        </div>
      )}

      {metrics && (
        <>
          {/* Top Overview Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '14px', marginBottom: '24px' }}>
            <div className="glass-card" style={{ padding: '18px', borderRight: '4px solid var(--primary)' }}>
              <div className="stat-metric-title">إجمالي التنبيهات المسجلة</div>
              <div className="stat-val-main">
                {metrics.summary?.totalAlerts ?? 0}
              </div>
              <div className="stat-metric-sub">
                تمت مراجعة {metrics.summary?.reviewedAlerts ?? 0} | بانتظار {metrics.summary?.unreviewedAlerts ?? 0}
              </div>
            </div>

            <div className="glass-card" style={{ padding: '18px', borderRight: '4px solid #10b981' }}>
              <div className="stat-metric-title">الدقة الإجمالية (Precision)</div>
              {metrics.summary?.overallPrecision?.hasSufficientData ? (
                <>
                  <div className="stat-val-green">
                    {metrics.summary.overallPrecision.value}%
                  </div>
                  <div className="stat-metric-sub">
                    فاصل الثقة 95%: {metrics.summary.overallPrecision.wilson?.formatted}
                  </div>
                </>
              ) : (
                <>
                  <div className="stat-sample-warning">
                    قيد القياس
                  </div>
                  <div className="stat-sample-sub">
                    حجم العينة الحالي (n = {metrics.summary?.overallPrecision?.n}) أقل من الحد الأدنى الموثوق (20)
                  </div>
                </>
              )}
            </div>

            <div className="glass-card" style={{ padding: '18px', borderRight: '4px solid #06b6d4' }}>
              <div className="stat-metric-title">الحساسية الإجمالية (Sensitivity)</div>
              {metrics.summary?.overallSensitivity?.hasSufficientData ? (
                <>
                  <div className="stat-val-cyan">
                    {metrics.summary.overallSensitivity.value}%
                  </div>
                  <div className="stat-metric-sub">
                    فاصل الثقة 95%: {metrics.summary.overallSensitivity.wilson?.formatted}
                  </div>
                </>
              ) : (
                <>
                  <div className="stat-sample-warning">
                    قيد القياس
                  </div>
                  <div className="stat-sample-sub">
                    حجم العينة الحالي (n = {metrics.summary?.overallSensitivity?.n}) غير كافٍ لتقدير موثوق
                  </div>
                </>
              )}
            </div>

            <div className="glass-card" style={{ padding: '18px', borderRight: '4px solid #8b5cf6' }}>
              <div className="stat-metric-title">وسيط سرعة استجابة الطبيب</div>
              <div style={{ fontSize: '28px', fontWeight: '900', marginTop: '6px', color: '#7c3aed' }}>
                {metrics.summary?.medianResponseMinutes != null ? `${metrics.summary.medianResponseMinutes} د` : '—'}
              </div>
              <div className="stat-metric-sub">
                الزمن بين إطلاق التنبيه والمراجعة السريرية
              </div>
            </div>
          </div>

          {/* Rule Versions & Shadow Mode Comparison */}
          {metrics.byRuleVersion && Object.keys(metrics.byRuleVersion).length > 0 && (
            <div style={{ marginBottom: '28px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
                <div>
                  <h3 style={{ fontSize: '18px', fontWeight: '800', color: 'var(--text-main)' }}>
                    مقارنة إصدارات القواعد والوضع الصامت (Rule Versions & Shadow Mode)
                  </h3>
                  <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    مقارنة دقة قواعد الإنتاج الفعلي مقابل القواعد التجريبية التي تعمل بالخفاء دون إزعاج المربي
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
                      borderRight: rv.isShadow ? '5px solid #a855f7' : '5px solid var(--primary)',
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
                              color: rv.isShadow ? '#a855f7' : '#059669',
                              border: rv.isShadow ? '1px solid rgba(168,85,247,0.3)' : '1px solid rgba(16,185,129,0.3)'
                            }}
                          >
                            {rv.isShadow ? 'وضع صامت (Shadow Mode)' : 'إنتاج فعلي (Production)'}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', fontFamily: 'var(--font-latin)' }}>
                          إصدار: {rv.version}
                        </div>
                      </div>
                    </div>

                    {/* Precision comparison */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '14px' }}>
                      <div className="stat-mini-box">
                        <div className="stat-mini-label">الدقة (Precision)</div>
                        {rv.precision?.hasSufficientData ? (
                          <>
                            <div style={{ fontSize: '20px', fontWeight: '900', color: rv.isShadow ? '#a855f7' : '#059669', marginTop: '4px' }}>
                              {rv.precision.value}%
                            </div>
                            <div className="stat-mini-hint">
                              95% CI: [{rv.precision.wilson.lower}% - {rv.precision.wilson.upper}%]
                            </div>
                          </>
                        ) : (
                          <>
                            <div style={{ fontSize: '14px', fontWeight: '800', color: '#d97706', marginTop: '4px' }}>
                              قيد القياس
                            </div>
                            <div className="stat-mini-hint">
                              n = {rv.precision?.n} &lt; 20
                            </div>
                          </>
                        )}
                      </div>

                      <div className="stat-mini-box">
                        <div className="stat-mini-label">إحصاءات المراجعة</div>
                        <div style={{ fontSize: '12px', marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <span>مؤكد: <strong className="text-success">{rv.tp}</strong></span>
                          <span>كاذب: <strong className="text-critical">{rv.fp}</strong></span>
                          <span>غير مؤكد: <strong className="text-warning">{rv.uncertain}</strong></span>
                        </div>
                      </div>
                    </div>

                    <div style={{ marginTop: '10px', fontSize: '11px', color: 'var(--text-muted)' }}>
                      إجمالي التنبيهات: <strong>{rv.totalAlerts}</strong> | روجع منها: <strong>{rv.reviewedAlerts}</strong> ({rv.totalAlerts > 0 ? Math.round((rv.reviewedAlerts / rv.totalAlerts) * 100) : 0}%)
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Type-by-Type Quality Cards */}
          <h3 style={{ fontSize: '18px', fontWeight: '800', marginBottom: '14px', color: 'var(--text-main)' }}>
            تحليل الدقة حسب نوع الخوارزمية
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
                      {reviewedAlerts} / {totalAlerts} تمت مراجعتها
                    </span>
                  </div>

                  {/* Stats Grid */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '14px' }}>
                    {/* Precision */}
                    <div className="stat-mini-box">
                      <div className="stat-mini-label">الدقة (Precision)</div>
                      {precision?.hasSufficientData ? (
                        <>
                          <div style={{ fontSize: '20px', fontWeight: '900', color: '#10b981', marginTop: '2px' }}>
                            {precision.value}%
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            CI 95%: {precision.wilson?.formatted}
                          </div>
                        </>
                      ) : (
                        <div style={{ marginTop: '4px' }}>
                          <span style={{ background: '#fef3c7', color: '#92400e', padding: '2px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: '800' }}>
                            قيد القياس
                          </span>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            n = {precision?.n} (&lt; 20)
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Sensitivity */}
                    <div className="stat-mini-box">
                      <div className="stat-mini-label">الحساسية (Sensitivity)</div>
                      {sensitivity?.hasSufficientData ? (
                        <>
                          <div style={{ fontSize: '20px', fontWeight: '900', color: '#06b6d4', marginTop: '2px' }}>
                            {sensitivity.value}%
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            CI 95%: {sensitivity.wilson?.formatted}
                          </div>
                        </>
                      ) : (
                        <div style={{ marginTop: '4px' }}>
                          <span style={{ background: '#fef3c7', color: '#92400e', padding: '2px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: '800' }}>
                            قيد القياس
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
                    <span style={{ color: '#10b981' }}>✓ مؤكد (TP): <strong>{tp}</strong></span>
                    <span style={{ color: '#ef4444' }}>✗ كاذب (FP): <strong>{fp}</strong></span>
                    <span style={{ color: '#f59e0b' }}>؟ غير متأكد: <strong>{uncertain}</strong></span>
                    <span style={{ color: '#a855f7' }}>⚠️ حالات فائتة (FN): <strong>{fn}</strong></span>
                  </div>

                  {/* Secondary Metrics */}
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div>
                      • معدل الإنذارات الكاذبة: <strong style={{ color: 'var(--text-main)' }}>{falseAlertsPerCowPerWeek}</strong> تنبيه / بقرة / أسبوع
                    </div>
                    {medianResponseMinutes != null && (
                      <div>
                        • وسيط زمن استجابة الطبيب: <strong style={{ color: 'var(--text-main)' }}>{medianResponseMinutes}</strong> دقيقة
                      </div>
                    )}
                    {estrusConception && (
                      <div style={{ marginTop: '4px', padding: '8px', background: 'rgba(245,158,11,0.08)', borderRadius: '6px', border: '1px solid rgba(245,158,11,0.2)' }}>
                        <strong>نسبة الحمل عند التلقيح بعد تنبيه النظام: </strong>
                        {estrusConception.hasSufficientData ? (
                          <span style={{ color: '#d97706', fontWeight: '800' }}>{estrusConception.wilson?.proportion}% (n={estrusConception.sampleSize})</span>
                        ) : (
                          <span style={{ color: '#d97706', fontWeight: '700' }}>قيد القياس (n={estrusConception.sampleSize} &lt; 20)</span>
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
                رسم بياني زمني لتطور دقة التنبيهات أسبوعياً (آخر 6 أسابيع)
              </h3>
            </div>

            <div style={{ overflowX: 'auto', paddingBottom: '8px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '12px', alignItems: 'flex-end', minHeight: '160px', minWidth: '340px', padding: '16px 0' }}>
              {(metrics.weeklyTrends || []).map((w, idx) => {
                const heightPercent = w.precision !== null ? Math.max(15, w.precision) : 10;
                const isSufficient = w.hasSufficientData;

                return (
                  <div key={idx} style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}>
                    <div style={{ fontSize: '12px', fontWeight: '800', marginBottom: '6px', color: isSufficient ? '#10b981' : 'var(--text-muted)' }}>
                      {isSufficient ? `${w.precision}%` : (w.n > 0 ? `${w.precision}%*` : '—')}
                    </div>
                    <div style={{ width: '100%', height: '110px', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                      <div
                        style={{
                          width: '100%',
                          maxWidth: '44px',
                          height: `${heightPercent}%`,
                          background: isSufficient 
                            ? 'linear-gradient(180deg, #10b981 0%, #059669 100%)' 
                            : (w.n > 0 ? 'linear-gradient(180deg, #f59e0b 0%, #d97706 100%)' : 'var(--surface-subtle)'),
                          borderRadius: '6px 6px 0 0',
                          minHeight: '10px',
                          transition: 'height 0.4s ease'
                        }}
                        title={`${w.weekLabel}: ${w.tp} مؤكد / ${w.n} مراجع`}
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
              * العلامة (*) تشير إلى أن حجم العينة في ذلك الأسبوع أقل من 20 عينة، لذا يُعامل مؤشر الدقة كقيمة استرشادية قيد القياس.
            </div>
          </div>
        </>
      )}
    </div>
  );
}
