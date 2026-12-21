import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import os from 'os';
import dotenv from 'dotenv';
import { hashPassword } from './auth/passwords.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Database path (supports DB_PATH env var for Synology NAS / Docker persistent volume)
// 🧪 في بيئة الاختبار نستخدم قاعدة مؤقتة معزولة دائماً: كانت الاختبارات تكتب في server/cowmonitor.db الحقيقية
// وتترك فيها حسابات مدراء نظام بكلمات مرور معروفة (admin@e2e.com ...) وأجهزة وتنبيهات وهمية.
let dbPath;
if (process.env.DB_PATH) {
  dbPath = path.resolve(process.env.DB_PATH);
} else if (process.env.NODE_ENV === 'test') {
  dbPath = path.join(os.tmpdir(), `cowmonitor-test-${process.pid}-${Date.now()}.db`);
  process.on('exit', () => {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      try { fs.unlinkSync(dbPath + suffix); } catch { /* ignore */ }
    }
  });
} else {
  dbPath = path.join(__dirname, 'cowmonitor.db');
}
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);

// Enable WAL mode (Write-Ahead Logging) for high-concurrency IoT writes (100k+ writes/sec)
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000'); // انتظار قفل SQLite حتى 5 ثوانٍ بدل فشل فوري SQLITE_BUSY

