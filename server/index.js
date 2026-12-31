import express from 'express';
import cors from 'cors';
import http from 'http';
import fs from 'fs';
import path from 'path';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load environment variables (.env)
dotenv.config();

// 1. Verify required environment secrets before startup
const KNOWN_PLACEHOLDERS = [
  '9f8e7d6c5b4a3928170f1e2d3c4b5a69788796a5b4c3d2e1f001122334455667',
  'change-this-to-a-secure-random-32-byte-hex-string-in-production',
  'cowmonitor-secret-token-2026'
];

export function assertRequiredEnvironment() {
  const problems = [];
  const required = ['FARM_SECRET_KEY', 'SESSION_SECRET'];
  for (const name of required) {
    const v = process.env[name];
    if (!v || typeof v !== 'string' || v.trim().length < 32) {
      problems.push(`${name} غير معيّن أو أقصر من 32 حرفاً`);
    }
  }
  // في الإنتاج: ارفض القيم المنشورة في المستودع/الأمثلة
  if (process.env.NODE_ENV === 'production') {
    for (const name of ['FARM_SECRET_KEY', 'LORA_GATEWAY_SECRET', 'IOT_API_KEY', 'SESSION_SECRET']) {
      const val = process.env[name] || '';
      if (KNOWN_PLACEHOLDERS.includes(val) || val.startsWith('REPLACE_ME')) {
        problems.push(`${name} يحمل قيمة معروفة منشورة في المستودع، ولّد قيمة عشوائية جديدة`);
      }
    }
    if (!process.env.ALLOWED_ORIGINS) problems.push('ALLOWED_ORIGINS غير معيّن');
    if (process.env.COOKIE_SECURE === 'false') problems.push('COOKIE_SECURE=false في الإنتاج');
    if (process.env.RATE_LIMIT_DISABLED === '1') problems.push('RATE_LIMIT_DISABLED=1 لا يمكن تفعيله في بيئة الإنتاج');
  }
  if (problems.length) {
    console.error('❌ [FATAL CONFIG ERROR] إعدادات أمنية غير صالحة:');
    problems.forEach(p => console.error('   - ' + p));
    console.error('❌ راجع .env.example وولّد القيم بـ: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
    process.exit(1);
  }
}

// Enforce environment assertion
if (process.env.NODE_ENV !== 'test') {
  assertRequiredEnvironment();
}

import db, { initDatabase, seedInitialUsersFromEnv } from './database.js';
import { createCSRFProtection } from './auth/csrf.js';
import { localizeResponses } from './middleware/i18n.js';
import { createAuthRouter } from './routes/auth.js';
import { requireAuth, requireFarmMember, parseUtcTimestampMs, ABSOLUTE_SESSION_MAX_MS } from './middleware/auth.js';
import { createTelemetryRouter } from './routes/telemetry.js';
import { createCowsRouter } from './routes/cows.js';
import { createAlertsRouter } from './routes/alerts.js';
import { createDevicesRouter } from './routes/devices.js';
import { createFarmRouter } from './routes/farm.js';
import { createAIRouter } from './routes/ai.js';
import { createEventsRouter } from './routes/events.js';
import { createInseminationRouter } from './routes/insemination.js';
import { createAnalyticsRouter } from './routes/analytics.js';
import { createExportRouter } from './routes/export.js';
import { startDeviceMonitoring } from './services/deviceMonitor.js';
import { startMqttSubscriber } from './services/mqttIngest.js';

// 2. Initialize SQLite Database & Tables
initDatabase();
seedInitialUsersFromEnv().catch(err => console.warn('User seeding notice:', err.message));

const app = express();
const PORT = process.env.PORT || 5000;

// خلف reverse proxy (Caddy/nginx): اضبط TRUST_PROXY=1 حتى يُقرأ IP العميل الحقيقي بدل IP الوكيل
if (process.env.TRUST_PROXY) {
  const tp = process.env.TRUST_PROXY;
  app.set('trust proxy', /^\d+$/.test(tp) ? Number(tp) : tp);
}

// Security hardening: Helmet HTTP headers with Content Security Policy (CSP)
// connect-src: النفس + الأصول المسموحة (بما فيها ما يقابلها من ws/wss) بدل السماح بأي مضيف ws:/wss:
const cspConnectSrc = new Set(["'self'"]);
for (const o of (process.env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean)) {
  try {
    const u = new URL(o);
    cspConnectSrc.add(u.origin);
    cspConnectSrc.add(`${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}`);
  } catch { /* تجاهل أصل غير صالح */ }
}
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      connectSrc: [...cspConnectSrc],
      imgSrc: ["'self'", "data:"],
      fontSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: null
    }
  }
}));

