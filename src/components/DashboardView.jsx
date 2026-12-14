import React from 'react';
import { 
  Users, 
  Flame, 
  HeartPulse, 
  Thermometer, 
  CloudSun, 
  AlertTriangle, 
  ArrowUpRight,
  TrendingUp,
  Milk,
  ChevronLeft,
  CheckCircle2
} from 'lucide-react';
import { useLanguage } from '../context/useLanguage';

export default function DashboardView({ farmStats, cows = [], onSelectCow, setActiveTab }) {
  const { tr } = useLanguage();
  const stats = farmStats || {};
  const criticalCows = cows.filter(c => c.status === 'treatment' || c.status === 'estrus');
  const estrusCount = Number(stats.estrusDetected ?? 0);
  const treatmentCount = Number(stats.cowsUnderTreatment ?? 0);
  const avgTemp = cows.length > 0
    ? (cows.reduce((sum, c) => sum + (Number(c.temperature) || 38.5), 0) / cows.length).toFixed(1)
    : '—';
  const avgAct = stats.avgActivity ?? (cows.length > 0
    ? Math.round(cows.reduce((sum, c) => sum + (Number(c.activityIndex) || 0), 0) / cows.length)
    : 0);
  const thiVal = stats.thiIndex ?? '—';
  const thiNumeric = typeof stats.thiIndex === 'number' ? stats.thiIndex : Number(stats.thiIndex);
  const thiLevel = !Number.isFinite(thiNumeric)
    ? 'normal'
    : thiNumeric >= 78
      ? 'critical'
      : thiNumeric >= 72
        ? 'warn'
        : 'normal';

  // مقارنة قياسات الحركة والحرارة عبر عينة من القطيع الحالي (محور رقمي مزدوج)
  const sampleCows = cows.slice(0, 6);
  const plotLeft = 46;
  const plotRight = 514;
  const plotWidth = plotRight - plotLeft;
  const plotTop = 22;
  const plotBottom = 154;
  const plotHeight = plotBottom - plotTop;

  const mapActY = (act) => {
    const clamped = Math.max(30, Math.min(260, Number(act) || 100));
    return Math.round(plotBottom - ((clamped - 30) / 230) * plotHeight);
  };
  const mapTempY = (t) => {
    const clamped = Math.max(37.5, Math.min(41.0, Number(t) || 38.5));
    return Math.round(plotBottom - ((clamped - 37.5) / 3.5) * plotHeight);
  };

  const actPoints = sampleCows.length > 1
    ? sampleCows.map((c, idx) => ({
        x: Math.round(plotLeft + (idx / (sampleCows.length - 1)) * plotWidth),
        y: mapActY(c.activityIndex)
      }))
    : sampleCows.length === 1
      ? [{ x: Math.round((plotLeft + plotRight) / 2), y: mapActY(sampleCows[0].activityIndex) }]
      : [];
  const actPath = actPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

  const tempPoints = sampleCows.length > 1
    ? sampleCows.map((c, idx) => ({
        x: Math.round(plotLeft + (idx / (sampleCows.length - 1)) * plotWidth),
        y: mapTempY(c.temperature)
      }))
    : sampleCows.length === 1
      ? [{ x: Math.round((plotLeft + plotRight) / 2), y: mapTempY(sampleCows[0].temperature) }]
      : [];
  const tempPath = tempPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

  const hasTreatmentTriage = criticalCows.some(c => c.status === 'treatment');
  const triageBadgeClass = criticalCows.length === 0
    ? 'badge-neutral'
    : hasTreatmentTriage
      ? 'badge-treatment'
      : 'badge-estrus';

  return (
    <div className="content-body">
      {/* Top Farm Meta & Single Primary CTA */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h3 style={{ fontSize: '18px', fontWeight: '800', color: 'var(--ink)' }}>
            {stats.farmName || tr('مزرعة BOVIMOOVE', 'Ferme BOVIMOOVE')}
          </h3>
          <p style={{ color: 'var(--ink-muted)', fontSize: '13px', marginTop: '2px' }}>
            {tr('الموقع:', 'Site :')} {stats.location || tr('غير محدد', 'Non spécifié')}
          </p>
        </div>
        <button 
          type="button"
          onClick={() => setActiveTab('herd')} 
          className="action-btn action-btn-primary"
          aria-label={tr('استعراض القطيع الكامل', 'Voir tout le troupeau')}
          style={{ minHeight: '44px' }}
        >
          <Users size={16} />
          <span>{tr('استعراض القطيع الكامل', 'Voir tout le troupeau')}</span>
        </button>
      </div>

      {/* KPI Cards (Neutral by default; color only on abnormal values) */}
      <div className="metrics-grid">
        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('إجمالي القطيع المفحوص', 'Effectif total suivi')}</h4>
            <div className="metric-value">{stats.totalCows ?? cows.length}</div>
            <div className="metric-sub">
              <ArrowUpRight size={14} color="var(--ink-muted)" />
              <span>{stats.milkingCows ?? 0} {tr('بقرة في مرحلة الحلب', 'vache(s) en lactation')}</span>
            </div>
          </div>
          <div className="metric-icon-box" style={{ background: 'var(--surface-subtle)', color: 'var(--ink-muted)' }}>
            <Users size={22} />
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('متوسط الإنتاج اليومي للحليب', 'Production laitière moy./jour')}</h4>
            <div className="metric-value">{stats.avgMilkYield ?? 0} <span style={{ fontSize: '15px', fontWeight: 'normal', color: 'var(--ink-muted)' }}>{tr('لتر/بقرة', 'L/vache')}</span></div>
            <div className="metric-sub">
              <TrendingUp size={14} color="var(--ink-muted)" />
              <span>{tr('متصل:', 'En ligne :')} {stats.collarsOnline ?? 0} / {stats.collarsTotal ?? 0} {tr('طوق', 'collier(s)')}</span>
            </div>
          </div>
          <div className="metric-icon-box" style={{ background: 'var(--surface-subtle)', color: 'var(--ink-muted)' }}>
            <Milk size={22} />
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('كشف حالات الشبق (Estrus)', 'Détection des chaleurs (Estrus)')}</h4>
            <div className="metric-value" style={{ color: estrusCount > 0 ? 'var(--status-warn-text)' : 'var(--ink)' }}>{estrusCount}</div>
            <div className="metric-sub" style={{ color: estrusCount > 0 ? 'var(--status-warn-text)' : 'var(--ink-muted)' }}>
              <Flame size={14} />
              <span>{estrusCount > 0 ? tr('جاهزة للتلقيح الفوري', 'Prêtes pour insémination') : tr('لا توجد حالات شبق حالياً', 'Aucune chaleur détectée')}</span>
            </div>
          </div>
          <div className="metric-icon-box" style={{ background: estrusCount > 0 ? 'var(--status-warn-bg)' : 'var(--surface-subtle)', color: estrusCount > 0 ? 'var(--status-warn)' : 'var(--ink-muted)' }}>
            <Flame size={22} />
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('حالات صحية تحت المتابعة', 'Cas sanitaires à suivre')}</h4>
            <div className="metric-value" style={{ color: treatmentCount > 0 ? 'var(--status-critical)' : 'var(--ink)' }}>{treatmentCount}</div>
            <div className="metric-sub" style={{ color: treatmentCount > 0 ? 'var(--status-critical-text)' : 'var(--ink-muted)' }}>
              {treatmentCount > 0 ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}
              <span>{treatmentCount > 0 ? tr('اشتباه حمى والتهاب ضرع', 'Suspicion fièvre / mammite') : tr('لا توجد حالات حرجة', 'Aucun cas critique')}</span>
            </div>
          </div>
          <div className="metric-icon-box" style={{ background: treatmentCount > 0 ? 'var(--status-critical-bg)' : 'var(--surface-subtle)', color: treatmentCount > 0 ? 'var(--status-critical)' : 'var(--ink-muted)' }}>
            <HeartPulse size={22} />
          </div>
        </div>
      </div>

      {/* Main Grid: Live Biometrics vs Weather & Triage */}
      <div className="dashboard-grid">
        {/* Left: Biometrics Telemetry Overview */}
        <div className="glass-card">
          <div style={{ marginBottom: '16px' }}>
            <h3 style={{ fontSize: '16.5px', fontWeight: '700', color: 'var(--ink)' }}>
              {tr('مؤشرات القطيع الحيوية (درجة الحرارة ومؤشر الحركة)', 'Constantes du troupeau (Température & Activité)')}
            </h3>
            <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)', marginTop: '2px' }}>
              {tr('متوسط القياسات الحية المستلمة من أطواق ESP32 • تحديث كل 30 ثانية', 'Moyenne des mesures reçues des colliers ESP32 • 30s')}
            </p>
          </div>

          {/* Custom Dual-Style SVG Trend Chart with Numeric Y-Axes */}
          {sampleCows.length === 0 ? (
            <div className="empty-state-box" style={{ padding: '40px 16px' }}>
              {tr('لا توجد أبقار مسجلة لعرض مؤشراتها الحيوية بعد.', 'Aucune vache enregistrée pour afficher les courbes.')}
            </div>
          ) : (
          <div style={{ width: '100%', marginTop: '8px' }} dir="ltr">
            <svg viewBox="0 0 560 185" style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}>
              {/* Axis unit headers */}
              <text x={plotLeft - 6} y={12} textAnchor="end" fontSize="10" fontWeight="700" fill="var(--chart-series-1)">
                {tr('نقطة', 'pts')}
              </text>
              <text x={plotRight + 6} y={12} textAnchor="start" fontSize="10" fontWeight="700" fill="var(--chart-series-2)">
                °C
              </text>

              {/* Numeric Y-Axes & Horizontal Grid Lines */}
              {[
                { y: 22, act: '260', temp: '41.0' },
                { y: 66, act: '183', temp: '39.8' },
                { y: 110, act: '107', temp: '38.7' },
                { y: 154, act: '30', temp: '37.5' }
              ].map((tick) => (
                <g key={tick.y}>
                  <line x1={plotLeft} y1={tick.y} x2={plotRight} y2={tick.y} stroke="var(--chart-grid)" strokeDasharray="3 3" />
                  <text x={plotLeft - 6} y={tick.y + 3} textAnchor="end" fontSize="10" fontFamily="var(--font-latin)" fill="var(--ink-dim)">
                    {tick.act}
                  </text>
                  <text x={plotRight + 6} y={tick.y + 3} textAnchor="start" fontSize="10" fontFamily="var(--font-latin)" fill="var(--ink-dim)">
                    {tick.temp}
                  </text>
                </g>
              ))}

              {/* Series 1: Activity (Solid Line + Filled Circles) */}
              {actPath && <path d={actPath} fill="none" stroke="var(--chart-series-1)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
              {actPoints.map((p, idx) => (
                <circle key={`act-${idx}`} cx={p.x} cy={p.y} r="4" fill="var(--chart-series-1)" stroke="var(--surface)" strokeWidth="1.5" />
              ))}

              {/* Series 2: Temperature (Dashed Line + Hollow Squares) */}
              {tempPath && <path d={tempPath} fill="none" stroke="var(--chart-series-2)" strokeWidth="2.5" strokeDasharray="6 4" strokeLinejoin="round" strokeLinecap="round" />}
              {tempPoints.map((p, idx) => (
                <rect key={`tmp-${idx}`} x={p.x - 3.5} y={p.y - 3.5} width="7" height="7" fill="var(--surface)" stroke="var(--chart-series-2)" strokeWidth="2" />
              ))}

              {/* X-Axis Cow Tags */}
              {sampleCows.map((c, idx) => {
                const x = sampleCows.length > 1
                  ? Math.round(plotLeft + (idx / (sampleCows.length - 1)) * plotWidth)
                  : Math.round((plotLeft + plotRight) / 2);
                return (
                  <text key={c.id} x={x} y={175} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-latin)" fill="var(--ink-dim)">
                    #{c.tagNumber}
                  </text>
                );
              })}
            </svg>
          </div>
          )}

          {/* Chart Legend */}
          <div style={{ display: 'flex', gap: '24px', marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--border)', fontSize: '13px', flexWrap: 'wrap', color: 'var(--ink-muted)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '22px', height: '3px', background: 'var(--chart-series-1)', borderRadius: '2px', display: 'inline-block' }}></span>
              <span>{tr(`متوسط مؤشر الحركة (${avgAct} نقطة)`, `Activité moyenne (${avgAct} pts)`)}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '22px', height: '0', borderTop: '2.5px dashed var(--chart-series-2)', display: 'inline-block' }}></span>
              <span>{tr(`معدل حرارة القطيع (${avgTemp}°C)`, `Température moy. (${avgTemp}°C)`)}</span>
            </div>
          </div>
        </div>

        {/* Right Column: THI Stress & Urgent Cows */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* THI Comfort Index */}
          <div className="glass-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ fontSize: '16px', fontWeight: '700' }}>{tr('مؤشر الإجهاد الحراري (THI)', 'Indice de stress thermique (THI)')}</h3>
              <CloudSun size={20} color={thiLevel === 'critical' ? 'var(--status-critical)' : thiLevel === 'warn' ? 'var(--status-warn)' : 'var(--ink-muted)'} />
            </div>

            <div className={`thi-gauge-box ${thiLevel === 'critical' ? 'is-critical' : thiLevel === 'warn' ? 'is-warn' : ''}`}>
              <Thermometer size={28} color={thiLevel === 'critical' ? 'var(--status-critical)' : thiLevel === 'warn' ? 'var(--status-warn)' : 'var(--ink-muted)'} />
              <div>
                <div style={{ fontSize: '23px', fontWeight: '800', fontFamily: 'var(--font-latin)', color: 'var(--ink)' }}>
                  {thiVal} THI
                </div>
                <div style={{
                  fontSize: '12px',
                  fontWeight: '700',
                  color: thiLevel === 'critical' ? 'var(--status-critical-text)' : thiLevel === 'warn' ? 'var(--status-warn-text)' : 'var(--ink-muted)'
                }}>
                  {stats.thiStatus || (thiLevel === 'normal' ? tr('ضمن النطاق المستقر', 'Dans la plage normale') : tr('تحذير إجهاد حراري معتدل', 'Alerte stress thermique modéré'))}
                </div>
              </div>
            </div>

            <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)', marginTop: '10px', lineHeight: '1.6' }}>
              {Number.isFinite(thiNumeric) && thiNumeric >= 72
                ? tr('يوصى بتشغيل مراوح التهوية وتوفير مياه باردة للحفاظ على معدل الإدرار.', 'Activez la ventilation et l’abreuvement frais pour préserver la lactation.')
                : tr('الظروف الحرارية في الحظائر ضمن النطاق المستقر حالياً.', 'Les conditions thermiques de l’étable sont actuellement stables.')}
            </p>
          </div>

          {/* Urgent Cows Triage */}
          <div className="glass-card" style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <h3 style={{ fontSize: '16px', fontWeight: '700' }}>{tr('أبقار تستوجب المعاينة الآن', 'Vaches à examiner maintenant')}</h3>
              <span className={`badge ${triageBadgeClass}`}>{criticalCows.length} {tr('حالات', 'cas')}</span>
            </div>

            {criticalCows.length === 0 ? (
              <div style={{ padding: '18px 12px', textAlign: 'center', fontSize: '13px', color: 'var(--ink-muted)', background: 'var(--surface-subtle)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
                {tr('لا توجد أبقار تستوجب المعاينة حالياً.', 'Aucune vache ne nécessite d’examen immédiat.')}
              </div>
            ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {criticalCows.map(cow => (
                <div 
                  key={cow.id} 
                  role="button"
                  tabIndex={0}
                  aria-label={tr(`معاينة البقرة ${cow.name} رقم #${cow.tagNumber}`, `Examiner la vache ${cow.name} #${cow.tagNumber}`)}
                  onClick={() => onSelectCow(cow)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectCow(cow);
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--border)',
                    cursor: 'pointer',
                    minHeight: '48px',
                    transition: 'all 0.2s'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div dir="ltr" style={{
                      minWidth: '68px',
                      height: '36px',
                      padding: '0 8px',
                      borderRadius: '8px',
                      background: cow.status === 'treatment' ? 'var(--status-critical-bg)' : 'var(--status-warn-bg)',
                      color: cow.status === 'treatment' ? 'var(--status-critical-text)' : 'var(--status-warn-text)',
                      border: `1px solid ${cow.status === 'treatment' ? 'var(--status-critical-border)' : 'var(--status-warn-border)'}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: '800',
                      fontSize: '12.5px',
                      fontFamily: 'var(--font-latin)',
                      whiteSpace: 'nowrap'
                    }}>
                      #{cow.tagNumber}
                    </div>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: '700', color: 'var(--ink)' }}>{cow.name}</div>
                      <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        {cow.status === 'treatment' ? tr(`حمى ${cow.temperature}°C`, `Fièvre ${cow.temperature}°C`) : tr(`شبق مؤكد ${cow.estrusProbability}%`, `Chaleurs ${cow.estrusProbability}%`)}
                      </div>
                    </div>
                  </div>
                  <ChevronLeft size={18} color="var(--ink-dim)" />
                </div>
              ))}
            </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
