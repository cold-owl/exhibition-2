import {
  VALID_DEVICES, DEFAULT_WELCOME, DEFAULT_EXPERIENCE, DEFAULT_PAGE_CFG, DEFAULT_QUESTIONS,
  cleanSlug, parseSetting, isQuestionVisible
} from './utils.js';

const SCHEMA_VERSION = '"4"';
let schemaVerified = false;

async function tableExists(db, table) {
  const row = await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`).bind(table).first();
  return Boolean(row);
}

async function hasCol(db, table, col) {
  const info = await db.prepare(`PRAGMA table_info(${table})`).all();
  return info.results.length === 0 ? null : info.results.some(c => c.name === col);
}

export async function ensureSchema(db) {
  if (!db) throw Object.assign(new Error('D1 binding DB is not configured'), { status: 500 });
  if (schemaVerified) return;

  const fastCheck = await db.prepare(
    `SELECT value_json FROM settings WHERE org_id = 'platform' AND key = 'schema_v'`
  ).first().catch(() => null);

  if (fastCheck?.value_json === SCHEMA_VERSION) {
    schemaVerified = true;
    return;
  }

  const now = new Date().toISOString();

  await db.prepare(`CREATE TABLE IF NOT EXISTS forms (
    id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    owner_id TEXT NOT NULL, owner_username TEXT NOT NULL, created_at TEXT NOT NULL
  )`).run();

  if (await tableExists(db, 'organizations')) {
    await db.prepare(`INSERT OR IGNORE INTO forms (id, slug, name, owner_id, owner_username, created_at)
      SELECT id, slug, name, 'super', 'superadmin', created_at FROM organizations`).run();
  }

  if ((await hasCol(db, 'admins', 'org_id')) === true) {
    await db.prepare(`DROP TABLE IF EXISTS admins_v2`).run();
    await db.prepare(`CREATE TABLE admins_v2 (
      id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, role TEXT NOT NULL DEFAULT 'admin',
      password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, last_login_at TEXT
    )`).run();
    await db.prepare(`INSERT OR IGNORE INTO admins_v2 (id, username, role, password_hash, active, created_at)
      SELECT id, username, 'admin', password_hash, active, created_at FROM admins`).run();
    await db.prepare(`DROP TABLE admins`).run();
    await db.prepare(`ALTER TABLE admins_v2 RENAME TO admins`).run();
  }

  await db.prepare(`CREATE TABLE IF NOT EXISTS admins (
    id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, role TEXT NOT NULL DEFAULT 'admin',
    password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, last_login_at TEXT
  )`).run();

  await db.prepare(`CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, admin_id TEXT NOT NULL, username TEXT NOT NULL,
    form_id TEXT, form_name TEXT, action TEXT NOT NULL, details TEXT, created_at TEXT NOT NULL
  )`).run();

  await db.prepare(`CREATE TABLE IF NOT EXISTS surveys (
    version INTEGER PRIMARY KEY AUTOINCREMENT, org_id TEXT NOT NULL DEFAULT 'default',
    title TEXT NOT NULL, subtitle TEXT NOT NULL, questions_json TEXT NOT NULL, updated_at TEXT NOT NULL
  )`).run();

  await db.prepare(`CREATE TABLE IF NOT EXISTS responses (
    id TEXT PRIMARY KEY, org_id TEXT NOT NULL DEFAULT 'default', survey_version INTEGER NOT NULL,
    answers_json TEXT NOT NULL, demographics_json TEXT NOT NULL, device_type TEXT NOT NULL,
    completion_time INTEGER NOT NULL, submitted_at TEXT NOT NULL, device_id TEXT
  )`).run();

  await db.prepare(`CREATE TABLE IF NOT EXISTS starts (
    id TEXT PRIMARY KEY, org_id TEXT NOT NULL DEFAULT 'default', survey_version INTEGER NOT NULL DEFAULT 0,
    device_type TEXT NOT NULL, started_at TEXT NOT NULL
  )`).run();

  await db.prepare(`CREATE TABLE IF NOT EXISTS aggregates (
    org_id TEXT NOT NULL, survey_version INTEGER NOT NULL, metric_key TEXT NOT NULL,
    option_key TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (org_id, survey_version, metric_key, option_key)
  )`).run();

  await db.prepare(`CREATE TABLE IF NOT EXISTS settings (
    org_id TEXT NOT NULL, key TEXT NOT NULL, value_json TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY (org_id, key)
  )`).run();

  for (const t of ['surveys', 'responses', 'starts']) {
    if ((await hasCol(db, t, 'org_id')) === false) {
      await db.prepare(`ALTER TABLE ${t} ADD COLUMN org_id TEXT NOT NULL DEFAULT 'default'`).run();
    }
  }

  if ((await hasCol(db, 'starts', 'survey_version')) === false) {
    await db.prepare(`ALTER TABLE starts ADD COLUMN survey_version INTEGER NOT NULL DEFAULT 0`).run();
    await db.prepare(`UPDATE starts SET survey_version = COALESCE((SELECT MAX(version) FROM surveys WHERE org_id = starts.org_id), 0) WHERE survey_version = 0`).run();
  }
  if ((await hasCol(db, 'responses', 'device_id')) === false) {
    await db.prepare(`ALTER TABLE responses ADD COLUMN device_id TEXT`).run();
  }

  if ((await hasCol(db, 'aggregates', 'org_id')) === false) {
    await db.prepare(`DROP TABLE IF EXISTS aggregates_v2`).run();
    await db.prepare(`CREATE TABLE aggregates_v2 (
      org_id TEXT NOT NULL, survey_version INTEGER NOT NULL, metric_key TEXT NOT NULL,
      option_key TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (org_id, survey_version, metric_key, option_key)
    )`).run();
    await db.prepare(`INSERT INTO aggregates_v2 SELECT 'default', survey_version, metric_key, option_key, count FROM aggregates`).run();
    await db.prepare(`DROP TABLE aggregates`).run();
    await db.prepare(`ALTER TABLE aggregates_v2 RENAME TO aggregates`).run();
  }

  if ((await hasCol(db, 'settings', 'org_id')) === false) {
    await db.prepare(`DROP TABLE IF EXISTS settings_v2`).run();
    await db.prepare(`CREATE TABLE settings_v2 (
      org_id TEXT NOT NULL, key TEXT NOT NULL, value_json TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (org_id, key)
    )`).run();
    await db.prepare(`INSERT INTO settings_v2 SELECT 'default', key, value_json, updated_at FROM settings`).run();
    await db.prepare(`DROP TABLE settings`).run();
    await db.prepare(`ALTER TABLE settings_v2 RENAME TO settings`).run();
  }

  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_responses_org_ver ON responses(org_id, survey_version, submitted_at DESC)`).run();
  await db.prepare(`INSERT OR IGNORE INTO forms (id, slug, name, owner_id, owner_username, created_at)
    VALUES ('default', 'default', 'Sports & Society Exhibition', 'super', 'superadmin', ?)`).bind(now).run();
  await db.prepare(`INSERT OR IGNORE INTO settings (org_id, key, value_json, updated_at)
    VALUES ('platform', 'default_page', ?, ?)`).bind(JSON.stringify(DEFAULT_PAGE_CFG), now).run();

  await seedFormDefaults(db, 'default', 'Sports & Society Exhibition');

  await db.prepare(`INSERT INTO settings (org_id, key, value_json, updated_at)
    VALUES ('platform', 'schema_v', ?, ?)
    ON CONFLICT(org_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).bind(SCHEMA_VERSION, now).run();

  schemaVerified = true;


  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_responses_org_ver ON responses(org_id, survey_version, submitted_at DESC)`).run();
  await db.prepare(`INSERT OR IGNORE INTO forms (id, slug, name, owner_id, owner_username, created_at)
    VALUES ('default', 'default', 'Sports & Society Exhibition', 'super', 'superadmin', ?)`).bind(now).run();
  await db.prepare(`INSERT OR IGNORE INTO settings (org_id, key, value_json, updated_at)
    VALUES ('platform', 'default_page', ?, ?)`).bind(JSON.stringify(DEFAULT_PAGE_CFG), now).run();

  await seedFormDefaults(db, 'default', 'Sports & Society Exhibition');
  schemaVerified = true;
}