// CORS Configuration with credential support for session cookies
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map(o => o.trim().toLowerCase()).filter(Boolean);
app.use(cors({
  // يُسمح فقط بالأصول المعرّفة صراحةً (أو بدون Origin لأدوات CLI والأطواق)
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin.toLowerCase())) return callback(null, true);
    return callback(null, false);
  },
  credentials: true
}));

// ترجمة رسائل الاستجابة إلى الفرنسية عند X-Lang: fr (يجب أن يسبق كل المسارات بما فيها رفض CSRF)
app.use(localizeResponses);

// Cookie Parser Middleware
app.use(cookieParser());

// Limit JSON body size to 10kb to defend against memory exhaustion and payload flood attacks
app.use(express.json({ limit: '10kb' }));

// CSRF Protection on state-changing requests
app.use(createCSRFProtection());

// General Rate Limiting across /api routes
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute window
  max: process.env.NODE_ENV === 'test' ? 10000 : 300, // Relaxed during automated testing
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'تم تجاوز الحد الأقصى للطلبات المسموحة، يرجى المحاولة لاحقاً.'
  }
});
app.use('/api', apiLimiter);

// Create HTTP server
const server = http.createServer(app);

// 3. Setup WebSocket Server for isolated real-time telemetry streaming
// العملاء لا يرسلون بيانات (بث من الخادم فقط): نحصر الحمولة بـ 1KB بدل الافتراضي 100MB (حماية من DoS)
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });

function broadcast(payload, targetFarmId = null) {
  const message = JSON.stringify(payload);
  const isShadowAlert = payload?.event === 'NEW_SHADOW_ALERT';
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      // Stream only to clients belonging to target farm, or to system administrators
      if (!targetFarmId || client.isSystemAdmin || client.farmId === targetFarmId) {
        // Never leak Shadow Mode alerts to farmer role over WebSocket
        if (isShadowAlert && !client.isSystemAdmin && client.role !== 'vet' && client.role !== 'owner') {
          return;
        }
        try {
          client.send(message);
        } catch {
          // Ignore send errors on closing/broken sockets
        }
      }
    }
  });
}

