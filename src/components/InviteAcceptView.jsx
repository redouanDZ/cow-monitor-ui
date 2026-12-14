import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, UserPlus, Lock, User, Eye, EyeOff } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/useAuth';
import { useLanguage } from '../context/useLanguage';
import BrandLogo from './BrandLogo';

export default function InviteAcceptView({ onDone }) {
  const { isAuthenticated, checkAuth } = useAuth();
  const { dir, tr } = useLanguage();
  const [token] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('token') || '';
    } catch {
      return '';
    }
  });

  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [acceptedMsg, setAcceptedMsg] = useState('');

  useEffect(() => {
    let ignore = false;
    async function loadInvite() {
      if (!token) {
        setError(tr('رابط الدعوة غير مكتمل أو يفتقد رمز التحقق', 'Lien d’invitation incomplet ou jeton manquant'));
        setLoading(false);
        return;
      }
      const res = await api.previewInvitation(token);
      if (!ignore) {
        if (res && res.success && res.invitation) {
          setInvite(res.invitation);
        } else {
          setError(res?.error || tr('رابط الدعوة غير صالح أو منتهي الصلاحية', 'Lien d’invitation invalide ou expiré'));
        }
        setLoading(false);
      }
    }
    loadInvite();
    return () => {
      ignore = true;
    };
  }, [token, tr]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await api.acceptInvitation({
        token,
        name: name.trim() || undefined,
        password: password || undefined
      });
      if (res && res.success) {
        setAcceptedMsg(res.message || tr('تم تفعيل العضوية بنجاح! يمكنك الآن تسجيل الدخول.', 'Compte activé avec succès ! Vous pouvez maintenant vous connecter.'));
      } else {
        setError(res?.error || tr('تعذر قبول الدعوة', 'Impossible d’accepter l’invitation'));
      }
    } catch (err) {
      setError(err.message || tr('حدث خطأ أثناء قبول الدعوة', 'Erreur lors de l’acceptation de l’invitation'));
    } finally {
      setSubmitting(false);
    }
  };

  const goToLogin = async () => {
    try {
      window.history.replaceState({}, '', '/');
    } catch { }
    if (isAuthenticated && typeof checkAuth === 'function') {
      await checkAuth();
    }
    if (typeof onDone === 'function') {
      onDone();
    } else {
      window.location.href = '/';
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--bg-app)',
      padding: '20px',
      direction: dir
    }}>
      <div className="glass-card" style={{ width: '100%', maxWidth: '460px', padding: '32px' }}>
        <div style={{ textAlign: 'center', marginBottom: '22px' }}>
          <div style={{ display: 'inline-flex', justifyContent: 'center', marginBottom: '12px' }}>
            <BrandLogo variant="mark" size={60} label="" />
          </div>
          <h1 style={{ fontSize: '22px', fontWeight: '800', margin: '0 0 6px 0' }}>
            {tr('دعوة انضمام إلى BOVIMOOVE', 'Invitation à rejoindre BOVIMOOVE')}
          </h1>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>
            {tr('تفعيل العضوية والوصول إلى بيانات المزرعة', 'Activation du compte et accès aux données de la ferme')}
          </p>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)' }}>
            {tr('جاري التحقق من رابط الدعوة...', 'Vérification du lien d’invitation...')}
          </div>
        ) : acceptedMsg ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', textAlign: 'center' }}>
            <div style={{
              padding: '14px',
              borderRadius: '12px',
              background: 'var(--success-light)',
              border: '1px solid var(--success-border)',
              color: 'var(--success-text)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              fontWeight: '700',
              fontSize: '14px'
            }}>
              <CheckCircle2 size={20} />
              <span>{acceptedMsg}</span>
            </div>
            <button type="button" onClick={goToLogin} className="action-btn action-btn-primary" style={{ minHeight: '44px' }}>
              {tr('الانتقال لتسجيل الدخول', 'Aller à la connexion')}
            </button>
          </div>
        ) : error && !invite ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{
              padding: '14px',
              borderRadius: '12px',
              background: 'var(--critical-light)',
              border: '1px solid var(--critical-border)',
              color: 'var(--critical-text)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '13px',
              fontWeight: '600'
            }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
            <button type="button" onClick={goToLogin} className="action-btn" style={{ minHeight: '44px' }}>
              {tr('العودة إلى صفحة الدخول', 'Retour à la connexion')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{
              padding: '12px 14px',
              borderRadius: '10px',
              background: 'var(--surface-subtle)',
              border: '1px solid var(--border-card)',
              fontSize: '13px'
            }}>
              <div>{tr('المزرعة:', 'Ferme :')} <strong>{invite?.farmName}</strong></div>
              <div style={{ marginTop: '4px' }}>{tr('البريد المدعو:', 'E-mail invité :')} <strong dir="ltr">{invite?.email}</strong></div>
              <div style={{ marginTop: '4px' }}>{tr('الدور الممنوح:', 'Rôle attribué :')} <strong>{invite?.role}</strong></div>
            </div>

            {error && (
              <div style={{
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'var(--critical-light)',
                border: '1px solid var(--critical-border)',
                color: 'var(--critical-text)',
                fontSize: '13px',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label htmlFor="invite-accept-name" className="modal-field-label">
                {tr('الاسم الكامل (مطلوب للحسابات الجديدة)', 'Nom complet (requis pour un nouveau compte)')}
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="invite-accept-name"
                  type="text"
                  maxLength={100}
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={tr('الاسم الكامل', 'Nom complet')}
                  style={{ width: '100%', paddingRight: '38px' }}
                />
                <User size={16} style={{ position: 'absolute', right: '12px', top: '14px', color: 'var(--text-dim)' }} />
              </div>
            </div>

            <div>
              <label htmlFor="invite-accept-password" className="modal-field-label">
                {tr('كلمة المرور (10 أحرف على الأقل للحسابات الجديدة)', 'Mot de passe (10 caractères minimum pour les nouveaux comptes)')}
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="invite-accept-password"
                  type={showPassword ? 'text' : 'password'}
                  minLength={10}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  style={{ width: '100%', paddingRight: '38px', paddingLeft: '44px' }}
                />
                <Lock size={16} style={{ position: 'absolute', right: '12px', top: '14px', color: 'var(--text-dim)' }} />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? tr('إخفاء كلمة المرور', 'Masquer le mot de passe') : tr('إظهار كلمة المرور', 'Afficher le mot de passe')}
                  style={{
                    position: 'absolute',
                    left: '4px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-dim)',
                    minHeight: '40px',
                    minWidth: '40px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="action-btn action-btn-primary"
              style={{ minHeight: '46px' }}
            >
              <UserPlus size={18} />
              <span>{submitting ? tr('جاري تفعيل العضوية...', 'Activation de l’adhésion...') : tr('قبول الدعوة والانضمام', 'Accepter l’invitation et rejoindre')}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
