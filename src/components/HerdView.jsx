import React, { useState } from 'react';
import { 
  Search, 
  Plus, 
  Grid, 
  List, 
  Radio, 
  ChevronLeft,
  Flame,
  CheckCircle2,
  AlertTriangle,
  Heart,
  DropletOff,
  Clock
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useLanguage } from '../context/useLanguage';
import { getCowEstrusStage } from '../utils/estrusStages';

export default function HerdView({ cows, onSelectCow, onAddCowClick }) {
  const { hasPermission } = useAuth();
  const { tr, tStatus, tLabel, tLastCheck } = useLanguage();
  const canAddCow = hasPermission('add_cow');

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'table'

  const groupOptions = Array.from(new Set([
    'حظيرة الحليب (أ)',
    'حظيرة الحليب (ب)',
    'حظيرة العزل الصحي',
    'حظيرة التجفيف',
    'حظيرة الأمهات الحوامل',
    'حظيرة حديثي الولادة',
    ...cows.map(c => c.group).filter(Boolean)
  ]));

  const filteredCows = cows.filter(cow => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch = !q ||
      (cow.name || '').toLowerCase().includes(q) ||
      (cow.tagNumber || '').toLowerCase().includes(q) ||
      (cow.deviceId || '').toLowerCase().includes(q);
    const matchesGroup = selectedGroup === 'all' || cow.group === selectedGroup;
    const matchesStatus = selectedStatus === 'all' || cow.status === selectedStatus;
    return matchesSearch && matchesGroup && matchesStatus;
  });

  const getStatusBadge = (status, label, cow = null) => {
    const displayLabel = tStatus(status, label);
    switch (status) {
      case 'lactating': 
        return (
          <span className="badge badge-lactating" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <CheckCircle2 size={13} aria-hidden="true" />
            <span>{displayLabel}</span>
          </span>
        );
      case 'estrus': {
        const stage = getCowEstrusStage(cow);
        if (stage) {
          return (
            <span
              className="badge"
              title={`${tr(stage.arAction, stage.frAction)} (${stage.rangeLabel})`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                background: stage.bgVar,
                color: stage.textVar,
                border: `1px solid ${stage.borderVar}`
              }}
            >
              <Flame size={13} aria-hidden="true" />
              <span>{tr(stage.arShort, stage.frShort)}</span>
            </span>
          );
        }
        return (
          <span className="badge badge-estrus" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Flame size={13} aria-hidden="true" />
            <span>{displayLabel}</span>
          </span>
        );
      }
      case 'treatment': 
        return (
          <span className="badge badge-treatment" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{displayLabel}</span>
          </span>
        );
      case 'dry': 
        return (
          <span className="badge badge-dry" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <DropletOff size={13} aria-hidden="true" />
            <span>{displayLabel}</span>
          </span>
        );
      case 'pregnant': 
        return (
          <span className="badge badge-pregnant" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Heart size={13} aria-hidden="true" />
            <span>{displayLabel}</span>
          </span>
        );
      default: 
        return (
          <span className="badge" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Clock size={13} aria-hidden="true" />
            <span>{displayLabel}</span>
          </span>
        );
    }
  };

  return (
    <div className="content-body">
      {/* Header and Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h2 style={{ fontSize: '24px', fontWeight: '800' }}>{tr('إدارة قطيع الأبقار ومتابعة الحساسات', 'Gestion du troupeau et des capteurs')}</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            {tr(`إجمالي الأبقار في هذا العرض: ${filteredCows.length} بقرة مقترنة بأطواق التتبع`, `Total affiché : ${filteredCows.length} vache(s) équipée(s) de colliers`)}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          {canAddCow && (
            <button 
              onClick={onAddCowClick} 
              className="action-btn action-btn-primary"
              aria-label={tr('تسجيل بقرة جديدة وتعيين طوق', 'Ajouter une vache et associer un collier')}
              style={{ minHeight: '44px' }}
            >
              <Plus size={16} />
              <span>{tr('تسجيل بقرة جديدة وتعيين طوق', 'Ajouter vache & collier')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="glass-card" style={{ padding: '16px 20px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1', flexWrap: 'wrap', minWidth: 0 }}>
            <div style={{ position: 'relative', width: '100%', maxWidth: '360px' }}>
              <label htmlFor="herd-search-input" className="sr-only">
                {tr('بحث برقم القرط، الاسم، أو معرف الطوق', 'Rechercher par boucle, nom ou ID collier')}
              </label>
              <input
                id="herd-search-input"
                type="text"
                placeholder={tr('بحث برقم القرط، الاسم، أو معرف الطوق...', 'Rechercher boucle, nom ou collier...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ width: '100%', paddingInlineStart: '40px' }}
              />
              <Search size={18} aria-hidden="true" style={{ position: 'absolute', insetInlineStart: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
            </div>

            <div>
              <label htmlFor="herd-status-select" className="sr-only">
                {tr('تصفية حسب الحالة الصحية', 'Filtrer par statut sanitaire')}
              </label>
              <select 
                id="herd-status-select"
                value={selectedStatus} 
                onChange={(e) => setSelectedStatus(e.target.value)}
                style={{ minWidth: '150px' }}
              >
                <option value="all">{tr('جميع الحالات الصحية', 'Tous les statuts')}</option>
                <option value="lactating">{tr('حلوب نشطة', 'En lactation')}</option>
                <option value="estrus">{tr('فترة شبق (تلقيح)', 'En chaleurs (IA)')}</option>
                <option value="treatment">{tr('تحت العلاج (مريضة)', 'Sous traitement')}</option>
                <option value="pregnant">{tr('عشار (حامل)', 'Gestante')}</option>
                <option value="dry">{tr('فترة تجفيف', 'Tarissement')}</option>
              </select>
            </div>

            <div>
              <label htmlFor="herd-group-select" className="sr-only">
                {tr('تصفية حسب الحظيرة والمجموعة', 'Filtrer par lot')}
              </label>
              <select 
                id="herd-group-select"
                value={selectedGroup} 
                onChange={(e) => setSelectedGroup(e.target.value)}
                style={{ minWidth: '160px' }}
              >
                <option value="all">{tr('جميع الحظائر والمجموعات', 'Tous les lots')}</option>
                {groupOptions.map(g => (
                  <option key={g} value={g}>{tLabel(g)}</option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button 
              onClick={() => setViewMode('grid')} 
              className={`action-btn ${viewMode === 'grid' ? 'action-btn-primary' : ''}`}
              aria-label={tr('عرض شبكي للأبقار', 'Vue grille')}
              aria-pressed={viewMode === 'grid'}
              style={{ padding: '8px 12px', minHeight: '44px', minWidth: '44px' }}
            >
              <Grid size={16} />
            </button>
            <button 
              onClick={() => setViewMode('table')} 
              className={`action-btn ${viewMode === 'table' ? 'action-btn-primary' : ''}`}
              aria-label={tr('عرض جدولي للأبقار', 'Vue tableau')}
              aria-pressed={viewMode === 'table'}
              style={{ padding: '8px 12px', minHeight: '44px', minWidth: '44px' }}
            >
              <List size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Grid View */}
      {viewMode === 'grid' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: '16px' }}>
          {filteredCows.map(cow => (
            <div 
              key={cow.id} 
              role="button"
              tabIndex={0}
              aria-label={tr(`عرض التفاصيل السريرية للبقرة ${cow.name} رقم #${cow.tagNumber}`, `Voir fiche clinique de ${cow.name} #${cow.tagNumber}`)}
              className="glass-card"
              onClick={() => onSelectCow(cow)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectCow(cow);
                }
              }}
              style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              {/* Card Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <div style={{
                    width: '46px',
                    height: '46px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--primary-light)',
                    border: '1px solid var(--primary-border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: '800',
                    fontSize: '15px',
                    color: 'var(--primary)',
                    fontFamily: 'var(--font-latin)'
                  }}>
                    #{cow.tagNumber}
                  </div>
                  <div>
                    <h3 style={{ fontSize: '17px', fontWeight: '800' }}>{cow.name}</h3>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{cow.breed}</div>
                  </div>
                </div>
                {getStatusBadge(cow.status, cow.statusLabel, cow)}
              </div>

              {/* Group & Collar Info */}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', background: 'var(--surface-subtle)', padding: '8px 12px', borderRadius: 'var(--radius-sm)' }}>
                <span style={{ color: 'var(--text-muted)' }}>{tLabel(cow.group)}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-dim)' }}>
                  <Radio size={12} />
                  {cow.deviceId}
                </span>
              </div>

              {/* Live Sensor Metrics */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', textAlign: 'center' }}>
                <div className="sensor-metric-pill">
                  <div className="sensor-metric-title">{tr('الحرارة', 'Temp. corps')}</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', fontFamily: 'var(--font-latin)', color: cow.temperature > 39.3 ? 'var(--critical)' : 'inherit' }}>
                    {cow.temperature}°C
                  </div>
                </div>

                <div className="sensor-metric-pill">
                  <div className="sensor-metric-title">{tr('الحركة', 'Activité')}</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', fontFamily: 'var(--font-latin)', color: cow.activityIndex >= 200 ? 'var(--warning)' : cow.activityIndex <= 60 ? 'var(--critical)' : 'inherit' }}>
                    {cow.activityIndex ?? '—'} <span style={{ fontSize: '11px', fontWeight: 'normal' }}>{tr('نقطة', 'pts')}</span>
                  </div>
                </div>

                <div className="sensor-metric-pill">
                  <div className="sensor-metric-title">{tr('الحليب', 'Lait')}</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', fontFamily: 'var(--font-latin)' }}>
                    {cow.dailyMilkYield} <span style={{ fontSize: '11px', fontWeight: 'normal' }}>L</span>
                  </div>
                </div>
              </div>

              {/* Card Footer */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '10px', borderTop: '1px solid var(--border-card)', fontSize: '12px' }}>
                <span style={{ color: 'var(--text-dim)' }}>{tr('آخر بث:', 'Dernière mesure :')} {tLastCheck(cow.lastCheck)}</span>
                <span style={{ color: 'var(--primary)', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '2px' }}>
                  {tr('عرض الملف 360°', 'Fiche 360°')} <ChevronLeft size={14} />
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Table View */
        <div className="glass-card" style={{ padding: '0', overflowX: 'auto' }}>
          <table className="custom-table responsive-table">
            <thead>
              <tr>
                <th>{tr('رقم القرط', 'Boucle')}</th>
                <th>{tr('اسم البقرة', 'Nom')}</th>
                <th>{tr('السلالة', 'Race')}</th>
                <th>{tr('الحظيرة', 'Lot')}</th>
                <th>{tr('الحالة', 'Statut')}</th>
                <th>{tr('درجة الحرارة', 'Température')}</th>
                <th>{tr('مؤشر الحركة', 'Activité')}</th>
                <th>{tr('إنتاج الحليب', 'Lait')}</th>
                <th>{tr('طوق ESP32', 'Collier ESP32')}</th>
                <th>{tr('البطارية', 'Batterie')}</th>
                <th>{tr('إجراءات', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredCows.map(cow => (
                <tr key={cow.id}>
                  <td data-label={tr('رقم القرط', 'Boucle')} style={{ fontWeight: 'bold', fontFamily: 'var(--font-latin)' }}>#{cow.tagNumber}</td>
                  <td data-label={tr('اسم البقرة', 'Nom')} style={{ fontWeight: 'bold' }}>{cow.name}</td>
                  <td data-label={tr('السلالة', 'Race')} style={{ color: 'var(--text-muted)' }}>{tLabel(cow.breed)}</td>
                  <td data-label={tr('الحظيرة', 'Lot')}>{tLabel(cow.group)}</td>
                  <td data-label={tr('الحالة', 'Statut')}>{getStatusBadge(cow.status, cow.statusLabel, cow)}</td>
                  <td data-label={tr('درجة الحرارة', 'Température')} style={{ fontWeight: 'bold', color: cow.temperature > 39.3 ? 'var(--critical)' : 'inherit' }}>
                    {cow.temperature}°C
                  </td>
                  <td data-label={tr('مؤشر الحركة', 'Activité')} style={{ fontWeight: 'bold', color: cow.activityIndex >= 200 ? 'var(--warning)' : cow.activityIndex <= 60 ? 'var(--critical)' : 'inherit' }}>
                    {cow.activityIndex ?? '—'} {tr('نقطة', 'pts')}
                  </td>
                  <td data-label={tr('إنتاج الحليب', 'Lait')} style={{ fontWeight: 'bold' }}>{cow.dailyMilkYield} L</td>
                  <td data-label={tr('طوق ESP32', 'Collier ESP32')} style={{ fontFamily: 'var(--font-latin)', color: 'var(--text-dim)' }}>{cow.deviceId}</td>
                  <td data-label={tr('البطارية', 'Batterie')} style={{ color: cow.collarBattery < 20 ? 'var(--warning)' : 'inherit' }}>{cow.collarBattery}%</td>
                  <td data-label={tr('إجراءات', 'Actions')}>
                    <button 
                      onClick={() => onSelectCow(cow)} 
                      className="action-btn"
                      aria-label={tr(`عرض تفاصيل البقرة #${cow.tagNumber}`, `Détails vache #${cow.tagNumber}`)}
                      style={{ padding: '8px 14px', fontSize: '13px', minHeight: '44px' }}
                    >
                      {tr('التفاصيل', 'Détails')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