export async function seedFormDefaults(db, formId, formName) {
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(`INSERT INTO surveys (org_id, title, subtitle, questions_json, updated_at)
      SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM surveys WHERE org_id = ?)`
    ).bind(formId, `${formName} Survey`, 'Share your thoughts in under 60 seconds', JSON.stringify(DEFAULT_QUESTIONS), now, formId),
    db.prepare(`INSERT OR IGNORE INTO settings (org_id, key, value_json, updated_at) VALUES (?, 'welcome', ?, ?)`).bind(formId, JSON.stringify({ ...DEFAULT_WELCOME, headline: formName }), now),
    db.prepare(`INSERT OR IGNORE INTO settings (org_id, key, value_json, updated_at) VALUES (?, 'experience', ?, ?)`).bind(formId, JSON.stringify({ ...DEFAULT_EXPERIENCE, brandName: formName }), now)
  ]);
}

export async function getDefaultPageConfig(env) {
  const row = await env.DB.prepare(`SELECT value_json FROM settings WHERE org_id = 'platform' AND key = 'default_page'`).first();
  return parseSetting(row, DEFAULT_PAGE_CFG);
}

export async function resolvePublicForm(slugOrId, env) {
  const key = cleanSlug(slugOrId);
  if (key) {
    const form = await env.DB.prepare('SELECT id, slug, name, owner_id, owner_username FROM forms WHERE slug = ? OR id = ?').bind(key, key).first();
    if (!form) throw Object.assign(new Error(`Exhibition form "${key}" not found`), { status: 404 });
    return form;
  }
  const cfg = await getDefaultPageConfig(env);
  let form = await env.DB.prepare('SELECT id, slug, name, owner_id, owner_username FROM forms WHERE slug = ? OR id = ?').bind(cfg.formSlug, cfg.formSlug).first();
  if (!form) form = await env.DB.prepare('SELECT id, slug, name, owner_id, owner_username FROM forms ORDER BY created_at ASC LIMIT 1').first();
  if (!form) throw Object.assign(new Error('No exhibition forms exist yet'), { status: 404 });
  return form;
}

