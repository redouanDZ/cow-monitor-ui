import React, { useState, useEffect, useCallback } from 'react';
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
  Bell, 
  Tractor, 
  LayoutDashboard, 
  Radio, 
  LogOut, 
  Building2, 
  AlertCircle,
  Menu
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
  const [isInviteRoute, setIsInviteRoute] = useState(() => (
    typeof window !== 'undefined' && window.location.pathname === '/invite'
  ));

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
        setBackendError('تعذر الاتصال بالخادم، يرجى التأكد من تشغيل خادم BOVIMOOVE');
        return;
      }

      if (fStats) setFarmStats(fStats);
      if (fetchedCows !== null) setCows(fetchedCows);
      if (fetchedAlerts !== null) setAlerts(fetchedAlerts);
      if (fetchedDevices !== null) setDevices(fetchedDevices);
    } catch (err) {
      console.warn('Backend data load warning:', err);
      if (!isMockEnabled) {
        setBackendError('تعذر الاتصال بالخادم: ' + (err.message || 'خطأ في الاتصال'));
      }
    } finally {
      setIsDataLoading(false);
    }
  }, []);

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
          setBackendError('تعذر الاتصال بالخادم، يرجى التأكد من تشغيل خادم BOVIMOOVE');
          return;
        }

        if (fStats) setFarmStats(fStats);
        if (fetchedCows !== null) setCows(fetchedCows);
        if (fetchedAlerts !== null) setAlerts(fetchedAlerts);
        if (fetchedDevices !== null) setDevices(fetchedDevices);
      } catch (err) {
        if (!ignore && !isMockEnabled) {
          setBackendError('تعذر الاتصال بالخادم: ' + (err.message || 'خطأ في الاتصال'));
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
    return res || { success: false, error: 'تعذر الاتصال بالخادم' };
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
          جاري تهيئة منظومة BOVIMOOVE...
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
            تعذر الاتصال بالخادم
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
            إعادة المحاولة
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
        direction: 'rtl'
      }}>
        <BrandLogo variant="mark" size={56} label="" />
        <p style={{ fontSize: '15px', fontWeight: '700', color: 'var(--text-muted)' }}>
          جاري تحميل بيانات المزرعة والأبقار...
        </p>
      </div>
    );
  }

  const canSeeShadow = role === 'vet' || role === 'owner' || Boolean(user?.isSystemAdmin);
  const unreadAlertsCount = alerts.filter(a => !a.acknowledged && (canSeeShadow || !a.isShadow)).length;

  const getRoleLabel = () => {
    if (user?.isSystemAdmin) return '👑 مدير عام النظام';
    switch (role) {
      case 'owner': return '🌾 مالك المزرعة';
      case 'vet': return '🩺 طبيب بيطري';
      case 'farmer': return '🚜 مزارع ميداني';
      default: return 'عضو معتمد';
    }
  };

  const getPageTitle = () => {
    switch (currentTab) {
      case 'farmer': return { title: 'واجهة الفلاح الميدانية البسيطة 🚜', subtitle: 'موجز فوري بألوان واضحة بدون تعقيد تقني' };
      case 'dashboard': return { title: 'لوحة القيادة والتحليلات المتقدمة', subtitle: 'نظرة عامة على حالة القطيع وبث أجهزة الـ ESP32 اللحظي' };
      case 'herd': return { title: 'إدارة قطيع الأبقار', subtitle: 'سجل الأبقار، التوزيع، والفحوصات الحيوية' };
      case 'alerts': return { title: 'مركز التنبيهات والإنذار المبكر', subtitle: 'التنبيهات الصحية ومواسم الشبق' };
      case 'quality': return { title: 'شاشة جودة وكفاءة التنبيهات 🎯', subtitle: 'تقييم الحقيقة المرجعية (Ground Truth) وحساب فواصل الثقة الإحصائية' };
      case 'devices': return { title: 'أجهزة وأطواق التتبع (IoT ESP32)', subtitle: 'مراقبة شحن البطاريات وجودة الإشارة' };
      case 'settings': return { title: 'إعدادات النظام والمزرعة', subtitle: 'تخصيص الحساسية وتفاصيل المزرعة وإدارة الفريق' };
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
              aria-label="فتح القائمة الرئيسية"
            >
              <Menu size={22} />
            </button>
            <div className="top-title">
              <h2>{title}</h2>
              <p>{subtitle}</p>
            </div>
          </div>

          <div className="top-actions">
            {/* Live ESP32 Collar Stream Status Indicator */}
            <div className={`top-live-pill ${isLiveConnected ? 'live' : 'connecting'}`}>
              <Radio size={16} className={isLiveConnected ? 'spin-icon' : ''} style={{ animationDuration: '3s' }} />
              <span style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background: isLiveConnected ? 'var(--success)' : 'var(--critical)',
                boxShadow: isLiveConnected ? '0 0 8px var(--success)' : 'none'
              }}></span>
              <span>{isLiveConnected ? 'بث أطواق ESP32 حي ومباشر' : 'جاري الاتصال بالأطواق...'}</span>
            </div>

            {/* Farm Switcher Dropdown */}
            {memberships && memberships.length > 1 ? (
              <div className="top-pill-box" style={{ padding: '4px 10px' }}>
                <Building2 size={16} color="var(--primary)" />
                <select
                  value={activeFarmId || ''}
                  onChange={handleFarmSwitch}
                  disabled={switchingFarm}
                  className="top-farm-select"
                  aria-label="تبديل المزرعة النشطة"
                >
                  {memberships.map(m => (
                    <option key={m.farm_id} value={m.farm_id}>
                      {m.farm_name || m.farm_id} ({m.role})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="top-pill-box">
                <Building2 size={16} color="var(--primary)" />
                <span>{activeFarm?.name || 'المزرعة الحالية'}</span>
              </div>
            )}

            {/* User Profile Pill & Role Badge */}
            <div className="top-pill-box" style={{ padding: '4px 10px' }}>
              <div>
                <div style={{ fontWeight: '800', color: 'var(--text-main)' }}>{user?.name}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>{getRoleLabel()}</div>
              </div>

              <button
                type="button"
                onClick={logout}
                title="تسجيل الخروج من المنظومة"
                aria-label="تسجيل الخروج من الحساب"
                style={{
                  background: 'var(--critical-light)',
                  border: '1px solid var(--critical-border)',
                  color: 'var(--critical)',
                  padding: '8px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minHeight: '44px',
                  minWidth: '44px'
                }}
              >
                <LogOut size={16} />
              </button>
            </div>

            {/* Quick Switch Button between Farmer and Dashboard */}
            {currentTab === 'farmer' ? (
              <button 
                onClick={() => setActiveTab('dashboard')} 
                className="action-btn"
                aria-label="عرض التحليلات المتقدمة"
                style={{ background: 'var(--surface-subtle)', fontWeight: 'bold', minHeight: '44px' }}
              >
                <LayoutDashboard size={18} />
                <span>عرض التحليلات المتقدمة</span>
              </button>
            ) : (
              <button 
                onClick={() => setActiveTab('farmer')} 
                className="action-btn action-btn-primary"
                aria-label="العودة لواجهة الفلاح البسيطة"
                style={{ background: 'var(--warning)', borderColor: 'var(--warning-border)', minHeight: '44px' }}
              >
                <Tractor size={18} />
                <span>العودة لواجهة الفلاح البسيطة 🚜</span>
              </button>
            )}

            <button 
              onClick={() => setActiveTab('alerts')} 
              className="action-btn"
              aria-label={`مركز التنبيهات، لديك ${unreadAlertsCount} تنبيه مفتوح`}
              style={{ position: 'relative', minHeight: '44px', minWidth: '44px', padding: '10px' }}
              title="التنبيهات المفتوحة"
            >
              <Bell size={18} />
              {unreadAlertsCount > 0 && (
                <span 
                  aria-live="polite"
                  style={{
                    position: 'absolute',
                    top: '-4px',
                    right: '-4px',
                    width: '18px',
                    height: '18px',
                    borderRadius: '50%',
                    background: 'var(--critical)',
                    color: 'white',
                    fontSize: '10px',
                    fontWeight: 'bold',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  {unreadAlertsCount > 99 ? '99+' : unreadAlertsCount}
                </span>
              )}
            </button>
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
