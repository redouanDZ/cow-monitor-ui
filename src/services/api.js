/**
 * 📡 CowMonitor Real-Time API & Multi-Tenant Auth Client
 * -------------------------------------------------------
 * يتولى هذا الملف الاتصال بسيرفر الـ Backend مع إرسال الكوكيز المشفرة (credentials: 'include')
 * وترويسة Bearer Token، ومعالجة موحدة للأخطاء (انقطاع الشبكة مقابل أخطاء الخادم 401/500)،
 * وقناة البث الحي لأطواق الـ ESP32 مع exponential backoff وإعادة جلب البيانات.
 */

const rawEnvApiUrl = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_URL)
  ? String(import.meta.env.VITE_API_URL).trim().replace(/\/+$/, '')
  : '';

// ضمان اشتمال الرابط الأساسي على /api لتفادي أخطاء 404 في حال كُتب الرابط بدونه
const API_BASE = rawEnvApiUrl
  ? (rawEnvApiUrl.endsWith('/api') ? rawEnvApiUrl : `${rawEnvApiUrl}/api`)
  : '/api';

// اللغة الحالية (تُحفظ من LanguageContext في localStorage) — لاستعمالها خارج مكوّنات React
function getLang() {
  try { return localStorage.getItem('cowmonitor_lang') === 'fr' ? 'fr' : 'ar'; } catch { return 'ar'; }
}
const t = (ar, fr) => (getLang() === 'fr' ? fr : ar);
const MSG_OFFLINE = () => t('انقطع الاتصال بالإنترنت. يرجى التحقق من اتصال الشبكة.', 'Connexion Internet perdue. Veuillez vérifier votre réseau.');
const MSG_SESSION_EXPIRED = () => t('انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول', 'Session expirée, veuillez vous reconnecter');

let memoryAuthToken = null;

export function setAuthToken(token) {
  // الجلسة تعتمد على كوكي HttpOnly؛ لا يُخزَّن أي توكن في localStorage (حماية من XSS)
  memoryAuthToken = token || null;
}

export function getAuthToken() {
  return memoryAuthToken;
}

/**
 * دالة استدعاء موحدة تعالج:
 * 1. انقطاع الشبكة (isNetworkError)
 * 2. انتهاء الجلسة 401 وإطلاق حدث 'cowmonitor:unauthorized'
 * 3. أخطاء الخادم 500 أو أخطاء التحقق
 * 4. تضمين التوكن في Headers والكوكيز
 */
export async function apiRequest(endpoint, options = {}) {
  // فحص حالة الاتصال بالإنترنت
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      success: false,
      isNetworkError: true,
      status: 0,
      error: MSG_OFFLINE()
    };
  }

  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers = {
    'Content-Type': 'application/json',
    'X-Lang': getLang(), // الخادم يترجم رسائل الأخطاء/النجاح عند fr
    ...(options.headers || {})
  };

  const token = getAuthToken();
  if (token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(url, {
      ...options,
      headers,
      credentials: options.credentials || 'include'
    });

    // معالجة 401 (غير مصرح / انتهاء الجلسة)
    if (res.status === 401) {
      // مسارات تُعيد 401 لخطأ في بيانات الإدخال وليس لانتهاء الجلسة (كلمة مرور خاطئة...):
      // لا نُسقط الجلسة منها، وإلا يُطرد المستخدم من التطبيق عند خطأ في "كلمة المرور الحالية" أثناء تغييرها.
      const isCredentialCheckEndpoint = /\/auth\/(login|change-password|accept-invitation|reset-password)(\?|$)/.test(endpoint);
      if (!isCredentialCheckEndpoint) {
        setAuthToken(null);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('cowmonitor:unauthorized', { detail: { endpoint } }));
        }
      }
      let errBody = null;
      try { errBody = await res.json(); } catch { }
      return {
        success: false,
        status: 401,
        isAuthError: true,
        error: errBody?.error || MSG_SESSION_EXPIRED()
      };
    }

    let data;
    const contentType = res.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      data = await res.json();
    } else {
      const text = await res.text();
      data = { success: res.ok, message: text };
    }

    if (!res.ok) {
      return {
        success: false,
        status: res.status,
        isServerError: res.status >= 500,
        error: data?.error || (res.status >= 500 ? t('خطأ في الخادم الداخلي (500)', 'Erreur interne du serveur (500)') : t('تعذر إتمام العملية', 'Impossible de terminer l’opération'))
      };
    }

    return data;
  } catch (err) {
    const isNetwork = (typeof window !== 'undefined' && navigator.onLine === false) ||
      err.name === 'TypeError' ||
      /network|fetch|failed to fetch/i.test(err.message);

    return {
      success: false,
      status: 0,
      isNetworkError: isNetwork,
      error: isNetwork
        ? t('تعذر الاتصال بالخادم، يرجى التأكد من تشغيل الخادم والاتصال بالشبكة', 'Impossible de joindre le serveur. Vérifiez qu’il est démarré et que le réseau fonctionne')
        : (err.message || t('خطأ غير متوقع', 'Erreur inattendue'))
    };
  }
}

