import React from 'react';
import { 
  Flame, 
  HeartPulse, 
  Thermometer, 
  CloudSun, 
  AlertTriangle, 
  ArrowUpRight,
  TrendingUp,
  Milk,
  ChevronLeft
} from 'lucide-react';
import { CowIcon } from './FarmIcons';
import { useLanguage } from '../context/useLanguage';

export default function DashboardView({ farmStats, cows = [], onSelectCow, setActiveTab }) {
  const { tr } = useLanguage();
  const stats = farmStats || {};
  // اللون = معنى: بطاقة المؤشر تتلوّن فقط عند قيمة تستدعي الانتباه، وإلا تبقى محايدة (الصفر السليم ليس أحمر)
  const NEUTRAL_BOX = { background: 'var(--icon-neutral-bg)', color: 'var(--icon-neutral)' };
  const toneBox = (active, kind) => (active ? { background: `var(--${kind}-light)`, color: `var(--${kind})` } : NEUTRAL_BOX);
  const toneText = (active, kind) => (active ? { color: `var(--${kind}-text)` } : { color: 'var(--text-muted)' });
  const criticalCows = cows.filter(c => c.status === 'treatment' || c.status === 'estrus');
  const avgTemp = cows.length > 0
    ? (cows.reduce((sum, c) => sum + (Number(c.temperature) || 38.5), 0) / cows.length).toFixed(1)
    : '—';
  const avgAct = stats.avgActivity ?? (cows.length > 0
    ? Math.round(cows.reduce((sum, c) => sum + (Number(c.activityIndex) || 0), 0) / cows.length)
    : 0);
  const thiVal = stats.thiIndex ?? '—';

  // مقارنة قياسات الحركة والحرارة عبر عينة من القطيع الحالي
  const sampleCows = cows.slice(0, 6);
  const actPoints = sampleCows.length > 1
    ? sampleCows.map((c, idx) => {
        const x = Math.round((idx / (sampleCows.length - 1)) * 500);
        const act = Number(c.activityIndex) || 100;
        const y = Math.max(25, Math.min(155, Math.round(160 - ((act - 30) / 230) * 125)));
        return { x, y };
      })
    : sampleCows.length === 1
      ? [{ x: 250, y: Math.max(25, Math.min(155, Math.round(160 - (((Number(sampleCows[0].activityIndex) || 100) - 30) / 230) * 125))) }]
      : [];
  const actPath = actPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const actArea = actPoints.length > 1 ? `${actPath} L 500 170 L 0 170 Z` : '';

  const tempPoints = sampleCows.length > 1
    ? sampleCows.map((c, idx) => {
        const x = Math.round((idx / (sampleCows.length - 1)) * 500);
        const t = Number(c.temperature) || 38.5;
        const y = Math.max(25, Math.min(155, Math.round(145 - ((t - 37.5) / 3.5) * 105)));
        return { x, y };
      })
    : sampleCows.length === 1
      ? [{ x: 250, y: Math.max(25, Math.min(155, Math.round(145 - (((Number(sampleCows[0].temperature) || 38.5) - 37.5) / 3.5) * 105))) }]
      : [];
  const tempPath = tempPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

  return (
    <div className="content-body">
      {/* Top Welcome & Farm Meta */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h2 style={{ fontSize: '24px', fontWeight: '800' }}>{tr('مرحباً بك في ', 'Bienvenue à ')}{stats.farmName || tr('مزرعة BOVIMOOVE', 'Ferme BOVIMOOVE')}</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            {tr('الموقع:', 'Site :')} {stats.location || tr('غير محدد', 'Non spécifié')} | {tr('بث المؤشرات الحيوية يتم لحظياً عبر مستشعرات ESP32', 'Télémétrie temps réel via capteurs ESP32')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button 
            type="button"
            onClick={() => setActiveTab('herd')} 
            className="action-btn action-btn-primary"
            aria-label={tr('استعراض القطيع الكامل', 'Voir tout le troupeau')}
            style={{ minHeight: '44px' }}
          >
            <CowIcon size={16} />
            <span>{tr('استعراض القطيع الكامل', 'Voir tout le troupeau')}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="metrics-grid">
        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('إجمالي القطيع المفحوص', 'Effectif total suivi')}</h4>
            <div className="metric-value">{stats.totalCows ?? cows.length}</div>
            <div className="metric-sub" style={{ color: 'var(--text-muted)' }}>
              <ArrowUpRight size={14} />
              <span>{stats.milkingCows ?? 0} {tr('بقرة في مرحلة الحلب', 'vache(s) en lactation')}</span>
            </div>
          </div>
          <div className="metric-icon-box" style={NEUTRAL_BOX}>
            <CowIcon size={24} />
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('متوسط الإنتاج اليومي للحليب', 'Production laitière moy./jour')}</h4>
            <div className="metric-value">{stats.avgMilkYield ?? 0} <span style={{ fontSize: '16px', fontWeight: 'normal' }}>{tr('لتر/بقرة', 'L/vache')}</span></div>
            <div className="metric-sub" style={{ color: 'var(--text-muted)' }}>
              <TrendingUp size={14} />
              <span>{tr('متصل:', 'En ligne :')} {stats.collarsOnline ?? 0} / {stats.collarsTotal ?? 0} {tr('طوق', 'collier(s)')}</span>
            </div>
          </div>
          <div className="metric-icon-box" style={NEUTRAL_BOX}>
            <Milk size={24} />
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('كشف حالات الشبق (Estrus)', 'Détection des chaleurs (Estrus)')}</h4>
            <div className="metric-value" style={(stats.estrusDetected ?? 0) > 0 ? toneText(true, 'warning') : undefined}>{stats.estrusDetected ?? 0}</div>
            <div className="metric-sub" style={toneText((stats.estrusDetected ?? 0) > 0, 'warning')}>
              <Flame size={14} />
              <span>{tr('جاهزة للتلقيح الفوري', 'Prêtes pour insémination')}</span>
            </div>
          </div>
          <div className="metric-icon-box" style={toneBox((stats.estrusDetected ?? 0) > 0, 'warning')}>
            <Flame size={24} />
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('حالات صحية تحت المتابعة', 'Cas sanitaires à suivre')}</h4>
            <div className="metric-value" style={(stats.cowsUnderTreatment ?? 0) > 0 ? toneText(true, 'critical') : undefined}>{stats.cowsUnderTreatment ?? 0}</div>
            <div className="metric-sub" style={toneText((stats.cowsUnderTreatment ?? 0) > 0, 'critical')}>
              <AlertTriangle size={14} />
              <span>{tr('اشتباه حمى والتهاب ضرع', 'Suspicion fièvre / mammite')}</span>
            </div>
          </div>
          <div className="metric-icon-box" style={toneBox((stats.cowsUnderTreatment ?? 0) > 0, 'critical')}>
            <HeartPulse size={24} />
          </div>
        </div>
      </div>

      {/* Main Grid: Live Biometrics vs Weather & Triage */}
      <div className="dashboard-grid">
        {/* Left: Biometrics Telemetry Overview */}
        <div className="glass-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <div>
              <h3 style={{ fontSize: '17px', fontWeight: '700' }}>{tr('مؤشرات القطيع الحيوية (درجة الحرارة ومؤشر الحركة)', 'Constantes du troupeau (Température & Activité)')}</h3>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{tr('متوسط القياسات الحية المستلمة من أطواق ESP32 على مدار اليوم', 'Moyenne des mesures reçues des colliers ESP32')}</p>
            </div>
            <span className="badge" style={{ background: 'var(--icon-neutral-bg)', color: 'var(--text-muted)' }}>
              {tr('يتحدث كل 30 ثانية', 'Actualisé toutes les 30 s')}
            </span>
          </div>

          {/* Custom SVG Trend Chart */}
          {sampleCows.length === 0 ? (
            <div className="empty-state-box" style={{ padding: '40px 16px' }}>
              {tr('لا توجد أبقار مسجلة لعرض مؤشراتها الحيوية بعد.', 'Aucune vache enregistrée pour afficher les courbes.')}
            </div>
          ) : (
          <div style={{ position: 'relative', height: '220px', width: '100%', marginTop: '10px' }}>
            <svg viewBox="0 0 500 180" style={{ width: '100%', height: '100%', overflow: 'visible' }}>
              <defs>
                <linearGradient id="greenGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Grid Lines */}
              <line x1="0" y1="30" x2="500" y2="30" stroke="var(--border-subtle)" strokeDasharray="4" />
              <line x1="0" y1="80" x2="500" y2="80" stroke="var(--border-subtle)" strokeDasharray="4" />
              <line x1="0" y1="130" x2="500" y2="130" stroke="var(--border-subtle)" strokeDasharray="4" />

              {/* Area 1: Activity / Movement */}
              {actArea && <path d={actArea} fill="url(#greenGrad)" />}
              {actPath && <path d={actPath} fill="none" stroke="var(--primary)" strokeWidth="3" />}

              {/* خط الحرارة: منقّط ورمادي (أسلوب مختلف عن الحركة) بلا تعبئة لتخفيف الازدحام */}
              {tempPath && <path d={tempPath} fill="none" stroke="var(--chart-secondary)" strokeWidth="2.5" strokeDasharray="1 6" strokeLinecap="round" />}

              {/* Data points */}
              {actPoints.map((p, idx) => (
                <circle key={idx} cx={p.x} cy={p.y} r="4.5" fill="var(--primary)" stroke="var(--bg-card)" strokeWidth="2" />
              ))}
            </svg>

            {/* Labels under chart */}
            <div style={{ display: 'flex', justifyContent: sampleCows.length > 1 ? 'space-between' : 'center', color: 'var(--text-dim)', fontSize: '12px', marginTop: '8px' }}>
              {sampleCows.map(c => <span key={c.id}>#{c.tagNumber}</span>)}
            </div>

          </div>
          )}

          {/* Chart Legend */}
          <div style={{ display: 'flex', gap: '24px', marginTop: '20px', paddingTop: '16px', borderTop: '1px solid var(--border-card)', fontSize: '13px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span aria-hidden="true" style={{ width: '22px', height: 0, borderTop: '3px solid var(--primary)', borderRadius: '2px' }}></span>
              <span>{tr(`متوسط مؤشر الحركة (${avgAct} نقطة)`, `Activité moyenne (${avgAct} pts)`)}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span aria-hidden="true" style={{ width: '22px', height: 0, borderTop: '3px dotted var(--chart-secondary)' }}></span>
              <span>{tr(`معدل حرارة القطيع (${avgTemp}°C)`, `Température moy. (${avgTemp}°C)`)}</span>
            </div>
            <div style={{ flexBasis: '100%', color: 'var(--text-dim)', fontSize: '12px' }}>
              {tr('كل نقطة تمثل بقرة؛ مقياسا الحركة والحرارة مستقلان', 'Chaque point = une vache ; les échelles activité et température sont indépendantes')}
            </div>
          </div>
        </div>

        {/* Right Column: THI Stress & Urgent Cows */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* THI Comfort Index */}
          <div className="glass-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ fontSize: '16px', fontWeight: '700' }}>{tr('مؤشر الإجهاد الحراري (THI)', 'Indice de stress thermique (THI)')}</h3>
              <CloudSun size={20} color="var(--warning)" />
            </div>

            <div className="thi-gauge-box">
              <Thermometer size={32} color="var(--warning)" />
              <div>
                <div style={{ fontSize: '24px', fontWeight: '800', fontFamily: 'var(--font-latin)' }}>
                  {thiVal} THI
                </div>
                <div style={{ fontSize: '12px', color: 'var(--warning)', fontWeight: 'bold' }}>
                  {stats.thiStatus || tr('تحذير إجهاد حراري معتدل', 'Alerte stress thermique modéré')}
                </div>
              </div>
            </div>

            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '12px', lineHeight: '1.6' }}>
              {thiVal >= 72
                ? tr('يوصى بتشغيل مراوح التهوية وتوفير مياه باردة للحفاظ على معدل الإدرار.', 'Activez la ventilation et l’abreuvement frais pour préserver la lactation.')
                : tr('الظروف الحرارية في الحظائر ضمن النطاق المستقر حالياً.', 'Les conditions thermiques de l’étable sont actuellement stables.')}
            </p>
          </div>

          {/* Urgent Cows Triage */}
          <div className="glass-card" style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <h3 style={{ fontSize: '16px', fontWeight: '700' }}>{tr('أبقار تستوجب المعاينة الآن', 'Vaches à examiner maintenant')}</h3>
              <span className="badge badge-treatment">{criticalCows.length} {tr('حالات', 'cas')}</span>
            </div>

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
                    padding: '12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--border-card)',
                    cursor: 'pointer',
                    minHeight: '48px',
                    transition: 'all 0.2s'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      background: cow.status === 'treatment' ? 'var(--critical-light)' : 'var(--warning-light)',
                      color: cow.status === 'treatment' ? 'var(--critical)' : 'var(--warning)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 'bold',
                      fontSize: '13px'
                    }}>
                      #{cow.tagNumber}
                    </div>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: '700' }}>{cow.name}</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        {cow.status === 'treatment' ? tr(`حمى ${cow.temperature}°C`, `Fièvre ${cow.temperature}°C`) : tr(`شبق مؤكد ${cow.estrusProbability}%`, `Chaleurs ${cow.estrusProbability}%`)}
                      </div>
                    </div>
                  </div>
                  <ChevronLeft size={18} color="var(--text-dim)" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
