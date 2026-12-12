import React, { useState, useEffect, useRef } from 'react';
import { 
  Save, 
  Check, 
  Users, 
  Sliders, 
  UserPlus, 
  Trash2, 
  Copy, 
  AlertCircle,
  Loader2,
  Moon,
  Sun,
  Volume2,
  VolumeX,
  Vibrate,
  Smartphone
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/useAuth';
import { sound } from '../services/soundAlerts';
import { useModalAccessibility } from '../hooks/useModalAccessibility';

export default function SettingsView({ farmStats, onRefresh }) {
  const { role, activeFarm, activeFarmId, hasPermission } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState('thresholds'); // 'thresholds' | 'preferences' | 'team'
  
  // Settings Form State (null = use latest farmStats prop until user edits)
  const [formDraft, setFormDraft] = useState({});
  const farmName = formDraft.farmName ?? farmStats?.farmName ?? '';
  const location = formDraft.location ?? farmStats?.location ?? '';
  const feverThreshold = formDraft.feverThreshold ?? farmStats?.feverThreshold ?? 39.3;
  const activityThreshold = formDraft.activityThreshold ?? farmStats?.activityMinThreshold ?? 60;
  const [saved, setSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Preferences State: Theme & Sound
  const [currentTheme, setCurrentTheme] = useState(() => {
    try {
      return localStorage.getItem('cowmonitor_theme') || 'system';
    } catch {
      return 'system';
    }
  });

  const [soundMode, setSoundMode] = useState(() => sound.getMode());
  const [testAlertPlaying, setTestAlertPlaying] = useState(false);

  // Team Management State
  const [members, setMembers] = useState([]);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('farmer');
  const [inviteResult, setInviteResult] = useState(null);
  const [inviteError, setInviteError] = useState('');
  const [copied, setCopied] = useState(false);
  const timersRef = useRef([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((id) => clearTimeout(id));
    };
  }, []);

  // Invite Modal Accessibility
  const inviteModalRef = useRef(null);
  useModalAccessibility({
    isOpen: isInviteModalOpen,
    onClose: () => { setIsInviteModalOpen(false); setInviteResult(null); setInviteError(''); },
    modalRef: inviteModalRef
  });

  const canEditSettings = hasPermission('edit_farm_settings');
  const canManageTeam = hasPermission('manage_users_and_invites');

  useEffect(() => {
    let ignore = false;
    async function loadMembers() {
      const list = await api.getFarmMembers();
      if (!ignore) {
        setMembers(list);
      }
    }
    loadMembers();
    return () => {
      ignore = true;
    };
  }, [activeFarmId]);

  // Apply Theme Change
  const handleThemeChange = (newTheme) => {
    setCurrentTheme(newTheme);
    try {
      localStorage.setItem('cowmonitor_theme', newTheme);
      if (newTheme === 'system') {
        document.documentElement.removeAttribute('data-theme');
      } else {
        document.documentElement.setAttribute('data-theme', newTheme);
      }
    } catch {
      // Fallback
    }
  };

  // Apply Sound & Vibration Mode Change
  const handleSoundModeChange = (newMode) => {
    setSoundMode(newMode);
    sound.setMode(newMode);
  };

  const handleTestAlert = () => {
    setTestAlertPlaying(true);
    sound.playCriticalAlert();
    const id = setTimeout(() => setTestAlertPlaying(false), 800);
    timersRef.current.push(id);
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!canEditSettings || isSaving) return;

    setErrorMsg('');

    const parsedFever = parseFloat(feverThreshold);
    const parsedActivity = parseInt(activityThreshold, 10);

    if (isNaN(parsedFever) || parsedFever < 38.0 || parsedFever > 42.0) {
      setErrorMsg('عتبة إنذار الحمى يجب أن تكون قيمة صحيحة بين 38.0°C و 42.0°C');
      return;
    }

    if (isNaN(parsedActivity) || parsedActivity < 20 || parsedActivity > 250) {
      setErrorMsg('عتبة انخفاض الحركة يجب أن تكون قيمة صحيحة بين 20 و 250');
      return;
    }

    if (!farmName.trim()) {
      setErrorMsg('اسم المزرعة مطلوب ولا يمكن تركه فارغاً');
      return;
    }

    try {
      setIsSaving(true);
      const res = await api.updateSettings({
        farmName: farmName.trim(),
        location: location.trim(),
        feverThreshold: parsedFever,
        activityMinThreshold: parsedActivity
      });

      if (res && res.success) {
        setSaved(true);
        setFormDraft({});
        if (typeof onRefresh === 'function') {
          await onRefresh();
        }
        const id = setTimeout(() => setSaved(false), 2500);
        timersRef.current.push(id);
      } else {
        setErrorMsg(res?.error || 'تعذر حفظ الإعدادات في الخادم');
      }
    } catch (err) {
      setErrorMsg(err.message || 'حدث خطأ أثناء حفظ الإعدادات');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateInvite = async (e) => {
    e.preventDefault();
    setInviteError('');
    try {
      const targetFarmId = activeFarmId || activeFarm?.id || 'farm-default';
      const res = await api.createInvitation(targetFarmId, inviteEmail, inviteRole);
      if (res && res.success) {
        setInviteResult(res);
      } else {
        setInviteError(res?.error || 'تعذر إنشاء رابط الدعوة');
      }
    } catch (err) {
      setInviteError(err.message || 'حدث خطأ أثناء إرسال الدعوة');
    }
  };

  const copyInviteLink = async () => {
    if (!inviteResult?.inviteUrl) return;
    const fullUrl = `${window.location.origin}${inviteResult.inviteUrl}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      const id = setTimeout(() => setCopied(false), 2500);
      timersRef.current.push(id);
    } catch {
      setInviteError('تعذر النسخ التلقائي إلى الحافظة، يرجى النسخ يدوياً');
    }
  };

  const handleRoleChange = async (userId, newRole) => {
    try {
      const res = await api.updateMemberRole(userId, newRole);
      if (res && res.success) {
        setMembers(prev => prev.map(m => m.userId === userId ? { ...m, role: newRole } : m));
      } else {
        alert(res?.error || 'تعذر تحديث دور العضو');
      }
    } catch (err) {
      alert(err.message || 'خطأ أثناء تحديث الدور');
    }
  };

  const handleRemoveMember = async (userId) => {
    if (!window.confirm('هل أنت متأكد من رغبتك في إزالة هذا العضو من المزرعة؟')) return;
    try {
      const res = await api.removeMember(userId);
      if (res && res.success) {
        setMembers(prev => prev.filter(m => m.userId !== userId));
      } else {
        alert(res?.error || 'تعذر إزالة العضو');
      }
    } catch (err) {
      alert(err.message || 'خطأ أثناء حذف العضو');
    }
  };

  const getRoleBadge = (r) => {
    switch (r) {
      case 'owner':
        return <span style={{ background: 'var(--warning-light)', color: 'var(--warning-text)', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: '800' }}>مالك المزرعة</span>;
      case 'vet':
        return <span style={{ background: 'var(--info-light)', color: 'var(--info-text)', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: '800' }}>طبيب بيطري</span>;
      case 'farmer':
      default:
        return <span style={{ background: 'var(--surface-subtle)', color: 'var(--text-muted)', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: '800' }}>مزارع ميداني</span>;
    }
  };

  return (
    <div className="content-body" style={{ maxWidth: '960px', direction: 'rtl' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '14px' }}>
        <div>
          <h2 style={{ fontSize: '24px', fontWeight: '800', margin: 0 }}>إعدادات المنظومة والمزرعة</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            {activeFarm?.name || 'مزرعة الأبقار'} • {activeFarm?.location || 'المنطقة الزراعية'}
          </p>
        </div>

        {/* Tab Switcher */}
        <div style={{ display: 'flex', gap: '6px', background: 'var(--surface-subtle)', padding: '4px', borderRadius: '12px', border: '1px solid var(--border-card)' }}>
          <button
            type="button"
            onClick={() => setActiveSubTab('thresholds')}
            aria-pressed={activeSubTab === 'thresholds'}
            className={`subtab-btn ${activeSubTab === 'thresholds' ? 'active' : ''}`}
          >
            <Sliders size={16} />
            <span>عتبات التنبيه</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('preferences')}
            aria-pressed={activeSubTab === 'preferences'}
            className={`subtab-btn ${activeSubTab === 'preferences' ? 'active' : ''}`}
          >
            <Moon size={16} />
            <span>المظهر والصوت</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('team')}
            aria-pressed={activeSubTab === 'team'}
            className={`subtab-btn ${activeSubTab === 'team' ? 'active' : ''}`}
          >
            <Users size={16} />
            <span>إدارة الفريق</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '12px 14px',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--critical-light)',
          border: '1px solid var(--critical-border)',
          color: 'var(--critical-text)',
          fontSize: '13px',
          fontWeight: '600',
          marginBottom: '16px'
        }}>
          <AlertCircle size={18} style={{ flexShrink: 0 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 1. Thresholds & Farm Settings SubTab */}
      {activeSubTab === 'thresholds' && (
        <form onSubmit={handleSaveSettings} className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {!canEditSettings && (
            <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'var(--info-light)', border: '1px solid var(--info-border)', color: 'var(--info-text)', fontSize: '13px', fontWeight: '600' }}>
              دورك الحالي ({role === 'vet' ? 'طبيب بيطري' : 'مزارع'}) يتيح لك الاطلاع على العتبات فقط. تعديل الإعدادات متاح لمالك المزرعة حصراً.
            </div>
          )}

          <div>
            <h3 className="settings-section-title">بيانات المزرعة الرسمية</h3>
            <div className="grid-2col">
              <div>
                <label htmlFor="settings-farm-name" className="settings-field-label">
                  اسم المزرعة
                </label>
                <input 
                  id="settings-farm-name"
                  type="text" 
                  value={farmName} 
                  onChange={(e) => setFormDraft(prev => ({ ...prev, farmName: e.target.value }))} 
                  disabled={!canEditSettings}
                  className="w-full" 
                />
              </div>
              <div>
                <label htmlFor="settings-farm-location" className="settings-field-label">
                  الموقع الجغرافي
                </label>
                <input 
                  id="settings-farm-location"
                  type="text" 
                  value={location} 
                  onChange={(e) => setFormDraft(prev => ({ ...prev, location: e.target.value }))} 
                  disabled={!canEditSettings}
                  className="w-full" 
                />
              </div>
            </div>
          </div>

          <div className="settings-divider-top">
            <h3 className="settings-section-title">عتبات الإنذار المبكر الحيوية</h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <label htmlFor="settings-fever-range" style={{ fontSize: '14px', fontWeight: '700' }}>
                    عتبة إنذار الحمى (الحرارة القصوى)
                  </label>
                  <span style={{ fontWeight: 'bold', color: 'var(--critical)' }}>{feverThreshold}°C</span>
                </div>
                <input 
                  id="settings-fever-range"
                  type="range" 
                  min="38.8" 
                  max="40.5" 
                  step="0.1" 
                  value={feverThreshold}
                  onChange={(e) => setFormDraft(prev => ({ ...prev, feverThreshold: e.target.value }))}
                  disabled={!canEditSettings}
                  style={{ width: '100%', cursor: canEditSettings ? 'pointer' : 'not-allowed' }}
                />
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>المعدل الطبيعي للأبقار: 38.0°C إلى 39.2°C.</span>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <label htmlFor="settings-activity-range" style={{ fontSize: '14px', fontWeight: '700' }}>
                    عتبة انخفاض الحركة اليومي (الخمول الحركي)
                  </label>
                  <span style={{ fontWeight: 'bold', color: 'var(--warning)' }}>{activityThreshold} نقطة</span>
                </div>
                <input 
                  id="settings-activity-range"
                  type="range" 
                  min="20" 
                  max="200" 
                  step="5" 
                  value={activityThreshold}
                  onChange={(e) => setFormDraft(prev => ({ ...prev, activityThreshold: e.target.value }))}
                  disabled={!canEditSettings}
                  style={{ width: '100%', cursor: canEditSettings ? 'pointer' : 'not-allowed' }}
                />
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>مؤشر الحركة الطبيعي للأبقار: 80 إلى 140 نقطة؛ الهبوط دون 60 يشير لخمول أو عرج.</span>
              </div>
            </div>
          </div>

          {canEditSettings && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '10px' }}>
              <button 
                type="submit" 
                disabled={isSaving}
                className="action-btn action-btn-primary"
                style={{ padding: '10px 24px', display: 'flex', alignItems: 'center', gap: '8px', minHeight: '44px', opacity: isSaving ? 0.7 : 1 }}
              >
                {isSaving ? <Loader2 size={18} className="spin-icon" /> : saved ? <Check size={18} /> : <Save size={18} />}
                <span>{isSaving ? 'جاري الحفظ...' : saved ? 'تم الحفظ والتطبيق بنجاح!' : 'حفظ الإعدادات والعتبات'}</span>
              </button>
            </div>
          )}
        </form>
      )}

      {/* 2. Preferences SubTab: Theme & Accessibility Alerts */}
      {activeSubTab === 'preferences' && (
        <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
          {/* Theme Switcher */}
          <div>
            <h3 style={{ fontSize: '17px', fontWeight: '700', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sun size={20} color="var(--primary)" />
              <span>مظهر واجهة المستخدم (الوضع الفاتح / الداكن)</span>
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px' }}>
              اختر الوضع الداكن لتوفير بطارية الجهاز أثناء العمل الليلي وتحقيق تباين مريح للعين (تباين 4.5:1 أو أعلى).
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
              <button
                type="button"
                onClick={() => handleThemeChange('light')}
                className={`action-btn ${currentTheme === 'light' ? 'action-btn-primary' : ''}`}
                style={{
                  padding: '14px',
                  justifyContent: 'flex-start',
                  minHeight: '48px',
                  borderRadius: '12px',
                  border: currentTheme === 'light' ? '2px solid var(--primary)' : '1px solid var(--border-card)'
                }}
              >
                <Sun size={18} />
                <div className="settings-tab-text">
                  <div className="settings-tab-title">الوضع الفاتح (Light)</div>
                  <div className="settings-tab-sub">سطوع واضح لأشعة الشمس المباشرة</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleThemeChange('dark')}
                className={`action-btn ${currentTheme === 'dark' ? 'action-btn-primary' : ''}`}
                style={{
                  padding: '14px',
                  justifyContent: 'flex-start',
                  minHeight: '48px',
                  borderRadius: '12px',
                  border: currentTheme === 'dark' ? '2px solid var(--primary)' : '1px solid var(--border-card)'
                }}
              >
                <Moon size={18} />
                <div className="settings-tab-text">
                  <div className="settings-tab-title">الوضع الداكن (Dark)</div>
                  <div className="settings-tab-sub">خلفية معتمة مريحة للرؤية الليلية</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleThemeChange('system')}
                className={`action-btn ${currentTheme === 'system' ? 'action-btn-primary' : ''}`}
                style={{
                  padding: '14px',
                  justifyContent: 'flex-start',
                  minHeight: '48px',
                  borderRadius: '12px',
                  border: currentTheme === 'system' ? '2px solid var(--primary)' : '1px solid var(--border-card)'
                }}
              >
                <Smartphone size={18} />
                <div className="settings-tab-text">
                  <div className="settings-tab-title">تلقائي حسب نظام الجهاز</div>
                  <div className="settings-tab-sub">التكيف مع إعدادات هاتف أو حاسوب المربي</div>
                </div>
              </button>
            </div>
          </div>

          {/* Sound & Haptic Alerts Switcher */}
          <div className="settings-divider-top">
            <h3 style={{ fontSize: '17px', fontWeight: '700', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Volume2 size={20} color="var(--primary)" />
              <span>تنبيهات الصوت والاهتزاز الحسي (Haptics)</span>
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px' }}>
              تخصيص ردود الفعل السمعية والحركية عند رصد إنذار حرج من الطوق (كالحمى أو الشياع الشديد).
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '16px' }}>
              <button
                type="button"
                onClick={() => handleSoundModeChange('all')}
                className={`action-btn settings-tab-btn ${soundMode === 'all' ? 'action-btn-primary' : ''}`}
              >
                <Volume2 size={18} />
                <div className="settings-tab-text">
                  <div className="settings-tab-title">صوت مع اهتزاز كامل</div>
                  <div className="settings-tab-sub">نغمة صوتية واهتزاز متكرر للتنبيهات الحرجة</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSoundModeChange('vibrate_only')}
                className={`action-btn settings-tab-btn ${soundMode === 'vibrate_only' ? 'action-btn-primary' : ''}`}
              >
                <Vibrate size={18} />
                <div className="settings-tab-text">
                  <div className="settings-tab-title">اهتزاز حسي فقط (صامت)</div>
                  <div className="settings-tab-sub">بدون رنين صوتي مع اهتزاز مادي للموبايل</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSoundModeChange('muted')}
                className={`action-btn settings-tab-btn ${soundMode === 'muted' ? 'action-btn-primary' : ''}`}
              >
                <VolumeX size={18} />
                <div className="settings-tab-text">
                  <div className="settings-tab-title">كتم كامل للتنبيهات</div>
                  <div className="settings-tab-sub">إيقاف الصوت والاهتزاز والاعتماد على الشاشة</div>
                </div>
              </button>
            </div>

            {/* Test Alert Button */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', background: 'var(--surface-subtle)', borderRadius: '12px', border: '1px solid var(--border-card)' }}>
              <div>
                <strong style={{ fontSize: '13px', display: 'block' }}>اختبار نغمة واهتزاز التنبيه الحرج</strong>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>يُشغّل النغمة والاهتزاز الآن وفق النمط المختار للتأكد من فاعلية الإشعار.</span>
              </div>
              <button
                type="button"
                onClick={handleTestAlert}
                className="action-btn"
                aria-label="اختبار صوت واهتزاز التنبيه الحرج"
                style={{
                  minHeight: '44px',
                  padding: '8px 18px',
                  fontWeight: '700',
                  color: 'var(--critical)',
                  border: '1px solid var(--critical-border)',
                  background: testAlertPlaying ? 'var(--critical-light)' : 'var(--bg-card)'
                }}
              >
                {testAlertPlaying ? 'جاري الإطلاق...' : 'اختبار النغمة الآن'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Team Management SubTab */}
      {activeSubTab === 'team' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="glass-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: '700', margin: 0 }}>أعضاء فريق العمل في المزرعة</h3>
                <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  الأطباء البيطريون والمزارعون المعتمدون للوصول إلى بيانات هذه المزرعة
                </p>
              </div>

              {canManageTeam && (
                <button
                  type="button"
                  onClick={() => setIsInviteModalOpen(true)}
                  className="action-btn action-btn-primary"
                  aria-label="دعوة عضو جديد للمزرعة"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', padding: '8px 16px', minHeight: '44px' }}
                >
                  <UserPlus size={16} />
                  <span>دعوة عضو جديد</span>
                </button>
              )}
            </div>

            {/* Members Table */}
            <div style={{ overflowX: 'auto' }}>
              <table className="custom-table responsive-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-card)', color: 'var(--text-dim)', fontSize: '12px' }}>
                    <th className="settings-table-cell">العضو</th>
                    <th className="settings-table-cell">البريد الإلكتروني</th>
                    <th className="settings-table-cell">الدور الحالي</th>
                    <th className="settings-table-cell">تاريخ الانضمام</th>
                    {canManageTeam && <th className="settings-table-cell">الإجراءات</th>}
                  </tr>
                </thead>
                <tbody>
                  {members.map(m => (
                    <tr key={m.userId} style={{ borderBottom: '1px solid var(--border-subtle)', fontSize: '13px' }}>
                      <td data-label="العضو" className="settings-table-cell font-bold">
                        {m.name}
                      </td>
                      <td data-label="البريد الإلكتروني" className="settings-table-cell text-muted">
                        {m.email}
                      </td>
                      <td data-label="الدور الحالي" className="settings-table-cell">
                        {canManageTeam ? (
                          <select
                            value={m.role}
                            onChange={(e) => handleRoleChange(m.userId, e.target.value)}
                            aria-label={`تغيير دور العضو ${m.name}`}
                            style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border-card)', fontSize: '12px', fontWeight: '700', minHeight: '38px' }}
                          >
                            <option value="owner">مالك المزرعة (Owner)</option>
                            <option value="vet">طبيب بيطري (Vet)</option>
                            <option value="farmer">مزارع (Farmer)</option>
                          </select>
                        ) : (
                          getRoleBadge(m.role)
                        )}
                      </td>
                      <td data-label="تاريخ الانضمام" className="settings-table-cell text-dim" style={{ fontSize: '12px' }}>
                        {m.joinedAt ? m.joinedAt.split(' ')[0] : 'سابقاً'}
                      </td>
                      {canManageTeam && (
                        <td data-label="الإجراءات" className="settings-table-cell">
                          <button
                            type="button"
                            onClick={() => handleRemoveMember(m.userId)}
                            aria-label={`إزالة العضو ${m.name}`}
                            style={{
                              background: 'var(--critical-light)',
                              border: '1px solid var(--critical-border)',
                              color: 'var(--critical)',
                              padding: '8px',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              minHeight: '44px',
                              minWidth: '44px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center'
                            }}
                          >
                            <Trash2 size={16} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Invite Member Modal */}
      {isInviteModalOpen && (
        <div className="modal-overlay" onClick={() => { setIsInviteModalOpen(false); setInviteResult(null); }}>
          <div 
            ref={inviteModalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-modal-title"
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '480px', direction: 'rtl' }}
          >
            <h3 id="invite-modal-title" style={{ fontSize: '18px', fontWeight: '800', marginBottom: '8px' }}>
              دعوة عضو جديد للمزرعة
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '20px' }}>
              سيتم إنشاء رابط دعوة آمن ومشفر صالح لمدة 72 ساعة، يمكنك مشاركته مع العضو عبر واتساب أو البريد.
            </p>

            {inviteError && (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--critical-light)',
                border: '1px solid var(--critical-border)',
                color: 'var(--critical-text)',
                fontSize: '13px',
                fontWeight: '600',
                marginBottom: '14px'
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{inviteError}</span>
              </div>
            )}

            {!inviteResult ? (
              <form onSubmit={handleCreateInvite} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <label htmlFor="invite-email-input" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                    البريد الإلكتروني للعضو
                  </label>
                  <input
                    id="invite-email-input"
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="user@example.com"
                    required
                    style={{ width: '100%', direction: 'ltr', textAlign: 'right' }}
                  />
                </div>

                <div>
                  <label htmlFor="invite-role-select" style={{ display: 'block', fontSize: '13px', fontWeight: '700', marginBottom: '6px' }}>
                    الدور والصلاحيات
                  </label>
                  <select
                    id="invite-role-select"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="w-full"
                  >
                    <option value="farmer">مزارع ميداني (عرض القطيع، تسجيل بقرة، تأكيد التنبيهات)</option>
                    <option value="vet">طبيب بيطري (تشخيصات، خطط علاج، مراجعة التحليلات الحيوية)</option>
                    <option value="owner">مالك مزرعة (إدارة الفريق، الأجهزة، وتعديل إعدادات المزرعة)</option>
                  </select>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                  <button
                    type="button"
                    onClick={() => { setIsInviteModalOpen(false); setInviteResult(null); }}
                    className="action-btn"
                    style={{ minHeight: '44px' }}
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="action-btn action-btn-primary"
                    style={{ minHeight: '44px', fontWeight: '800' }}
                  >
                    توليد رابط الدعوة
                  </button>
                </div>
              </form>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ padding: '14px', borderRadius: '12px', background: 'var(--success-light)', border: '1px solid var(--success-border)', color: 'var(--success-text)', fontSize: '13px', fontWeight: '600' }}>
                  تم إنشاء رابط الدعوة بنجاح! انسخ الرابط وأرسله للعضو.
                </div>

                <div style={{ position: 'relative' }}>
                  <label htmlFor="invite-generated-link" className="sr-only">رابط الدعوة المولد</label>
                  <input
                    id="invite-generated-link"
                    type="text"
                    readOnly
                    value={`${window.location.origin}${inviteResult.inviteUrl}`}
                    style={{ width: '100%', padding: '10px 12px', direction: 'ltr' }}
                  />
                </div>

                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={copyInviteLink}
                    className="action-btn action-btn-primary"
                    aria-label="نسخ رابط الدعوة إلى الحافظة"
                    style={{ minHeight: '44px' }}
                  >
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    <span>{copied ? 'تم النسخ!' : 'نسخ الرابط'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setIsInviteModalOpen(false); setInviteResult(null); }}
                    className="action-btn"
                    style={{ minHeight: '44px' }}
                  >
                    إغلاق
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
