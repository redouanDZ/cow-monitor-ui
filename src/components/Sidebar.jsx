import React, { useRef } from 'react';
import { 
  Tractor,
  LayoutDashboard, 
  Users, 
  Bell, 
  Cpu, 
  Sliders, 
  Radio,
  ShieldCheck,
  X
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useLanguage } from '../context/useLanguage';
import { useModalAccessibility } from '../hooks/useModalAccessibility';
import BrandLogo from './BrandLogo';

export default function Sidebar({ activeTab, setActiveTab, unreadAlertsCount, farmStats, isOpen, onClose }) {
  const { role, user } = useAuth();
  const { tr } = useLanguage();
  const isVetOrAdmin = role === 'vet' || role === 'owner' || user?.isSystemAdmin;
  const drawerRef = useRef(null);

  useModalAccessibility({ isOpen: Boolean(isOpen), onClose, modalRef: drawerRef });

  const menuItems = [
    { id: 'farmer', label: tr('وضع الفلاح البسيط 🚜', 'Mode Éleveur 🚜'), icon: Tractor, isFarmer: true },
    { id: 'dashboard', label: tr('لوحة القيادة والتحليلات', 'Tableau de bord'), icon: LayoutDashboard },
    { id: 'herd', label: tr('إدارة قطيع الأبقار', 'Gestion du troupeau'), icon: Users },
    { id: 'alerts', label: tr('مركز التنبيهات والإنذار', 'Centre d’alertes'), icon: Bell, badge: unreadAlertsCount },
    ...(isVetOrAdmin ? [{ id: 'quality', label: tr('جودة التنبيهات والذكاء الاصطناعي', 'Qualité des alertes & IA'), icon: ShieldCheck }] : []),
    { id: 'devices', label: tr('أجهزة وأطواق ESP32', 'Colliers ESP32'), icon: Cpu },
    { id: 'settings', label: tr('إعدادات النظام والمزرعة', 'Paramètres'), icon: Sliders },
  ];

  const collarsOnline = farmStats?.collarsOnline ?? 0;
  const collarsTotal = farmStats?.collarsTotal ?? 0;

  return (
    <>
      <div
        className={`sidebar-backdrop ${isOpen ? 'show' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        ref={drawerRef}
        className={`sidebar ${isOpen ? 'open' : ''}`}
        role={isOpen ? 'dialog' : undefined}
        aria-modal={isOpen ? 'true' : undefined}
        aria-label={isOpen ? tr('القائمة الرئيسية', 'Menu principal') : undefined}
      >
        <div className="logo-wrapper">
          <div className="logo-icon">
            <BrandLogo variant="mark" size={44} label="" />
          </div>
          <div className="logo-text" style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ margin: '0 0 4px 0', display: 'flex', alignItems: 'center' }}>
              <BrandLogo variant="wordmark" width={132} label="BOVIMOOVE" />
            </h1>
            <span className="logo-badge">{tr('نظام الرعاية الذكية IoT', 'Suivi Intelligent IoT')}</span>
          </div>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onClose}
            aria-label={tr('إغلاق القائمة', 'Fermer le menu')}
          >
            <X size={20} />
          </button>
        </div>

        <nav className="nav-links">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  if (typeof onClose === 'function') onClose();
                }}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                className={`nav-item ${isActive ? 'active' : ''} ${item.isFarmer ? 'highlight-farmer' : ''}`}
                style={{ minHeight: '44px' }}
              >
                <Icon size={20} />
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span className="nav-badge badge-alert">{item.badge > 99 ? '99+' : item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="iot-status-pill">
            <div className="status-dot"></div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: '800', color: 'var(--success-text)' }}>{tr('بث IoT مباشر', 'Flux IoT en direct')}</div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {tr(`${collarsOnline} / ${collarsTotal} طوق متصل`, `${collarsOnline} / ${collarsTotal} collier(s) actif(s)`)}
              </div>
            </div>
            <Radio size={16} color="var(--primary)" />
          </div>
        </div>
      </aside>
    </>
  );
}