export function initDatabase() {
  db.exec(`
    -- Multi-Tenant Farms
    CREATE TABLE IF NOT EXISTS farms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      location TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Multi-Tenant Users
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL COLLATE NOCASE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_system_admin INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      failed_attempts INTEGER DEFAULT 0,
      locked_until DATETIME,
      last_login_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email COLLATE NOCASE);

    -- Farm Memberships & Roles ('owner' | 'vet' | 'farmer')
    CREATE TABLE IF NOT EXISTS memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      farm_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner', 'vet', 'farmer')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, farm_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);
    CREATE INDEX IF NOT EXISTS idx_memberships_farm ON memberships(farm_id);

    -- User Sessions with SHA-256 Token Hashes
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL,
      active_farm_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      ip TEXT,
      user_agent TEXT,
      revoked_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (active_farm_id) REFERENCES farms(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

    -- Farm Invitations (72h validity)
    CREATE TABLE IF NOT EXISTS invitations (
      id TEXT PRIMARY KEY,
      farm_id TEXT NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE,
      role TEXT NOT NULL CHECK(role IN ('owner', 'vet', 'farmer')),
      token_hash TEXT UNIQUE NOT NULL,
      invited_by TEXT NOT NULL,
      expires_at DATETIME NOT NULL,
      accepted_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE,
      FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_invitations_token_hash ON invitations(token_hash);
    CREATE INDEX IF NOT EXISTS idx_invitations_farm ON invitations(farm_id);

    -- Password Reset Tokens (1h validity)
    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      expires_at DATETIME NOT NULL,
      used_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_password_resets_token_hash ON password_resets(token_hash);

    -- Comprehensive Audit Log
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT,
      farm_id TEXT,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      details TEXT,
      ip TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_log_farm ON audit_log(farm_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log(user_id, created_at DESC);

    -- Cows Table
    CREATE TABLE IF NOT EXISTS cows (
      id TEXT PRIMARY KEY,
      tag_number TEXT NOT NULL,
      name TEXT NOT NULL,
      breed TEXT NOT NULL,
      barn_group TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'lactating', -- lactating, dry, estrus, treatment, pregnant
      status_label TEXT NOT NULL,
      birth_date TEXT,
      lactation_number INTEGER DEFAULT 1,
      days_in_milk INTEGER DEFAULT 0,
      daily_milk_yield REAL DEFAULT 0,
      device_id TEXT,
      collar_battery INTEGER DEFAULT 100,
      signal_rssi INTEGER DEFAULT -60,
      temperature REAL DEFAULT 38.5,
      ambient_temperature REAL DEFAULT NULL,
      rumination INTEGER DEFAULT 450,
      activity_index INTEGER DEFAULT 100,
      health_score INTEGER DEFAULT 95,
      estrus_probability INTEGER DEFAULT 5,
      last_check TEXT DEFAULT 'الآن',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      farm_id TEXT DEFAULT 'farm-default',
      UNIQUE(farm_id, tag_number)
    );

    -- IoT Devices (ESP32 Collars Fleet)
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      device_id TEXT UNIQUE NOT NULL,
      mac_address TEXT,
      firmware_version TEXT DEFAULT 'v1.4.2-lora',
      battery_level INTEGER DEFAULT 100,
      signal_rssi INTEGER DEFAULT -60,
      status TEXT DEFAULT 'online', -- online, standby, offline
      last_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
      cow_id TEXT,
      secret_key TEXT,
      last_seq INTEGER DEFAULT NULL,
      last_boot_id TEXT DEFAULT NULL,
      FOREIGN KEY (cow_id) REFERENCES cows(id) ON DELETE SET NULL
    );

    -- Time-Series Telemetry Table (Handles millions of high-frequency IoT sensor points)
    CREATE TABLE IF NOT EXISTS telemetry_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cow_id TEXT,
      device_id TEXT NOT NULL,
      temperature REAL NOT NULL,
      ambient_temperature REAL DEFAULT NULL,
      rumination INTEGER,
      activity_index INTEGER,
      battery INTEGER,
      rssi INTEGER,
      recorded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      farm_id TEXT DEFAULT 'farm-default',
      FOREIGN KEY (cow_id) REFERENCES cows(id) ON DELETE SET NULL,
      FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE
    );

    -- High-Performance Indexes for Time-Series queries
    CREATE INDEX IF NOT EXISTS idx_telemetry_cow_time ON telemetry_records(cow_id, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_telemetry_device_time ON telemetry_records(device_id, recorded_at DESC);

    -- Smart Alerts Table
    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cow_id TEXT,
      tag_number TEXT,
      cow_name TEXT,
      type TEXT NOT NULL, -- fever, estrus, mastitis, battery, rumination_drop
      severity TEXT NOT NULL DEFAULT 'warning', -- critical, warning, info
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      action_tip TEXT,
      acknowledged INTEGER DEFAULT 0, -- 0 = active, 1 = acknowledged
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (cow_id) REFERENCES cows(id) ON DELETE SET NULL
    );

    -- Medical / Vet Notes Table
    CREATE TABLE IF NOT EXISTS medical_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cow_id TEXT NOT NULL,
      author TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (cow_id) REFERENCES cows(id) ON DELETE CASCADE
    );

    -- Farm Global Settings & Thresholds
    CREATE TABLE IF NOT EXISTS farm_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farm_name TEXT DEFAULT 'مزرعة الواحة النموذجية للألبان',
      location TEXT DEFAULT 'المنطقة الزراعية، القطاع الشمالي',
      fever_threshold REAL DEFAULT 39.3,
      rumination_min_threshold INTEGER DEFAULT 320,
      estrus_activity_multiplier REAL DEFAULT 1.8,
      thi_index REAL DEFAULT 71.4,
      thi_status TEXT DEFAULT 'تحذير إجهاد حراري معتدل',
      iot_api_key TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      farm_id TEXT UNIQUE
    );

    -- Security Audit Logs Table (Tracks security events, tampering, and rate-limits)
    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      severity TEXT DEFAULT 'warning',
      device_id TEXT,
      message TEXT NOT NULL,
      client_ip TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- AI Individual Baselines Table (Dynamic Gaussian Rolling Baselines per Cow)
    CREATE TABLE IF NOT EXISTS cow_baselines (
      cow_id TEXT PRIMARY KEY,
      mean_temp REAL DEFAULT 38.5,
      std_temp REAL DEFAULT 0.25,
      mean_activity REAL DEFAULT 100.0,
      std_activity REAL DEFAULT 15.0,
      mean_rumination REAL DEFAULT 480.0,
      std_rumination REAL DEFAULT 35.0,
      rolling_days INTEGER DEFAULT 7,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (cow_id) REFERENCES cows(id) ON DELETE CASCADE
    );

    -- AI Predictions & Inference Audit Table
    CREATE TABLE IF NOT EXISTS ai_predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cow_id TEXT NOT NULL,
      model_type TEXT NOT NULL, -- estrus_golden_window, subclinical_mastitis, calving_hypothermia, lameness
      prediction_score REAL NOT NULL,
      confidence_level REAL DEFAULT 0.90,
      risk_label TEXT NOT NULL,
      recommended_action TEXT NOT NULL,
      lead_time_hours INTEGER DEFAULT 24,
      features_snapshot TEXT, -- JSON summary of Z-scores
      verified_by_vet INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (cow_id) REFERENCES cows(id) ON DELETE CASCADE
    );

    -- Alert Reviews Table (Ground Truth Verification & Response Timing)
    CREATE TABLE IF NOT EXISTS alert_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_id INTEGER NOT NULL,
      reviewer TEXT NOT NULL,
      verdict TEXT NOT NULL CHECK(verdict IN ('confirmed', 'false_positive', 'uncertain')),
      diagnosis TEXT NOT NULL,
      notes TEXT,
      severity_confirmed TEXT,
      reviewed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      response_minutes INTEGER DEFAULT 0,
      farm_id TEXT DEFAULT 'farm-default',
      FOREIGN KEY (alert_id) REFERENCES alerts(id) ON DELETE CASCADE,
      FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_alert_reviews_alert ON alert_reviews(alert_id, reviewed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_alert_reviews_farm ON alert_reviews(farm_id);

    -- Manual Missed Events Table (Ground truth for calculating sensitivity & false negatives)
    CREATE TABLE IF NOT EXISTS manual_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cow_id TEXT NOT NULL,
      event_type TEXT NOT NULL CHECK(event_type IN ('estrus', 'mastitis', 'fever', 'lameness', 'calving', 'other')),
      occurred_at DATETIME NOT NULL,
      detected_by_system INTEGER DEFAULT 0 CHECK(detected_by_system IN (0, 1)),
      notes TEXT,
      recorded_by TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      farm_id TEXT DEFAULT 'farm-default',
      FOREIGN KEY (cow_id) REFERENCES cows(id) ON DELETE CASCADE,
      FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_manual_events_cow ON manual_events(cow_id, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_manual_events_farm ON manual_events(farm_id);

    -- Insemination Outcomes Table (Ground truth for estrus detection & conception rate)
    CREATE TABLE IF NOT EXISTS insemination_outcomes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cow_id TEXT NOT NULL,
      alert_id INTEGER,
      inseminated_at DATETIME NOT NULL,
      pregnancy_confirmed INTEGER CHECK(pregnancy_confirmed IS NULL OR pregnancy_confirmed IN (0, 1)),
      confirmed_at DATETIME,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      farm_id TEXT DEFAULT 'farm-default',
      FOREIGN KEY (cow_id) REFERENCES cows(id) ON DELETE CASCADE,
      FOREIGN KEY (alert_id) REFERENCES alerts(id) ON DELETE SET NULL,
      FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_inseminations_cow ON insemination_outcomes(cow_id, inseminated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_inseminations_alert ON insemination_outcomes(alert_id);
    CREATE INDEX IF NOT EXISTS idx_inseminations_farm ON insemination_outcomes(farm_id);

    -- Rule Configurations Table (Versioned thresholds & Shadow Mode support)
    CREATE TABLE IF NOT EXISTS rule_configurations (
      id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      name TEXT NOT NULL,
      is_active INTEGER DEFAULT 1,
      is_shadow INTEGER DEFAULT 0,
      fever_threshold REAL DEFAULT 39.3,
      rumination_drop_min INTEGER DEFAULT 320,
      estrus_activity_min INTEGER DEFAULT 210,
      estrus_rumination_max INTEGER DEFAULT 360,
      battery_warning_threshold INTEGER DEFAULT 15,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      farm_id TEXT DEFAULT 'farm-default',
      UNIQUE(farm_id, version)
    );
    CREATE INDEX IF NOT EXISTS idx_rule_configs_farm ON rule_configurations(farm_id);
  `);

  // Safe migration for new columns in cows table
  const columnsToAdd = [
    { name: 'calving_risk', type: "TEXT DEFAULT 'none'" },
    { name: 'lameness_score', type: "INTEGER DEFAULT 10" },
    { name: 'insemination_window_hours', type: "INTEGER DEFAULT 0" },
    { name: 'last_ai_analysis', type: "DATETIME DEFAULT CURRENT_TIMESTAMP" }
  ];

  for (const col of columnsToAdd) {
    try {
      db.prepare(`ALTER TABLE cows ADD COLUMN ${col.name} ${col.type}`).run();
    } catch {
      // Column already exists, ignore
    }
  }

  // Safe migration for devices table: secret_key, last_seq, last_boot_id
  const deviceColumns = [
    { name: 'secret_key', type: 'TEXT' },
    { name: 'last_seq', type: 'INTEGER DEFAULT NULL' },
    { name: 'last_boot_id', type: 'TEXT DEFAULT NULL' }
  ];
  for (const col of deviceColumns) {
    try {
      db.prepare(`ALTER TABLE devices ADD COLUMN ${col.name} ${col.type}`).run();
    } catch {
      // Column already exists
    }
  }

  // Safe migration for telemetry_records: firmware_version, raw_payload, seq
  const telemetryColumns = [
    { name: 'firmware_version', type: "TEXT DEFAULT 'v1.4.2-lora'" },
    { name: 'raw_payload', type: 'TEXT' },
    { name: 'seq', type: 'INTEGER' }
  ];
  for (const col of telemetryColumns) {
    try {
      db.prepare(`ALTER TABLE telemetry_records ADD COLUMN ${col.name} ${col.type}`).run();
    } catch {
      // Column already exists
    }
  }

  // Safe migration for alerts: rule_version, features_snapshot, is_shadow
  const alertColumns = [
    { name: 'rule_version', type: "TEXT DEFAULT 'v2.0-composite'" },
    { name: 'features_snapshot', type: 'TEXT' },
    { name: 'is_shadow', type: 'INTEGER DEFAULT 0' }
  ];
  for (const col of alertColumns) {
    try {
      db.prepare(`ALTER TABLE alerts ADD COLUMN ${col.name} ${col.type}`).run();
    } catch {
      // Column already exists
    }
  }

  // Multi-Tenant Migration: Add farm_id to all relevant domain tables and backfill to default farm
  const tablesForFarmId = [
    'cows',
    'devices',
    'alerts',
    'alert_reviews',
    'manual_events',
    'insemination_outcomes',
    'rule_configurations',
    'medical_notes',
    'telemetry_records',
    'farm_settings',
    'cow_baselines',
    'ai_predictions',
    'security_audit_logs'
  ];

  for (const table of tablesForFarmId) {
    try {
      db.prepare(`ALTER TABLE ${table} ADD COLUMN farm_id TEXT`).run();
    } catch {
      // Column already exists
    }
  }

  // 1. Ensure default farm exists in farms table
  const defaultFarmId = 'farm-default';
  const existingFarm = db.prepare('SELECT id FROM farms WHERE id = ?').get(defaultFarmId);
  if (!existingFarm) {
    let farmName = 'مزرعة الواحة النموذجية للألبان';
    let farmLoc = 'المنطقة الزراعية، القطاع الشمالي';
    try {
      const s = db.prepare('SELECT farm_name, location FROM farm_settings LIMIT 1').get();
      if (s?.farm_name) farmName = s.farm_name;
      if (s?.location) farmLoc = s.location;
    } catch {
      // ignore
    }
    db.prepare('INSERT INTO farms (id, name, location) VALUES (?, ?, ?)').run(defaultFarmId, farmName, farmLoc);
  }

  // 2. Populate farm_id for all existing rows and create indexes
  for (const table of tablesForFarmId) {
    try {
      db.prepare(`UPDATE ${table} SET farm_id = ? WHERE farm_id IS NULL OR farm_id = ''`).run(defaultFarmId);
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_${table}_farm_id ON ${table}(farm_id)`).run();
    } catch {
      // ignore
    }
  }

  // Ensure shadow index on alerts (now that farm_id and is_shadow both exist)
  try {
    db.prepare('CREATE INDEX IF NOT EXISTS idx_alerts_shadow ON alerts(farm_id, is_shadow)').run();
  } catch {}

  // Migrate legacy cows global UNIQUE(tag_number) to per-farm UNIQUE(farm_id, tag_number)
  try {
    const cowsDef = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='cows'").get();
    if (cowsDef && cowsDef.sql && !cowsDef.sql.includes('UNIQUE(farm_id, tag_number)')) {
      db.pragma('foreign_keys = OFF');
      try {
        db.transaction(() => {
          db.prepare('DROP TABLE IF EXISTS cows_new').run();
          db.prepare(`
            CREATE TABLE cows_new (
              id TEXT PRIMARY KEY,
              tag_number TEXT NOT NULL,
              name TEXT NOT NULL,
              breed TEXT NOT NULL,
              barn_group TEXT NOT NULL,
              status TEXT NOT NULL DEFAULT 'lactating',
              status_label TEXT NOT NULL,
              birth_date TEXT,
              lactation_number INTEGER DEFAULT 1,
              days_in_milk INTEGER DEFAULT 0,
              daily_milk_yield REAL DEFAULT 0,
              device_id TEXT,
              collar_battery INTEGER DEFAULT 100,
              signal_rssi INTEGER DEFAULT -60,
              temperature REAL DEFAULT 38.5,
              rumination INTEGER DEFAULT 450,
              activity_index INTEGER DEFAULT 100,
              health_score INTEGER DEFAULT 95,
              estrus_probability INTEGER DEFAULT 5,
              last_check TEXT DEFAULT 'الآن',
              created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              calving_risk TEXT DEFAULT 'none',
              lameness_score INTEGER DEFAULT 10,
              insemination_window_hours INTEGER DEFAULT 0,
              last_ai_analysis DATETIME DEFAULT CURRENT_TIMESTAMP,
              farm_id TEXT DEFAULT 'farm-default',
              UNIQUE(farm_id, tag_number)
            )
          `).run();
          db.prepare(`
            INSERT INTO cows_new (
              id, tag_number, name, breed, barn_group, status, status_label,
              birth_date, lactation_number, days_in_milk, daily_milk_yield,
              device_id, collar_battery, signal_rssi, temperature, rumination,
              activity_index, health_score, estrus_probability, last_check,
              created_at, updated_at, calving_risk, lameness_score,
              insemination_window_hours, last_ai_analysis, farm_id
            )
            SELECT
              id, tag_number, name, breed, barn_group, status, status_label,
              birth_date, lactation_number, days_in_milk, daily_milk_yield,
              device_id, collar_battery, signal_rssi, temperature, rumination,
              activity_index, health_score, estrus_probability, last_check,
              created_at, updated_at, calving_risk, lameness_score,
              insemination_window_hours, last_ai_analysis, COALESCE(farm_id, 'farm-default')
            FROM cows
          `).run();
          db.prepare('DROP TABLE cows').run();
          db.prepare('ALTER TABLE cows_new RENAME TO cows').run();
          db.prepare('CREATE INDEX IF NOT EXISTS idx_cows_farm_id ON cows(farm_id)').run();
        })();
      } finally {
        db.pragma('foreign_keys = ON');
      }
    }
  } catch (err) {
    console.warn('cows migration note:', err.message);
  }

  // Remove legacy CHECK (id = 1) constraint from farm_settings if present
  try {
    const farmSettingsDef = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='farm_settings'").get();
    if (farmSettingsDef && farmSettingsDef.sql.includes('CHECK (id = 1)')) {
      db.transaction(() => {
        db.prepare('DROP TABLE IF EXISTS farm_settings_new').run();
        db.prepare(`
          CREATE TABLE farm_settings_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            farm_name TEXT DEFAULT 'مزرعة الواحة النموذجية للألبان',
            location TEXT DEFAULT 'المنطقة الزراعية، القطاع الشمالي',
            fever_threshold REAL DEFAULT 39.3,
            rumination_min_threshold INTEGER DEFAULT 320,
            estrus_activity_multiplier REAL DEFAULT 1.8,
            thi_index REAL DEFAULT 71.4,
            thi_status TEXT DEFAULT 'تحذير إجهاد حراري معتدل',
            iot_api_key TEXT,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            farm_id TEXT UNIQUE
          )
        `).run();
        db.prepare(`
          INSERT INTO farm_settings_new (id, farm_name, location, fever_threshold, rumination_min_threshold, estrus_activity_multiplier, thi_index, thi_status, iot_api_key, updated_at, farm_id)
          SELECT id, farm_name, location, fever_threshold, rumination_min_threshold, estrus_activity_multiplier, thi_index, thi_status, iot_api_key, updated_at, farm_id FROM farm_settings
        `).run();
        db.prepare('DROP TABLE farm_settings').run();
        db.prepare('ALTER TABLE farm_settings_new RENAME TO farm_settings').run();
      })();
    }
  } catch (err) {
    console.warn('farm_settings migration note:', err.message);
  }

  // Safe migration for farm_settings: activity_min_threshold
  try {
    db.prepare('ALTER TABLE farm_settings ADD COLUMN activity_min_threshold INTEGER DEFAULT 60').run();
  } catch {
    // Column already exists
  }
  // Ensure unique index for farm_settings per farm
  try {
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_farm_settings_farm_id ON farm_settings(farm_id)').run();
  } catch {
    // ignore
  }

  // Safe migration for telemetry_records: Make cow_id accept NULL (ON DELETE SET NULL) for unassigned collars
  try {
    const telemetryInfo = db.prepare('PRAGMA table_info(telemetry_records)').all();
    const cowIdCol = telemetryInfo.find(c => c.name === 'cow_id');
    if (cowIdCol && cowIdCol.notnull === 1) {
      db.pragma('foreign_keys = OFF');
      try {
        db.exec(`
          CREATE TABLE telemetry_records_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cow_id TEXT,
            device_id TEXT NOT NULL,
            temperature REAL NOT NULL,
            rumination INTEGER,
            activity_index INTEGER,
            battery INTEGER,
            rssi INTEGER,
            recorded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            farm_id TEXT DEFAULT 'farm-default',
            firmware_version TEXT DEFAULT 'v1.4.2-lora',
            raw_payload TEXT,
            seq INTEGER,
            FOREIGN KEY (cow_id) REFERENCES cows(id) ON DELETE SET NULL,
            FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE CASCADE
          );
          INSERT INTO telemetry_records_new (
            id, cow_id, device_id, temperature, rumination, activity_index,
            battery, rssi, recorded_at, farm_id, firmware_version, raw_payload, seq
          )
          SELECT
            id, cow_id, device_id, temperature, rumination, activity_index,
            battery, rssi, recorded_at, COALESCE(farm_id, 'farm-default'),
            firmware_version, raw_payload, seq
          FROM telemetry_records;
          DROP TABLE telemetry_records;
          ALTER TABLE telemetry_records_new RENAME TO telemetry_records;
          CREATE INDEX IF NOT EXISTS idx_telemetry_cow_time ON telemetry_records(cow_id, recorded_at DESC);
          CREATE INDEX IF NOT EXISTS idx_telemetry_device_time ON telemetry_records(device_id, recorded_at DESC);
          CREATE INDEX IF NOT EXISTS idx_telemetry_farm ON telemetry_records(farm_id, recorded_at DESC);
        `);
      } finally {
        db.pragma('foreign_keys = ON');
      }
    }
  } catch (err) {
    console.error('telemetry_records migration notice:', err.message);
  }

  // Safe migration for dual temperature sensors (MLX90614 body temp + DS18B20 ambient/skin temp)
  for (const tbl of ['cows', 'telemetry_records']) {
    try {
      db.prepare(`ALTER TABLE ${tbl} ADD COLUMN ambient_temperature REAL DEFAULT NULL`).run();
    } catch {
      // Column already exists
    }
  }

  // Safe migration for real estrus cycle onset tracking (enables live stage progression)
  try {
    db.prepare('ALTER TABLE cows ADD COLUMN estrus_started_at DATETIME DEFAULT NULL').run();
  } catch {
    // Column already exists
  }

  // Ensure all existing devices have a unique strong secret_key
  const devicesWithoutSecret = db.prepare("SELECT id, device_id FROM devices WHERE secret_key IS NULL OR secret_key = ''").all();
  const updateDeviceSecret = db.prepare('UPDATE devices SET secret_key = ? WHERE id = ?');
  for (const dev of devicesWithoutSecret) {
    // Generate secure 64-char hex secret
    const sec = crypto.randomBytes(32).toString('hex');
    updateDeviceSecret.run(sec, dev.id);
  }

  // Populate default baseline if missing
  const cowsList = db.prepare('SELECT id, temperature, rumination, activity_index FROM cows').all();
  const insertBaseline = db.prepare(`
    INSERT INTO cow_baselines (cow_id, mean_temp, std_temp, mean_activity, std_activity, mean_rumination, std_rumination)
    VALUES (?, ?, 0.25, ?, 18.0, ?, 35.0)
    ON CONFLICT(cow_id) DO NOTHING
  `);

  for (const cow of cowsList) {
    insertBaseline.run(cow.id, cow.temperature || 38.5, cow.activity_index || 100, cow.rumination || 480);
  }

  // Initialize farm settings if not exists or update legacy secret
  const checkSettings = db.prepare('SELECT COUNT(*) as count FROM farm_settings').get();
  const defaultMasterKey = process.env.FARM_SECRET_KEY || process.env.IOT_API_KEY || crypto.randomBytes(32).toString('hex');
  if (checkSettings.count === 0) {
    db.prepare(`
      INSERT INTO farm_settings (id, farm_name, location, fever_threshold, rumination_min_threshold, iot_api_key, farm_id)
      VALUES (1, 'مزرعة الواحة النموذجية للألبان', 'المنطقة الزراعية، القطاع الشمالي', 39.3, 320, ?, ?)
    `).run(defaultMasterKey, defaultFarmId);
  } else {
    // Eradicate hardcoded legacy token if present in DB
    db.prepare(`
      UPDATE farm_settings
      SET iot_api_key = ?, farm_id = COALESCE(farm_id, ?)
      WHERE id = 1 AND (iot_api_key = 'cowmonitor-secret-token-2026' OR iot_api_key IS NULL OR farm_id IS NULL)
    `).run(defaultMasterKey, defaultFarmId);
  }

  // Migrate legacy rule_configurations global UNIQUE(version) to per-farm UNIQUE(farm_id, version)
  try {
    const rcDef = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='rule_configurations'").get();
    if (rcDef && rcDef.sql && !rcDef.sql.includes('UNIQUE(farm_id, version)')) {
      db.transaction(() => {
        db.prepare('DROP TABLE IF EXISTS rule_configurations_new').run();
        db.prepare(`
          CREATE TABLE rule_configurations_new (
            id TEXT PRIMARY KEY,
            version TEXT NOT NULL,
            name TEXT NOT NULL,
            is_active INTEGER DEFAULT 1,
            is_shadow INTEGER DEFAULT 0,
            fever_threshold REAL DEFAULT 39.3,
            rumination_drop_min INTEGER DEFAULT 320,
            estrus_activity_min INTEGER DEFAULT 210,
            estrus_rumination_max INTEGER DEFAULT 360,
            battery_warning_threshold INTEGER DEFAULT 15,
            notes TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            farm_id TEXT DEFAULT 'farm-default',
            UNIQUE(farm_id, version)
          )
        `).run();
        db.prepare(`
          INSERT INTO rule_configurations_new (
            id, version, name, is_active, is_shadow, fever_threshold, rumination_drop_min,
            estrus_activity_min, estrus_rumination_max, battery_warning_threshold, notes, created_at, farm_id
          )
          SELECT id, version, name, is_active, is_shadow, fever_threshold, rumination_drop_min,
            estrus_activity_min, estrus_rumination_max, battery_warning_threshold, notes, created_at, COALESCE(farm_id, 'farm-default')
          FROM rule_configurations
        `).run();
        db.prepare('DROP TABLE rule_configurations').run();
        db.prepare('ALTER TABLE rule_configurations_new RENAME TO rule_configurations').run();
        db.prepare('CREATE INDEX IF NOT EXISTS idx_rule_configs_farm ON rule_configurations(farm_id)').run();
      })();
    }
  } catch (err) {
    console.warn('rule_configurations migration note:', err.message);
  }

  // Seed default versioned rule configurations (Production vs Shadow Mode)
  try {
    const seedRule = db.prepare(`
      INSERT INTO rule_configurations (
        id, version, name, is_active, is_shadow, fever_threshold, rumination_drop_min,
        estrus_activity_min, estrus_rumination_max, battery_warning_threshold, notes, farm_id
      ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(farm_id, version) DO NOTHING
    `);

    // 1. Production Rule Configuration (v2.4-production)
    seedRule.run(
      'rule-v2.4-prod',
      'v2.4-production',
      'قواعد الإنتاج الميداني المعتمدة',
      0, // is_shadow = 0 (Visible to Farmer and Vet)
      39.3, // fever
      320,  // rumination drop
      210,  // estrus activity min
      360,  // estrus rumination max
      15,   // battery
      'القواعد التشغيلية المعتمدة المستقرة لكافة الحظائر',
      defaultFarmId
    );

    // 2. Experimental Shadow Mode Rule Configuration (v3.0-shadow-experimental)
    seedRule.run(
      'rule-v3.0-shadow',
      'v3.0-shadow-experimental',
      'قواعد تجريبية فائقة الحساسية (Shadow Mode)',
      1, // is_shadow = 1 (Logged silently, visible ONLY to Vet for A/B accuracy benchmarking)
      39.1, // more sensitive fever threshold
      340,  // earlier rumination suppression detection
      190,  // earlier estrus detection
      380,  // wider rumination window
      15,   // battery
      'وضع المراقبة الصامتة لمقارنة الدقة قبل تعميمها وتفادي إزعاج الفلاح',
      defaultFarmId
    );
  } catch (err) {
    console.warn('rule_configurations seeding notice:', err.message);
  }

  // Seed initial data if cows table is empty
  seedInitialData();
}

function seedInitialData() {
  // 🚫 لا بيانات تجريبية في الإنتاج: كانت قاعدة جديدة تُملأ ببقرات وتنبيهات وهمية (وأجهزة بمفاتيح عشوائية)
  // تظهر للمزارع الحقيقي كأنها بياناته. للتفعيل الصريح (عروض/تجارب): SEED_DEMO_DATA=1
  if (process.env.NODE_ENV === 'production' && process.env.SEED_DEMO_DATA !== '1') return;
  const checkCows = db.prepare('SELECT COUNT(*) as count FROM cows').get();
  if (checkCows.count > 0) return;

  const insertCow = db.prepare(`
    INSERT INTO cows (
      id, tag_number, name, breed, barn_group, status, status_label,
      birth_date, lactation_number, days_in_milk, daily_milk_yield,
      device_id, collar_battery, signal_rssi, temperature, rumination,
      activity_index, health_score, estrus_probability, last_check, farm_id
    ) VALUES (
      @id, @tagNumber, @name, @breed, @group, @status, @statusLabel,
      @birthDate, @lactationNumber, @daysInMilk, @dailyMilkYield,
      @deviceId, @collarBattery, @signalRssi, @temperature, @rumination,
      @activityIndex, @healthScore, @estrusProbability, @lastCheck, 'farm-default'
    )
  `);

  const initialCows = [
    {
      id: "cow-1042",
      tagNumber: "1042",
      name: "نجمة",
      breed: "هولشتاين (Holstein)",
      group: "حظيرة الحليب (أ)",
      status: "lactating",
      statusLabel: "حلوب نشطة",
      birthDate: "2021-03-15",
      lactationNumber: 2,
      daysInMilk: 112,
      dailyMilkYield: 34.5,
      deviceId: "ESP32-CM-9A4B",
      collarBattery: 92,
      signalRssi: -64,
      temperature: 38.6,
      rumination: 495,
      activityIndex: 104,
      healthScore: 96,
      estrusProbability: 8,
      lastCheck: "منذ دقيقة"
    },
    {
      id: "cow-1088",
      tagNumber: "1088",
      name: "ريحانة",
      breed: "مونتبليارد (Montbéliarde)",
      group: "حظيرة الحليب (أ)",
      status: "estrus",
      statusLabel: "فترة شبق (جاهزة للتلقيح)",
      birthDate: "2022-01-10",
      lactationNumber: 1,
      daysInMilk: 64,
      dailyMilkYield: 29.0,
      deviceId: "ESP32-CM-8B12",
      collarBattery: 85,
      signalRssi: -58,
      temperature: 39.1,
      rumination: 320,
      activityIndex: 245,
      healthScore: 92,
      estrusProbability: 94,
      lastCheck: "منذ دقيقة"
    },
    {
      id: "cow-1015",
      tagNumber: "1015",
      name: "وردة",
      breed: "هولشتاين (Holstein)",
      group: "حظيرة العزل الصحي",
      status: "treatment",
      statusLabel: "تحت العلاج (اشتباه حمى)",
      birthDate: "2020-07-22",
      lactationNumber: 3,
      daysInMilk: 180,
      dailyMilkYield: 21.0,
      deviceId: "ESP32-CM-7C33",
      collarBattery: 78,
      signalRssi: -72,
      temperature: 40.2,
      rumination: 210,
      activityIndex: 45,
      healthScore: 48,
      estrusProbability: 2,
      lastCheck: "الآن (بث مباشر)"
    },
    {
      id: "cow-1104",
      tagNumber: "1104",
      name: "بشرى",
      breed: "هولشتاين (Holstein)",
      group: "حظيرة الحليب (ب)",
      status: "pregnant",
      statusLabel: "حامل (الشهر 6)",
      birthDate: "2021-09-05",
      lactationNumber: 2,
      daysInMilk: 220,
      dailyMilkYield: 26.5,
      deviceId: "ESP32-CM-6F91",
      collarBattery: 95,
      signalRssi: -62,
      temperature: 38.5,
      rumination: 470,
      activityIndex: 98,
      healthScore: 97,
      estrusProbability: 1,
      lastCheck: "منذ 3 دقائق"
    },
    {
      id: "cow-1065",
      tagNumber: "1065",
      name: "لؤلؤة",
      breed: "مونتبليارد (Montbéliarde)",
      group: "حظيرة التجفيف",
      status: "dry",
      statusLabel: "فترة تجفيف مريح",
      birthDate: "2019-11-12",
      lactationNumber: 4,
      daysInMilk: 0,
      dailyMilkYield: 0,
      deviceId: "ESP32-CM-5E20",
      collarBattery: 64,
      signalRssi: -75,
      temperature: 38.4,
      rumination: 510,
      activityIndex: 88,
      healthScore: 99,
      estrusProbability: 0,
      lastCheck: "منذ 6 دقائق"
    }
  ];

  const insertTelemetry = db.prepare(`
    INSERT INTO telemetry_records (
      cow_id, device_id, temperature, rumination, activity_index, battery, rssi, recorded_at, farm_id
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, 'farm-default'
    )
  `);

  const insertDevice = db.prepare(`
    INSERT INTO devices (
      id, device_id, mac_address, firmware_version, battery_level, signal_rssi, status, cow_id, secret_key, farm_id
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, 'farm-default'
    )
  `);

  const insertAlert = db.prepare(`
    INSERT INTO alerts (
      cow_id, tag_number, cow_name, type, severity, title, description, action_tip, acknowledged, farm_id
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, 'farm-default'
    )
  `);

  const transaction = db.transaction(() => {
    for (const cow of initialCows) {
      insertCow.run(cow);

      const devSecret = crypto.randomBytes(32).toString('hex');
      insertDevice.run(
        `dev-${cow.tagNumber}`,
        cow.deviceId,
        `24:0A:C4:${cow.tagNumber.slice(0, 2)}:${cow.tagNumber.slice(2, 4)}:01`,
        'v1.4.2-lora',
        cow.collarBattery,
        cow.signalRssi,
        'online',
        cow.id,
        devSecret
      );

      // Seed 24h of history points
      const now = Date.now();
      for (let h = 24; h >= 0; h -= 4) {
        const timePoint = new Date(now - h * 3600 * 1000).toISOString();
        const tempVariation = (Math.random() * 0.4 - 0.2).toFixed(1);
        insertTelemetry.run(
          cow.id,
          cow.deviceId,
          cow.status === 'treatment' ? (40.0 + parseFloat(tempVariation)) : (38.5 + parseFloat(tempVariation)),
          cow.rumination,
          cow.activityIndex,
          cow.collarBattery,
          cow.signalRssi,
          timePoint
        );
      }
    }

    // Seed realistic initial alerts
    insertAlert.run(
      'cow-1015',
      '1015',
      'وردة',
      'fever',
      'critical',
      'ارتفاع حرج في درجة الحرارة (40.2°C)',
      'سجل طوق ESP32-CM-7C33 تجاوز عتبة الحمى مع هبوط حاد في مؤشر الحركة.',
      'افصل البقرة فوراً في حظيرة العزل، وقم باستدعاء الطبيب البيطري.',
      0
    );

    insertAlert.run(
      'cow-1088',
      '1088',
      'ريحانة',
      'estrus',
      'warning',
      'رصد ذروة شبق قوية (احتمالية 94%)',
      'سجل الحساس قفزة هائلة في مؤشر الحركة وارتفاعاً طفيفاً في الحرارة.',
      'النافذة المثالية للتلقيح الاصطناعي هي خلال الـ 10 ساعات القادمة.',
      0
    );
  });

  transaction();
}

/**
 * جلب أو تهيئة إعدادات مزرعة معينة
 */
export function getOrCreateFarmSettings(farmId = 'farm-default') {
  let settings = db.prepare('SELECT * FROM farm_settings WHERE farm_id = ?').get(farmId);
  if (!settings) {
    const farm = db.prepare('SELECT name, location FROM farms WHERE id = ?').get(farmId);
    const farmName = farm?.name || 'مزرعة جديدة';
    const location = farm?.location || 'المنطقة الزراعية';
    const apiKey = crypto.randomBytes(32).toString('hex');
    db.prepare(`
      INSERT INTO farm_settings (farm_name, location, fever_threshold, rumination_min_threshold, iot_api_key, farm_id)
      VALUES (?, ?, 39.3, 320, ?, ?)
    `).run(farmName, location, apiKey, farmId);
    settings = db.prepare('SELECT * FROM farm_settings WHERE farm_id = ?').get(farmId);
  }
  return settings;
}

/**
 * تسجيل العمليات في سجل التدقيق الموحد (Audit Log)
 */
export function logAudit(userId, farmId, action, targetType = null, targetId = null, details = null, ip = null) {
  try {
    let validUserId = null;
    if (userId) {
      const u = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
      if (u) validUserId = u.id;
    }
    let validFarmId = null;
    if (farmId) {
      const f = db.prepare('SELECT id FROM farms WHERE id = ?').get(farmId);
      if (f) validFarmId = f.id;
    }
    const detailsStr = details && typeof details === 'object' ? JSON.stringify(details) : (details || null);
    db.prepare(`
      INSERT INTO audit_log (user_id, farm_id, action, target_type, target_id, details, ip)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(validUserId, validFarmId, action, targetType, targetId, detailsStr, ip || null);
  } catch {
    // Quietly ignore if database write fails
  }
}

