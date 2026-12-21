import React, { useState } from 'react';
import { Lock, Mail, Eye, EyeOff, LogIn, AlertCircle, ShieldCheck, Languages } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useLanguage } from '../context/useLanguage';
import BrandLogo from './BrandLogo';

export default function LoginView() {
  const { login } = useAuth();
  const { lang, dir, toggleLang, tr } = useLanguage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email || !password) {
      setError(tr('يرجى إدخال البريد الإلكتروني وكلمة المرور', 'Veuillez saisir votre e-mail et votre mot de passe'));
      return;
    }

    try {
      setLoading(true);
      setError('');
      const res = await login(email, password);
      if (!res.success) {
        setError(res.error || tr('البريد الإلكتروني أو كلمة المرور غير صحيحة', 'E-mail ou mot de passe incorrect'));
      }
    } catch {
      setError(tr('حدث خطأ أثناء محاولة تسجيل الدخول', 'Erreur lors de la tentative de connexion'));
    } finally {
      setLoading(false);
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
      <div style={{
        width: '100%',
        maxWidth: '440px',
        background: 'var(--bg-card)',
        borderRadius: '24px',
        padding: '36px 32px',
        boxShadow: 'var(--shadow-lg)',
        border: '1px solid var(--border-card)',
        position: 'relative'
      }}>
        <button
          type="button"
          onClick={toggleLang}
          className="action-btn"
          aria-label={tr('تبديل اللغة إلى الفرنسية', 'Passer en arabe')}
          style={{
            position: 'absolute',
            top: '16px',
            insetInlineEnd: '16px',
            minHeight: '36px',
            padding: '6px 12px',
            fontSize: '12px',
            fontWeight: '800',
            fontFamily: 'var(--font-latin)',
            gap: '6px'
          }}
        >
          <Languages size={15} />
          <span>{lang === 'ar' ? 'FR' : 'AR'}</span>
        </button>

        {/* Brand Header */}
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <h1 style={{ margin: '0 0 10px 0', display: 'flex', justifyContent: 'center' }}>
            <BrandLogo variant="lockup" size={74} wordmarkWidth={210} label="BOVIMOOVE" />
          </h1>
          <p style={{ fontSize: '13px', color: 'var(--text-dim)', margin: 0, fontWeight: '600' }}>
            {tr('منظومة الرعاية الذكية والمراقبة الحيوية لقطعان الأبقار', 'Système intelligent de surveillance biométrique du troupeau')}
          </p>
        </div>

        {/* Error Alert */}
        {error && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 14px',
            borderRadius: '12px',
            background: 'var(--critical-light)',
            border: '1px solid var(--critical-border)',
            color: 'var(--critical-text)',
            fontSize: '13px',
            fontWeight: '600',
            marginBottom: '20px'
          }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div>
            <label htmlFor="login-email" style={{ display: 'block', fontSize: '13px', fontWeight: '700', color: 'var(--text-muted)', marginBottom: '8px' }}>
              {tr('البريد الإلكتروني', 'Adresse e-mail')}
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="login-email"
                name="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="example@farm.com"
                autoComplete="username"
                spellCheck={false}
                enterKeyHint="next"
                required
                style={{
                  width: '100%',
                  padding: lang === 'fr' ? '12px 14px 12px 44px' : '12px 44px 12px 14px',
                  borderRadius: '12px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-input)',
                  color: 'var(--text-main)',
                  fontSize: '14px',
                  outline: 'none',
                  transition: 'all 0.2s',
                  direction: 'ltr',
                  textAlign: lang === 'fr' ? 'left' : 'right'
                }}
              />
              <Mail size={18} color="var(--text-dim)" style={{ position: 'absolute', insetInlineStart: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
            </div>
          </div>

          <div>
            <label htmlFor="login-password" style={{ display: 'block', fontSize: '13px', fontWeight: '700', color: 'var(--text-muted)', marginBottom: '8px' }}>
              {tr('كلمة المرور', 'Mot de passe')}
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                autoComplete="current-password"
                enterKeyHint="done"
                required
                style={{
                  width: '100%',
                  padding: lang === 'fr' ? '12px 56px 12px 44px' : '12px 44px 12px 56px',
                  borderRadius: '12px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-input)',
                  color: 'var(--text-main)',
                  fontSize: '14px',
                  outline: 'none',
                  transition: 'all 0.2s',
                  direction: 'ltr',
                  textAlign: lang === 'fr' ? 'left' : 'right'
                }}
              />
              <Lock size={18} color="var(--text-dim)" style={{ position: 'absolute', insetInlineStart: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? tr('إخفاء كلمة المرور', 'Masquer le mot de passe') : tr('إظهار كلمة المرور', 'Afficher le mot de passe')}
                style={{
                  position: 'absolute',
                  insetInlineEnd: '8px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-dim)',
                  minHeight: '44px',
                  minWidth: '44px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              padding: '13px',
              borderRadius: '14px',
              background: 'linear-gradient(135deg, var(--primary) 0%, var(--success) 100%)',
              color: 'var(--on-accent)',
              border: 'none',
              fontSize: '15px',
              fontWeight: '800',
              cursor: loading ? 'not-allowed' : 'pointer',
              boxShadow: '0 6px 14px rgba(16, 185, 129, 0.3)',
              marginTop: '6px',
              opacity: loading ? 0.7 : 1
            }}
          >
            <LogIn size={18} />
            <span>{loading ? tr('جاري التحقق والمصادقة...', 'Vérification en cours...') : tr('دخول إلى المنظومة', 'Se connecter')}</span>
          </button>
        </form>

        <div style={{ marginTop: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', color: 'var(--text-dim)', fontSize: '11px' }}>
          <ShieldCheck size={14} color="var(--primary)" />
          <span>{tr('محمي بتشفير scrypt وكوكيز HTTP-Only الآمنة ضد CSRF', 'Protégé par scrypt et cookies HTTP-Only anti-CSRF')}</span>
        </div>
      </div>
    </div>
  );
}

