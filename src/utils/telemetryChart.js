/**
 * Pure helpers for per-cow telemetry SVG charting.
 * Zero DOM/React dependencies so calculations can be unit-tested directly.
 */

export const METRIC_CONFIGS = {
  temp: {
    key: 'temp',
    secondaryKey: 'ambientTemp',
    unit: '°C',
    decimals: 1,
    threshold: 39.3,
    minSpan: 1.5
  },
  activity: {
    key: 'activity',
    secondaryKey: null,
    unit: '',
    decimals: 0,
    threshold: null,
    minSpan: 20
  },
  rumination: {
    key: 'rumination',
    secondaryKey: null,
    unit: ' min',
    decimals: 0,
    threshold: null,
    minSpan: 20
  }
};

export const TIME_RANGE_OPTIONS = [
  { hours: 24, ar: '24 ساعة', fr: '24h' },
  { hours: 168, ar: '7 أيام', fr: '7j' },
  { hours: 720, ar: '30 يوماً', fr: '30j' }
];

function toFiniteNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

/**
 * Parses SQLite datetime ('YYYY-MM-DD HH:MM:SS'), ISO-8601, or 'HH:MM'.
 * Returns a Date instance (or null when unparseable).
 */
export function parseTelemetryTime(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const str = String(value).trim();
  if (!str) return null;

  // SQLite format without timezone: "YYYY-MM-DD HH:MM:SS" -> treat as UTC consistently with datetime('now')
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(str)) {
    const iso = `${str.replace(' ', 'T')}Z`;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Time-only fallback "HH:MM"
  if (/^\d{2}:\d{2}$/.test(str)) {
    return null;
  }

  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formats axis/tooltip time labels depending on the active range.
 */
export function formatTelemetryLabel(value, hours = 24, lang = 'ar', includeDateAlways = false) {
  if (!value) return '—';
  const raw = String(value).trim();
  if (/^\d{2}:\d{2}$/.test(raw)) return raw;

  const date = parseTelemetryTime(raw);
  if (!date) return raw;

  const locale = lang === 'fr' ? 'fr-FR' : 'ar-DZ';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const timePart = `${hh}:${mm}`;

  if (hours <= 24 && !includeDateAlways) {
    return timePart;
  }

  try {
    const datePart = date.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });
    return `${datePart} ${timePart}`;
  } catch {
    const dd = String(date.getDate()).padStart(2, '0');
    const mo = String(date.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mo} ${timePart}`;
  }
}

/**
 * Normalizes raw API telemetry records into numeric points.
 */
export function normalizeTelemetryPoints(rawHistory) {
  if (!Array.isArray(rawHistory)) return [];
  return rawHistory
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => ({
      index: idx,
      time: item.time ?? '',
      timestamp: parseTelemetryTime(item.time)?.getTime() ?? null,
      temp: toFiniteNumber(item.temp),
      ambientTemp: toFiniteNumber(item.ambientTemp),
      activity: toFiniteNumber(item.activity),
      rumination: toFiniteNumber(item.rumination),
      battery: toFiniteNumber(item.battery),
      rssi: toFiniteNumber(item.rssi)
    }));
}

/**
 * Builds SVG path string breaking on null values so missing readings remain honest gaps.
 */
function buildSegmentedPath(points) {
  const segments = [];
  let current = [];

  for (const pt of points) {
    if (pt.y === null || pt.x === null) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      continue;
    }
    current.push(pt);
  }
  if (current.length > 0) segments.push(current);

  const lineParts = [];
  for (const seg of segments) {
    if (seg.length === 1) continue;
    lineParts.push(
      seg.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
    );
  }

  return lineParts.join(' ');
}

function buildAreaPath(points, baselineY) {
  const segments = [];
  let current = [];

  for (const pt of points) {
    if (pt.y === null || pt.x === null) {
      if (current.length > 1) segments.push(current);
      current = [];
      continue;
    }
    current.push(pt);
  }
  if (current.length > 1) segments.push(current);

  return segments
    .map((seg) => {
      const line = seg.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
      const last = seg[seg.length - 1];
      const first = seg[0];
      return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
    })
    .join(' ');
}

export function computeMetricStats(points, key) {
  const values = points
    .map((p) => p[key])
    .filter((v) => v !== null && Number.isFinite(v));

  if (values.length === 0) {
    return { count: 0, min: null, max: null, avg: null, latest: null };
  }

  let min = values[0];
  let max = values[0];
  let sum = 0;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }

  return {
    count: values.length,
    min,
    max,
    avg: sum / values.length,
    latest: values[values.length - 1]
  };
}

/**
 * Computes full SVG coordinates, Y ticks, threshold line, paths, and summary statistics.
 */
export function computeChartGeometry(
  rawPoints,
  metricKey = 'temp',
  options = {}
) {
  const config = METRIC_CONFIGS[metricKey] || METRIC_CONFIGS.temp;
  const width = options.width ?? 640;
  const height = options.height ?? 210;
  const pad = options.padding ?? { top: 18, right: 16, bottom: 28, left: 46 };
  const innerWidth = Math.max(10, width - pad.left - pad.right);
  const innerHeight = Math.max(10, height - pad.top - pad.bottom);

  const points = Array.isArray(rawPoints) ? rawPoints : [];
  const stats = computeMetricStats(points, config.key);
  const secondaryStats = config.secondaryKey ? computeMetricStats(points, config.secondaryKey) : null;

  const allValues = [];
  for (const pt of points) {
    if (pt[config.key] !== null && Number.isFinite(pt[config.key])) {
      allValues.push(pt[config.key]);
    }
    if (config.secondaryKey && pt[config.secondaryKey] !== null && Number.isFinite(pt[config.secondaryKey])) {
      allValues.push(pt[config.secondaryKey]);
    }
  }

  if (allValues.length === 0) {
    return {
      hasData: false,
      width,
      height,
      pad,
      innerWidth,
      innerHeight,
      yMin: 0,
      yMax: 1,
      yTicks: [],
      thresholdY: null,
      primaryPath: '',
      primaryArea: '',
      secondaryPath: '',
      primaryPoints: [],
      secondaryPoints: [],
      stats,
      secondaryStats,
      config
    };
  }

  let dataMin = Math.min(...allValues);
  let dataMax = Math.max(...allValues);

  if (config.threshold !== null && Number.isFinite(config.threshold)) {
    dataMin = Math.min(dataMin, config.threshold);
    dataMax = Math.max(dataMax, config.threshold);
  }

  let span = dataMax - dataMin;
  if (span < config.minSpan) {
    const center = (dataMin + dataMax) / 2;
    dataMin = center - config.minSpan / 2;
    dataMax = center + config.minSpan / 2;
    span = config.minSpan;
  }

  const margin = span * 0.12;
  const yMin = dataMin - margin;
  const yMax = dataMax + margin;
  const yRange = yMax - yMin || 1;

  const mapX = (index) => {
    if (points.length <= 1) return pad.left + innerWidth / 2;
    return pad.left + (index / (points.length - 1)) * innerWidth;
  };

  const mapY = (val) => {
    if (val === null || !Number.isFinite(val)) return null;
    return pad.top + (1 - (val - yMin) / yRange) * innerHeight;
  };

  const primaryPoints = points.map((pt, idx) => ({
    index: idx,
    time: pt.time,
    value: pt[config.key],
    secondaryValue: config.secondaryKey ? pt[config.secondaryKey] : null,
    x: mapX(idx),
    y: mapY(pt[config.key])
  }));

  const secondaryPoints = config.secondaryKey
    ? points.map((pt, idx) => ({
        index: idx,
        time: pt.time,
        value: pt[config.secondaryKey],
        x: mapX(idx),
        y: mapY(pt[config.secondaryKey])
      }))
    : [];

  const tickCount = 4;
  const yTicks = Array.from({ length: tickCount }, (_, i) => {
    const ratio = i / (tickCount - 1);
    const value = yMax - ratio * yRange;
    return {
      value,
      y: pad.top + ratio * innerHeight
    };
  });

  const thresholdY =
    config.threshold !== null && Number.isFinite(config.threshold)
      ? mapY(config.threshold)
      : null;

  return {
    hasData: true,
    width,
    height,
    pad,
    innerWidth,
    innerHeight,
    yMin,
    yMax,
    yTicks,
    thresholdY,
    primaryPath: buildSegmentedPath(primaryPoints),
    primaryArea: buildAreaPath(primaryPoints, pad.top + innerHeight),
    secondaryPath: config.secondaryKey ? buildSegmentedPath(secondaryPoints) : '',
    primaryPoints,
    secondaryPoints,
    stats,
    secondaryStats,
    config
  };
}
