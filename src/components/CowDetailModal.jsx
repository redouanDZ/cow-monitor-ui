import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Radio, 
  Battery, 
  Thermometer, 
  Activity, 
  Send,
  AlertTriangle, 
  Heart,
  Check,
  HelpCircle
} from 'lucide-react';

import { api } from '../services/api';
import { useAuth } from '../context/useAuth';
import { useLanguage } from '../context/useLanguage';
import { useModalAccessibility } from '../hooks/useModalAccessibility';

const EVENT_TYPE_LABELS = {
  estrus: { ar: 'شياع / شبق (Estrus)', fr: 'Chaleurs (Estrus)' },
  mastitis: { ar: 'التهاب الضرع (Mastitis)', fr: 'Mammite (Mastitis)' },
  fever: { ar: 'حمى أو وعكة صحية (Fever)', fr: 'Fièvre (Fever)' },
  lameness: { ar: 'عرج أو إصابة حوافر (Lameness)', fr: 'Boiterie (Lameness)' },
  calving: { ar: 'ولادة / مخاض (Calving)', fr: 'Vêlage (Calving)' },
  other: { ar: 'أعراض أو حالة أخرى (Other)', fr: 'Autre symptôme (Other)' }
};

export default function CowDetailModal({ cow, onClose, onRefresh }) {
  const { hasPermission } = useAuth();
  const { dir, tr, tStatus, tLabel, tLastCheck } = useLanguage();
  const canReviewClinical = hasPermission('review_alerts_and_events');
  const canWriteNotes = hasPermission('write_medical_notes');

  const modalRef = useRef(null);
  useModalAccessibility({ isOpen: true, onClose, modalRef });

  const [activeTab, setActiveTab] = useState('telemetry'); // 'telemetry' | 'health' | 'clinical_history' | 'notes'
  const [detailedCow, setDetailedCow] = useState(cow);
  const [noteText, setNoteText] = useState('');
  const [notes, setNotes] = useState(cow?.notes || []);

  // Clinical & Breeding Data
  const [manualEvents, setManualEvents] = useState([]);
  const [inseminations, setInseminations] = useState([]);

  // Form toggles
  const [showEventForm, setShowEventForm] = useState(false);
  const [eventFormData, setEventFormData] = useState({
    eventType: 'estrus',
    occurredAt: '',
    notes: ''
  });
  const [isSubmittingEvent, setIsSubmittingEvent] = useState(false);

  const [showInsemForm, setShowInsemForm] = useState(false);
  const [insemFormData, setInsemFormData] = useState({
    inseminatedAt: '',
    notes: ''
  });
  const [isSubmittingInsem, setIsSubmittingInsem] = useState(false);
  const [actionError, setActionError] = useState('');

  // Fetch cow details and history on cow change
  useEffect(() => {
    let ignore = false;
    async function initCowData() {
      if (!cow?.id) return;
      try {
        const [cDetails, cEvents, cInsems] = await Promise.all([
          api.getCowDetails(cow.id),
          api.getManualEvents(cow.id),
          api.getInseminations(cow.id)
        ]);
        if (!ignore) {
          if (cDetails) {
            setDetailedCow(cDetails);
            if (cDetails.notes) setNotes(cDetails.notes);
          }
          if (cEvents) setManualEvents(cEvents);
          if (cInsems) setInseminations(cInsems);
        }
      } catch (err) {
        console.warn('Failed loading cow clinical history:', err);
      }
    }

    initCowData();
    return () => {
      ignore = true;
    };
  }, [cow?.id]);

  // Refresh cow clinical data after user actions
  const refreshCowData = async () => {
    if (!cow?.id) return;
    try {
      const [cDetails, cEvents, cInsems] = await Promise.all([
        api.getCowDetails(cow.id),
        api.getManualEvents(cow.id),
        api.getInseminations(cow.id)
      ]);
      if (cDetails) {
        setDetailedCow(cDetails);
        if (cDetails.notes) setNotes(cDetails.notes);
      }
      if (cEvents) setManualEvents(cEvents);
      if (cInsems) setInseminations(cInsems);
    } catch (err) {
      console.warn('Failed reloading cow clinical history:', err);
    }
  };

  if (!cow) return null;
  const currentCow = (detailedCow && detailedCow.id === cow.id)
    ? {
        ...detailedCow,
        ...cow,
        history: detailedCow.history ?? cow.history,
        notes: detailedCow.notes ?? cow.notes,
        aiPredictions: detailedCow.aiPredictions ?? cow.aiPredictions
      }
    : cow;

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    setActionError('');
    const res = await api.addCowNote(cow.id, { text: noteText.trim() });
    if (res && res.success) {
      setNoteText('');
      await refreshCowData();
    } else {
      setActionError(res?.error || tr('تعذر حفظ الملاحظة الطبية', 'Impossible d’enregistrer la note'));
    }
  };

  const handleRecordManualEvent = async (e) => {
    e.preventDefault();
    setActionError('');
    try {
      setIsSubmittingEvent(true);
      const res = await api.recordManualEvent({
        cowId: cow.id,
        eventType: eventFormData.eventType,
        occurredAt: eventFormData.occurredAt,
        notes: eventFormData.notes
      });

      if (res && res.success) {
        setShowEventForm(false);
        setEventFormData({ eventType: 'estrus', occurredAt: '', notes: '' });
        await refreshCowData();
        setActiveTab('clinical_history');
      } else {
        setActionError(res?.error || tr('تعذر تسجيل الحدث السريري', 'Impossible d’enregistrer l’événement'));
      }
    } catch (err) {
      setActionError(tr('تعذر تسجيل الحدث: ', 'Erreur événement : ') + err.message);
    } finally {
      setIsSubmittingEvent(false);
    }
  };

  const handleRecordInsemination = async (e) => {
    e.preventDefault();
    setActionError('');
    try {
      setIsSubmittingInsem(true);
      const res = await api.recordInsemination({
        cowId: cow.id,
        inseminatedAt: insemFormData.inseminatedAt || new Date().toISOString(),
        notes: insemFormData.notes
      });

      if (res && res.success) {
        setShowInsemForm(false);
        setInsemFormData({ inseminatedAt: '', notes: '' });
        await refreshCowData();
        setActiveTab('clinical_history');
      } else {
        setActionError(res?.error || tr('تعذر تسجيل عملية التلقيح', 'Impossible d’enregistrer l’insémination'));
      }
    } catch (err) {
      setActionError(tr('تعذر تسجيل التلقيح: ', 'Erreur insémination : ') + err.message);
    } finally {
      setIsSubmittingInsem(false);
    }
  };

  const handleConfirmPregnancy = async (insemId, confirmedStatus) => {
    setActionError('');
    try {
      const res = await api.confirmPregnancy(insemId, confirmedStatus, confirmedStatus === 1 ? 'مؤكد بالسائل المخبري/السونار' : 'عدم ثبوت الحمل');
      if (res && res.success) {
        await refreshCowData();
        if (typeof onRefresh === 'function') await onRefresh();
      } else {
        setActionError(res?.error || tr('تعذر تحديث حالة الحمل', 'Impossible de mettre à jour la gestation'));
      }
    } catch (err) {
      setActionError(tr('تعذر تأكيد الحمل: ', 'Erreur confirmation gestation : ') + err.message);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose} style={{ direction: dir }}>
      <div 
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cow-detail-title"
        className="modal-content" 
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '850px', width: '95%', maxHeight: '90vh', overflowY: 'auto' }}
      >
        {/* Modal Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-card)', paddingBottom: '16px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div dir="ltr" style={{
              minWidth: '68px',
              height: '48px',
              padding: '0 10px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--surface-subtle)',
              border: '1px solid var(--border-strong)',
              color: 'var(--ink)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '15px',
              fontWeight: '800',
              fontFamily: 'var(--font-latin)',
              whiteSpace: 'nowrap'
            }}>
              #{currentCow.tagNumber}
            </div>
            <div>
              <h2 id="cow-detail-title" style={{ fontSize: '20px', fontWeight: '800' }}>{currentCow.name} ({tr('ملف البقرة السريري 360°', 'Fiche clinique 360°')})</h2>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                {tLabel(currentCow.breed)} | {tLabel(currentCow.group)} | {tr('الحالة:', 'Statut :')} <strong>{tStatus(currentCow.status, currentCow.statusLabel)}</strong>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="action-btn" aria-label={tr('إغلاق النافذة', 'Fermer')} style={{ minHeight: '44px', minWidth: '44px', padding: '10px' }}>
            <X size={20} />
          </button>
        </div>

        {actionError && (
          <div style={{
            marginBottom: '14px',
            padding: '10px 14px',
            borderRadius: '8px',
            background: 'var(--critical-light)',
            border: '1px solid var(--critical-border)',
            color: 'var(--critical-text)',
            fontSize: '13px',
            fontWeight: '700'
          }}>
            {actionError}
          </div>
        )}

        {/* Quick Ground Truth & Clinical Action Buttons (Vet / Owner only) */}
        {canReviewClinical && (
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '16px', background: 'var(--surface-subtle)', padding: '12px', borderRadius: '10px', border: '1px solid var(--border-card)' }}>
            <button
              onClick={() => { setShowEventForm(!showEventForm); setShowInsemForm(false); }}
              className="action-btn"
              aria-label={tr('تسجيل حدث لم يكتشفه النظام', 'Enregistrer un événement non détecté par le système')}
              style={{
                minHeight: '44px',
                padding: '10px 16px',
                fontSize: '13px',
                fontWeight: '700',
                background: showEventForm ? 'var(--status-critical-solid)' : 'var(--surface)',
                borderColor: showEventForm ? 'var(--status-critical-solid)' : 'var(--border-strong)',
                color: showEventForm ? 'var(--ink-on-solid)' : 'var(--status-critical-text)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <AlertTriangle size={17} />
              <span>{tr('تسجيل حدث لم يكتشفه النظام (حالة فائتة)', 'Déclarer un événement manqué')}</span>
            </button>

            <button
              onClick={() => { setShowInsemForm(!showInsemForm); setShowEventForm(false); }}
              className="action-btn"
              aria-label={tr('تسجيل تلقيح اصطناعي', 'Enregistrer une insémination')}
              style={{
                minHeight: '44px',
                padding: '10px 16px',
                fontSize: '13px',
                fontWeight: '700',
                background: showInsemForm ? 'var(--status-warn-solid)' : 'var(--surface)',
                borderColor: showInsemForm ? 'var(--status-warn-solid)' : 'var(--border-strong)',
                color: showInsemForm ? 'var(--ink-on-solid)' : 'var(--ink)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Heart size={17} color={showInsemForm ? 'var(--ink-on-solid)' : 'var(--status-warn)'} />
              <span>{tr('تسجيل تلقيح اصطناعي', 'Enregistrer insémination (IA)')}</span>
            </button>
          </div>
        )}

        {/* Inline Form: Record Missed Event */}
        {showEventForm && (
          <form onSubmit={handleRecordManualEvent} style={{ padding: '16px', background: 'var(--status-critical-bg)', border: '1.5px solid var(--status-critical-border)', borderRadius: '10px', marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '14px', color: 'var(--critical)' }}>{tr('تسجيل حدث سريري فائت (الحقيقة المرجعية Ground Truth لحساب الحساسية)', 'Événement clinique manqué (Vérité terrain)')}</strong>
              <button type="button" onClick={() => setShowEventForm(false)} aria-label={tr('إلغاء نموذج الحدث الفائت', 'Annuler')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '10px' }}>
              <div>
                <label htmlFor="missed-event-type" className="modal-field-label">{tr('نوع الحدث:', 'Type d’événement :')}</label>
                <select
                  id="missed-event-type"
                  value={eventFormData.eventType}
                  onChange={(e) => setEventFormData({ ...eventFormData, eventType: e.target.value })}
                  aria-label={tr('نوع الحدث الفائت', 'Type')}
                  className="modal-form-control"
                >
                  {Object.entries(EVENT_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{tr(v.ar, v.fr)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="missed-event-time" className="modal-field-label">{tr('تاريخ ووقت الحدوث:', 'Date et heure :')}</label>
                <input
                  id="missed-event-time"
                  type="datetime-local"
                  value={eventFormData.occurredAt}
                  onChange={(e) => setEventFormData({ ...eventFormData, occurredAt: e.target.value })}
                  aria-label={tr('وقت حدوث الحالة', 'Date/heure')}
                  className="modal-form-control"
                />
              </div>
            </div>
            <div>
              <label htmlFor="missed-event-notes" className="modal-field-label">{tr('ملاحظات الفحص السريري:', 'Observations cliniques :')}</label>
              <input
                id="missed-event-notes"
                type="text"
                placeholder={tr('أعراض واضحة، حرارة مقاسة يدوياً، ملاحظة بصرية...', 'Symptômes observés, prise manuelle de température...')}
                value={eventFormData.notes}
                onChange={(e) => setEventFormData({ ...eventFormData, notes: e.target.value })}
                aria-label={tr('ملاحظات الحدث', 'Notes')}
                className="modal-form-control"
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" onClick={() => setShowEventForm(false)} className="action-btn" style={{ minHeight: '44px' }}>{tr('إلغاء', 'Annuler')}</button>
              <button type="submit" disabled={isSubmittingEvent} className="action-btn action-btn-primary" style={{ minHeight: '44px', background: 'var(--critical)', borderColor: 'var(--critical)' }}>
                {isSubmittingEvent ? tr('جاري الحفظ...', 'Enregistrement...') : tr('حفظ واحتساب المطابقة التلقائية', 'Enregistrer')}
              </button>
            </div>
          </form>
        )}

        {/* Inline Form: Record Insemination */}
        {showInsemForm && (
          <form onSubmit={handleRecordInsemination} style={{ padding: '16px', background: 'var(--status-warn-bg)', border: '1.5px solid var(--status-warn-border)', borderRadius: '10px', marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '14px', color: 'var(--warning-text)' }}>{tr('تسجيل عملية تلقيح اصطناعي جديدة', 'Nouvelle insémination artificielle')}</strong>
              <button type="button" onClick={() => setShowInsemForm(false)} aria-label={tr('إلغاء نموذج التلقيح', 'Annuler')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '10px' }}>
              <div>
                <label htmlFor="insem-time" className="modal-field-label">{tr('تاريخ وتوقيت التلقيح:', 'Date et heure d’IA :')}</label>
                <input
                  id="insem-time"
                  type="datetime-local"
                  value={insemFormData.inseminatedAt}
                  onChange={(e) => setInsemFormData({ ...insemFormData, inseminatedAt: e.target.value })}
                  aria-label={tr('تاريخ التلقيح', 'Date IA')}
                  className="modal-form-control"
                />
              </div>
              <div>
                <label htmlFor="insem-details" className="modal-field-label">{tr('تفاصيل السائل المنوي / القشة:', 'Détails semence / paillette :')}</label>
                <input
                  id="insem-details"
                  type="text"
                  placeholder={tr('رقم الطلوقة، المصدر، الملقح...', 'Taureau, lot, inséminateur...')}
                  value={insemFormData.notes}
                  onChange={(e) => setInsemFormData({ ...insemFormData, notes: e.target.value })}
                  aria-label={tr('تفاصيل السائل المنوي', 'Détails IA')}
                  className="modal-form-control"
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" onClick={() => setShowInsemForm(false)} className="action-btn" style={{ minHeight: '44px' }}>{tr('إلغاء', 'Annuler')}</button>
              <button type="submit" disabled={isSubmittingInsem} className="action-btn action-btn-primary" style={{ minHeight: '44px', background: 'var(--warning)', borderColor: 'var(--warning)' }}>
                {isSubmittingInsem ? tr('جاري الحفظ...', 'Enregistrement...') : tr('حفظ سجل التلقيح', 'Enregistrer l’IA')}
              </button>
            </div>
          </form>
        )}

        {/* Modal Tabs */}
        <div className="filter-pill-group" style={{ marginBottom: '20px', flexWrap: 'wrap', background: 'var(--surface-subtle)' }}>
          <button 
            onClick={() => setActiveTab('telemetry')} 
            className={`filter-pill-btn ${activeTab === 'telemetry' ? 'active' : ''}`}
            aria-label={tr('عرض المؤشرات الحيوية', 'Télémétrie')}
          >
            {tr('المؤشرات الحيوية والـ ESP32', 'Télémétrie ESP32')}
          </button>
          <button 
            onClick={() => setActiveTab('health')} 
            className={`filter-pill-btn ${activeTab === 'health' ? 'active' : ''}`}
            aria-label={tr('عرض الخصوبة والتشخيص الذكي', 'Fertilité & IA')}
          >
            {tr('الخصوبة والتشخيص الذكي', 'Fertilité & Diagnostics IA')}
          </button>
          <button 
            onClick={() => setActiveTab('clinical_history')} 
            className={`filter-pill-btn ${activeTab === 'clinical_history' ? 'active' : ''}`}
            aria-label={tr('عرض السجل السريري والتلقيح', 'Historique clinique')}
          >
            {tr('سجل المراجعات والتلقيح', 'Suivi clinique & IA')} ({manualEvents.length + inseminations.length})
          </button>
          <button 
            onClick={() => setActiveTab('notes')} 
            className={`filter-pill-btn ${activeTab === 'notes' ? 'active' : ''}`}
            aria-label={tr('عرض الملاحظات', 'Notes')}
          >
            {tr('الملاحظات الطبية', 'Notes vétérinaires')} ({notes.length})
          </button>
        </div>

        {/* Tab 1: Telemetry */}
        {activeTab === 'telemetry' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '12px' }}>
              <div className="cow-metric-box">
                <Thermometer size={20} color={currentCow.temperature > 39.3 ? 'var(--status-critical)' : 'var(--ink-muted)'} className="cow-metric-icon" />
                <div className="cow-metric-label">{tr('حرارة الجسم (MLX90614)', 'Temp. corps (MLX90614)')}</div>
                <div className="cow-metric-val" style={{ color: currentCow.temperature > 39.3 ? 'var(--status-critical)' : 'var(--ink)' }}>{currentCow.temperature}°C</div>
              </div>

              <div className="cow-metric-box">
                <Thermometer size={20} color="var(--ink-muted)" className="cow-metric-icon" />
                <div className="cow-metric-label">{tr('حرارة المسبار (DS18B20)', 'Sonde DS18B20')}</div>
                <div className="cow-metric-val">
                  {currentCow.ambientTemperature !== undefined && currentCow.ambientTemperature !== null
                    ? `${currentCow.ambientTemperature}°C`
                    : '—'}
                </div>
              </div>

              <div className="cow-metric-box">
                <Activity size={20} color={currentCow.activityIndex >= 200 ? 'var(--status-warn)' : currentCow.activityIndex <= 60 ? 'var(--status-critical)' : 'var(--ink-muted)'} className="cow-metric-icon" />
                <div className="cow-metric-label">{tr('مؤشر الحركة', 'Activité')}</div>
                <div className="cow-metric-val" style={{ color: currentCow.activityIndex >= 200 ? 'var(--status-warn-text)' : currentCow.activityIndex <= 60 ? 'var(--status-critical)' : 'var(--ink)' }}>{currentCow.activityIndex ?? '—'}</div>
              </div>

              <div className="cow-metric-box">
                <Radio size={20} color={currentCow.signalRssi < -85 ? 'var(--status-warn)' : 'var(--ink-muted)'} className="cow-metric-icon" />
                <div className="cow-metric-label">{tr('إشارة Wi-Fi / MQTT', 'Signal Wi-Fi / MQTT')}</div>
                <div className="cow-metric-val" style={{ color: currentCow.signalRssi < -85 ? 'var(--status-warn-text)' : 'var(--ink)' }}>{currentCow.signalRssi} dBm</div>
              </div>

              <div className="cow-metric-box">
                <Battery size={20} color={currentCow.collarBattery < 20 ? 'var(--status-critical)' : 'var(--ink-muted)'} className="cow-metric-icon" />
                <div className="cow-metric-label">{tr('بطارية الطوق', 'Batterie')}</div>
                <div className="cow-metric-val" style={{ color: currentCow.collarBattery < 20 ? 'var(--status-critical)' : 'var(--ink)' }}>{currentCow.collarBattery}%</div>
              </div>
            </div>

            <div className="glass-card" style={{ padding: '16px' }}>
              <h4 style={{ fontSize: '15px', fontWeight: '800', marginBottom: '8px' }}>{tr('حالة الربط والاتصال', 'État de connexion')}</h4>
              <p style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                {tr('معرف الطوق:', 'ID Collier :')} <strong style={{ color: 'var(--ink)' }}>{currentCow.deviceId}</strong> | {tr('آخر تحديث:', 'Dernière mise à jour :')} {tLastCheck(currentCow.lastCheck)}
              </p>
            </div>

            {Array.isArray(currentCow.history) && currentCow.history.length > 0 && (
              <div className="glass-card" style={{ padding: '16px' }}>
                <h4 style={{ fontSize: '15px', fontWeight: '800', marginBottom: '10px' }}>{tr('سجل القراءات الأخيرة (24 ساعة)', 'Historique récent (24h)')}</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px' }}>
                  {currentCow.history.slice(-6).map((pt, idx) => (
                    <div key={idx} className="stat-mini-box" style={{ fontSize: '12px' }}>
                      <div style={{ fontWeight: '800', color: 'var(--ink)' }}>{pt.time}</div>
                      <div style={{ color: pt.temp > 39.3 ? 'var(--status-critical)' : 'var(--ink)', fontWeight: '700', marginTop: '2px' }}>{pt.temp}°C{pt.ambientTemp != null ? ` / ${pt.ambientTemp}°C` : ''}</div>
                      <div style={{ color: 'var(--ink-muted)' }}>{tr('حركة:', 'Activité :')} {pt.activity ?? '—'}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Health & AI Predictions */}
        {activeTab === 'health' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="glass-card" style={{ padding: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h4 style={{ fontSize: '15px', fontWeight: '800' }}>{tr('مؤشر الخصوبة وكشف الشبق', 'Indice de fertilité & chaleurs')}</h4>
                <span style={{ fontSize: '18px', fontWeight: '900', color: currentCow.estrusProbability > 60 ? 'var(--warning)' : 'var(--primary)' }}>
                  {currentCow.aiPredictions?.estrus?.estrusProbability ?? currentCow.estrusProbability}%
                </span>
              </div>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '6px' }}>
                {currentCow.aiPredictions?.estrus?.inseminationWindow?.recommendedTiming ||
                  (currentCow.estrusProbability > 60
                    ? tr('جاهزة للتلقيح (ذروة الحركة والنشاط مع ارتفاع طفيف بالحرارة)', 'Prête pour insémination (pic d’activité)')
                    : tr('مرحلة مستقرة خارج فترة الشياع النشط.', 'Phase stable hors période de chaleurs.'))}
              </p>
            </div>

            {currentCow.aiPredictions?.healthRisk && (
              <div className="glass-card" style={{ padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 style={{ fontSize: '15px', fontWeight: '800' }}>{tr('تقييم المخاطر الصحية (Mastitis / SARA)', 'Évaluation des risques sanitaires')}</h4>
                  <span style={{ fontSize: '16px', fontWeight: '900', color: currentCow.aiPredictions.healthRisk.riskScore >= 40 ? 'var(--critical)' : 'var(--primary)' }}>
                    {currentCow.aiPredictions.healthRisk.riskScore}/100 ({currentCow.aiPredictions.healthRisk.riskLevel})
                  </span>
                </div>
                <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '6px' }}>
                  {currentCow.aiPredictions.healthRisk.suspectedDisease} — {currentCow.aiPredictions.healthRisk.recommendedAction}
                </p>
              </div>
            )}

            {currentCow.aiPredictions?.lameness && (
              <div className="glass-card" style={{ padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 style={{ fontSize: '15px', fontWeight: '800' }}>{tr('تقييم الحركة والحوافر (Lameness)', 'Locomotion & Boiterie')}</h4>
                  <span style={{ fontSize: '15px', fontWeight: '800', color: currentCow.aiPredictions.lameness.isLame ? 'var(--warning)' : 'var(--primary)' }}>
                    {currentCow.aiPredictions.lameness.severityLabel}
                  </span>
                </div>
                <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '6px' }}>
                  {currentCow.aiPredictions.lameness.actionAdvice}
                </p>
              </div>
            )}

            {currentCow.aiPredictions?.calving && (
              <div className="glass-card" style={{ padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 style={{ fontSize: '15px', fontWeight: '800' }}>{tr('مؤشر التنبؤ بالولادة (Calving)', 'Prédiction de vêlage')}</h4>
                  <span style={{ fontSize: '14px', fontWeight: '800', color: currentCow.aiPredictions.calving.isCalvingImminent ? 'var(--critical)' : 'var(--text-muted)' }}>
                    {currentCow.aiPredictions.calving.status}
                  </span>
                </div>
                {currentCow.aiPredictions.calving.advice && (
                  <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '6px' }}>
                    {currentCow.aiPredictions.calving.advice}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Clinical & Insemination History (Requested Feature) */}
        {activeTab === 'clinical_history' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Section A: Inseminations and Pregnancy Confirmation */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <h4 style={{ fontSize: '15px', fontWeight: '800', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Heart size={16} color="var(--ink-muted)" />
                  <span>{tr('سجل عمليات التلقيح الاصطناعي', 'Historique des inséminations')} ({inseminations.length})</span>
                </h4>
              </div>

              {inseminations.length === 0 ? (
                <div style={{ padding: '16px', background: 'var(--surface-subtle)', borderRadius: '8px', textAlign: 'center', fontSize: '13px', color: 'var(--ink-muted)' }}>
                  {tr('لم يتم تسجيل عمليات تلقيح لهذه البقرة حتى الآن. استخدم زر "تسجيل تلقيح" أعلاه عند إجراء التلقيح.', 'Aucune insémination enregistrée pour cette vache.')}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {inseminations.map(insem => (
                    <div 
                      key={insem.id}
                      style={{
                        padding: '14px',
                        background: 'var(--surface-subtle)',
                        borderRadius: '10px',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px'
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <strong style={{ fontSize: '14px' }}>{tr('تلقيح بتاريخ:', 'IA le :')} {insem.inseminatedAt}</strong>
                          <span style={{
                            fontSize: '11.5px',
                            fontWeight: '800',
                            padding: '2px 8px',
                            borderRadius: '12px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            background: insem.pregnancyConfirmed === 1 ? 'var(--status-ok-bg)' : insem.pregnancyConfirmed === 0 ? 'var(--status-critical-bg)' : 'var(--status-warn-bg)',
                            color: insem.pregnancyConfirmed === 1 ? 'var(--status-ok-text)' : insem.pregnancyConfirmed === 0 ? 'var(--status-critical-text)' : 'var(--status-warn-text)'
                          }}>
                            {insem.pregnancyConfirmed === 1
                              ? <><Check size={12} /><span>{tr('حامل (مؤكد)', 'Gestante (confirmée)')}</span></>
                              : insem.pregnancyConfirmed === 0
                                ? <><X size={12} /><span>{tr('غير حامل', 'Non gestante')}</span></>
                                : <><HelpCircle size={12} /><span>{tr('بانتظار نتيجة الفحص', 'En attente de diagnostic')}</span></>}
                          </span>
                        </div>
                        {insem.notes && (
                          <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)', marginTop: '4px' }}>
                            {tr('ملاحظات:', 'Notes :')} {insem.notes}
                          </div>
                        )}
                        {insem.confirmedAt && (
                          <div style={{ fontSize: '11px', color: 'var(--ink-dim)', marginTop: '2px' }}>
                            {tr('تاريخ فحص الحمل:', 'Date de confirmation :')} {insem.confirmedAt}
                          </div>
                        )}
                      </div>

                      {/* Pregnancy Outcome Confirm Buttons (Vet / Owner only) */}
                      {canReviewClinical && (
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            onClick={() => handleConfirmPregnancy(insem.id, 1)}
                            aria-label={tr('تأكيد الحمل إيجابي', 'Confirmer gestation')}
                            style={{
                              minHeight: '44px',
                              padding: '6px 14px',
                              borderRadius: '6px',
                              border: insem.pregnancyConfirmed === 1 ? '1px solid var(--status-ok-solid)' : '1px solid var(--border-strong)',
                              background: insem.pregnancyConfirmed === 1 ? 'var(--status-ok-solid)' : 'var(--surface)',
                              color: insem.pregnancyConfirmed === 1 ? 'var(--ink-on-solid)' : 'var(--status-ok-text)',
                              cursor: 'pointer',
                              fontSize: '12px',
                              fontWeight: '700',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            <Check size={14} />
                            <span>{tr('حامل', 'Gestante')}</span>
                          </button>
                          <button
                            onClick={() => handleConfirmPregnancy(insem.id, 0)}
                            aria-label={tr('توثيق عدم ثبوت الحمل', 'Marquer non gestante')}
                            style={{
                              minHeight: '44px',
                              padding: '6px 14px',
                              borderRadius: '6px',
                              border: insem.pregnancyConfirmed === 0 ? '1px solid var(--status-critical-solid)' : '1px solid var(--border-strong)',
                              background: insem.pregnancyConfirmed === 0 ? 'var(--status-critical-solid)' : 'var(--surface)',
                              color: insem.pregnancyConfirmed === 0 ? 'var(--ink-on-solid)' : 'var(--status-critical-text)',
                              cursor: 'pointer',
                              fontSize: '12px',
                              fontWeight: '700',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            <X size={14} />
                            <span>{tr('غير حامل', 'Vide')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section B: Missed Clinical Events */}
            <div style={{ marginTop: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <h4 style={{ fontSize: '15px', fontWeight: '800', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <AlertTriangle size={16} color="var(--ink-muted)" />
                  <span>{tr('الأحداث السريرية المسجلة يدوياً', 'Événements cliniques manuels')} ({manualEvents.length})</span>
                </h4>
              </div>

              {manualEvents.length === 0 ? (
                <div style={{ padding: '16px', background: 'var(--surface-subtle)', borderRadius: '8px', textAlign: 'center', fontSize: '13px', color: 'var(--ink-muted)' }}>
                  {tr('لا توجد أحداث يدوية مسجلة لهذه البقرة.', 'Aucun événement manuel enregistré.')}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {manualEvents.map(evt => {
                    const evtLabelObj = EVENT_TYPE_LABELS[evt.eventType];
                    const evtLabel = evtLabelObj ? tr(evtLabelObj.ar, evtLabelObj.fr) : evt.eventType;
                    return (
                    <div 
                      key={evt.id}
                      style={{
                        padding: '12px 16px',
                        background: 'var(--surface-subtle)',
                        borderRadius: '10px',
                        border: '1px solid var(--border)'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <div>
                          <strong>{evtLabel}</strong>
                          <span style={{ fontSize: '12px', color: 'var(--ink-muted)', marginInlineStart: '8px' }}>
                            ({evt.occurredAt})
                          </span>
                        </div>
                        <span style={{
                          fontSize: '11.5px',
                          fontWeight: '800',
                          padding: '2px 8px',
                          borderRadius: '10px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          background: evt.detectedBySystem ? 'var(--status-ok-bg)' : 'var(--status-critical-bg)',
                          color: evt.detectedBySystem ? 'var(--status-ok-text)' : 'var(--status-critical-text)'
                        }}>
                          {evt.detectedBySystem
                            ? <><Check size={12} /><span>{tr('رصده النظام تلقائياً', 'Détecté automatiquement')}</span></>
                            : <><AlertTriangle size={12} /><span>{tr('حالة فائتة لم يرصدها النظام', 'Cas manqué par le système')}</span></>}
                        </span>
                      </div>
                      {evt.notes && (
                        <div style={{ fontSize: '13px', marginTop: '4px', color: 'var(--text-main)' }}>
                          {evt.notes}
                        </div>
                      )}
                      <div style={{ fontSize: '11px', color: 'var(--text-dim)', marginTop: '4px' }}>
                        {tr('سجله:', 'Saisi par :')} {evt.recordedBy}
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 4: Notes */}
        {activeTab === 'notes' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {canWriteNotes && (
              <form onSubmit={handleAddNote} style={{ display: 'flex', gap: '10px' }}>
                <input
                  type="text"
                  placeholder={tr('أضف ملاحظة بيطرية أو إجراء تم اتخاذه...', 'Ajouter une note vétérinaire ou un traitement...')}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  aria-label={tr('نص الملاحظة البيطرية', 'Texte de la note')}
                  style={{ flex: 1, minHeight: '44px', padding: '8px 12px', borderRadius: '8px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-card)' }}
                />
                <button type="submit" className="action-btn action-btn-primary" aria-label={tr('إضافة ملاحظة', 'Ajouter')} style={{ minHeight: '44px', padding: '10px 18px' }}>
                  <Send size={16} />
                  <span>{tr('إضافة', 'Ajouter')}</span>
                </button>
              </form>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '250px', overflowY: 'auto' }}>
              {notes.length === 0 ? (
                <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                  {tr('لا توجد ملاحظات مسجلة بعد.', 'Aucune note enregistrée.')}
                </div>
              ) : (
                notes.map(n => (
                  <div key={n.id} style={{ background: 'var(--surface-subtle)', border: '1px solid var(--border)', padding: '12px', borderRadius: 'var(--radius-sm)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-dim)', marginBottom: '4px' }}>
                      <span>{n.author}</span>
                      <span>{n.date}</span>
                    </div>
                    <div style={{ fontSize: '14px' }}>{n.text}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '20px', paddingTop: '16px', borderTop: '1px solid var(--border-card)' }}>
          <button onClick={onClose} className="action-btn" aria-label={tr('إغلاق', 'Fermer')} style={{ minHeight: '44px', padding: '10px 20px' }}>
            {tr('إغلاق', 'Fermer')}
          </button>
        </div>
      </div>
    </div>
  );
}