// WebSocket Upgrade Handshake with Authentication and Max Connection Enforcement
server.on('upgrade', (request, socket, head) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    // فحص Origin لمنع Cross-Site WebSocket Hijacking (يُسمح بغيابه لعملاء غير المتصفح)
    const wsOrigin = request.headers.origin;
    if (wsOrigin) {
      let ok = false;
      try {
        const o = new URL(wsOrigin);
        ok = o.host.toLowerCase() === (request.headers.host || '').toLowerCase() ||
          allowedOrigins.includes(o.origin.toLowerCase()) ||
          (process.env.NODE_ENV !== 'production' && (o.hostname === 'localhost' || o.hostname === '127.0.0.1'));
      } catch { ok = false; }
      if (!ok) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    // Extract session token from Cookie or Bearer header
    let token = null;
    const cookieHeader = request.headers.cookie || '';
    const match = cookieHeader.match(/(?:^|;\s*)cowmonitor_session=([^;]+)/);
    if (match) {
      try { token = decodeURIComponent(match[1]); } catch { token = null; }
    } else if (request.headers.authorization && request.headers.authorization.startsWith('Bearer ')) {
      token = request.headers.authorization.slice(7).trim();
    }

    if (!token) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const session = db.prepare(`
      SELECT s.id, s.user_id, s.active_farm_id, s.created_at, s.expires_at, s.revoked_at, u.is_active, u.is_system_admin
      FROM sessions s
      JOIN users u ON s.user_id = u.id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL
    `).get(tokenHash);

    const nowMs = Date.now();
    const wsCreatedMs = session ? parseUtcTimestampMs(session.created_at) : NaN;
    const wsExpiresMs = session ? parseUtcTimestampMs(session.expires_at) : NaN;

    if (
      !session ||
      !session.is_active ||
      !Number.isFinite(wsExpiresMs) ||
      wsExpiresMs < nowMs ||
      !Number.isFinite(wsCreatedMs) ||
      nowMs - wsCreatedMs > ABSOLUTE_SESSION_MAX_MS
    ) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    // Verify farm membership on upgrade for non-system-admin users
    const isAdmin = Boolean(session.is_system_admin);
    let resolvedFarmId = session.active_farm_id;
    let resolvedRole = isAdmin ? 'owner' : 'farmer';
    if (!isAdmin) {
      if (!resolvedFarmId) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const memberCheck = db.prepare('SELECT role FROM memberships WHERE user_id = ? AND farm_id = ?').get(session.user_id, resolvedFarmId);
      if (!memberCheck) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      resolvedRole = memberCheck.role;
    } else if (!resolvedFarmId) {
      resolvedFarmId = 'farm-default';
    }

    // Limit to max 5 concurrent connections per user
    let userConnCount = 0;
    wss.clients.forEach(client => {
      if (client.userId === session.user_id && client.readyState === WebSocket.OPEN) {
        userConnCount++;
      }
    });

    if (userConnCount >= 5) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      ws.farmId = resolvedFarmId;
      ws.userId = session.user_id;
      ws.sessionId = session.id;
      ws.tokenHash = tokenHash;
      ws.isSystemAdmin = isAdmin;
      ws.role = resolvedRole;
      wss.emit('connection', ws, request);
    });
  } catch (err) {
    console.error('WebSocket upgrade error:', err);
    socket.destroy();
  }
});

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ 
    event: 'CONNECTED', 
    message: 'متصل بسيرفر البث اللحظي الآمن لأطواق BOVIMOOVE IoT',
    farmId: ws.farmId
  }));

  ws.on('close', () => {
    // client disconnected
  });
});

// Periodic verification of session validity for active WebSocket clients (every 60s)
const WS_VERIFY_INTERVAL_MS = parseInt(process.env.WS_VERIFY_INTERVAL_MS, 10) || 60000;
const wsSessionCheckInterval = setInterval(() => {
  const now = Date.now();
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN && client.tokenHash) {
      try {
        const session = db.prepare(`
          SELECT s.id, s.user_id, s.active_farm_id, s.created_at, s.expires_at, s.revoked_at, u.is_active, u.is_system_admin
          FROM sessions s
          JOIN users u ON s.user_id = u.id
          WHERE s.token_hash = ?
        `).get(client.tokenHash);

        const expMs = session ? parseUtcTimestampMs(session.expires_at) : NaN;
        const createdMs = session ? parseUtcTimestampMs(session.created_at) : NaN;
        const isRevoked = !session || session.revoked_at !== null;
        const isExpired = !session || !Number.isFinite(expMs) || expMs < now || !Number.isFinite(createdMs) || (now - createdMs > ABSOLUTE_SESSION_MAX_MS);
        const isUserDeactivated = !session || !session.is_active;

        let isMembershipLost = false;
        let isFarmSwitched = false;
        if (session && !isRevoked && !isExpired && !isUserDeactivated) {
          if (session.active_farm_id && session.active_farm_id !== client.farmId) {
            isFarmSwitched = true;
          } else if (!session.is_system_admin) {
            const mem = db.prepare('SELECT 1 FROM memberships WHERE user_id = ? AND farm_id = ?').get(session.user_id, client.farmId);
            if (!mem) isMembershipLost = true;
          }
        }

        if (isRevoked || isExpired || isUserDeactivated || isMembershipLost || isFarmSwitched) {
          try {
            client.send(JSON.stringify({
              event: 'SESSION_TERMINATED',
              reason: isRevoked ? 'LOGOUT_OR_REVOKED' : isExpired ? 'EXPIRED' : isUserDeactivated ? 'ACCOUNT_SUSPENDED' : isMembershipLost ? 'MEMBERSHIP_REMOVED' : 'FARM_SWITCHED'
            }));
          } catch {}
          client.close(4001, 'Session invalid or context changed');
        }
      } catch (err) {
        console.error('WebSocket periodic session check error:', err);
      }
    }
  }
}, WS_VERIFY_INTERVAL_MS);
wsSessionCheckInterval.unref();