function getWebSocketUrl() {
  if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL;
  }
  // إذا كانت الواجهة تستهدف خادماً خارجياً (مثل Render)، نوجّه WebSocket إلى نفس الخادم
  if (rawEnvApiUrl && rawEnvApiUrl.startsWith('http')) {
    const wsProto = rawEnvApiUrl.startsWith('https:') ? 'wss:' : 'ws:';
    let host = rawEnvApiUrl.replace(/^https?:\/\//, '').split('/')[0];
    return `${wsProto}//${host}/ws`;
  }
  if (typeof window === 'undefined') {
    return '/ws';
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export const api = {
  apiRequest,
  setAuthToken,
  getAuthToken,

  // ==========================================
  // 🔑 Authentication & Multi-Tenant Services
  // ==========================================
  async login(email, password) {
    const res = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    if (res && res.success && res.token) {
      setAuthToken(res.token);
    }
    return res;
  },

  async getMe() {
    return await apiRequest('/auth/me');
  },

  async logout() {
    try {
      const res = await apiRequest('/auth/logout', { method: 'POST' });
      setAuthToken(null);
      return res;
    } catch {
      setAuthToken(null);
      return { success: true };
    }
  },

  async switchFarm(farmId) {
    return await apiRequest('/auth/switch-farm', {
      method: 'POST',
      body: JSON.stringify({ farmId })
    });
  },

  async createInvitation(farmId, email, role) {
    return await apiRequest(`/auth/farms/${encodeURIComponent(farmId)}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ email, role })
    });
  },

  async previewInvitation(token) {
    return await apiRequest(`/auth/invitations/${encodeURIComponent(token)}`);
  },

  async acceptInvitation({ token, name, password }) {
    return await apiRequest('/auth/accept-invitation', {
      method: 'POST',
      body: JSON.stringify({ token, name, password })
    });
  },

  async getFarmMembers() {
    const res = await apiRequest('/farm/members');
    return res && res.success ? res.members : [];
  },

  async updateMemberRole(userId, role) {
    return await apiRequest(`/farm/members/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      body: JSON.stringify({ role })
    });
  },

  async removeMember(userId) {
    return await apiRequest(`/farm/members/${encodeURIComponent(userId)}`, {
      method: 'DELETE'
    });
  },

  // ==========================================
  // 🐄 Herd & Domain Services
  // ==========================================
  async getFarmStats() {
    const res = await apiRequest('/farm/stats');
    return res && res.success ? res.stats : null;
  },

  async getCows() {
    const res = await apiRequest('/cows');
    return res && res.success ? res.cows : null;
  },

  async getCowDetails(cowId) {
    const res = await apiRequest(`/cows/${encodeURIComponent(cowId)}`);
    return res && res.success ? res.cow : null;
  },

  async getCowTelemetry(cowId, hours = 24) {
    return await apiRequest(`/telemetry/cow/${encodeURIComponent(cowId)}?hours=${encodeURIComponent(hours)}`);
  },

  async addCow(cowData) {
    return await apiRequest('/cows', {
      method: 'POST',
      body: JSON.stringify(cowData)
    });
  },

  async deleteCow(cowId) {
    return await apiRequest(`/cows/${encodeURIComponent(cowId)}`, {
      method: 'DELETE'
    });
  },

  async getAlerts(params = {}) {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.type) query.set('type', params.type);
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    const qs = query.toString();
    const endpoint = `/alerts${qs ? `?${qs}` : ''}`;
    const res = await apiRequest(endpoint);
    return res && res.success ? res.alerts : null;
  },

  async reviewAlert(alertId, reviewData) {
    return await apiRequest(`/alerts/${encodeURIComponent(alertId)}/review`, {
      method: 'POST',
      body: JSON.stringify(reviewData)
    });
  },

  async getAlertReviews(alertId) {
    const res = await apiRequest(`/alerts/${encodeURIComponent(alertId)}/reviews`);
    return res && res.success ? res.reviews : [];
  },

  async recordManualEvent(eventData) {
    return await apiRequest('/events', {
      method: 'POST',
      body: JSON.stringify(eventData)
    });
  },

  async getManualEvents(cowId = null) {
    const endpoint = cowId ? `/events?cowId=${encodeURIComponent(cowId)}` : '/events';
    const res = await apiRequest(endpoint);
    return res && res.success ? res.events : [];
  },

  async recordInsemination(insemData) {
    return await apiRequest('/insemination', {
      method: 'POST',
      body: JSON.stringify(insemData)
    });
  },

  async confirmPregnancy(insemId, pregnancyConfirmed, notes) {
    return await apiRequest(`/insemination/${encodeURIComponent(insemId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ pregnancyConfirmed, notes })
    });
  },

  async getInseminations(cowId = null) {
    const endpoint = cowId ? `/insemination?cowId=${encodeURIComponent(cowId)}` : '/insemination';
    const res = await apiRequest(endpoint);
    return res && res.success ? res.inseminations : [];
  },

  async getAccuracyAnalytics(params = {}) {
    const query = new URLSearchParams();
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    if (params.type) query.set('type', params.type);
    const qs = query.toString();
    const endpoint = `/analytics/accuracy${qs ? `?${qs}` : ''}`;
    const res = await apiRequest(endpoint);
    return res && res.success ? res : null;
  },

  async acknowledgeAlert(alertId) {
    return await apiRequest(`/alerts/${encodeURIComponent(alertId)}/acknowledge`, {
      method: 'POST'
    });
  },

  async getDevices() {
    const res = await apiRequest('/devices');
    return res && res.success ? res.devices : null;
  },

  async rotateDeviceSecret(deviceId) {
    return await apiRequest(`/devices/${encodeURIComponent(deviceId)}/rotate-secret`, {
      method: 'POST'
    });
  },

  async getAIDiagnostic(cowId) {
    const res = await apiRequest(`/ai/predict/${encodeURIComponent(cowId)}`);
    return res && res.success ? res.diagnostic : null;
  },

  async getHerdAITriage() {
    const res = await apiRequest('/ai/herd-triage');
    return res && res.success ? res : null;
  },

  async addCowNote(cowId, noteData) {
    return await apiRequest(`/cows/${encodeURIComponent(cowId)}/notes`, {
      method: 'POST',
      body: JSON.stringify(noteData)
    });
  },

  async updateSettings(settings) {
    return await apiRequest('/farm/settings', {
      method: 'PUT',
      body: JSON.stringify(settings)
    });
  },

  async exportDatasetCsv() {
    if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { success: false, isNetworkError: true, error: MSG_OFFLINE() };
    }
    const url = `${API_BASE}/export/dataset?format=csv`;
    const headers = { 'X-Lang': getLang() };
    const token = getAuthToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers,
        credentials: 'include'
      });
      if (res.status === 401) {
        setAuthToken(null);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('cowmonitor:unauthorized', { detail: { endpoint: '/export/dataset' } }));
        }
        return { success: false, status: 401, isAuthError: true, error: MSG_SESSION_EXPIRED() };
      }
      if (!res.ok) {
        let errMsg = t('تعذر تصدير حزمة البيانات', 'Impossible d’exporter le jeu de données');
        try {
          const j = await res.json();
          if (j?.error) errMsg = j.error;
        } catch { }
        return { success: false, error: errMsg };
      }
      const disp = res.headers.get('content-disposition') || '';
      const fnMatch = disp.match(/filename="([^"]+)"/i);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fnMatch ? fnMatch[1] : `bovimoove_dataset_${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message || t('تعذر الاتصال بالخادم لتصدير البيانات', 'Impossible de joindre le serveur pour exporter les données') };
    }
  }
};

