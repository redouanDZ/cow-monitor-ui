import React, { useState, useEffect, useCallback, useRef } from 'react';
import './App.css';
import { 
  mockFarmStats, 
  mockCows, 
  mockAlerts, 
  mockDevices 
} from './mockData';

import { api, connectRealtimeWebSocket } from './services/api';
import { sound } from './services/soundAlerts';
import { useAuth } from './context/useAuth';
import { useLanguage } from './context/useLanguage';

import Sidebar from './components/Sidebar';
import BrandLogo from './components/BrandLogo';

const FarmerView = React.lazy(() => import('./components/FarmerView'));
const DashboardView = React.lazy(() => import('./components/DashboardView'));
const HerdView = React.lazy(() => import('./components/HerdView'));
const AlertsView = React.lazy(() => import('./components/AlertsView'));
const DevicesView = React.lazy(() => import('./components/DevicesView'));
const SettingsView = React.lazy(() => import('./components/SettingsView'));
const AlertQualityView = React.lazy(() => import('./components/AlertQualityView'));
const CowDetailModal = React.lazy(() => import('./components/CowDetailModal'));
const AddCowModal = React.lazy(() => import('./components/AddCowModal'));
const LoginView = React.lazy(() => import('./components/LoginView'));
const InviteAcceptView = React.lazy(() => import('./components/InviteAcceptView'));

const SuspenseLoader = () => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '300px', width: '100%' }}>
    <div className="loading-spinner" />
  </div>
);

import { 
  Tractor, 
  LayoutDashboard, 
  LogOut, 
  Building2, 
  AlertCircle,
  Menu,
  Languages,
  User,
  ChevronDown
} from 'lucide-react';

const isMockEnabled = Boolean(import.meta.env.DEV && (import.meta.env.VITE_USE_MOCK === 'true' || import.meta.env.VITE_USE_MOCK === true));

