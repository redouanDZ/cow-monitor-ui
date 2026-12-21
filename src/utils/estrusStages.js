/**
 * Single source of truth for Estrus (Heat) sub-stages on the frontend.
 * Matches server/ai/predictiveEngine.js (AM-PM insemination timing rule).
 * Colors intentionally avoid green (healthy/lactating) and pure red (disease/fever).
 */

export const ESTRUS_WINDOW = {
  optimalStartHours: 6.0,
  optimalEndHours: 16.0,
  expiryHours: 22.0
};

export const ESTRUS_STAGE_LIST = [
  {
    key: 'prepare',
    rangeLabel: '0–6h',
    arShort: 'بداية الشبق',
    frShort: 'Début chaleurs',
    arAction: 'جهّز قشة التلقيح وراقب البقرة',
    frAction: 'Préparer la paillette et surveiller',
    conceptionRate: 45,
    colorVar: 'var(--estrus-prepare)',
    bgVar: 'var(--estrus-prepare-bg)',
    borderVar: 'var(--estrus-prepare-border)',
    textVar: 'var(--estrus-prepare-text)'
  },
  {
    key: 'optimal_now',
    rangeLabel: '6–16h',
    arShort: 'النافذة الذهبية',
    frShort: 'Fenêtre idéale',
    arAction: 'لقّح الآن — أعلى نسبة خصوبة',
    frAction: 'Inséminer maintenant — pic fertilité',
    conceptionRate: 92,
    colorVar: 'var(--estrus-optimal)',
    bgVar: 'var(--estrus-optimal-bg)',
    borderVar: 'var(--estrus-optimal-border)',
    textVar: 'var(--estrus-optimal-text)'
  },
  {
    key: 'late',
    rangeLabel: '16–22h',
    arShort: 'نافذة متأخرة',
    frShort: 'Fenêtre tardive',
    arAction: 'آخر فرصة للتلقيح خلال الساعات القادمة',
    frAction: 'Dernière chance pour inséminer',
    conceptionRate: 58,
    colorVar: 'var(--estrus-late)',
    bgVar: 'var(--estrus-late-bg)',
    borderVar: 'var(--estrus-late-border)',
    textVar: 'var(--estrus-late-text)'
  },
  {
    key: 'expired',
    rangeLabel: '>22h',
    arShort: 'انتهت النافذة',
    frShort: 'Fenêtre expirée',
    arAction: 'تجاوزت الفترة المثالية — انتظر الدورة القادمة',
    frAction: 'Période optimale dépassée — attendre le prochain cycle',
    conceptionRate: 20,
    colorVar: 'var(--estrus-expired)',
    bgVar: 'var(--estrus-expired-bg)',
    borderVar: 'var(--estrus-expired-border)',
    textVar: 'var(--estrus-expired-text)'
  }
];

export const ESTRUS_STAGES_BY_KEY = Object.fromEntries(
  ESTRUS_STAGE_LIST.map((stage) => [stage.key, stage])
);

function parseTimestampMs(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.getTime();
  }
  const str = String(value).trim();
  if (!str) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(str)
    ? `${str.replace(' ', 'T')}Z`
    : str;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

/**
 * Resolves the active estrus stage for a cow object (works with both
 * GET /api/cows, GET /api/cows/:id, and live WebSocket updates).
 */
export function getCowEstrusStage(cow, nowMs = Date.now()) {
  if (!cow) return null;

  // Prefer server-computed stage when available and no newer timestamp overrides it
  const aiEstrus = cow.aiPredictions?.estrus;
  const startedAt =
    cow.estrusStartedAt ??
    cow.estrus_started_at ??
    aiEstrus?.estrusStartedAt ??
    null;

  const isEstrusActive =
    cow.status === 'estrus' ||
    Boolean(aiEstrus?.isEstrus) ||
    Boolean(aiEstrus?.timingUrgency && aiEstrus.timingUrgency !== 'none');

  if (!isEstrusActive) return null;

  // If we have an explicit onset timestamp, compute fresh elapsed hours client-side
  const startMs = parseTimestampMs(startedAt);
  if (startMs !== null) {
    const hours = Math.max(0, (nowMs - startMs) / 3600000);
    const hoursRemaining = Math.max(0, Math.round(ESTRUS_WINDOW.expiryHours - hours));
    const key =
      hours < ESTRUS_WINDOW.optimalStartHours
        ? 'prepare'
        : hours <= ESTRUS_WINDOW.optimalEndHours
          ? 'optimal_now'
          : hours <= ESTRUS_WINDOW.expiryHours
            ? 'late'
            : 'expired';
    const meta = ESTRUS_STAGES_BY_KEY[key];
    return {
      ...meta,
      hoursSinceOnset: Number(hours.toFixed(1)),
      hoursRemaining: key === 'expired' ? 0 : hoursRemaining,
      estrusStartedAt: startedAt
    };
  }

  // Fallback to server-provided timingUrgency or estrusStage object
  const fallbackKey =
    (aiEstrus?.timingUrgency && ESTRUS_STAGES_BY_KEY[aiEstrus.timingUrgency]
      ? aiEstrus.timingUrgency
      : null) ||
    (cow.estrusStage?.timingUrgency && ESTRUS_STAGES_BY_KEY[cow.estrusStage.timingUrgency]
      ? cow.estrusStage.timingUrgency
      : null) ||
    'optimal_now';

  const meta = ESTRUS_STAGES_BY_KEY[fallbackKey];
  return {
    ...meta,
    hoursSinceOnset:
      aiEstrus?.hoursSinceOnset ?? cow.estrusStage?.hoursSinceOnset ?? 8.0,
    hoursRemaining:
      aiEstrus?.inseminationWindow?.hoursRemaining ??
      cow.estrusStage?.hoursRemaining ??
      14,
    estrusStartedAt: null
  };
}
