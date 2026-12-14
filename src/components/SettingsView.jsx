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
import { useLanguage } from '../context/useLanguage';
import { sound } from '../services/soundAlerts';
import { useModalAccessibility } from '../hooks/useModalAccessibility';

export default function SettingsView({ farmStats, onRefresh }) {
  const { role, activeFarm, activeFarmId, hasPermission } = useAuth();
  const { lang, dir, setLang, tr } = useLanguage();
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
      setErrorMsg(tr('عتبة إنذار الحمى يجب أن تكون قيمة صحيحة بين 38.0°C و 42.0°C', 'Le seuil de fièvre doit être compris entre 38.0°C et 42.0°C'));
      return;
    }

    if (isNaN(parsedActivity) || parsedActivity < 20 || parsedActivity > 250) {
      setErrorMsg(tr('عتبة انخفاض الحركة يجب أن تكون قيمة صحيحة بين 20 و 250', 'Le seuil d’activité doit être compris entre 20 et 250'));
      return;
    }

    if (!farmName.trim()) {
      setErrorMsg(tr('اسم المزرعة مطلوب ولا يمكن تركه فارغاً', 'Le nom de la ferme est requis'));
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
        setErrorMsg(res?.error || tr('تعذر حفظ الإعدادات في الخادم', 'Impossible d’enregistrer les paramètres sur le serveur'));
      }
    } catch (err) {
      setErrorMsg(err.message || tr('حدث خطأ أثناء حفظ الإعدادات', 'Erreur lors de l’enregistrement des paramètres'));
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
        setInviteError(res?.error || tr('تعذر إنشاء رابط الدعوة', 'Impossible de créer le lien d’invitation'));
      }
    } catch (err) {
      setInviteError(err.message || tr('حدث خطأ أثناء إرسال الدعوة', 'Erreur lors de l’envoi de l’invitation'));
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
      setInviteError(tr('تعذر النسخ التلقائي إلى الحافظة، يرجى النسخ يدوياً', 'Copie automatique impossible, veuillez copier manuellement'));
    }
  };

  const handleRoleChange = async (userId, newRole) => {
    try {
      const res = await api.updateMemberRole(userId, newRole);
      if (res && res.success) {
        setMembers(prev => prev.map(m => m.userId === userId ? { ...m, role: newRole } : m));
      } else {
        alert(res?.error || tr('تعذر تحديث دور العضو', 'Impossible de mettre à jour le rôle du membre'));
      }
    } catch (err) {
      alert(err.message || tr('خطأ أثناء تحديث الدور', 'Erreur lors de la mise à jour du rôle'));
    }
  };

  const handleRemoveMember = async (userId) => {
    if (!window.confirm(tr('هل أنت متأكد من رغبتك في إزالة هذا العضو من المزرعة؟', 'Êtes-vous sûr de vouloir retirer ce membre de la ferme ?'))) return;
    try {
      const res = await api.removeMember(userId);
      if (res && res.success) {
        setMembers(prev => prev.filter(m => m.userId !== userId));
      } else {
        alert(res?.error || tr('تعذر إزالة العضو', 'Impossible de retirer le membre'));
      }
    } catch (err) {
      alert(err.message || tr('خطأ أثناء حذف العضو', 'Erreur lors de la suppression du membre'));
    }
  };

  const getRoleBadge = (r) => {
    switch (r) {
      case 'owner':
        return <span style={{ background: 'var(--warning-light)', color: 'var(--warning-text)', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: '800' }}>{tr('مالك المزرعة', 'Propriétaire')}</span>;
      case 'vet':
        return <span style={{ background: 'var(--info-light)', color: 'var(--info-text)', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: '800' }}>{tr('طبيب بيطري', 'Vétérinaire')}</span>;
      case 'farmer':
      default:
        return <span style={{ background: 'var(--surface-subtle)', color: 'var(--text-muted)', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: '800' }}>{tr('مزارع ميداني', 'Éleveur')}</span>;
    }
  };

  return (
    <div className="content-body" style={{ maxWidth: '960px', direction: dir }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '14px' }}>
        <div>
          <h2 style={{ fontSize: '24px', fontWeight: '800', margin: 0 }}>{tr('إعدادات المنظومة والمزرعة', 'Paramètres de la ferme et du système')}</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            {activeFarm?.name || tr('مزرعة الأبقار', 'Ferme laitière')} • {activeFarm?.location || tr('المنطقة الزراعية', 'Zone agricole')}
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
            <span>{tr('عتبات التنبيه', 'Seuils d’alerte')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('preferences')}
            aria-pressed={activeSubTab === 'preferences'}
            className={`subtab-btn ${activeSubTab === 'preferences' ? 'active' : ''}`}
          >
            <Moon size={16} />
            <span>{tr('المظهر واللغة والصوت', 'Langue, Thème & Son')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('team')}
            aria-pressed={activeSubTab === 'team'}
            className={`subtab-btn ${activeSubTab === 'team' ? 'active' : ''}`}
          >
            <Users size={16} />
            <span>{tr('إدارة الفريق', 'Équipe')}</span>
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
              {tr(
                `دورك الحالي (${role === 'vet' ? 'طبيب بيطري' : 'مزارع'}) يتيح لك الاطلاع على العتبات فقط. تعديل الإعدادات متاح لمالك المزرعة حصراً.`,
                `Votre rôle actuel (${role === 'vet' ? 'Vétérinaire' : 'Éleveur'}) vous permet uniquement de consulter les seuils. La modification des paramètres est réservée au propriétaire de la ferme.`
              )}
            </div>
          )}

          <div>
            <h3 className="settings-section-title">{tr('بيانات المزرعة الرسمية', 'Informations de la ferme')}</h3>
            <div className="grid-2col">
              <div>
                <label htmlFor="settings-farm-name" className="settings-field-label">
                  {tr('اسم المزرعة', 'Nom de la ferme')}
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
                  {tr('الموقع الجغرافي', 'Localisation')}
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
            <h3 className="settings-section-title">{tr('عتبات الإنذار المبكر الحيوية', 'Seuils d’alerte biométrique')}</h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <label htmlFor="settings-fever-range" style={{ fontSize: '14px', fontWeight: '700' }}>
                    {tr('عتبة إنذار الحمى (الحرارة القصوى)', 'Seuil d’alerte fièvre (temp. max)')}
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
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{tr('المعدل الطبيعي للأبقار: 38.0°C إلى 39.2°C.', 'Plage normale chez la vache : 38,0 °C à 39,2 °C.')}</span>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <label htmlFor="settings-activity-range" style={{ fontSize: '14px', fontWeight: '700' }}>
                    {tr('عتبة انخفاض الحركة اليومي (الخمول الحركي)', 'Seuil d’activité minimale (léthargie)')}
                  </label>
                  <span style={{ fontWeight: 'bold', color: 'var(--warning)' }}>{activityThreshold} {tr('نقطة', 'pts')}</span>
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
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{tr('مؤشر الحركة الطبيعي للأبقار: 80 إلى 140 نقطة؛ الهبوط دون 60 يشير لخمول أو عرج.', 'Indice d’activité normal : 80 à 140 points ; une baisse sous 60 indique une léthargie ou une boiterie.')}</span>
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
                <span>{isSaving ? tr('جاري الحفظ...', 'Enregistrement...') : saved ? tr('تم الحفظ والتطبيق بنجاح!', 'Enregistré avec succès !') : tr('حفظ الإعدادات والعتبات', 'Enregistrer les paramètres')}</span>
              </button>
            </div>
          )}
        </form>
      )}

      {/* 2. Preferences SubTab: Language, Theme & Accessibility Alerts */}
      {activeSubTab === 'preferences' && (
        <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
          {/* Language Switcher */}
          <div>
            <h3 style={{ fontSize: '17px', fontWeight: '700', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>{tr('لغة التطبيق (العربية / الفرنسية)', 'Langue de l’application (AR / FR)')}</span>
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '14px' }}>
              {tr('اختر لغة الواجهة المفضلة لديك مع تبديل اتجاه الصفحة تلقائياً.', 'Choisissez la langue de l’interface avec bascule automatique RTL/LTR.')}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
              <button
                type="button"
                onClick={() => setLang('ar')}
                className={`action-btn settings-tab-btn ${lang === 'ar' ? 'action-btn-primary' : ''}`}
                style={{ border: lang === 'ar' ? '2px solid var(--primary)' : '1px solid var(--border-card)' }}
              >
                <div className="settings-tab-text">
                  <div className="settings-tab-title">العربية (AR)</div>
                  <div className="settings-tab-sub">واجهة عربية كاملة (RTL)</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setLang('fr')}
                className={`action-btn settings-tab-btn ${lang === 'fr' ? 'action-btn-primary' : ''}`}
                style={{ border: lang === 'fr' ? '2px solid var(--primary)' : '1px solid var(--border-card)' }}
              >
                <div className="settings-tab-text">
                  <div className="settings-tab-title">Français (FR)</div>
                  <div className="settings-tab-sub">Interface complète en français (LTR)</div>
                </div>
              </button>
            </div>
          </div>

          {/* Theme Switcher */}
          <div className="settings-divider-top">
            <h3 style={{ fontSize: '17px', fontWeight: '700', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sun size={20} color="var(--primary)" />
              <span>{tr('مظهر واجهة المستخدم (الوضع الفاتح / الداكن)', 'Thème de l’interface (Clair / Sombre)')}</span>
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px' }}>
              {tr('اختر الوضع الداكن لتوفير بطارية الجهاز أثناء العمل الليلي وتحقيق تباين مريح للعين (تباين 4.5:1 أو أعلى).', 'Choisissez le mode sombre pour le travail nocturne et un contraste confortable.')}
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
                  <div className="settings-tab-title">{tr('الوضع الفاتح (Light)', 'Mode Clair')}</div>
                  <div className="settings-tab-sub">{tr('سطوع واضح لأشعة الشمس المباشرة', 'Lisibilité optimale en plein soleil')}</div>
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
                  <div className="settings-tab-title">{tr('الوضع الداكن (Dark)', 'Mode Sombre')}</div>
                  <div className="settings-tab-sub">{tr('خلفية معتمة مريحة للرؤية الليلية', 'Confort visuel nocturne')}</div>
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
                  <div className="settings-tab-title">{tr('تلقائي حسب نظام الجهاز', 'Système (Auto)')}</div>
                  <div className="settings-tab-sub">{tr('التكيف مع إعدادات هاتف أو حاسوب المربي', 'Suit les préférences de l’appareil')}</div>
                </div>
              </button>
            </div>
          </div>

          {/* Sound & Haptic Alerts Switcher */}
          <div className="settings-divider-top">
            <h3 style={{ fontSize: '17px', fontWeight: '700', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Volume2 size={20} color="var(--primary)" />
              <span>{tr('تنبيهات الصوت والاهتزاز الحسي (Haptics)', 'Alertes sonores et vibrations')}</span>
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px' }}>
              {tr('تخصيص ردود الفعل السمعية والحركية عند رصد إنذار حرج من الطوق (كالحمى أو الشياع الشديد).', 'Personnaliser les alertes audio/haptiques lors d’une alerte critique.')}
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '16px' }}>
              <button
                type="button"
                onClick={() => handleSoundModeChange('all')}
                className={`action-btn settings-tab-btn ${soundMode === 'all' ? 'action-btn-primary' : ''}`}
              >
                <Volume2 size={18} />
                <div className="settings-tab-text">
                  <div className="settings-tab-title">{tr('صوت مع اهتزاز كامل', 'Son + Vibration')}</div>
                  <div className="settings-tab-sub">{tr('نغمة صوتية واهتزاز متكرر للتنبيهات الحرجة', 'Bip sonore et vibration pour alertes critiques')}</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSoundModeChange('vibrate_only')}
                className={`action-btn settings-tab-btn ${soundMode === 'vibrate_only' ? 'action-btn-primary' : ''}`}
              >
                <Vibrate size={18} />
                <div className="settings-tab-text">
                  <div className="settings-tab-title">{tr('اهتزاز حسي فقط (صامت)', 'Vibration seule')}</div>
                  <div className="settings-tab-sub">{tr('بدون رنين صوتي مع اهتزاز مادي للموبايل', 'Sans sonnerie, vibration mobile')}</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSoundModeChange('muted')}
                className={`action-btn settings-tab-btn ${soundMode === 'muted' ? 'action-btn-primary' : ''}`}
              >
                <VolumeX size={18} />
                <div className="settings-tab-text">
                  <div className="settings-tab-title">{tr('كتم كامل للتنبيهات', 'Muet')}</div>
                  <div className="settings-tab-sub">{tr('إيقاف الصوت والاهتزاز والاعتماد على الشاشة', 'Notifications visuelles uniquement')}</div>
                </div>
              </button>
            </div>

            {/* Test Alert Button */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', background: 'var(--surface-subtle)', borderRadius: '12px', border: '1px solid var(--border-card)' }}>
              <div>
                <strong style={{ fontSize: '13px', display: 'block' }}>{tr('اختبار نغمة واهتزاز التنبيه الحرج', 'Tester l’alerte critique')}</strong>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{tr('يُشغّل النغمة والاهتزاز الآن وفق النمط المختار للتأكد من فاعلية الإشعار.', 'Joue le son et la vibration selon le mode choisi.')}</span>
              </div>
              <button
                type="button"
                onClick={handleTestAlert}
                className="action-btn"
                aria-label={tr('اختبار صوت واهتزاز التنبيه الحرج', 'Tester le son d’alerte')}
                style={{
                  minHeight: '44px',
                  padding: '8px 18px',
                  fontWeight: '700',
                  color: 'var(--critical)',
                  border: '1px solid var(--critical-border)',
                  background: testAlertPlaying ? 'var(--critical-light)' : 'var(--bg-card)'
                }}
              >
                {testAlertPlaying ? tr('جاري الإطلاق...', 'Lecture...') : tr('اختبار النغمة الآن', 'Tester maintenant')}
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
                <h3 style={{ fontSize: '17px', fontWeight: '700', margin: 0 }}>{tr('أعضاء فريق العمل في المزرعة', 'Membres de l’équipe')}</h3>
                <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  {tr('الأطباء البيطريون والمزارعون المعتمدون للوصول إلى بيانات هذه المزرعة', 'Vétérinaires et éleveurs autorisés à accéder à cette ferme')}
                </p>
              </div>

              {canManageTeam && (
                <button
                  type="button"
                  onClick={() => setIsInviteModalOpen(true)}
                  className="action-btn action-btn-primary"
                  aria-label={tr('دعوة عضو جديد للمزرعة', 'Inviter un membre')}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', padding: '8px 16px', minHeight: '44px' }}
                >
                  <UserPlus size={16} />
                  <span>{tr('دعوة عضو جديد', 'Inviter un membre')}</span>
                </button>
              )}
            </div>

            {/* Members Table */}
            <div style={{ overflowX: 'auto' }}>
              <table className="custom-table responsive-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'start' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-card)', color: 'var(--text-dim)', fontSize: '12px' }}>
                    <th className="settings-table-cell">{tr('العضو', 'Membre')}</th>
                    <th className="settings-table-cell">{tr('البريد الإلكتروني', 'E-mail')}</th>
                    <th className="settings-table-cell">{tr('الدور الحالي', 'Rôle')}</th>
                    <th className="settings-table-cell">{tr('تاريخ الانضمام', 'Date d’ajout')}</th>
                    {canManageTeam && <th className="settings-table-cell">{tr('الإجراءات', 'Actions')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {members.map(m => (
                    <tr key={m.userId} style={{ borderBottom: '1px solid var(--border-subtle)', fontSize: '13px' }}>
                      <td data-label={tr('العضو', 'Membre')} className="settings-table-cell font-bold">
                        {m.name}
                      </td>
                      <td data-label={tr('البريد الإلكتروني', 'E-mail')} className="settings-table-cell text-muted">
                        {m.email}
                      </td>
                      <td data-label={tr('الدور الحالي', 'Rôle actuel')} className="settings-table-cell">
                        {canManageTeam ? (
                          <select
                            value={m.role}
                            onChange={(e) => handleRoleChange(m.userId, e.target.value)}
                            aria-label={`${tr('تغيير دور العضو', 'Changer le rôle du membre')} ${m.name}`}
                            style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border-card)', fontSize: '12px', fontWeight: '700', minHeight: '38px' }}
                          >
                            <option value="owner">{tr('مالك المزرعة (Owner)', 'Propriétaire de la ferme (Owner)')}</option>
                            <option value="vet">{tr('طبيب بيطري (Vet)', 'Vétérinaire (Vet)')}</option>
                            <option value="farmer">{tr('مزارع (Farmer)', 'Éleveur (Farmer)')}</option>
                          </select>
                        ) : (
                          getRoleBadge(m.role)
                        )}
                      </td>
                      <td data-label={tr('تاريخ الانضمام', 'Date d’ajout')} className="settings-table-cell text-dim" style={{ fontSize: '12px' }}>
                        {m.joinedAt ? m.joinedAt.split(' ')[0] : tr('سابقاً', 'Auparavant')}
                      </td>
                      {canManageTeam && (
                        <td data-label={tr('الإجراءات', 'Actions')} className="settings-table-cell">
                          <button
                            type="button"
                            onClick={() => handleRemoveMember(m.userId)}
                            aria-label={`${tr('إزالة العضو', 'Retirer le membre')} ${m.name}`}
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
            style={{ maxWidth: '480px', direction: dir }}
          >
            <h3 id="invite-modal-title" style={{ fontSize: '18px', fontWeight: '800', marginBottom: '8px' }}>
              {tr('دعوة عضو جديد للمزرعة', 'Inviter un nouveau membre')}
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '20px' }}>
              {tr('سيتم إنشاء رابط دعوة آمن ومشفر صالح لمدة 72 ساعة، يمكنك مشاركته مع العضو عبر واتساب أو البريد.', 'Un lien d’invitation sécurisé valable 72h sera généré pour partage.')}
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
                    {tr('البريد الإلكتروني للعضو', 'E-mail du membre')}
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
                    {tr('الدور والصلاحيات', 'Rôle et permissions')}
                  </label>
                  <select
                    id="invite-role-select"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="w-full"
                  >
                    <option value="farmer">{tr('مزارع ميداني (عرض القطيع، تسجيل بقرة، تأكيد التنبيهات)', 'Éleveur de terrain (voir le troupeau, enregistrer une vache, confirmer les alertes)')}</option>
                    <option value="vet">{tr('طبيب بيطري (تشخيصات، خطط علاج، مراجعة التحليلات الحيوية)', 'Vétérinaire (diagnostics, plans de traitement, revue des analyses biologiques)')}</option>
                    <option value="owner">{tr('مالك مزرعة (إدارة الفريق، الأجهزة، وتعديل إعدادات المزرعة)', 'Propriétaire (gestion de l’équipe, des appareils et des paramètres de la ferme)')}</option>
                  </select>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                  <button
                    type="button"
                    onClick={() => { setIsInviteModalOpen(false); setInviteResult(null); }}
                    className="action-btn"
                    style={{ minHeight: '44px' }}
                  >
                    {tr('إلغاء', 'Annuler')}
                  </button>
                  <button
                    type="submit"
                    className="action-btn action-btn-primary"
                    style={{ minHeight: '44px', fontWeight: '800' }}
                  >
                    {tr('توليد رابط الدعوة', 'Générer le lien d’invitation')}
                  </button>
                </div>
              </form>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ padding: '14px', borderRadius: '12px', background: 'var(--success-light)', border: '1px solid var(--success-border)', color: 'var(--success-text)', fontSize: '13px', fontWeight: '600' }}>
                  {tr('تم إنشاء رابط الدعوة بنجاح! انسخ الرابط وأرسله للعضو.', 'Lien d’invitation créé ! Copiez-le et envoyez-le au membre.')}
                </div>

                <div style={{ position: 'relative' }}>
                  <label htmlFor="invite-generated-link" className="sr-only">{tr('رابط الدعوة المولد', 'Lien d’invitation généré')}</label>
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
                    aria-label={tr('نسخ رابط الدعوة إلى الحافظة', 'Copier le lien d’invitation dans le presse-papiers')}
                    style={{ minHeight: '44px' }}
                  >
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    <span>{copied ? tr('تم النسخ!', 'Copié !') : tr('نسخ الرابط', 'Copier le lien')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setIsInviteModalOpen(false); setInviteResult(null); }}
                    className="action-btn"
                    style={{ minHeight: '44px' }}
                  >
                    {tr('إغلاق', 'Fermer')}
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
