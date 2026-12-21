import React from 'react';
import { useLanguage } from '../context/useLanguage';
import { ESTRUS_STAGE_LIST, getCowEstrusStage } from '../utils/estrusStages';

/**
 * 4-stage color-coded estrus progression tracker (AM-PM insemination window).
 */
export default function EstrusStageTracker({ cow }) {
  const { tr } = useLanguage();
  const activeStage = getCowEstrusStage(cow);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '12px' }}>
      {/* Active Stage Summary Banner */}
      {activeStage ? (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '10px 12px',
            borderRadius: '10px',
            background: activeStage.bgVar,
            border: `1.5px solid ${activeStage.borderVar}`,
            color: activeStage.textVar
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                background: activeStage.colorVar,
                flexShrink: 0
              }}
              aria-hidden="true"
            />
            <div>
              <div style={{ fontSize: '13.5px', fontWeight: '800' }}>
                {tr(activeStage.arShort, activeStage.frShort)}{' '}
                <span style={{ fontWeight: '600', opacity: 0.85, fontFamily: 'var(--font-latin)' }}>
                  ({activeStage.rangeLabel})
                </span>
              </div>
              <div style={{ fontSize: '12px', fontWeight: '600' }}>
                {tr(activeStage.arAction, activeStage.frAction)}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', fontSize: '12px', fontWeight: '800', fontFamily: 'var(--font-latin)' }}>
            <span>
              {tr('مضى:', 'Écoulé :')} {activeStage.hoursSinceOnset}h
            </span>
            {activeStage.key !== 'expired' && (
              <span>
                {tr('متبقي:', 'Restant :')} {activeStage.hoursRemaining}h
              </span>
            )}
            <span>
              {tr('إخصاب:', 'Succès :')} {activeStage.conceptionRate}%
            </span>
          </div>
        </div>
      ) : (
        <div
          style={{
            fontSize: '12.5px',
            color: 'var(--text-dim)',
            padding: '6px 0'
          }}
        >
          {tr('البقرة خارج دورة الشبق حالياً — مراحل الشبق الأربع للعرض المرجعي:', 'Vache hors cycle de chaleurs — les 4 phases de référence :')}
        </div>
      )}

      {/* 4-Stage Color Legend / Progress Bar */}
      <div
        role="list"
        aria-label={tr('مراحل دورة الشبق الأربع', 'Les 4 phases du cycle de chaleurs')}
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
          gap: '8px'
        }}
      >
        {ESTRUS_STAGE_LIST.map((stage) => {
          const isCurrent = activeStage?.key === stage.key;
          return (
            <div
              key={stage.key}
              role="listitem"
              aria-current={isCurrent ? 'step' : undefined}
              style={{
                padding: '8px 10px',
                borderRadius: '10px',
                background: isCurrent ? stage.bgVar : 'var(--surface-subtle)',
                border: isCurrent
                  ? `2px solid ${stage.colorVar}`
                  : '1px solid var(--border-subtle)',
                opacity: activeStage && !isCurrent ? 0.65 : 1,
                transition: 'all 0.2s ease'
              }}
            >
              <div
                style={{
                  height: '6px',
                  borderRadius: '999px',
                  background: stage.colorVar,
                  opacity: isCurrent ? 1 : 0.45,
                  marginBottom: '6px'
                }}
                aria-hidden="true"
              />
              <div style={{ fontSize: '12px', fontWeight: isCurrent ? '800' : '700', color: isCurrent ? stage.textVar : 'var(--text-main)' }}>
                {tr(stage.arShort, stage.frShort)}
              </div>
              <div style={{ fontSize: '11px', color: isCurrent ? stage.textVar : 'var(--text-dim)', display: 'flex', justifyContent: 'space-between', marginTop: '2px', fontFamily: 'var(--font-latin)' }}>
                <span>{stage.rangeLabel}</span>
                <span>{stage.conceptionRate}%</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