export async function resolveAdminForm(url, session, env) {
  const requested = cleanSlug(url.searchParams.get('form') || url.searchParams.get('org'));
  let form = null;
  if (session.role === 'super') {
    if (requested) form = await env.DB.prepare('SELECT * FROM forms WHERE slug = ? OR id = ?').bind(requested, requested).first();
    if (!form) form = await env.DB.prepare('SELECT * FROM forms ORDER BY created_at ASC LIMIT 1').first();
  } else {
    if (requested) form = await env.DB.prepare('SELECT * FROM forms WHERE (slug = ? OR id = ?) AND owner_id = ?').bind(requested, requested, session.adminId).first();
    if (!form) form = await env.DB.prepare('SELECT * FROM forms WHERE owner_id = ? ORDER BY created_at ASC LIMIT 1').bind(session.adminId).first();
  }
  if (!form) throw Object.assign(new Error('No form found for your account'), { status: 404 });
  return form;
}

export async function getLatestSurvey(env, formId) {
  const row = await env.DB.prepare(
    'SELECT version, org_id, title, subtitle, questions_json, updated_at FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1'
  ).bind(formId).first();
  return { version: row.version, formId: row.org_id, title: row.title, subtitle: row.subtitle, questions: JSON.parse(row.questions_json), updatedAt: row.updated_at };
}

function incAggStmt(env, formId, version, metric, option, delta = 1) {
  return env.DB.prepare(
    `INSERT INTO aggregates (org_id, survey_version, metric_key, option_key, count)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(org_id, survey_version, metric_key, option_key) DO UPDATE SET count = count + excluded.count`
  ).bind(formId, version, metric, option, delta);
}

