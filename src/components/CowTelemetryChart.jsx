import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, AlertCircle, TrendingUp } from 'lucide-react';
import { api } from '../services/api';
import { useLanguage } from '../context/useLanguage';
import {
  TIME_RANGE_OPTIONS,
  computeChartGeometry,
  formatTelemetryLabel,
  normalizeTelemetryPoints
} from '../utils/telemetryChart';

const VIEW_WIDTH = 640;
const VIEW_HEIGHT = 216;
const PADDING = { top: 18, right: 16, bottom: 28, left: 48 };

export default function CowTelemetryChart({ cowId }) {
  const { lang, tr } = useLanguage();
  const [hours, setHours] = useState(24);
  const [metric, setMetric] = useState('temp');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [hoveredIndex, setHoveredIndex] = useState(null);
  const svgRef = useRef(null);

  useEffect(() => {
    let ignore = false;
    async function load() {
      if (!cowId) {
        setHistory([]);
        return;
      }
      setLoading(true);
      setError(null);
      setHoveredIndex(null);
      try {
        const res = await api.getCowTelemetry(cowId, hours);
        if (ignore) return;
        if (res && res.success && Array.isArray(res.history)) {
          setHistory(res.history);
        } else {
          setHistory([]);
          setError({ message: res?.error || '' });
        }
      } catch (err) {
        if (ignore) return;
        setHistory([]);
        setError({ message: err?.message || '' });
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, [cowId, hours, reloadKey]);

  const points = useMemo(() => normalizeTelemetryPoints(history), [history]);
  const geometry = useMemo(
    () => computeChartGeometry(points, metric, { width: VIEW_WIDTH, height: VIEW_HEIGHT, padding: PADDING }),
    [points, metric]
  );

  const metricTabs = [
    { key: 'temp', label: tr('الحرارة (°C)', 'Température (°C)') },
    { key: 'activity', label: tr('الحركة', 'Activité') },
    { key: 'rumination', label: tr('الاجترار (دقيقة)', 'Rumination (min)') }
  ];

  const formatVal = (val, decimals = geometry.config.decimals) => {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    return `${val.toFixed(decimals)}${geometry.config.unit}`;
  };

  const handlePointerMove = (e) => {
    if (!svgRef.current || geometry.primaryPoints.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * VIEW_WIDTH;
    let closestIdx = null;
    let bestDist = Infinity;
    for (const pt of geometry.primaryPoints) {
      if (pt.value === null) continue;
      const d = Math.abs(pt.x - svgX);
      if (d < bestDist) {
        bestDist = d;
        closestIdx = pt.index;
      }
    }
    setHoveredIndex(closestIdx);
  };

  const activePoint =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < geometry.primaryPoints.length
      ? geometry.primaryPoints[hoveredIndex]
      : null;

  const hasSecondaryLine = metric === 'temp' && Boolean(geometry.secondaryStats?.count);
  const xTickIndices = useMemo(() => {
    const n = points.length;
    if (n === 0) return [];
    if (n === 1) return [0];
    if (n <= 4) return Array.from({ length: n }, (_, i) => i);
    const step = (n - 1) / 3;
    return [0, Math.round(step), Math.round(step * 2), n - 1];
  }, [points.length]);

  const tooltipLeftPct = activePoint ? Math.min(82, Math.max(18, (activePoint.x / VIEW_WIDTH) * 100)) : 50;

  return (
    <div className="glass-card" style={{ padding: '16px' }}>
      {/* Header & Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <TrendingUp size={18} color="var(--primary)" />
          <h4 style={{ fontSize: '15px', fontWeight: '800', margin: 0 }}>
            {tr('المنحنى البياني الخاص بالبقرة', 'Courbe biométrique individuelle')}
          </h4>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {TIME_RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.hours}
              type="button"
              onClick={() => setHours(opt.hours)}
              aria-pressed={hours === opt.hours}
              className={`action-btn ${hours === opt.hours ? 'action-btn-primary' : ''}`}
              style={{ minHeight: '36px', padding: '4px 10px', fontSize: '12px' }}
            >
              {tr(opt.ar, opt.fr)}
            </button>
          ))}
        </div>
      </div>

      {/* Metric Switcher */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '12px' }}>
        {metricTabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setMetric(tab.key);
              setHoveredIndex(null);
            }}
            aria-pressed={metric === tab.key}
            className="action-btn"
            style={{
              minHeight: '34px',
              padding: '4px 12px',
              fontSize: '12px',
              fontWeight: metric === tab.key ? '800' : '600',
              background: metric === tab.key ? 'var(--primary-light)' : 'transparent',
              borderColor: metric === tab.key ? 'var(--primary)' : 'var(--border-subtle)',
              color: metric === tab.key ? 'var(--success-text)' : 'var(--text-muted)'
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Summary Stats */}
      {geometry.hasData && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))', gap: '8px', marginBottom: '12px' }}>
          <div className="stat-mini-box" style={{ padding: '8px 10px' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>{tr('أحدث قراءة', 'Dernière')}</div>
            <div style={{ fontSize: '14px', fontWeight: '800', fontFamily: 'var(--font-latin)', color: 'var(--text-main)' }} dir="ltr">
              {formatVal(geometry.stats.latest)}
            </div>
          </div>
          <div className="stat-mini-box" style={{ padding: '8px 10px' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>{tr('المتوسط', 'Moyenne')}</div>
            <div style={{ fontSize: '14px', fontWeight: '800', fontFamily: 'var(--font-latin)', color: 'var(--text-main)' }} dir="ltr">
              {formatVal(geometry.stats.avg)}
            </div>
          </div>
          <div className="stat-mini-box" style={{ padding: '8px 10px' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>{tr('الأدنى', 'Min')}</div>
            <div style={{ fontSize: '14px', fontWeight: '800', fontFamily: 'var(--font-latin)', color: 'var(--text-main)' }} dir="ltr">
              {formatVal(geometry.stats.min)}
            </div>
          </div>
          <div className="stat-mini-box" style={{ padding: '8px 10px' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>{tr('الأعلى', 'Max')}</div>
            <div
              style={{
                fontSize: '14px',
                fontWeight: '800',
                fontFamily: 'var(--font-latin)',
                color: metric === 'temp' && geometry.stats.max >= 39.3 ? 'var(--critical-text)' : 'var(--text-main)'
              }}
              dir="ltr"
            >
              {formatVal(geometry.stats.max)}
            </div>
          </div>
        </div>
      )}

      {/* Plot / Loading / Error / Empty states */}
      {loading ? (
        <div style={{ minHeight: '180px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', color: 'var(--text-muted)', fontSize: '13px' }}>
          <RefreshCw size={16} className="spin-icon" />
          <span>{tr('جاري تحميل المنحنى البياني...', 'Chargement de la courbe...')}</span>
        </div>
      ) : error ? (
        <div style={{ minHeight: '140px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px', color: 'var(--critical-text)', fontSize: '13px', textAlign: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}>
            <AlertCircle size={16} />
            <span>{error.message || tr('تعذر جلب البيانات التاريخية للبقرة', 'Impossible de charger l’historique de la vache')}</span>
          </div>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="action-btn"
            style={{ minHeight: '36px', fontSize: '12px' }}
          >
            <RefreshCw size={14} />
            <span>{tr('إعادة المحاولة', 'Réessayer')}</span>
          </button>
        </div>
      ) : !geometry.hasData ? (
        <div style={{ minHeight: '140px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-dim)', fontSize: '13px', textAlign: 'center', padding: '12px' }}>
          {tr('لا توجد قراءات مسجلة لهذه البقرة خلال الفترة المحددة.', 'Aucune mesure enregistrée pour cette vache sur cette période.')}
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          {activePoint && (
            <div
              style={{
                position: 'absolute',
                top: '4px',
                left: `${tooltipLeftPct}%`,
                transform: 'translateX(-50%)',
                background: 'var(--surface)',
                border: '1px solid var(--border-card)',
                borderRadius: '8px',
                padding: '6px 10px',
                boxShadow: 'var(--shadow-sm)',
                fontSize: '11.5px',
                pointerEvents: 'none',
                zIndex: 5,
                whiteSpace: 'nowrap',
                direction: 'ltr'
              }}
            >
              <div style={{ fontWeight: '700', color: 'var(--text-muted)', marginBottom: '2px' }}>
                {formatTelemetryLabel(activePoint.time, hours, lang, true)}
              </div>
              <div style={{ fontWeight: '800', color: 'var(--primary)' }}>
                {metric === 'temp' ? 'MLX90614: ' : ''}{formatVal(activePoint.value)}
              </div>
              {hasSecondaryLine && activePoint.secondaryValue !== null && (
                <div style={{ fontWeight: '700', color: 'var(--chart-secondary)' }}>
                  DS18B20: {formatVal(activePoint.secondaryValue)}
                </div>
              )}
            </div>
          )}

          <svg
            ref={svgRef}
            viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            role="img"
            aria-label={tr(
              `منحنى ${metricTabs.find((m) => m.key === metric)?.label || ''} لآخر ${hours} ساعة`,
              `Courbe ${metricTabs.find((m) => m.key === metric)?.label || ''} sur ${hours}h`
            )}
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setHoveredIndex(null)}
            style={{ width: '100%', height: 'auto', display: 'block', direction: 'ltr', touchAction: 'none' }}
          >
            {/* Horizontal grid lines & Y ticks */}
            {geometry.yTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={PADDING.left}
                  y1={tick.y}
                  x2={VIEW_WIDTH - PADDING.right}
                  y2={tick.y}
                  stroke="var(--border-subtle)"
                  strokeWidth="1"
                  strokeDasharray="3 4"
                />
                <text
                  x={PADDING.left - 8}
                  y={tick.y + 4}
                  textAnchor="end"
                  fontSize="10.5"
                  fill="var(--text-dim)"
                  fontFamily="var(--font-latin)"
                >
                  {tick.value.toFixed(geometry.config.decimals)}
                </text>
              </g>
            ))}

            {/* Threshold line for temperature fever warning */}
            {geometry.thresholdY !== null && (
              <g>
                <line
                  x1={PADDING.left}
                  y1={geometry.thresholdY}
                  x2={VIEW_WIDTH - PADDING.right}
                  y2={geometry.thresholdY}
                  stroke="var(--critical)"
                  strokeWidth="1.25"
                  strokeDasharray="5 4"
                />
                <text
                  x={VIEW_WIDTH - PADDING.right - 2}
                  y={geometry.thresholdY - 4}
                  textAnchor="end"
                  fontSize="10"
                  fontWeight="700"
                  fill="var(--critical)"
                  fontFamily="var(--font-latin)"
                >
                  {geometry.config.threshold}{geometry.config.unit}
                </text>
              </g>
            )}

            {/* Area under primary curve */}
            {geometry.primaryArea && (
              <path d={geometry.primaryArea} fill="var(--primary-light)" opacity="0.65" />
            )}

            {/* Secondary series (DS18B20 probe temperature) */}
            {hasSecondaryLine && geometry.secondaryPath && (
              <path
                d={geometry.secondaryPath}
                fill="none"
                stroke="var(--chart-secondary)"
                strokeWidth="2"
                strokeDasharray="5 3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Primary series */}
            {geometry.primaryPath && (
              <path
                d={geometry.primaryPath}
                fill="none"
                stroke="var(--primary)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Single-point or sparse marker dots */}
            {geometry.primaryPoints.length <= 24 &&
              geometry.primaryPoints.map((pt) =>
                pt.y !== null ? (
                  <circle
                    key={pt.index}
                    cx={pt.x}
                    cy={pt.y}
                    r={activePoint?.index === pt.index ? 5 : 3}
                    fill={
                      metric === 'temp' && pt.value >= 39.3
                        ? 'var(--critical)'
                        : 'var(--primary)'
                    }
                    stroke="var(--surface)"
                    strokeWidth="1.5"
                  />
                ) : null
              )}

            {/* Active hover indicator */}
            {activePoint && activePoint.y !== null && (
              <g>
                <line
                  x1={activePoint.x}
                  y1={PADDING.top}
                  x2={activePoint.x}
                  y2={VIEW_HEIGHT - PADDING.bottom}
                  stroke="var(--text-dim)"
                  strokeWidth="1"
                  strokeDasharray="2 3"
                />
                <circle
                  cx={activePoint.x}
                  cy={activePoint.y}
                  r="5.5"
                  fill={metric === 'temp' && activePoint.value >= 39.3 ? 'var(--critical)' : 'var(--primary)'}
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
              </g>
            )}

            {/* X-axis labels */}
            {xTickIndices.map((idx) => {
              const pt = geometry.primaryPoints[idx];
              if (!pt) return null;
              return (
                <text
                  key={idx}
                  x={pt.x}
                  y={VIEW_HEIGHT - 8}
                  textAnchor={idx === 0 && points.length > 1 ? 'start' : idx === points.length - 1 && points.length > 1 ? 'end' : 'middle'}
                  fontSize="10"
                  fill="var(--text-dim)"
                  fontFamily="var(--font-latin)"
                >
                  {formatTelemetryLabel(pt.time, hours, lang)}
                </text>
              );
            })}
          </svg>

          {/* Legend */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginTop: '8px', fontSize: '11.5px', color: 'var(--text-dim)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ width: '12px', height: '3px', borderRadius: '2px', background: 'var(--primary)', display: 'inline-block' }} />
                {metric === 'temp'
                  ? tr('حرارة الجسم (MLX90614)', 'Temp. corps (MLX90614)')
                  : metric === 'activity'
                    ? tr('مؤشر الحركة', 'Indice d’activité')
                    : tr('الاجترار', 'Rumination')}
              </span>
              {hasSecondaryLine && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '12px', height: '0', borderTop: '2px dashed var(--chart-secondary)', display: 'inline-block' }} />
                  {tr('مسبار DS18B20', 'Sonde DS18B20')}
                </span>
              )}
              {metric === 'temp' && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '12px', height: '0', borderTop: '2px dashed var(--critical)', display: 'inline-block' }} />
                  {tr('عتبة الحمى (39.3°C)', 'Seuil fièvre (39.3°C)')}
                </span>
              )}
            </div>
            <span>
              {points.length} {tr('نقطة قياس', 'points')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