const terminateWebSockets = ({ type, sessionId, userId, farmId, role }) => {
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      if (type === 'logout' && client.sessionId === sessionId) {
        try { client.send(JSON.stringify({ event: 'SESSION_TERMINATED', reason: 'LOGOUT' })); } catch {}
        client.close(4001, 'Logged out');
      } else if (type === 'logout-all' && client.userId === userId) {
        try { client.send(JSON.stringify({ event: 'SESSION_TERMINATED', reason: 'LOGOUT_ALL' })); } catch {}
        client.close(4001, 'Logged out from all sessions');
      } else if (type === 'change-password' && client.userId === userId && client.sessionId !== sessionId) {
        try { client.send(JSON.stringify({ event: 'SESSION_TERMINATED', reason: 'PASSWORD_CHANGED' })); } catch {}
        client.close(4001, 'Password changed');
      } else if (type === 'switch-farm' && client.sessionId === sessionId && farmId) {
        client.farmId = farmId;
        if (role) client.role = role;
      } else if (type === 'remove-member' && client.userId === userId && client.farmId === farmId && !client.isSystemAdmin) {
        try { client.send(JSON.stringify({ event: 'SESSION_TERMINATED', reason: 'MEMBERSHIP_REMOVED' })); } catch {}
        client.close(4001, 'Farm membership removed');
      }
    }
  }
};

// 4. Mount Public Authentication Router
app.use('/api/auth', createAuthRouter(terminateWebSockets));

// 5. Public Whitelist vs Protected Routes Gatekeeper
app.use((req, res, next) => {
  const rawPath = (req.path || '').toLowerCase();
  const reqPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  if (reqPath !== '/api' && !reqPath.startsWith('/api/')) {
    return next();
  }

  const isPublic = 
    reqPath === '/api/health' ||
    reqPath === '/api/auth/login' ||
    reqPath === '/api/auth/accept-invitation' ||
    reqPath.startsWith('/api/auth/invitations/') ||
    reqPath === '/api/auth/reset-password' ||
    reqPath === '/api/telemetry/ingest' ||
    reqPath === '/api/telemetry/lora-ingest';

  if (isPublic) {
    return next();
  }

  // All other routes require authentication and farm membership verification
  return requireAuth(req, res, () => {
    requireFarmMember(req, res, next);
  });
});

// 6. Mount Domain Protected Routers
app.use('/api/telemetry', createTelemetryRouter(broadcast));
app.use('/api/cows', createCowsRouter(broadcast));
app.use('/api/alerts', createAlertsRouter(broadcast));
app.use('/api/devices', createDevicesRouter());
app.use('/api/farm', createFarmRouter(broadcast, terminateWebSockets));
app.use('/api/ai', createAIRouter(broadcast));
app.use('/api/events', createEventsRouter(broadcast));
app.use('/api/insemination', createInseminationRouter(broadcast));
app.use('/api/analytics', createAnalyticsRouter());
app.use('/api/export', createExportRouter());

