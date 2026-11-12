import React, { useState } from 'react';
import { 
  Cpu, 
  Radio, 
  Battery, 
  Plus, 
  RotateCw,
  Wifi
} from 'lucide-react';

export default function DevicesView({ devices }) {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = () => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 800);
  };

  return (
    <div className="content-body">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h2 style={{ fontSize: '24px', fontWeight: '800' }}>أسطول أطواق التتبع ومستشعرات ESP32</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            إدارة حالة العتاد، فحص البطاريات، ومراقبة جودة البث اللاسلكي
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button 
            type="button"
            onClick={handleRefresh} 
            className="action-btn"
            aria-label="فحص إشارات الأطواق الآن"
            style={{ minHeight: '44px' }}
          >
            <RotateCw size={16} className={refreshing ? 'spin-icon' : ''} />
            <span>فحص الإشارات الآن</span>
          </button>
          <button 
            type="button"
            onClick={() => alert('معالج اقتران طوق جديد: قم بتشغيل الطوق ومسح الـ QR كود المطبوع عليه.')} 
            className="action-btn action-btn-primary"
            aria-label="ربط طوق ESP32 جديد"
            style={{ minHeight: '44px' }}
          >
            <Plus size={16} />
            <span>ربط طوق ESP32 جديد</span>
          </button>
        </div>
      </div>

      {/* Fleet Stats Overview */}
      <div className="metrics-grid">
        <div className="metric-card">
          <div className="metric-info">
            <h4>الأطواق النشطة المتصلة</h4>
            <div className="metric-value" style={{ color: 'var(--primary)' }}>122</div>
            <div className="metric-sub">تبث القياسات كل 30 ثانية</div>
          </div>
          <div className="metric-icon-box" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>
            <Radio size={24} />
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-info">
            <h4>أطواق في وضع الاستعداد</h4>
            <div className="metric-value">5</div>
            <div className="metric-sub">مشحونة وجاهزة للربط</div>
          </div>
          <div className="metric-icon-box" style={{ background: 'var(--cyan-light)', color: 'var(--cyan)' }}>
            <Cpu size={24} />
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-info">
            <h4>بطاريات تتطلب شحن</h4>
            <div className="metric-value" style={{ color: 'var(--warning)' }}>1</div>
            <div className="metric-sub">أقل من 20% شحن</div>
          </div>
          <div className="metric-icon-box" style={{ background: 'var(--warning-light)', color: 'var(--warning)' }}>
            <Battery size={24} />
          </div>
        </div>
      </div>

      {/* Devices Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: '16px' }}>
        {devices.map(device => (
          <div key={device.id} className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Cpu size={22} color="var(--primary)" />
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 'bold', fontFamily: 'var(--font-latin)' }}>{device.id}</h3>
                  <div style={{ fontSize: '11px', color: 'var(--text-dim)', fontFamily: 'var(--font-latin)' }}>MAC: {device.mac}</div>
                </div>
              </div>
              <span className="badge" style={{ 
                background: device.status === 'online' ? 'var(--primary-light)' : 'var(--surface-subtle)', 
                color: device.status === 'online' ? 'var(--primary)' : 'var(--text-muted)' 
              }}>
                {device.status === 'online' ? 'متصل وبث حي' : 'استعداد'}
              </span>
            </div>

            <div style={{ fontSize: '13px', background: 'var(--surface-subtle)', padding: '10px', borderRadius: 'var(--radius-sm)' }}>
              <div>البقرة المقترنة: <strong>{device.cowTag || device.assignedCowTag || 'غير مقترنة'}</strong></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Wifi size={14} color="var(--primary)" /> إشارة LoRa: {device.signal || '-68 dBm'}
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: (device.battery || 85) < 20 ? 'var(--warning)' : 'inherit' }}>
                  <Battery size={14} /> {device.battery || 85}%
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--text-dim)' }}>
              <span>إصدار الفيرموير: v2.4-mesh</span>
              <span>آخر اتصال: {device.lastSeen || 'منذ دقيقة'}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