/**
 * تهيئة المستخدمين الأوليين المحددين من متغيرات البيئة (Admin / Vet / Farmer)
 */
export async function seedInitialUsersFromEnv() {
  const initialUsers = [
    {
      email: (process.env.ADMIN_EMAIL || 'admin@cowmonitor.com').trim().toLowerCase(),
      password: process.env.ADMIN_PASSWORD,
      name: process.env.ADMIN_NAME || 'المدير العام للمنظومة',
      isSystemAdmin: 1,
      role: 'owner',
      id: 'usr-admin-initial'
    },
    {
      email: (process.env.VET_EMAIL || 'vet@cowmonitor.com').trim().toLowerCase(),
      password: process.env.VET_PASSWORD,
      name: process.env.VET_NAME || 'د. كريم البيطري',
      isSystemAdmin: 0,
      role: 'vet',
      id: 'usr-vet-initial'
    },
    {
      email: (process.env.FARMER_EMAIL || 'farmer@cowmonitor.com').trim().toLowerCase(),
      password: process.env.FARMER_PASSWORD,
      name: process.env.FARMER_NAME || 'سالم المزارع',
      isSystemAdmin: 0,
      role: 'farmer',
      id: 'usr-farmer-initial'
    }
  ];

  for (const u of initialUsers) {
    // لا توجد كلمات مرور افتراضية: لا يُنشأ الحساب إلا إذا حُددت كلمة مروره صراحةً في البيئة
    if (!u.password) continue;
    try {
      const existing = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(u.email);
      if (!existing) {
        const passHash = await hashPassword(u.password);
        db.prepare(`
          INSERT INTO users (id, email, name, password_hash, is_system_admin, is_active)
          VALUES (?, ?, ?, ?, ?, 1)
        `).run(u.id, u.email, u.name, passHash, u.isSystemAdmin);

        db.prepare(`
          INSERT INTO memberships (user_id, farm_id, role)
          VALUES (?, 'farm-default', ?)
          ON CONFLICT(user_id, farm_id) DO UPDATE SET role = excluded.role
        `).run(u.id, u.role);
      }
    } catch (err) {
      console.warn('Initial user seeding notice:', err.message);
    }
  }
}

export default db;
