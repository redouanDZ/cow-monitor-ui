import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Radio, 
  Battery, 
  Thermometer, 
  Activity, 
  Send,
  AlertTriangle, 
  Heart
} from 'lucide-react';

import { api } from '../services/api';
import { useAuth } from '../context/useAuth';
import { useModalAccessibility } from '../hooks/useModalAccessibility';

const EVENT_TYPE_LABELS = {
  estrus: 'شياع / شبق (Estrus)',
  mastitis: 'التهاب الضرع (Mastitis)',
  fever: 'حمى أو وعكة صحية (Fever)',
  lameness: 'عرج أو إصابة حوافر (Lameness)',
  calving: 'ولادة / مخاض (Calving)',
  other: 'أعراض أو حالة أخرى (Other)'
};

export default function CowDetailModal({ cow, onClose, onRefresh }) {
  const { hasPermission } = useAuth();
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
      setActionError(res?.error || 'تعذر حفظ الملاحظة الطبية');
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
        setActionError(res?.error || 'تعذر تسجيل الحدث السريري');
      }
    } catch (err) {
      setActionError('تعذر تسجيل الحدث: ' + err.message);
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
        setActionError(res?.error || 'تعذر تسجيل عملية التلقيح');
      }
    } catch (err) {
      setActionError('تعذر تسجيل التلقيح: ' + err.message);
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
        setActionError(res?.error || 'تعذر تحديث حالة الحمل');
      }
    } catch (err) {
      setActionError('تعذر تأكيد الحمل: ' + err.message);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose} style={{ direction: 'rtl' }}>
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
            <div style={{
              width: '54px',
              height: '54px',
              borderRadius: 'var(--radius-md)',
              background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '18px',
              fontWeight: '800',
              fontFamily: 'var(--font-latin)'
            }}>
              #{currentCow.tagNumber}
            </div>
            <div>
              <h2 id="cow-detail-title" style={{ fontSize: '20px', fontWeight: '800' }}>{currentCow.name} (ملف البقرة السريري 360°)</h2>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                {currentCow.breed} | {currentCow.group} | الحالة: <strong>{currentCow.statusLabel || currentCow.status}</strong>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="action-btn" aria-label="إغلاق النافذة" style={{ minHeight: '44px', minWidth: '44px', padding: '10px' }}>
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
              aria-label="تسجيل حدث لم يكتشفه النظام"
              style={{
                minHeight: '44px',
                padding: '10px 16px',
                fontSize: '13px',
                fontWeight: '800',
                background: showEventForm ? 'var(--critical)' : 'rgba(239,68,68,0.1)',
                borderColor: 'var(--critical)',
                color: showEventForm ? '#ffffff' : 'var(--critical)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <AlertTriangle size={18} />
              <span>تسجيل حدث لم يكتشفه النظام (حالة فائتة)</span>
            </button>

            <button
              onClick={() => { setShowInsemForm(!showInsemForm); setShowEventForm(false); }}
              className="action-btn"
              aria-label="تسجيل تلقيح اصطناعي"
              style={{
                minHeight: '44px',
                padding: '10px 16px',
                fontSize: '13px',
                fontWeight: '800',
                background: showInsemForm ? 'var(--warning)' : 'rgba(245,158,11,0.1)',
                borderColor: 'var(--warning)',
                color: showInsemForm ? '#ffffff' : 'var(--warning)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Heart size={18} />
              <span>تسجيل تلقيح اصطناعي</span>
            </button>
          </div>
        )}

        {/* Inline Form: Record Missed Event */}
        {showEventForm && (
          <form onSubmit={handleRecordManualEvent} style={{ padding: '16px', background: 'rgba(239,68,68,0.05)', border: '1.5px solid var(--critical)', borderRadius: '10px', marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '14px', color: 'var(--critical)' }}>تسجيل حدث سريري فائت (الحقيقة المرجعية Ground Truth لحساب الحساسية)</strong>
              <button type="button" onClick={() => setShowEventForm(false)} aria-label="إلغاء نموذج الحدث الفائت" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '10px' }}>
              <div>
                <label htmlFor="missed-event-type" className="modal-field-label">نوع الحدث:</label>
                <select
                  id="missed-event-type"
                  value={eventFormData.eventType}
                  onChange={(e) => setEventFormData({ ...eventFormData, eventType: e.target.value })}
                  aria-label="نوع الحدث الفائت"
                  className="modal-form-control"
                >
                  {Object.entries(EVENT_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="missed-event-time" className="modal-field-label">تاريخ ووقت الحدوث:</label>
                <input
                  id="missed-event-time"
                  type="datetime-local"
                  value={eventFormData.occurredAt}
                  onChange={(e) => setEventFormData({ ...eventFormData, occurredAt: e.target.value })}
                  aria-label="وقت حدوث الحالة"
                  className="modal-form-control"
                />
              </div>
            </div>
            <div>
              <label htmlFor="missed-event-notes" className="modal-field-label">ملاحظات الفحص السريري:</label>
              <input
                id="missed-event-notes"
                type="text"
                placeholder="أعراض واضحة، حرارة مقاسة يدوياً، ملاحظة بصرية..."
                value={eventFormData.notes}
                onChange={(e) => setEventFormData({ ...eventFormData, notes: e.target.value })}
                aria-label="ملاحظات الحدث"
                className="modal-form-control"
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" onClick={() => setShowEventForm(false)} className="action-btn" style={{ minHeight: '44px' }}>إلغاء</button>
              <button type="submit" disabled={isSubmittingEvent} className="action-btn action-btn-primary" style={{ minHeight: '44px', background: 'var(--critical)', borderColor: 'var(--critical)' }}>
                {isSubmittingEvent ? 'جاري الحفظ...' : 'حفظ واحتساب المطابقة التلقائية'}
              </button>
            </div>
          </form>
        )}

        {/* Inline Form: Record Insemination */}
        {showInsemForm && (
          <form onSubmit={handleRecordInsemination} style={{ padding: '16px', background: 'rgba(245,158,11,0.05)', border: '1.5px solid var(--warning)', borderRadius: '10px', marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '14px', color: 'var(--warning-text)' }}>تسجيل عملية تلقيح اصطناعي جديدة</strong>
              <button type="button" onClick={() => setShowInsemForm(false)} aria-label="إلغاء نموذج التلقيح" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '10px' }}>
              <div>
                <label htmlFor="insem-time" className="modal-field-label">تاريخ وتوقيت التلقيح:</label>
                <input
                  id="insem-time"
                  type="datetime-local"
                  value={insemFormData.inseminatedAt}
                  onChange={(e) => setInsemFormData({ ...insemFormData, inseminatedAt: e.target.value })}
                  aria-label="تاريخ التلقيح"
                  className="modal-form-control"
                />
              </div>
              <div>
                <label htmlFor="insem-details" className="modal-field-label">تفاصيل السائل المنوي / القشة:</label>
                <input
                  id="insem-details"
                  type="text"
                  placeholder="رقم الطلوقة، المصدر، الملقح..."
                  value={insemFormData.notes}
                  onChange={(e) => setInsemFormData({ ...insemFormData, notes: e.target.value })}
                  aria-label="تفاصيل السائل المنوي"
                  className="modal-form-control"
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" onClick={() => setShowInsemForm(false)} className="action-btn" style={{ minHeight: '44px' }}>إلغاء</button>
              <button type="submit" disabled={isSubmittingInsem} className="action-btn action-btn-primary" style={{ minHeight: '44px', background: 'var(--warning)', borderColor: 'var(--warning)' }}>
                {isSubmittingInsem ? 'جاري الحفظ...' : 'حفظ سجل التلقيح'}
              </button>
            </div>
          </form>
        )}

        {/* Modal Tabs */}
        <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid var(--border-card)', paddingBottom: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <button 
            onClick={() => setActiveTab('telemetry')} 
            className={`action-btn ${activeTab === 'telemetry' ? 'action-btn-primary' : ''}`}
            aria-label="عرض المؤشرات الحيوية"
            style={{ minHeight: '44px', padding: '8px 14px' }}
          >
            المؤشرات الحيوية والـ ESP32
          </button>
          <button 
            onClick={() => setActiveTab('health')} 
            className={`action-btn ${activeTab === 'health' ? 'action-btn-primary' : ''}`}
            aria-label="عرض الخصوبة والتشخيص الذكي"
            style={{ minHeight: '44px', padding: '8px 14px' }}
          >
            الخصوبة والتشخيص الذكي
          </button>
          <button 
            onClick={() => setActiveTab('clinical_history')} 
            className={`action-btn ${activeTab === 'clinical_history' ? 'action-btn-primary' : ''}`}
            aria-label="عرض السجل السريري والتلقيح"
            style={{ minHeight: '44px', padding: '8px 14px' }}
          >
            سجل المراجعات والتلقيح ({manualEvents.length + inseminations.length})
          </button>
          <button 
            onClick={() => setActiveTab('notes')} 
            className={`action-btn ${activeTab === 'notes' ? 'action-btn-primary' : ''}`}
            aria-label="عرض الملاحظات"
            style={{ minHeight: '44px', padding: '8px 14px' }}
          >
            الملاحظات الطبية ({notes.length})
          </button>
        </div>

        {/* Tab 1: Telemetry */}
        {activeTab === 'telemetry' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '12px' }}>
              <div className="cow-metric-box">
                <Thermometer size={20} color="var(--primary)" className="cow-metric-icon" />
                <div className="cow-metric-label">الحرارة اللحظية</div>
                <div className="cow-metric-val">{currentCow.temperature}°C</div>
              </div>

              <div className="cow-metric-box">
                <Activity size={20} color="var(--cyan)" className="cow-metric-icon" />
                <div className="cow-metric-label">مؤشر الحركة</div>
                <div className="cow-metric-val">{currentCow.activityIndex ?? '—'}</div>
              </div>

              <div className="cow-metric-box">
                <Radio size={20} color="var(--purple)" className="cow-metric-icon" />
                <div className="cow-metric-label">إشارة Wi-Fi/LoRa</div>
                <div className="cow-metric-val">{currentCow.signalRssi} dBm</div>
              </div>

              <div className="cow-metric-box">
                <Battery size={20} color={currentCow.collarBattery < 20 ? 'var(--critical)' : 'var(--primary)'} className="cow-metric-icon" />
                <div className="cow-metric-label">بطارية الطوق</div>
                <div className="cow-metric-val">{currentCow.collarBattery}%</div>
              </div>
            </div>

            <div className="glass-card" style={{ padding: '16px' }}>
              <h4 style={{ fontSize: '15px', fontWeight: '800', marginBottom: '8px' }}>حالة الربط والاتصال</h4>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                معرف الطوق: <strong style={{ color: 'var(--text-main)' }}>{currentCow.deviceId}</strong> | آخر تحديث: {currentCow.lastCheck}
              </p>
            </div>

            {Array.isArray(currentCow.history) && currentCow.history.length > 0 && (
              <div className="glass-card" style={{ padding: '16px' }}>
                <h4 style={{ fontSize: '15px', fontWeight: '800', marginBottom: '10px' }}>سجل القراءات الأخيرة (24 ساعة)</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px' }}>
                  {currentCow.history.slice(-6).map((pt, idx) => (
                    <div key={idx} className="stat-mini-box" style={{ fontSize: '12px' }}>
                      <div style={{ fontWeight: '800', color: 'var(--text-main)' }}>{pt.time}</div>
                      <div style={{ color: 'var(--primary)', marginTop: '2px' }}>{pt.temp}°C</div>
                      <div style={{ color: 'var(--text-muted)' }}>حركة: {pt.activity ?? '—'}</div>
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
                <h4 style={{ fontSize: '15px', fontWeight: '800' }}>مؤشر الخصوبة وكشف الشبق</h4>
                <span style={{ fontSize: '18px', fontWeight: '900', color: currentCow.estrusProbability > 60 ? 'var(--warning)' : 'var(--primary)' }}>
                  {currentCow.aiPredictions?.estrus?.estrusProbability ?? currentCow.estrusProbability}%
                </span>
              </div>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '6px' }}>
                {currentCow.aiPredictions?.estrus?.inseminationWindow?.recommendedTiming ||
                  (currentCow.estrusProbability > 60 ? 'جاهزة للتلقيح (ذروة الحركة والنشاط مع ارتفاع طفيف بالحرارة)' : 'مرحلة مستقرة خارج فترة الشياع النشط.')}
              </p>
            </div>

            {currentCow.aiPredictions?.healthRisk && (
              <div className="glass-card" style={{ padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 style={{ fontSize: '15px', fontWeight: '800' }}>تقييم المخاطر الصحية (Mastitis / SARA)</h4>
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
                  <h4 style={{ fontSize: '15px', fontWeight: '800' }}>تقييم الحركة والحوافر (Lameness)</h4>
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
                  <h4 style={{ fontSize: '15px', fontWeight: '800' }}>مؤشر التنبؤ بالولادة (Calving)</h4>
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
                <h4 style={{ fontSize: '15px', fontWeight: '800', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Heart size={16} color="#d97706" />
                  <span>سجل عمليات التلقيح الاصطناعي ({inseminations.length})</span>
                </h4>
              </div>

              {inseminations.length === 0 ? (
                <div style={{ padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: '8px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
                  لم يتم تسجيل عمليات تلقيح لهذه البقرة حتى الآن. استخدم زر "تسجيل تلقيح" أعلاه عند إجراء التلقيح.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {inseminations.map(insem => (
                    <div 
                      key={insem.id}
                      style={{
                        padding: '14px',
                        background: 'rgba(255,255,255,0.03)',
                        borderRadius: '10px',
                        border: '1px solid var(--border-card)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px'
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <strong style={{ fontSize: '14px' }}>تلقيح بتاريخ: {insem.inseminatedAt}</strong>
                          <span style={{
                            fontSize: '11px',
                            fontWeight: '800',
                            padding: '2px 8px',
                            borderRadius: '12px',
                            background: insem.pregnancyConfirmed === 1 ? 'rgba(16,185,129,0.15)' : insem.pregnancyConfirmed === 0 ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)',
                            color: insem.pregnancyConfirmed === 1 ? '#059669' : insem.pregnancyConfirmed === 0 ? '#dc2626' : '#d97706'
                          }}>
                            {insem.pregnancyConfirmed === 1 ? '✓ حامل (مؤكد)' : insem.pregnancyConfirmed === 0 ? '✗ غير حامل' : '؟ بانتظار نتيجة الفحص'}
                          </span>
                        </div>
                        {insem.notes && (
                          <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                            ملاحظات: {insem.notes}
                          </div>
                        )}
                        {insem.confirmedAt && (
                          <div style={{ fontSize: '11px', color: 'var(--text-dim)', marginTop: '2px' }}>
                            تاريخ فحص الحمل: {insem.confirmedAt}
                          </div>
                        )}
                      </div>

                      {/* Pregnancy Outcome Confirm Buttons (Vet / Owner only) */}
                      {canReviewClinical && (
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            onClick={() => handleConfirmPregnancy(insem.id, 1)}
                            aria-label="تأكيد الحمل إيجابي"
                            style={{
                              minHeight: '44px',
                              padding: '6px 14px',
                              borderRadius: '6px',
                              border: '1px solid #10b981',
                              background: insem.pregnancyConfirmed === 1 ? '#10b981' : 'transparent',
                              color: insem.pregnancyConfirmed === 1 ? '#fff' : '#059669',
                              cursor: 'pointer',
                              fontSize: '12px',
                              fontWeight: '800'
                            }}
                          >
                            حامل ✓
                          </button>
                          <button
                            onClick={() => handleConfirmPregnancy(insem.id, 0)}
                            aria-label="توثيق عدم ثبوت الحمل"
                            style={{
                              minHeight: '44px',
                              padding: '6px 14px',
                              borderRadius: '6px',
                              border: '1px solid #ef4444',
                              background: insem.pregnancyConfirmed === 0 ? '#ef4444' : 'transparent',
                              color: insem.pregnancyConfirmed === 0 ? '#fff' : '#dc2626',
                              cursor: 'pointer',
                              fontSize: '12px',
                              fontWeight: '800'
                            }}
                          >
                            غير حامل ✗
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
                <h4 style={{ fontSize: '15px', fontWeight: '800', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <AlertTriangle size={16} color="var(--critical)" />
                  <span>الأحداث السريرية المسجلة يدوياً ({manualEvents.length})</span>
                </h4>
              </div>

              {manualEvents.length === 0 ? (
                <div style={{ padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: '8px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
                  لا توجد أحداث يدوية مسجلة لهذه البقرة.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {manualEvents.map(evt => (
                    <div 
                      key={evt.id}
                      style={{
                        padding: '12px 16px',
                        background: 'rgba(255,255,255,0.03)',
                        borderRadius: '10px',
                        border: '1px solid var(--border-card)'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <div>
                          <strong>{EVENT_TYPE_LABELS[evt.eventType] || evt.eventType}</strong>
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginRight: '8px' }}>
                            ({evt.occurredAt})
                          </span>
                        </div>
                        <span style={{
                          fontSize: '11px',
                          fontWeight: '800',
                          padding: '2px 8px',
                          borderRadius: '10px',
                          background: evt.detectedBySystem ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)',
                          color: evt.detectedBySystem ? '#059669' : '#dc2626'
                        }}>
                          {evt.detectedBySystem ? '✓ رصده النظام تلقائياً' : '⚠️ حالة فائتة لم يرصدها النظام'}
                        </span>
                      </div>
                      {evt.notes && (
                        <div style={{ fontSize: '13px', marginTop: '4px', color: 'var(--text-main)' }}>
                          {evt.notes}
                        </div>
                      )}
                      <div style={{ fontSize: '11px', color: 'var(--text-dim)', marginTop: '4px' }}>
                        سجله: {evt.recordedBy}
                      </div>
                    </div>
                  ))}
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
                  placeholder="أضف ملاحظة بيطرية أو إجراء تم اتخاذه..."
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  aria-label="نص الملاحظة البيطرية"
                  style={{ flex: 1, minHeight: '44px', padding: '8px 12px', borderRadius: '8px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-card)' }}
                />
                <button type="submit" className="action-btn action-btn-primary" aria-label="إضافة ملاحظة" style={{ minHeight: '44px', padding: '10px 18px' }}>
                  <Send size={16} />
                  <span>إضافة</span>
                </button>
              </form>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '250px', overflowY: 'auto' }}>
              {notes.length === 0 ? (
                <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                  لا توجد ملاحظات مسجلة بعد.
                </div>
              ) : (
                notes.map(n => (
                  <div key={n.id} style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border-card)', padding: '12px', borderRadius: 'var(--radius-sm)' }}>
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
          <button onClick={onClose} className="action-btn" aria-label="إغلاق" style={{ minHeight: '44px', padding: '10px 20px' }}>
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