export async function saveValidatedResponse(env, formId, payload) {
  const { id, answers, demographics = {}, metadata, deviceId, isKiosk } = payload;
  const submissionId = typeof id === 'string' && id.length >= 8 && id.length <= 64 ? id : crypto.randomUUID();
  if (await env.DB.prepare('SELECT 1 FROM responses WHERE id = ?').bind(submissionId).first()) return { duplicate: true, id: submissionId };

  const completionTime = Number(metadata?.completionTime);
  if (!Number.isInteger(completionTime) || completionTime < 2 || completionTime > 600) throw Object.assign(new Error('Invalid completionTime'), { status: 400 });
  if (!VALID_DEVICES.has(metadata?.deviceType)) throw Object.assign(new Error('Invalid deviceType'), { status: 400 });

  const targetVersion = Number(metadata.surveyVersion);
  const surveyRow = Number.isInteger(targetVersion)
    ? await env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? AND version = ?').bind(formId, targetVersion).first()
    : await env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(formId).first();
  if (!surveyRow) throw Object.assign(new Error('Unknown survey version for this form'), { status: 400 });

  const cleanDeviceId = (typeof deviceId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(deviceId)) ? deviceId : null;
  if (!isKiosk && cleanDeviceId) {
    const expRow = await env.DB.prepare(`SELECT value_json FROM settings WHERE org_id = ? AND key = 'experience'`).bind(formId).first();
    const exp = parseSetting(expRow, DEFAULT_EXPERIENCE);
    if (exp.limitOnePerDevice) {
      const prior = await env.DB.prepare('SELECT 1 FROM responses WHERE org_id = ? AND survey_version = ? AND device_id = ?')
        .bind(formId, surveyRow.version, cleanDeviceId).first();
      if (prior) throw Object.assign(new Error('You have already submitted a response from this device.'), { status: 409 });
    }
  }

  const questions = JSON.parse(surveyRow.questions_json).filter(q => q.active).sort((a, b) => a.order - b.order);
  const cleanAnswers = {}, aggStmts = [], visibleMap = new Map();

  for (const q of questions) {
    const visible = isQuestionVisible(q, visibleMap, cleanAnswers);
    visibleMap.set(q.id, visible);
    if (!visible) continue;
    const val = answers?.[q.id];
    const missing = val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0);
    if (missing) { if (q.required) throw Object.assign(new Error(`Missing answer: ${q.prompt}`), { status: 400 }); continue; }

    if (q.type === 'single_choice' || q.type === 'rating_5') {
      if (typeof val !== 'string' || !q.options.includes(val)) throw Object.assign(new Error(`Invalid option for ${q.id}`), { status: 400 });
      cleanAnswers[q.id] = val;
      aggStmts.push(incAggStmt(env, formId, surveyRow.version, q.id, val));
    } else if (q.type === 'multi_choice') {
      if (!Array.isArray(val) || val.length > q.options.length) throw Object.assign(new Error(`Invalid multi-choice for ${q.id}`), { status: 400 });
      const unique = [...new Set(val)];
      if (!unique.every(v => typeof v === 'string' && q.options.includes(v))) throw Object.assign(new Error(`Invalid option for ${q.id}`), { status: 400 });
      cleanAnswers[q.id] = unique;
      for (const opt of unique) aggStmts.push(incAggStmt(env, formId, surveyRow.version, q.id, opt));
    } else if (q.type === 'short_text') {
      if (typeof val !== 'string' || val.trim().length > 300) throw Object.assign(new Error(`Invalid text for ${q.id}`), { status: 400 });
      cleanAnswers[q.id] = val.trim();
      aggStmts.push(incAggStmt(env, formId, surveyRow.version, q.id, '_answered'));
    }
  }

  const cleanDemo = {
    ageGroup: typeof demographics.ageGroup === 'string' && demographics.ageGroup ? demographics.ageGroup.slice(0, 32) : 'Skipped',
    gender: typeof demographics.gender === 'string' && demographics.gender ? demographics.gender.slice(0, 32) : 'Skipped',
    occupation: typeof demographics.occupation === 'string' && demographics.occupation ? demographics.occupation.slice(0, 48) : 'Skipped'
  };

  aggStmts.push(
    incAggStmt(env, formId, surveyRow.version, 'meta', 'total', 1),
    incAggStmt(env, formId, surveyRow.version, 'meta', 'completionTimeSum', completionTime),
    incAggStmt(env, formId, surveyRow.version, 'device', metadata.deviceType, 1),
    incAggStmt(env, formId, surveyRow.version, 'demo.ageGroup', cleanDemo.ageGroup, 1),
    incAggStmt(env, formId, surveyRow.version, 'demo.gender', cleanDemo.gender, 1)
  );

  const insertResp = env.DB.prepare(
    `INSERT INTO responses (id, org_id, survey_version, answers_json, demographics_json, device_type, completion_time, submitted_at, device_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(submissionId, formId, surveyRow.version, JSON.stringify(cleanAnswers), JSON.stringify(cleanDemo), metadata.deviceType, completionTime, new Date().toISOString(), cleanDeviceId);

  await env.DB.batch([insertResp, ...aggStmts]);
  return { duplicate: false, id: submissionId };
}