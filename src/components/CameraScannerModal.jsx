import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { X, Camera, AlertCircle, CheckCircle2 } from 'lucide-react';
import { sound } from '../services/soundAlerts';
import { useModalAccessibility } from '../hooks/useModalAccessibility';
import { useLanguage } from '../context/useLanguage';

export default function CameraScannerModal({ onClose, cows, onSelectCow }) {
  const { dir, tr } = useLanguage();
  const modalRef = useRef(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [notFoundMsg, setNotFoundMsg] = useState(null);
  const [scannedResult, setScannedResult] = useState(null);
  const scannerRef = useRef(null);
  const isStoppingRef = useRef(false);
  const isSelectingRef = useRef(false);
  const selectTimeoutRef = useRef(null);
  const notFoundTimeoutRef = useRef(null);
  const cowsRef = useRef(cows);
  const onCloseRef = useRef(onClose);
  const onSelectCowRef = useRef(onSelectCow);

  useEffect(() => {
    cowsRef.current = cows;
  }, [cows]);

  useEffect(() => {
    onCloseRef.current = onClose;
    onSelectCowRef.current = onSelectCow;
  }, [onClose, onSelectCow]);

  const safeStopScanner = useCallback(async () => {
    if (scannerRef.current && !isStoppingRef.current) {
      isStoppingRef.current = true;
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch (err) {
        console.warn('Scanner stop warning:', err);
      } finally {
        scannerRef.current = null;
        isStoppingRef.current = false;
      }
    }
  }, []);

  const handleClose = useCallback(async () => {
    if (selectTimeoutRef.current) {
      clearTimeout(selectTimeoutRef.current);
      selectTimeoutRef.current = null;
    }
    if (notFoundTimeoutRef.current) {
      clearTimeout(notFoundTimeoutRef.current);
      notFoundTimeoutRef.current = null;
    }
    await safeStopScanner();
    if (onCloseRef.current) onCloseRef.current();
  }, [safeStopScanner]);

  useModalAccessibility({ isOpen: true, onClose: handleClose, modalRef });

  const handleTagDetected = useCallback((rawText) => {
    if (isSelectingRef.current) return;

    const trimmed = String(rawText || '').trim();
    const digitsOnly = trimmed.replace(/\D/g, '');
    const list = cowsRef.current || [];
    const foundCow = list.find(c => {
      const tag = String(c.tagNumber || '').trim();
      if (!tag) return false;
      return tag.toLowerCase() === trimmed.toLowerCase() || (digitsOnly && tag === digitsOnly);
    });

    sound.playScanBeep();
    setScannedResult(rawText);
    setNotFoundMsg(null);

    if (foundCow) {
      isSelectingRef.current = true;
      selectTimeoutRef.current = setTimeout(async () => {
        await safeStopScanner();
        if (onSelectCowRef.current) onSelectCowRef.current(foundCow);
        if (onCloseRef.current) onCloseRef.current();
      }, 700);
    } else {
      // In-UI notification instead of blocking alert()
      setNotFoundMsg(tr(
        `تم مسح الكود: "${rawText}"، لكن لم يتم العثور على بقرة مسجلة بهذا الرقم.`,
        `Code scanné : « ${rawText} », aucune vache trouvée avec ce numéro.`
      ));
      if (notFoundTimeoutRef.current) clearTimeout(notFoundTimeoutRef.current);
      notFoundTimeoutRef.current = setTimeout(() => setNotFoundMsg(null), 5000);
    }
  }, [safeStopScanner, tr]);

  useEffect(() => {
    const readerId = "cow-qr-reader";
    let html5QrCode = null;
    let isCancelled = false;

    async function startScanner() {
      try {
        html5QrCode = new Html5Qrcode(readerId);
        scannerRef.current = html5QrCode;

        const config = {
          fps: 10,
          qrbox: { width: 250, height: 250 },
          aspectRatio: 1.0
        };

        await html5QrCode.start(
          { facingMode: "environment" },
          config,
          (decodedText) => {
            if (!isCancelled) handleTagDetected(decodedText);
          },
          () => {}
        );

        // If modal unmounted/closed while start() was awaiting camera permission, stop the stream immediately
        if (isCancelled) {
          try {
            if (html5QrCode.isScanning) {
              await html5QrCode.stop();
            }
            html5QrCode.clear();
          } catch {
            // ignore cleanup errors
          } finally {
            scannerRef.current = null;
          }
        }
      } catch (err) {
        if (!isCancelled) {
          console.warn("Camera start failed, showing fallback:", err);
          setErrorMsg(tr(
            "تعذر فتح الكاميرا (يرجى السماح بالوصول للكاميرا أو استخدام الاختيار السريع أدناه).",
            "Impossible d’ouvrir la caméra (autorisez l’accès ou utilisez la sélection rapide ci-dessous)."
          ));
        }
      }
    }

    startScanner();

    return () => {
      isCancelled = true;
      isSelectingRef.current = false;
      if (selectTimeoutRef.current) clearTimeout(selectTimeoutRef.current);
      if (notFoundTimeoutRef.current) clearTimeout(notFoundTimeoutRef.current);
      safeStopScanner();
    };
  }, [handleTagDetected, safeStopScanner, tr]);

  const handleManualSelect = async (cow) => {
    if (selectTimeoutRef.current) {
      clearTimeout(selectTimeoutRef.current);
      selectTimeoutRef.current = null;
    }
    if (notFoundTimeoutRef.current) {
      clearTimeout(notFoundTimeoutRef.current);
      notFoundTimeoutRef.current = null;
    }
    sound.playScanBeep();
    await safeStopScanner();
    onSelectCow(cow);
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={handleClose} style={{ zIndex: 9999 }}>
      <div 
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="camera-scanner-title"
        className="modal-content" 
        onClick={(e) => e.stopPropagation()} 
        style={{ maxWidth: '480px', textAlign: 'center', padding: '24px', direction: dir }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--primary)' }}>
            <Camera size={22} />
            <h3 id="camera-scanner-title" style={{ fontSize: '18px', fontWeight: '800', color: 'var(--text-main)', margin: 0 }}>
              {tr('ماسح قرط البقرة الميداني (QR / Barcode)', 'Scanner de boucle (QR / Code-barres)')}
            </h3>
          </div>
          <button 
            type="button"
            onClick={handleClose} 
            className="action-btn" 
            aria-label={tr('إغلاق النافذة', 'Fermer')}
            style={{ minHeight: '44px', minWidth: '44px', padding: '10px' }}
          >
            <X size={20} />
          </button>
        </div>

        <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px' }}>
          {tr('وجّه كاميرا الهاتف نحو قرط أذن البقرة لمسح الرمز وفتح ملفها الحيوي 360° فوراً.', 'Pointez la caméra vers la boucle pour ouvrir instantanément la fiche 360°.')}
        </p>

        {/* Camera Video Viewport */}
        <div style={{
          position: 'relative',
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
          background: 'var(--surface-viewport)',
          minHeight: '260px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: 'inset 0 0 20px rgba(0,0,0,0.6)'
        }}>
          <div id="cow-qr-reader" style={{ width: '100%' }}></div>

          {scannedResult && (
            <div style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              background: 'var(--status-ok-solid)',
              color: 'var(--ink-on-solid)',
              padding: '12px 24px',
              borderRadius: '24px',
              fontWeight: 'bold',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: '0 8px 25px rgba(0,0,0,0.3)',
              zIndex: 10
            }}>
              <CheckCircle2 size={20} />
              <span>{tr('تم التعرف:', 'Identifié :')} {scannedResult}</span>
            </div>
          )}
        </div>

        {/* In-UI Notification for Unrecognized Tags (Replaces alert()) */}
        {notFoundMsg && (
          <div style={{
            marginTop: '16px',
            padding: '12px',
            background: 'var(--status-warn-bg)',
            border: '1px solid var(--status-warn-border)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--status-warn-text)',
            fontSize: '13px',
            fontWeight: '600',
            textAlign: 'right',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{notFoundMsg}</span>
          </div>
        )}

        {/* Camera Permission / Error message */}
        {errorMsg && (
          <div style={{
            marginTop: '16px',
            padding: '12px',
            background: 'var(--status-critical-bg)',
            border: '1px solid var(--status-critical-border)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--status-critical-text)',
            fontSize: '12px',
            textAlign: 'right',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Quick Fallback Tags Picker */}
        <div style={{ marginTop: '20px', borderTop: '1px solid var(--border)', paddingTop: '16px' }}>
          <div style={{ fontSize: '12px', fontWeight: '700', color: 'var(--ink-dim)', marginBottom: '10px' }}>
            {tr('أو اختر بقرة من الحظيرة مباشرة للمعاينة:', 'Ou sélectionnez directement une vache :')}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center' }}>
            {cows.slice(0, 5).map(cow => (
              <button
                key={cow.id}
                onClick={() => handleManualSelect(cow)}
                className="action-btn"
                style={{
                  fontSize: '12px',
                  fontWeight: 'bold',
                  background: cow.status === 'treatment' ? 'var(--status-critical-bg)' : (cow.status === 'estrus' ? 'var(--status-warn-bg)' : 'var(--surface-subtle)'),
                  color: cow.status === 'treatment' ? 'var(--status-critical-text)' : (cow.status === 'estrus' ? 'var(--status-warn-text)' : 'var(--ink)'),
                  borderColor: cow.status === 'treatment' ? 'var(--status-critical-border)' : (cow.status === 'estrus' ? 'var(--status-warn-border)' : 'var(--border)'),
                  padding: '6px 12px'
                }}
              >
                #{cow.tagNumber} ({cow.name})
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
