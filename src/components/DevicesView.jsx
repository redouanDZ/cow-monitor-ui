import React, { useState, useRef, useEffect } from 'react';
import {
  Cpu,
  Radio,
  Battery,
  Plus,
  RotateCw,
  Wifi,
  Copy,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/useAuth';
import { useLanguage } from '../context/useLanguage';

export default function DevicesView({ devices = [], onAddCowClick, onRefresh }) {
  const { hasPermission } = useAuth();
  const { tr } = useLanguage();
  const canAddCow = hasPermission('add_cow');
  const canPairCollar = hasPermission('pair_collar');

  const [refreshing, setRefreshing] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState({});
  const [copiedField, setCopiedField] = useState('');
  const [rotatingId, setRotatingId] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);
  const timersRef = useRef([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach((id) => clearTimeout(id));
  }, []);

  const onlineCount = devices.filter((d) => d.status === 'online').length;
  const offlineCount = devices.filter((d) => d.status === 'offline').length;
  const standbyCount = Math.max(0, devices.length - onlineCount - offlineCount);
  const lowBatteryCount = devices.filter(
    (d) => typeof d.battery === 'number' && d.battery < 20
  ).length;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (onRefresh) {
        await onRefresh();
      }
    } finally {
      const id = setTimeout(() => setRefreshing(false), 400);
      timersRef.current.push(id);
    }
  };

  const handleCopy = async (value, fieldKey) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(fieldKey);
      const id = setTimeout(() => {
        setCopiedField((prev) => (prev === fieldKey ? '' : prev));
      }, 1800);
      timersRef.current.push(id);
    } catch {
      setActionMessage({ type: 'error', text: tr('تعذر النسخ التلقائي، يرجى النسخ يدوياً', 'Copie automatique impossible, copiez manuellement') });
    }
  };

  const toggleReveal = (id) => {
    setRevealedKeys((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleRotateSecret = async (device) => {
    if (!canPairCollar || rotatingId) return;
    const displayId = device.deviceId || device.id;
    const confirmed = window.confirm(
      tr(
        `هل تريد توليد مفتاح سري جديد للطوق ${displayId}؟ سيتوقف المفتاح القديم عن العمل حتى يتم تحديث كود ESP32.`,
        `Générer une nouvelle clé secrète pour le collier ${displayId} ? L’ancienne clé cessera de fonctionner jusqu’à mise à jour du firmware ESP32.`
      )
    );
    if (!confirmed) return;

    setRotatingId(device.id);
    setActionMessage(null);
    try {
      const res = await api.rotateDeviceSecret(device.id);
      if (res && res.success) {
        setRevealedKeys((prev) => ({ ...prev, [device.id]: true }));
        setActionMessage({
          type: 'success',
          text: tr(`تم تحديث المفتاح السري للطوق ${displayId} بنجاح`, `Clé secrète du collier ${displayId} mise à jour`)
        });
        if (onRefresh) {
          await onRefresh();
        }
      } else {
        setActionMessage({
          type: 'error',
          text: res?.error || tr('تعذر تدوير المفتاح السري للطوق', 'Impossible de renouveler la clé du collier')
        });
      }
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err.message || tr('حدث خطأ أثناء تدوير المفتاح', 'Erreur lors du renouvellement de la clé')
      });
    } finally {
      setRotatingId(null);
    }
  };

  return (
    <div className="content-body">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h2 style={{ fontSize: '24px', fontWeight: '800' }}>{tr('أسطول أطواق التتبع ومستشعرات ESP32', 'Flotte de colliers et capteurs ESP32')}</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            {tr('إدارة حالة العتاد، فحص البطاريات، واستخراج معرّفات الربط (deviceId و secretKey)', 'État matériel, niveau de batterie et identifiants d’appairage (deviceId / secretKey)')}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleRefresh}
            className="action-btn"
            aria-label={tr('فحص إشارات الأطواق الآن', 'Vérifier les signaux maintenant')}
            style={{ minHeight: '44px' }}
          >
            <RotateCw size={16} className={refreshing ? 'spin-icon' : ''} />
            <span>{tr('فحص الإشارات الآن', 'Actualiser signaux')}</span>
          </button>
          {(canAddCow || canPairCollar) && (
            <button
              type="button"
              onClick={() => onAddCowClick && onAddCowClick()}
              className="action-btn action-btn-primary"
              aria-label={tr('ربط طوق ESP32 جديد', 'Associer un nouveau collier ESP32')}
              style={{ minHeight: '44px' }}
            >
              <Plus size={16} />
              <span>{tr('ربط طوق ESP32 جديد', 'Associer collier ESP32')}</span>
            </button>
          )}
        </div>
      </div>

      {actionMessage && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-sm)',
            background: actionMessage.type === 'error' ? 'var(--critical-light)' : 'var(--primary-light)',
            border: `1px solid ${actionMessage.type === 'error' ? 'var(--critical-border)' : 'var(--primary)'}`,
            color: actionMessage.type === 'error' ? 'var(--critical-text)' : 'var(--primary)',
            fontSize: '13px',
            fontWeight: '600'
          }}
        >
          {actionMessage.text}
        </div>
      )}

      {/* Fleet Stats Overview */}
      <div className="metrics-grid">
        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('الأطواق النشطة المتصلة', 'Colliers actifs connectés')}</h4>
            <div className="metric-value" style={{ color: 'var(--primary)' }}>{onlineCount}</div>
            <div className="metric-sub">{tr(`من إجمالي ${devices.length} طوق مسجل`, `sur ${devices.length} collier(s) enregistré(s)`)}</div>
          </div>
          <div className="metric-icon-box" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>
            <Radio size={24} />
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('أطواق في وضع الاستعداد / منقطعة', 'En veille / Hors ligne')}</h4>
            <div className="metric-value">{standbyCount + offlineCount}</div>
            <div className="metric-sub">{tr(`استعداد: ${standbyCount} | منقطعة: ${offlineCount}`, `Veille : ${standbyCount} | Hors ligne : ${offlineCount}`)}</div>
          </div>
          <div className="metric-icon-box" style={{ background: 'var(--icon-neutral-bg)', color: 'var(--icon-neutral)' }}>
            <Cpu size={24} />
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-info">
            <h4>{tr('بطاريات تتطلب شحن', 'Batteries faibles')}</h4>
            <div className="metric-value" style={{ color: 'var(--warning)' }}>{lowBatteryCount}</div>
            <div className="metric-sub">{tr('أقل من 20% شحن', 'Moins de 20% de charge')}</div>
          </div>
          <div className="metric-icon-box" style={{ background: 'var(--warning-light)', color: 'var(--warning)' }}>
            <Battery size={24} />
          </div>
        </div>
      </div>

      {/* Devices Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: '16px' }}>
        {devices.map((device) => {
          const collarId = device.deviceId || device.id;
          const macLabel = device.macAddress || device.mac || tr('غير مسجل', 'Non renseignée');
          const rssiLabel = device.rssi !== undefined && device.rssi !== null
            ? `${device.rssi} dBm`
            : (device.signal || tr('غير متاح', 'N/D'));
          const batteryVal = (device.battery !== undefined && device.battery !== null) ? device.battery : null;
          const cowLabel = device.assignedCowTag
            ? `${device.assignedCowTag}${device.assignedCowName ? ` (${device.assignedCowName})` : ''}`
            : (device.cowTag || tr('غير مقترنة', 'Non associée'));
          const isRevealed = Boolean(revealedKeys[device.id]);

          return (
            <div
              key={device.id}
              className="glass-card"
              style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                  <Cpu size={22} color="var(--primary)" style={{ flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <h3
                      style={{
                        fontSize: '16px',
                        fontWeight: 'bold',
                        fontFamily: 'var(--font-latin)',
                        wordBreak: 'break-word'
                      }}
                    >
                      {collarId}
                    </h3>
                    <div
                      style={{
                        fontSize: '11px',
                        color: 'var(--text-dim)',
                        fontFamily: 'var(--font-latin)',
                        wordBreak: 'break-word'
                      }}
                    >
                      MAC: {macLabel}
                    </div>
                  </div>
                </div>
                <span
                  className="badge"
                  style={{
                    background: device.status === 'online'
                      ? 'var(--primary-light)'
                      : device.status === 'offline'
                        ? 'var(--critical-light)'
                        : 'var(--surface-subtle)',
                    color: device.status === 'online'
                      ? 'var(--primary)'
                      : device.status === 'offline'
                        ? 'var(--critical)'
                        : 'var(--text-muted)',
                    flexShrink: 0
                  }}
                >
                  {device.status === 'online' ? tr('متصل وبث حي', 'En ligne') : device.status === 'offline' ? tr('منقطع', 'Hors ligne') : tr('استعداد', 'En veille')}
                </span>
              </div>

              <div style={{ fontSize: '13px', background: 'var(--surface-subtle)', padding: '10px', borderRadius: 'var(--radius-sm)' }}>
                <div>{tr('البقرة المقترنة:', 'Vache associée :')} <strong>{cowLabel}</strong></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Wifi size={14} color="var(--primary)" /> {tr('الإشارة:', 'Signal :')} {rssiLabel}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: batteryVal !== null && batteryVal < 20 ? 'var(--warning)' : 'inherit' }}>
                    <Battery size={14} /> {batteryVal !== null ? `${batteryVal}%` : '—'}
                  </span>
                </div>
              </div>

              {/* ESP32 Credentials Box */}
              <div
                style={{
                  fontSize: '12px',
                  background: 'var(--surface-subtle)',
                  border: '1px solid var(--border-subtle)',
                  padding: '10px',
                  borderRadius: 'var(--radius-sm)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  minWidth: 0
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)', fontWeight: '700' }}>deviceId:</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                    <code
                      style={{
                        fontFamily: 'var(--font-latin)',
                        fontSize: '12px',
                        direction: 'ltr',
                        wordBreak: 'break-all'
                      }}
                    >
                      {collarId}
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopy(collarId, `id-${device.id}`)}
                      className="action-btn"
                      aria-label={`${tr('نسخ deviceId للطوق', 'Copier le deviceId du collier')} ${collarId}`}
                      style={{ padding: '4px 8px', minHeight: '32px', minWidth: '32px' }}
                    >
                      {copiedField === `id-${device.id}` ? <Check size={14} color="var(--primary)" /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>

                {canPairCollar && device.secretKey && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-muted)', fontWeight: '700' }}>
                        <KeyRound size={13} /> secretKey:
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button
                          type="button"
                          onClick={() => toggleReveal(device.id)}
                          className="action-btn"
                          aria-label={isRevealed ? tr('إخفاء المفتاح السري', 'Masquer la clé secrète') : tr('إظهار المفتاح السري', 'Afficher la clé secrète')}
                          style={{ padding: '4px 8px', minHeight: '32px', minWidth: '32px' }}
                        >
                          {isRevealed ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopy(device.secretKey, `key-${device.id}`)}
                          className="action-btn"
                          aria-label={`${tr('نسخ secretKey للطوق', 'Copier la secretKey du collier')} ${collarId}`}
                          style={{ padding: '4px 8px', minHeight: '32px', minWidth: '32px' }}
                        >
                          {copiedField === `key-${device.id}` ? <Check size={14} color="var(--primary)" /> : <Copy size={14} />}
                        </button>
                        {canPairCollar && (
                          <button
                            type="button"
                            onClick={() => handleRotateSecret(device)}
                            disabled={rotatingId === device.id}
                            className="action-btn"
                            aria-label={`${tr('توليد مفتاح جديد للطوق', 'Générer une nouvelle clé pour le collier')} ${collarId}`}
                            title={tr('توليد مفتاح سري جديد', 'Générer une nouvelle clé secrète')}
                            style={{ padding: '4px 8px', minHeight: '32px', minWidth: '32px' }}
                          >
                            <RefreshCw size={14} className={rotatingId === device.id ? 'spin-icon' : ''} />
                          </button>
                        )}
                      </div>
                    </div>
                    <code
                      style={{
                        fontFamily: 'var(--font-latin)',
                        fontSize: '11px',
                        direction: 'ltr',
                        textAlign: 'left',
                        wordBreak: 'break-all',
                        overflowWrap: 'anywhere',
                        color: isRevealed ? 'var(--text-main)' : 'var(--text-dim)',
                        background: 'var(--bg-card)',
                        padding: '6px 8px',
                        borderRadius: '4px'
                      }}
                    >
                      {isRevealed
                        ? device.secretKey
                        : `${device.secretKey.slice(0, 6)}••••••••••••••••••••••••${device.secretKey.slice(-4)}`}
                    </code>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--text-dim)', gap: '8px', flexWrap: 'wrap' }}>
                <span>{tr('إصدار الفيرموير:', 'Firmware :')} {device.firmware || 'v2.1-wifi-mqtt'}</span>
                <span>{tr('آخر اتصال:', 'Dernière vue :')} {device.lastSeen || device.lastPing || tr('منذ دقيقة', 'il y a 1 min')}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