/**
 * دالة إنشاء اتصال WebSocket للبث المباشر مع دعم التراجع الأسي (Exponential Backoff)
 * وإعادة جلب البيانات عند استعادة الاتصال، والتعامل مع جميع الأحداث.
 */
export function connectRealtimeWebSocket(callbacks = {}) {
  let socket = null;
  let reconnectTimer = null;
  let isExplicitlyClosed = false;
  let reconnectAttempts = 0;
  const BASE_DELAY = 1500;
  const MAX_DELAY = 30000;

  function getBackoffDelay() {
    const delay = Math.min(MAX_DELAY, BASE_DELAY * Math.pow(1.5, reconnectAttempts));
    const jitter = Math.random() * 500;
    return delay + jitter;
  }

  function scheduleReconnect() {
    if (isExplicitlyClosed || reconnectTimer) return;
    const delay = getBackoffDelay();
    reconnectAttempts++;
    console.log(`🔄 [WebSocket] محاولة إعادة الاتصال رقم ${reconnectAttempts} بعد ${Math.round(delay)}ms`);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  function connect() {
    if (isExplicitlyClosed) return;
    try {
      socket = new WebSocket(getWebSocketUrl());

      socket.onopen = () => {
        console.log('🟢 [WebSocket] متصل بسيرفر أطواق الأبقار بنجاح.');
        const wasReconnecting = reconnectAttempts > 0;
        reconnectAttempts = 0;
        if (callbacks.onConnectionStatus) callbacks.onConnectionStatus(true);
        if (wasReconnecting && callbacks.onReconnect) {
          console.log('🔄 [WebSocket] استُعيد الاتصال - إعادة جلب البيانات...');
          callbacks.onReconnect();
        }
      };

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);

          switch (payload.event) {
            case 'TELEMETRY_UPDATE':
              if (callbacks.onTelemetryUpdate) callbacks.onTelemetryUpdate(payload.data);
              break;
            case 'NEW_ALERT':
              if (callbacks.onNewAlert) callbacks.onNewAlert(payload.data);
              break;
            case 'NEW_SHADOW_ALERT':
              if (callbacks.onNewShadowAlert) callbacks.onNewShadowAlert(payload.data);
              break;
            case 'ALERT_REVIEWED':
              if (callbacks.onAlertReviewed) callbacks.onAlertReviewed(payload.data);
              break;
            case 'COW_ADDED':
              if (callbacks.onCowAdded) callbacks.onCowAdded(payload.data);
              break;
            case 'COW_DELETED':
              if (callbacks.onCowDeleted) callbacks.onCowDeleted(payload.data);
              break;
            case 'ALERT_ACKNOWLEDGED':
              if (callbacks.onAlertAcknowledged) callbacks.onAlertAcknowledged(payload.data);
              break;
            case 'SETTINGS_UPDATED':
              if (callbacks.onSettingsUpdated) callbacks.onSettingsUpdated(payload.data);
              break;
            case 'DEVICE_OFFLINE':
              if (callbacks.onDeviceOffline) callbacks.onDeviceOffline(payload.data);
              break;
            case 'MANUAL_EVENT_RECORDED':
              if (callbacks.onManualEventRecorded) callbacks.onManualEventRecorded(payload.data);
              break;
            case 'INSEMINATION_RECORDED':
              if (callbacks.onInseminationRecorded) callbacks.onInseminationRecorded(payload.data);
              break;
            case 'PREGNANCY_CONFIRMED':
              if (callbacks.onPregnancyConfirmed) callbacks.onPregnancyConfirmed(payload.data);
              break;
            case 'SESSION_TERMINATED':
              isExplicitlyClosed = true;
              setAuthToken(null);
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('cowmonitor:unauthorized', { detail: { reason: payload.reason } }));
              }
              if (callbacks.onSessionTerminated) callbacks.onSessionTerminated(payload);
              break;
            default:
              break;
          }
        } catch (e) {
          console.error('Error parsing WebSocket message:', e);
        }
      };

      socket.onclose = () => {
        if (callbacks.onConnectionStatus) callbacks.onConnectionStatus(false);
        if (!isExplicitlyClosed) {
          scheduleReconnect();
        }
      };

      socket.onerror = () => {
        try { socket.close(); } catch { }
      };
    } catch {
      if (callbacks.onConnectionStatus) callbacks.onConnectionStatus(false);
      if (!isExplicitlyClosed) {
        scheduleReconnect();
      }
    }
  }

  connect();

  return () => {
    isExplicitlyClosed = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (socket) {
      try { socket.close(); } catch { }
      socket = null;
    }
  };
}
