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
  PauseCircle,
  Clock
} from 'lucide-react';
import { useAuth } from '../context/useAuth';

export default function HerdView({ cows, onSelectCow, onAddCowClick }) {
  const { hasPermission } = useAuth();
  const canAddCow = hasPermission('add_cow');

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'table'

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

  const getStatusBadge = (status, label) => {
    switch (status) {
      case 'lactating': 
        return (
          <span className="badge badge-lactating" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <CheckCircle2 size={13} aria-hidden="true" />
            <span>{label || 'حلوب نشطة'}</span>
          </span>
        );
      case 'estrus': 
        return (
          <span className="badge badge-estrus" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Flame size={13} aria-hidden="true" />
            <span>{label || 'فترة شبق'}</span>
          </span>
        );
      case 'treatment': 
        return (
          <span className="badge badge-treatment" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{label || 'تحت العلاج'}</span>
          </span>
        );
      case 'dry': 
        return (
          <span className="badge badge-dry" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <PauseCircle size={13} aria-hidden="true" />
            <span>{label || 'فترة تجفيف'}</span>
          </span>
        );
      case 'pregnant': 
        return (
          <span className="badge badge-pregnant" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Heart size={13} aria-hidden="true" />
            <span>{label || 'عشار مؤكد'}</span>
          </span>
        );
      default: 
        return (
          <span className="badge" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Clock size={13} aria-hidden="true" />
            <span>{label}</span>
          </span>
        );
    }
  };

  return (
    <div className="content-body">
      {/* Header and Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h2 style={{ fontSize: '24px', fontWeight: '800' }}>إدارة قطيع الأبقار ومتابعة الحساسات</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            إجمالي الأبقار في هذا العرض: {filteredCows.length} بقرة مقترنة بأطواق التتبع
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          {canAddCow && (
            <button 
              onClick={onAddCowClick} 
              className="action-btn action-btn-primary"
              aria-label="تسجيل بقرة جديدة وتعيين طوق"
              style={{ minHeight: '44px' }}
            >
              <Plus size={16} />
              <span>تسجيل بقرة جديدة وتعيين طوق</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="glass-card" style={{ padding: '16px 20px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1', minWidth: '280px' }}>
            <div style={{ position: 'relative', width: '100%', maxWidth: '360px' }}>
              <label htmlFor="herd-search-input" className="sr-only">
                بحث برقم القرط، الاسم، أو معرف الطوق
              </label>
              <input
                id="herd-search-input"
                type="text"
                placeholder="بحث برقم القرط، الاسم، أو معرف الطوق..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ width: '100%', paddingRight: '40px' }}
              />
              <Search size={18} aria-hidden="true" style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
            </div>

            <div>
              <label htmlFor="herd-status-select" className="sr-only">
                تصفية حسب الحالة الصحية
              </label>
              <select 
                id="herd-status-select"
                value={selectedStatus} 
                onChange={(e) => setSelectedStatus(e.target.value)}
                style={{ minWidth: '150px' }}
              >
                <option value="all">جميع الحالات الصحية</option>
                <option value="lactating">حلوب نشطة</option>
                <option value="estrus">فترة شبق (تلقيح)</option>
                <option value="treatment">تحت العلاج (مريضة)</option>
                <option value="pregnant">عشار (حامل)</option>
                <option value="dry">فترة تجفيف</option>
              </select>
            </div>

            <div>
              <label htmlFor="herd-group-select" className="sr-only">
                تصفية حسب الحظيرة والمجموعة
              </label>
              <select 
                id="herd-group-select"
                value={selectedGroup} 
                onChange={(e) => setSelectedGroup(e.target.value)}
                style={{ minWidth: '160px' }}
              >
                <option value="all">جميع الحظائر والمجموعات</option>
                <option value="حظيرة الحليب (أ)">حظيرة الحليب (أ)</option>
                <option value="حظيرة الحليب (ب)">حظيرة الحليب (ب)</option>
                <option value="حظيرة العزل الصحي">حظيرة العزل الصحي</option>
                <option value="حظيرة التجفيف">حظيرة التجفيف</option>
                <option value="حظيرة الأمهات الحوامل">حظيرة الأمهات الحوامل</option>
                <option value="حظيرة حديثي الولادة">حظيرة حديثي الولادة</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button 
              onClick={() => setViewMode('grid')} 
              className={`action-btn ${viewMode === 'grid' ? 'action-btn-primary' : ''}`}
              aria-label="عرض شبكي للأبقار"
              aria-pressed={viewMode === 'grid'}
              style={{ padding: '8px 12px', minHeight: '44px', minWidth: '44px' }}
            >
              <Grid size={16} />
            </button>
            <button 
              onClick={() => setViewMode('table')} 
              className={`action-btn ${viewMode === 'table' ? 'action-btn-primary' : ''}`}
              aria-label="عرض جدولي للأبقار"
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
              aria-label={`عرض التفاصيل السريرية للبقرة ${cow.name} رقم #${cow.tagNumber}`}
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
                {getStatusBadge(cow.status, cow.statusLabel)}
              </div>

              {/* Group & Collar Info */}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', background: 'var(--surface-subtle)', padding: '8px 12px', borderRadius: 'var(--radius-sm)' }}>
                <span style={{ color: 'var(--text-muted)' }}>{cow.group}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--cyan)' }}>
                  <Radio size={12} />
                  {cow.deviceId}
                </span>
              </div>

              {/* Live Sensor Metrics */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', textAlign: 'center' }}>
                <div className="sensor-metric-pill">
                  <div className="sensor-metric-title">الحرارة</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', fontFamily: 'var(--font-latin)', color: cow.temperature > 39.3 ? 'var(--critical)' : 'inherit' }}>
                    {cow.temperature}°C
                  </div>
                </div>

                <div className="sensor-metric-pill">
                  <div className="sensor-metric-title">الحركة</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', fontFamily: 'var(--font-latin)', color: cow.activityIndex >= 200 ? 'var(--warning)' : cow.activityIndex <= 60 ? 'var(--critical)' : 'inherit' }}>
                    {cow.activityIndex ?? '—'} <span style={{ fontSize: '11px', fontWeight: 'normal' }}>نقطة</span>
                  </div>
                </div>

                <div className="sensor-metric-pill">
                  <div className="sensor-metric-title">الحليب</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', fontFamily: 'var(--font-latin)' }}>
                    {cow.dailyMilkYield} <span style={{ fontSize: '11px', fontWeight: 'normal' }}>L</span>
                  </div>
                </div>
              </div>

              {/* Card Footer */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '10px', borderTop: '1px solid var(--border-card)', fontSize: '12px' }}>
                <span style={{ color: 'var(--text-dim)' }}>آخر بث: {cow.lastCheck}</span>
                <span style={{ color: 'var(--primary)', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '2px' }}>
                  عرض الملف 360° <ChevronLeft size={14} />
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
                <th>رقم القرط</th>
                <th>اسم البقرة</th>
                <th>السلالة</th>
                <th>الحظيرة</th>
                <th>الحالة</th>
                <th>درجة الحرارة</th>
                <th>مؤشر الحركة</th>
                <th>إنتاج الحليب</th>
                <th>طوق ESP32</th>
                <th>البطارية</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {filteredCows.map(cow => (
                <tr key={cow.id}>
                  <td data-label="رقم القرط" style={{ fontWeight: 'bold', fontFamily: 'var(--font-latin)' }}>#{cow.tagNumber}</td>
                  <td data-label="اسم البقرة" style={{ fontWeight: 'bold' }}>{cow.name}</td>
                  <td data-label="السلالة" style={{ color: 'var(--text-muted)' }}>{cow.breed}</td>
                  <td data-label="الحظيرة">{cow.group}</td>
                  <td data-label="الحالة">{getStatusBadge(cow.status, cow.statusLabel)}</td>
                  <td data-label="درجة الحرارة" style={{ fontWeight: 'bold', color: cow.temperature > 39.3 ? 'var(--critical)' : 'inherit' }}>
                    {cow.temperature}°C
                  </td>
                  <td data-label="مؤشر الحركة" style={{ fontWeight: 'bold', color: cow.activityIndex >= 200 ? 'var(--warning)' : cow.activityIndex <= 60 ? 'var(--critical)' : 'inherit' }}>
                    {cow.activityIndex ?? '—'} نقطة
                  </td>
                  <td data-label="إنتاج الحليب" style={{ fontWeight: 'bold' }}>{cow.dailyMilkYield} L</td>
                  <td data-label="طوق ESP32" style={{ fontFamily: 'var(--font-latin)', color: 'var(--cyan)' }}>{cow.deviceId}</td>
                  <td data-label="البطارية" style={{ color: cow.collarBattery < 20 ? 'var(--warning)' : 'inherit' }}>{cow.collarBattery}%</td>
                  <td data-label="إجراءات">
                    <button 
                      onClick={() => onSelectCow(cow)} 
                      className="action-btn"
                      aria-label={`عرض تفاصيل البقرة #${cow.tagNumber}`}
                      style={{ padding: '8px 14px', fontSize: '13px', minHeight: '44px' }}
                    >
                      التفاصيل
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