// Root Health Check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'online',
    service: 'BOVIMOOVE IoT Backend',
    version: '2.1.0-mqtt-dual-temp',
    mqttEnabled: Boolean(process.env.MQTT_BROKER_URL),
    timestamp: new Date().toISOString()
  });
});

// 6b. Serve SPA frontend if built dist exists
const distDir = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    const normalizedPath = (req.path || '').toLowerCase();
    if (normalizedPath === '/api' || normalizedPath.startsWith('/api/') || req.method !== 'GET') return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// مسار API غير موجود: رد JSON بدل صفحة HTML الافتراضية
app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, error: 'المسار المطلوب غير موجود' });
});

// Centralized error handler
app.use((err, _req, res, _next) => {
  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error('Unhandled Server Error:', err);
  const isProd = process.env.NODE_ENV === 'production';
  let message;
  if (status === 400 && err.type === 'entity.parse.failed') message = 'JSON غير صالح في جسم الطلب';
  else if (status === 413) message = 'حجم الطلب أكبر من الحد المسموح';
  else if (status < 500) message = 'طلب غير صالح';
  else message = isProd ? 'حدث خطأ داخلي في الخادم' : (err.message || 'حدث خطأ غير متوقع');
  res.status(status).json({ success: false, error: message });
});

// 7. Periodic background maintenance (cleanup expired sessions & invites)
setInterval(() => {
  try {
    db.prepare("DELETE FROM sessions WHERE revoked_at IS NOT NULL OR datetime(expires_at) < datetime('now', '-7 days')").run();
    db.prepare("DELETE FROM invitations WHERE accepted_at IS NULL AND datetime(expires_at) < datetime('now', '-14 days')").run();
    db.prepare("DELETE FROM password_resets WHERE used_at IS NOT NULL OR datetime(expires_at) < datetime('now', '-7 days')").run();
  } catch (err) {
    console.error('Session maintenance cleanup error:', err.message);
  }
}, 15 * 60 * 1000).unref();

// 8. Start periodic IoT device status monitoring (15-min offline detection & 90-day retention)
startDeviceMonitoring(broadcast);

// 9. Start optional MQTT subscriber when MQTT_BROKER_URL is configured
const _mqttClientHandle = process.env.NODE_ENV !== 'test' ? startMqttSubscriber(broadcast) : null;

// Start Server (Only when run directly, not when imported in test runners)
const isDirectRun = process.argv[1] && (
  process.argv[1].endsWith('server/index.js') || 
  process.argv[1].endsWith('server\\index.js')
);
if (isDirectRun && process.env.NODE_ENV !== 'test') {
  server.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(`🐄 BOVIMOOVE IoT Multi-Tenant Server Running on:`);
    console.log(`   👉 HTTP API:   http://localhost:${PORT}`);
    console.log(`   👉 WebSockets: ws://localhost:${PORT}/ws`);
    console.log(`   👉 IoT Ingest: POST http://localhost:${PORT}/api/telemetry/ingest`);
    console.log(`====================================================`);
  });
}

// إغلاق سليم: إيقاف المشترك MQTT وإنهاء اتصالات WebSocket وإغلاق قاعدة البيانات (دمج WAL) عند SIGTERM/SIGINT
let shuttingDown = false;
async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n🛑 [${signal}] إيقاف الخادم بسلام...`);
  const force = setTimeout(() => process.exit(1), 10000);
  force.unref();
  try { if (_mqttClientHandle) await _mqttClientHandle.stop(); } catch { /* ignore */ }
  for (const client of wss.clients) { try { client.close(1001, 'Server shutting down'); } catch { /* ignore */ } }
  server.close(() => {
    try { db.close(); } catch { /* ignore */ }
    process.exit(0);
  });
}
if (isDirectRun && process.env.NODE_ENV !== 'test') {
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => console.error('Unhandled Promise Rejection:', reason));
}

export { app, server, broadcast };