export default function App() {
  const { 
    user, 
    activeFarm, 
    activeFarmId, 
    role, 
    memberships, 
    isAuthenticated, 
    isLoading, 
    logout, 
    switchFarm 
  } = useAuth();
  const { lang, dir, toggleLang, tr } = useLanguage();
  // مرجع لأحدث دالة ترجمة: يُستعمل داخل effect جلب البيانات دون أن يُعاد الجلب عند تبديل اللغة
  const trRef = useRef(tr);
  useEffect(() => { trRef.current = tr; }, [tr]);

  const [activeTab, setActiveTab] = useState('farmer'); // Default to Farmer View
  const [cows, setCows] = useState(() => isMockEnabled ? mockCows : []);
  const [alerts, setAlerts] = useState(() => isMockEnabled ? mockAlerts : []);
  const [devices, setDevices] = useState(() => isMockEnabled ? mockDevices : []);
  const [farmStats, setFarmStats] = useState(() => isMockEnabled ? mockFarmStats : null);
  const [isDataLoading, setIsDataLoading] = useState(true);
  const [backendError, setBackendError] = useState(null);
  const [selectedCow, setSelectedCow] = useState(null);
  const [isAddCowOpen, setIsAddCowOpen] = useState(false);
  const [isLiveConnected, setIsLiveConnected] = useState(false);
  const [switchingFarm, setSwitchingFarm] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef(null);
  const [isInviteRoute, setIsInviteRoute] = useState(() => (
    typeof window !== 'undefined' && window.location.pathname === '/invite'
  ));

  useEffect(() => {
    if (!isUserMenuOpen) return;
    const handleOutside = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setIsUserMenuOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setIsUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isUserMenuOpen]);

  // Load live data from the SQLite Backend for the active farm
  const loadBackendData = useCallback(async (showLoading = false) => {
    try {
      if (showLoading) {
        setIsDataLoading(true);
      }
      const [fStats, fetchedCows, fetchedAlerts, fetchedDevices] = await Promise.all([
        api.getFarmStats(),
        api.getCows(),
        api.getAlerts(),
        api.getDevices()
      ]);

      setBackendError(null);
      if (!isMockEnabled && (fStats === null || fetchedCows === null)) {
        setBackendError(tr(
          'تعذر الاتصال بالخادم، يرجى التأكد من تشغيل خادم BOVIMOOVE',
          'Impossible de joindre le serveur. Vérifiez que le backend BOVIMOOVE est démarré'
        ));
        return;
      }

      if (fStats) setFarmStats(fStats);
      if (fetchedCows !== null) setCows(fetchedCows);
      if (fetchedAlerts !== null) setAlerts(fetchedAlerts);
      if (fetchedDevices !== null) setDevices(fetchedDevices);
    } catch (err) {
      console.warn('Backend data load warning:', err);
      if (!isMockEnabled) {
        setBackendError(tr('تعذر الاتصال بالخادم: ', 'Erreur de connexion au serveur : ') + (err.message || tr('خطأ في الاتصال', 'Erreur réseau')));
      }
    } finally {
      setIsDataLoading(false);
    }
  }, [tr]);

  useEffect(() => {
    if (!isAuthenticated) return;

    let ignore = false;
    async function fetchInitialData() {
      try {
        const [fStats, fetchedCows, fetchedAlerts, fetchedDevices] = await Promise.all([
          api.getFarmStats(),
          api.getCows(),
          api.getAlerts(),
          api.getDevices()
        ]);

        if (ignore) return;
        setBackendError(null);
        if (!isMockEnabled && (fStats === null || fetchedCows === null)) {
          setBackendError(trRef.current('تعذر الاتصال بالخادم، يرجى التأكد من تشغيل خادم BOVIMOOVE', 'Impossible de joindre le serveur. Vérifiez que le backend BOVIMOOVE est démarré'));
          return;
        }

        if (fStats) setFarmStats(fStats);
        if (fetchedCows !== null) setCows(fetchedCows);
        if (fetchedAlerts !== null) setAlerts(fetchedAlerts);
        if (fetchedDevices !== null) setDevices(fetchedDevices);
      } catch (err) {
        if (!ignore && !isMockEnabled) {
          setBackendError(trRef.current('تعذر الاتصال بالخادم: ', 'Impossible de joindre le serveur : ') + (err.message || trRef.current('خطأ في الاتصال', 'Erreur de connexion')));
        }
      } finally {
        if (!ignore) {
          setIsDataLoading(false);
        }
      }
    }

    fetchInitialData();

    // Connect to real-time WebSockets with exponential backoff & full event handling
    const disconnectWs = connectRealtimeWebSocket({
      onConnectionStatus: (connected) => setIsLiveConnected(connected),
      onReconnect: () => {
        fetchInitialData();
      },
      onTelemetryUpdate: (liveUpdate) => {
        const mappedUpdate = {
          ...liveUpdate,
          ...(liveUpdate.battery !== undefined ? { collarBattery: liveUpdate.battery } : {}),
          ...(liveUpdate.rssi !== undefined ? { signalRssi: liveUpdate.rssi } : {})
        };
        setCows(prev => prev.map(c => (c.id === liveUpdate.cowId || c.tagNumber === liveUpdate.tagNumber) 
          ? { ...c, ...mappedUpdate } 
          : c
        ));
        setSelectedCow(prev => {
          if (prev && (prev.id === liveUpdate.cowId || prev.tagNumber === liveUpdate.tagNumber)) {
            return { ...prev, ...mappedUpdate };
          }
          return prev;
        });
        setDevices(prev => prev.map(d => (d.assignedCowTag && d.assignedCowTag === liveUpdate.tagNumber)
          ? {
              ...d,
              status: 'online',
              ...(liveUpdate.battery !== undefined ? { battery: liveUpdate.battery } : {}),
              ...(liveUpdate.rssi !== undefined ? { rssi: liveUpdate.rssi } : {}),
              lastSeen: new Date().toISOString()
            }
          : d
        ));
      },
      onNewAlert: (newAlert) => {
        setAlerts(prev => (prev.some(a => a.id === newAlert.id) ? prev : [newAlert, ...prev]));
        sound.playCriticalAlert();
      },
      onNewShadowAlert: (shadowAlert) => {
        if (role === 'vet' || role === 'owner' || user?.isSystemAdmin) {
          setAlerts(prev => (prev.some(a => a.id === shadowAlert.id) ? prev : [shadowAlert, ...prev]));
        }
      },
      onAlertReviewed: (data) => {
        if (!data?.alertId || !data?.review) return;
        const shouldAck = data.review.verdict === 'confirmed' || data.review.verdict === 'false_positive';
        setAlerts(prev => prev.map(a => a.id === data.alertId
          ? { ...a, latestReview: data.review, ...(shouldAck ? { acknowledged: true } : {}) }
          : a));
      },
      onCowAdded: () => {
        loadBackendData();
      },
      onCowDeleted: (payload) => {
        const deletedId = typeof payload === 'object' ? payload?.id : payload;
        if (!deletedId) return;
        setCows(prev => prev.filter(c => c.id !== deletedId));
        setSelectedCow(prev => (prev && prev.id === deletedId ? null : prev));
      },
      onAlertAcknowledged: (data) => {
        setAlerts(prev => prev.map(a => a.id === data.alertId ? { ...a, acknowledged: true } : a));
      },
      onSettingsUpdated: (updatedSettings) => {
        setFarmStats(prev => prev ? ({ ...prev, ...updatedSettings }) : updatedSettings);
      },
      onPregnancyConfirmed: () => {
        loadBackendData();
      },
      onDeviceOffline: (data) => {
        setDevices(prev => prev.map(d => (
          d.deviceId === data.deviceId || d.id === data.deviceId || d.device_id === data.deviceId
        ) ? { ...d, status: 'offline' } : d));
      },
      onSessionTerminated: () => {
        setSelectedCow(null);
        setIsAddCowOpen(false);
      }
    });

    return () => disconnectWs();
  }, [isAuthenticated, activeFarmId, role, user?.isSystemAdmin, loadBackendData]);

  // Guard activeTab during render if farm/role changed so farmer cannot stay on quality tab
  const canSeeQuality = role === 'vet' || role === 'owner' || Boolean(user?.isSystemAdmin);
  const currentTab = (activeTab === 'quality' && !canSeeQuality) ? 'farmer' : activeTab;

  const handleAcknowledgeAlert = async (alertId) => {
    setAlerts(prev => prev.map(a => a.id === alertId ? { ...a, acknowledged: true } : a));
    const res = await api.acknowledgeAlert(alertId);
    if (!res || !res.success) {
      setAlerts(prev => prev.map(a => a.id === alertId ? { ...a, acknowledged: false } : a));
    }
  };

  const handleAddCow = async (newCow) => {
    const res = await api.addCow(newCow);
    if (res && res.success) {
      await loadBackendData();
      return res;
    }
    return res || { success: false, error: tr('تعذر الاتصال بالخادم', 'Impossible de joindre le serveur') };
  };

  const handleFarmSwitch = async (e) => {
    const targetFarmId = e.target.value;
    if (targetFarmId && targetFarmId !== activeFarmId) {
      setSwitchingFarm(true);
      setSelectedCow(null);
      setIsAddCowOpen(false);
      try {
        const res = await switchFarm(targetFarmId);
        if (res?.success && res.role === 'farmer' && !user?.isSystemAdmin && activeTab === 'quality') {
          setActiveTab('farmer');
        }
      } finally {
        setSwitchingFarm(false);
      }
    }
  };

  if (isInviteRoute) {
    return (
      <React.Suspense fallback={<SuspenseLoader />}>
        <InviteAcceptView onDone={() => setIsInviteRoute(false)} />
      </React.Suspense>
    );
  }

  if (isLoading) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-app)',
        gap: '16px'
      }}>
        <BrandLogo variant="mark" size={56} label="" />
        <p style={{ fontSize: '14px', fontWeight: '700', color: 'var(--text-muted)' }}>
          {tr('جاري تهيئة منظومة BOVIMOOVE...', 'Initialisation du système BOVIMOOVE...')}
        </p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <React.Suspense fallback={<SuspenseLoader />}>
        <LoginView />
      </React.Suspense>
    );
  }

  // عرض شاشة الخطأ عند فشل الاتصال بالخادم في الإنتاج
  if (!isMockEnabled && backendError && !farmStats) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-app)',
        padding: '24px',
        textAlign: 'center',
        direction: 'rtl'
      }}>
        <div style={{
          maxWidth: '480px',
          background: 'var(--bg-card)',
          padding: '36px 32px',
          borderRadius: '24px',
          boxShadow: 'var(--shadow-lg)',
          border: '1px solid var(--critical-border)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '16px'
        }}>
          <div style={{
            width: '60px',
            height: '60px',
            borderRadius: '18px',
            background: 'var(--critical-light)',
            color: 'var(--critical)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <AlertCircle size={32} />
          </div>
          <h2 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--text-main)', margin: 0 }}>
            {tr('تعذر الاتصال بالخادم', 'Connexion au serveur impossible')}
          </h2>
          <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: 0, lineHeight: '1.6' }}>
            {backendError}
          </p>
          <button
            onClick={() => loadBackendData()}
            className="action-btn action-btn-primary"
            style={{
              padding: '12px 28px',
              fontSize: '14px',
              fontWeight: '700',
              marginTop: '10px'
            }}
          >
            {tr('إعادة المحاولة', 'Réessayer')}
          </button>
        </div>
      </div>
    );
  }

  // عرض حالة التحميل الأولية للبيانات
  if (!isMockEnabled && isDataLoading && !farmStats) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-app)',
        gap: '16px',
        direction: dir
      }}>
        <BrandLogo variant="mark" size={56} label="" />
        <p style={{ fontSize: '15px', fontWeight: '700', color: 'var(--text-muted)' }}>
          {tr('جاري تحميل بيانات المزرعة والأبقار...', 'Chargement des données de la ferme et du troupeau...')}
        </p>
      </div>
    );
  }

  const canSeeShadow = role === 'vet' || role === 'owner' || Boolean(user?.isSystemAdmin);
  const unreadAlertsCount = alerts.filter(a => !a.acknowledged && (canSeeShadow || !a.isShadow)).length;

  const getRoleLabel = () => {
    if (user?.isSystemAdmin) return tr('مدير عام النظام', 'Administrateur système');
    switch (role) {
      case 'owner': return tr('مالك المزرعة', 'Propriétaire');
      case 'vet': return tr('طبيب بيطري', 'Vétérinaire');
      case 'farmer': return tr('مزارع ميداني', 'Éleveur');
      default: return tr('عضو معتمد', 'Membre');
    }
  };

  const getPageTitle = () => {
    switch (currentTab) {
      case 'farmer': return {
        title: tr('واجهة المزارع الميدانية', 'Vue Éleveur'),
        subtitle: tr('موجز ميداني فوري لمتابعة الحالات اليومية', 'Résumé visuel immédiat pour le terrain')
      };
      case 'dashboard': return {
        title: tr('لوحة القيادة والتحليلات', 'Tableau de bord & Analyses'),
        subtitle: tr('نظرة عامة على حالة القطيع وبث أجهزة الـ ESP32 اللحظي', 'Vue d’ensemble du troupeau et flux ESP32 en temps réel')
      };
      case 'herd': return {
        title: tr('إدارة قطيع الأبقار', 'Gestion du troupeau'),
        subtitle: tr('سجل الأبقار، التوزيع، والفحوصات الحيوية', 'Registre des vaches, lots et constantes vitales')
      };
      case 'alerts': return {
        title: tr('مركز التنبيهات والإنذار المبكر', 'Centre d’alertes précoces'),
        subtitle: tr('التنبيهات الصحية ومواسم الشبق', 'Alertes sanitaires et détection des chaleurs')
      };
      case 'quality': return {
        title: tr('جودة وكفاءة التنبيهات', 'Qualité des alertes & IA'),
        subtitle: tr('تقييم الحقيقة المرجعية (Ground Truth) وفواصل الثقة الإحصائية', 'Évaluation terrain (Ground Truth) et intervalles de confiance')
      };
      case 'devices': return {
        title: tr('أجهزة وأطواق التتبع (IoT ESP32)', 'Colliers & Capteurs IoT (ESP32)'),
        subtitle: tr('مراقبة شحن البطاريات وجودة الإشارة ومعرّفات الربط', 'Suivi de la batterie, du signal et de l’appairage')
      };
      case 'settings': return {
        title: tr('إعدادات النظام والمزرعة', 'Paramètres de la ferme et du système'),
        subtitle: tr('تخصيص الحساسية وتفاصيل المزرعة وإدارة الفريق', 'Seuils d’alerte, informations ferme et équipe')
      };
      default: return { title: 'BOVIMOOVE', subtitle: '' };
    }
  };

  const { title, subtitle } = getPageTitle();

  return (
    <div className="app-container">
      {/* Sidebar Navigation */}
      <Sidebar 
        activeTab={currentTab} 
        setActiveTab={setActiveTab} 
        unreadAlertsCount={unreadAlertsCount}
        farmStats={farmStats}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <main className="main-wrapper">
        {/* Top Header Bar */}
        <header className="top-bar">
          <div className="top-bar-header">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setIsSidebarOpen(true)}
              aria-label={tr('فتح القائمة الرئيسية', 'Ouvrir le menu principal')}
            >
              <Menu size={22} />
            </button>
            <div className="top-title">
              <div className="top-title-row">
                <h2>{title}</h2>
                <span
                  className={`status-dot-sm ${isLiveConnected ? 'live' : 'connecting'}`}
                  role="status"
                  title={isLiveConnected ? tr('بث أطواق ESP32 متصل', 'Flux ESP32 connecté') : tr('جاري الاتصال بالأطواق...', 'Connexion aux colliers...')}
                  aria-label={isLiveConnected ? tr('بث أطواق ESP32 متصل', 'Flux ESP32 connecté') : tr('جاري الاتصال بالأطواق', 'Connexion aux colliers')}
                />
                <span className="top-live-label">
                  {isLiveConnected ? tr('بث مباشر', 'En direct') : tr('جاري الاتصال...', 'Connexion...')}
                </span>
              </div>
              <p>{subtitle}</p>
            </div>
          </div>

          <div className="top-actions">
            {/* User Menu (Contains Farm info/switcher, View Switch, Language, Logout) */}
            <div className="user-menu-wrapper" ref={userMenuRef}>
              <button
                type="button"
                className="user-menu-trigger"
                onClick={() => setIsUserMenuOpen(prev => !prev)}
                aria-expanded={isUserMenuOpen}
                aria-haspopup="menu"
                aria-label={tr('قائمة المستخدم والحساب', 'Menu utilisateur et compte')}
              >
                <span className="user-avatar-badge" aria-hidden="true">
                  <User size={15} />
                </span>
                <span className="user-menu-name">{user?.name || tr('الحساب', 'Compte')}</span>
                <ChevronDown size={15} color="var(--ink-muted)" />
              </button>

              {isUserMenuOpen && (
                <div className="user-menu-dropdown" role="menu">
                  <div className="user-menu-header">
                    <div style={{ fontSize: '14px', fontWeight: '800', color: 'var(--ink)' }}>{user?.name}</div>
                    <div style={{ fontSize: '12px', color: 'var(--ink-muted)', fontWeight: '600' }}>{getRoleLabel()}</div>
                  </div>

                  <div className="user-menu-farm-box">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--ink-muted)', fontWeight: '700' }}>
                      <Building2 size={14} color="var(--ink-muted)" />
                      <span>{memberships && memberships.length > 1 ? tr('المزرعة النشطة', 'Ferme active') : (activeFarm?.name || tr('المزرعة الحالية', 'Ferme actuelle'))}</span>
                    </div>
                    {memberships && memberships.length > 1 && (
                      <select
                        value={activeFarmId || ''}
                        onChange={(e) => {
                          handleFarmSwitch(e);
                          setIsUserMenuOpen(false);
                        }}
                        disabled={switchingFarm}
                        className="top-farm-select"
                        aria-label={tr('تبديل المزرعة النشطة', 'Changer de ferme active')}
                      >
                        {memberships.map(m => (
                          <option key={m.farm_id} value={m.farm_id}>
                            {m.farm_name || m.farm_id} ({m.role})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="user-menu-divider" />

                  {currentTab === 'farmer' ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="user-menu-item"
                      onClick={() => { setActiveTab('dashboard'); setIsUserMenuOpen(false); }}
                    >
                      <LayoutDashboard size={16} color="var(--ink-muted)" />
                      <span>{tr('عرض التحليلات المتقدمة', 'Analyses avancées')}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      className="user-menu-item"
                      onClick={() => { setActiveTab('farmer'); setIsUserMenuOpen(false); }}
                    >
                      <Tractor size={16} color="var(--ink-muted)" />
                      <span>{tr('واجهة المزارع الميدانية', 'Vue Éleveur')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    className="user-menu-item"
                    onClick={() => { toggleLang(); setIsUserMenuOpen(false); }}
                  >
                    <Languages size={16} color="var(--ink-muted)" />
                    <span>{lang === 'ar' ? tr('اللغة: الفرنسية (FR)', 'Langue : Français (FR)') : tr('اللغة: العربية (AR)', 'Langue : Arabe (AR)')}</span>
                  </button>

                  <div className="user-menu-divider" />

                  <button
                    type="button"
                    role="menuitem"
                    className="user-menu-item is-muted"
                    onClick={() => { setIsUserMenuOpen(false); logout(); }}
                    aria-label={tr('تسجيل الخروج من الحساب', 'Déconnexion')}
                  >
                    <LogOut size={16} color="var(--ink-muted)" />
                    <span>{tr('تسجيل الخروج', 'Se déconnecter')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* View Routing */}
        <React.Suspense fallback={<SuspenseLoader />}>
          {currentTab === 'farmer' && (
            <FarmerView 
              cows={cows}
              alerts={alerts}
              farmStats={farmStats}
              onSelectCow={(cow) => setSelectedCow(cow)}
            />
          )}

          {currentTab === 'dashboard' && (
            <DashboardView 
              farmStats={farmStats} 
              cows={cows} 
              alerts={alerts}
              onSelectCow={(cow) => setSelectedCow(cow)}
              setActiveTab={setActiveTab}
            />
          )}

          {currentTab === 'herd' && (
            <HerdView 
              cows={cows}
              onSelectCow={(cow) => setSelectedCow(cow)}
              onAddCowClick={() => setIsAddCowOpen(true)}
            />
          )}

          {currentTab === 'alerts' && (
            <AlertsView 
              key={`${activeFarmId || 'default'}-${role || 'member'}`}
              alerts={alerts}
              onAcknowledgeAlert={handleAcknowledgeAlert}
              onSelectCowTag={(tag) => {
                const c = cows.find(cow => cow.tagNumber === tag);
                if (c) setSelectedCow(c);
              }}
            />
          )}

          {currentTab === 'quality' && (
            <AlertQualityView />
          )}

          {currentTab === 'devices' && (
            <DevicesView 
              key={activeFarmId || 'default'}
              devices={devices}
              onAddCowClick={() => setIsAddCowOpen(true)}
              onRefresh={() => loadBackendData(false)}
            />
          )}

          {currentTab === 'settings' && (
            <SettingsView 
              key={activeFarmId || 'default'}
              farmStats={farmStats}
              onRefresh={() => loadBackendData(false)}
            />
          )}

          {/* Modals */}
          {selectedCow && (
            <CowDetailModal 
              cow={selectedCow} 
              onClose={() => setSelectedCow(null)} 
              onRefresh={() => loadBackendData(false)}
            />
          )}

          {isAddCowOpen && (
            <AddCowModal 
              onClose={() => setIsAddCowOpen(false)}
              onAddCow={handleAddCow}
            />
          )}
        </React.Suspense>
      </main>
    </div>
  );
}
