const VALID_DEVICES = new Set(['Mobile', 'Tablet', 'Desktop']);
const VALID_TYPES = new Set(['single_choice', 'multi_choice', 'rating_5', 'short_text']);
const VALID_THEMES = new Set(['cyber', 'emerald', 'sunset', 'royal', 'daylight']);

const DEFAULT_WELCOME = {
  enabled: true,
  badge: 'INTERACTIVE EXHIBITION',
  headline: 'Sports & Society Exhibition',
  description: 'Share your perspective in under 60 seconds and watch our live exhibition insights update in real time.',
  highlights: ['⚡ Under 60 seconds', '🔒 100% Anonymous', '📊 Live Wall Results'],
  buttonText: 'Start Survey →',
  footerNote: 'Tap above to begin'
};

const DEFAULT_EXPERIENCE = {
  themePreset: 'cyber',
  brandName: '',
  logoUrl: '',
  showLiveResults: true,
  thankYouTitle: 'Thank You!',
  thankYouMessage: 'Your response has been recorded for the exhibition.',
  boothBadge: ''
};

const DEFAULT_PAGE_CFG = {
  mode: 'form', // 'form' | 'directory'
  formSlug: 'default',
  hubTitle: 'School Exhibition Portal',
  hubSubtitle: 'Choose a school or exhibition booth below to start the survey.'
};

const DEFAULT_QUESTIONS = [
  { id: 'q_interest', order: 1, active: true, type: 'single_choice', required: true, prompt: 'Do you follow or play any sport regularly?', options: ['Yes', 'No', 'Not Sure'], condition: null },
  { id: 'q_impact', order: 2, active: true, type: 'single_choice', required: true, prompt: 'What is the biggest impact of sports on society?', options: ['Health & Fitness', 'National Pride', 'Jobs & Economy', 'Entertainment'], condition: null },
  { id: 'q_schools', order: 3, active: true, type: 'single_choice', required: true, prompt: 'Should schools dedicate more time to sports?', options: ['Yes', 'No', 'Maybe'], condition: null },
  { id: 'q_support', order: 4, active: true, type: 'single_choice', required: true, prompt: 'Who do you most enjoy cheering for?', options: ['My Country', 'My State/Region', 'Favorite Players', 'Family/Friends Support It'], condition: null },
  { id: 'q_inspire', order: 5, active: true, type: 'single_choice', required: true, prompt: 'Has a sporting event ever inspired you to get active?', options: ['Yes', 'No', 'Sometimes'], condition: null }
];

let schemaReadyPromise = null;

async function tableExists(db, table) {
  const row = await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`).bind(table).first();
  return Boolean(row);
}

async function hasCol(db, table, col) {
  const info = await db.prepare(`PRAGMA table_info(${table})`).all();
  return info.results.length === 0 ? null : info.results.some(c => c.name === col);
}

async function ensureSchema(db) {
  if (!db) throw Object.assign(new Error('D1 binding DB is not configured'), { status: 500 });
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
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
        completion_time INTEGER NOT NULL, submitted_at TEXT NOT NULL
      )`).run();

      await db.prepare(`CREATE TABLE IF NOT EXISTS starts (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL DEFAULT 'default', device_type TEXT NOT NULL, started_at TEXT NOT NULL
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

      if ((await hasCol(db, 'surveys', 'org_id')) === false) {
        await db.prepare(`ALTER TABLE surveys ADD COLUMN org_id TEXT NOT NULL DEFAULT 'default'`).run();
      }
      if ((await hasCol(db, 'responses', 'org_id')) === false) {
        await db.prepare(`ALTER TABLE responses ADD COLUMN org_id TEXT NOT NULL DEFAULT 'default'`).run();
      }
      if ((await hasCol(db, 'starts', 'org_id')) === false) {
        await db.prepare(`ALTER TABLE starts ADD COLUMN org_id TEXT NOT NULL DEFAULT 'default'`).run();
      }

      if ((await hasCol(db, 'aggregates', 'org_id')) === false) {
        await db.prepare(`DROP TABLE IF EXISTS aggregates_v2`).run();
        await db.prepare(`CREATE TABLE aggregates_v2 (
          org_id TEXT NOT NULL, survey_version INTEGER NOT NULL, metric_key TEXT NOT NULL,
          option_key TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (org_id, survey_version, metric_key, option_key)
        )`).run();
        await db.prepare(`INSERT INTO aggregates_v2 (org_id, survey_version, metric_key, option_key, count)
          SELECT 'default', survey_version, metric_key, option_key, count FROM aggregates`).run();
        await db.prepare(`DROP TABLE aggregates`).run();
        await db.prepare(`ALTER TABLE aggregates_v2 RENAME TO aggregates`).run();
      }

      if ((await hasCol(db, 'settings', 'org_id')) === false) {
        await db.prepare(`DROP TABLE IF EXISTS settings_v2`).run();
        await db.prepare(`CREATE TABLE settings_v2 (
          org_id TEXT NOT NULL, key TEXT NOT NULL, value_json TEXT NOT NULL, updated_at TEXT NOT NULL,
          PRIMARY KEY (org_id, key)
        )`).run();
        await db.prepare(`INSERT INTO settings_v2 (org_id, key, value_json, updated_at)
          SELECT 'default', key, value_json, updated_at FROM settings`).run();
        await db.prepare(`DROP TABLE settings`).run();
        await db.prepare(`ALTER TABLE settings_v2 RENAME TO settings`).run();
      }

      await db.prepare(`CREATE INDEX IF NOT EXISTS idx_responses_org_ver ON responses(org_id, survey_version, submitted_at DESC)`).run();
      await db.prepare(`INSERT OR IGNORE INTO forms (id, slug, name, owner_id, owner_username, created_at)
        VALUES ('default', 'default', 'Sports & Society Exhibition', 'super', 'superadmin', ?)`).bind(now).run();
      await db.prepare(`INSERT OR IGNORE INTO settings (org_id, key, value_json, updated_at)
        VALUES ('platform', 'default_page', ?, ?)`).bind(JSON.stringify(DEFAULT_PAGE_CFG), now).run();

      await seedFormDefaults(db, 'default', 'Sports & Society Exhibition');
    })().catch(err => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

async function seedFormDefaults(db, formId, formName) {
  const now = new Date().toISOString();
  const welcome = { ...DEFAULT_WELCOME, headline: formName };
  await db.batch([
    db.prepare(`INSERT INTO surveys (org_id, title, subtitle, questions_json, updated_at)
      SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM surveys WHERE org_id = ?)`
    ).bind(formId, `${formName} Survey`, 'Share your thoughts in under 60 seconds', JSON.stringify(DEFAULT_QUESTIONS), now, formId),
    db.prepare(`INSERT OR IGNORE INTO settings (org_id, key, value_json, updated_at) VALUES (?, 'welcome', ?, ?)`).bind(formId, JSON.stringify(welcome), now),
    db.prepare(`INSERT OR IGNORE INTO settings (org_id, key, value_json, updated_at) VALUES (?, 'experience', ?, ?)`).bind(formId, JSON.stringify({ ...DEFAULT_EXPERIENCE, brandName: formName }), now)
  ]);
}

async function logActivity(db, session, form, action, details = '') {
  try {
    await db.prepare(
      `INSERT INTO activity_logs (admin_id, username, form_id, form_name, action, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(session.adminId, session.username, form?.id || null, form?.name || null, action, details.slice(0, 200), new Date().toISOString()).run();
  } catch { /* non-fatal */ }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    try {
      await ensureSchema(env.DB);

      if (pathname === '/api/survey' && request.method === 'GET') return await handleGetSurvey(url, env);
      if (pathname === '/api/results' && request.method === 'GET') return await handleGetPublicResults(url, env);
      if (pathname === '/api/starts' && request.method === 'POST') return await handlePostStart(request, env);
      if (pathname === '/api/responses' && request.method === 'POST') return await handlePostResponse(request, env);

      if (pathname === '/api/admin/login' && request.method === 'POST') return await handleAdminLogin(request, url, env);
      if (pathname === '/api/admin/signup' && request.method === 'POST') return await handleAdminSignup(request, url, env);
      if (pathname === '/api/admin/logout' && request.method === 'POST') {
        const sec = url.protocol === 'https:' ? '; Secure' : '';
        return json({ ok: true }, 200, { 'Set-Cookie': `admin_session=; Path=/; HttpOnly${sec}; SameSite=Strict; Max-Age=0` });
      }

      if (pathname.startsWith('/api/admin/') || pathname.startsWith('/api/super/')) {
        const session = await verifySessionCookie(request, env);
        if (!session) return json({ error: 'Unauthorized' }, 401);

        if (session.role !== 'super') {
          const row = await env.DB.prepare('SELECT active FROM admins WHERE id = ?').bind(session.adminId).first();
          if (!row || !row.active) return json({ error: 'Account disabled by Super Admin' }, 403);
        }

        if (pathname === '/api/admin/account' && request.method === 'PUT') {
          return await handleUpdateOwnAccount(request, url, session, env);
        }

        if (pathname.startsWith('/api/super/')) {
          if (session.role !== 'super') return json({ error: 'Super Admin required' }, 403);
          if (pathname === '/api/super/overview' && request.method === 'GET') return await handleSuperOverview(env);
          if (pathname === '/api/super/default-page' && request.method === 'PUT') return await handleUpdateDefaultPage(request, session, env);
          if (pathname === '/api/super/admin-toggle' && request.method === 'POST') return await handleToggleAdmin(request, session, env);
          if (pathname === '/api/super/admin-update' && request.method === 'PUT') return await handleSuperUpdateAdmin(request, session, env);
          if (pathname === '/api/super/admins' && request.method === 'DELETE') return await handleDeleteAdmin(url, session, env);
          return json({ error: 'Not found' }, 404);
        }

        if (pathname === '/api/admin/forms' && request.method === 'POST') return await handleCreateForm(request, session, env);
        if (pathname === '/api/admin/forms' && request.method === 'PATCH') return await handleRenameForm(request, session, env);
        if (pathname === '/api/admin/forms' && request.method === 'DELETE') return await handleDeleteForm(url, session, env);
        if (pathname === '/api/admin/stats' && request.method === 'GET') return await handleGetStats(url, session, env);

        const targetForm = await resolveAdminForm(url, session, env);
        if (pathname === '/api/admin/export' && request.method === 'GET') return await handleExportCsv(url, targetForm, env);
        if (pathname === '/api/admin/survey' && request.method === 'PUT') return await handleUpdateSurvey(request, targetForm, session, env);
        if (pathname === '/api/admin/welcome' && request.method === 'PUT') return await handleUpdateWelcome(request, targetForm, session, env);
        if (pathname === '/api/admin/experience' && request.method === 'PUT') return await handleUpdateExperience(request, targetForm, session, env);
        if (pathname === '/api/admin/simulate' && request.method === 'POST') return await handleSimulate(request, targetForm, session, env);
        if (pathname === '/api/admin/responses' && request.method === 'DELETE') return await handleClearData(targetForm, session, env);
      }

      return json({ error: 'Not found' }, 404);
    } catch (err) {
      return json({ error: err.message || 'Server error' }, err.status || 500);
    }
  }
};

// --- Helpers ---

function cleanSlug(s) {
  return String(s || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

function parseSetting(row, defaults) {
  if (!row) return { ...defaults };
  try { return { ...defaults, ...JSON.parse(row.value_json) }; } catch { return { ...defaults }; }
}

async function getDefaultPageConfig(env) {
  const row = await env.DB.prepare(`SELECT value_json FROM settings WHERE org_id = 'platform' AND key = 'default_page'`).first();
  return parseSetting(row, DEFAULT_PAGE_CFG);
}

async function resolvePublicForm(slugOrId, env) {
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

async function resolveAdminForm(url, session, env) {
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

function sanitizeUrl(u) {
  if (typeof u !== 'string') return '';
  const s = u.trim().slice(0, 300);
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const p = new URL(s);
    return (p.protocol === 'https:' || p.protocol === 'http:') ? p.href : '';
  } catch { return ''; }
}

function isQuestionVisible(q, visibleMap, answers) {
  if (q.active === false) return false;
  const cond = q.condition;
  if (!cond || !cond.questionId) return true;
  if (!visibleMap.get(cond.questionId)) return false;
  const pval = answers?.[cond.questionId];
  const empty = pval === undefined || pval === null || pval === '' || (Array.isArray(pval) && pval.length === 0);
  if (empty) return false;
  const matches = Array.isArray(pval) ? pval.includes(cond.value) : pval === cond.value;
  return cond.operator === 'not_equals' ? !matches : matches;
}

async function getLatestSurvey(env, formId) {
  const row = await env.DB.prepare(
    'SELECT version, org_id, title, subtitle, questions_json, updated_at FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1'
  ).bind(formId).first();
  return {
    version: row.version,
    formId: row.org_id,
    title: row.title,
    subtitle: row.subtitle,
    questions: JSON.parse(row.questions_json),
    updatedAt: row.updated_at
  };
}

// --- Public Handlers ---

async function handleGetSurvey(url, env) {
  const explicitKey = cleanSlug(url.searchParams.get('form') || url.searchParams.get('org'));
  if (!explicitKey) {
    const cfg = await getDefaultPageConfig(env);
    if (cfg.mode === 'directory') {
      const { results: forms } = await env.DB.prepare('SELECT id, slug, name, owner_username FROM forms ORDER BY created_at ASC').all();
      return json({ isDirectory: true, directory: cfg, forms }, 200, { 'Cache-Control': 'public, max-age=5' });
    }
  }

  const form = await resolvePublicForm(explicitKey, env);
  const [surveyRes, welcomeRes, expRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, title, subtitle, questions_json, updated_at FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(form.id),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(form.id, 'welcome'),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(form.id, 'experience')
  ]);
  const s = surveyRes.results[0];
  const questions = JSON.parse(s.questions_json).filter(q => q.active).sort((a, b) => a.order - b.order);
  return json({
    isDirectory: false,
    form: { id: form.id, slug: form.slug, name: form.name },
    version: s.version,
    title: s.title,
    subtitle: s.subtitle,
    questions,
    welcome: parseSetting(welcomeRes.results[0], DEFAULT_WELCOME),
    experience: parseSetting(expRes.results[0], DEFAULT_EXPERIENCE),
    updatedAt: s.updated_at
  }, 200, { 'Cache-Control': 'public, max-age=5' });
}

async function handleGetPublicResults(url, env) {
  const form = await resolvePublicForm(url.searchParams.get('form') || url.searchParams.get('org'), env);
  const [surveyRes, expRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(form.id),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(form.id, 'experience')
  ]);
  const exp = parseSetting(expRes.results[0], DEFAULT_EXPERIENCE);
  if (!exp.showLiveResults) return json({ enabled: false });

  const s = surveyRes.results[0];
  const questions = JSON.parse(s.questions_json).filter(q => q.active && q.type !== 'short_text').sort((a, b) => a.order - b.order);
  const { results: aggRows } = await env.DB.prepare(
    'SELECT metric_key, option_key, count FROM aggregates WHERE org_id = ? AND survey_version = ?'
  ).bind(form.id, s.version).all();

  const lookup = (m, o) => aggRows.find(r => r.metric_key === m && r.option_key === o)?.count || 0;
  return json({
    enabled: true,
    version: s.version,
    totalResponses: lookup('meta', 'total'),
    questions: questions.map(q => ({
      id: q.id, prompt: q.prompt, type: q.type, options: q.options,
      counts: Object.fromEntries(q.options.map(opt => [opt, lookup(q.id, opt)]))
    }))
  }, 200, { 'Cache-Control': 'public, max-age=3' });
}

async function handlePostStart(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || !VALID_DEVICES.has(body.deviceType)) return json({ error: 'Invalid deviceType' }, 400);
  const form = await resolvePublicForm(body.form || body.org, env);
  const id = typeof body.id === 'string' && body.id.length <= 64 ? body.id : crypto.randomUUID();
  await env.DB.prepare('INSERT OR IGNORE INTO starts (id, org_id, device_type, started_at) VALUES (?, ?, ?, ?)')
    .bind(id, form.id, body.deviceType, new Date().toISOString()).run();
  return json({ ok: true }, 201);
}

function incAggStmt(env, formId, version, metric, option, delta = 1) {
  return env.DB.prepare(
    `INSERT INTO aggregates (org_id, survey_version, metric_key, option_key, count)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(org_id, survey_version, metric_key, option_key)
     DO UPDATE SET count = count + excluded.count`
  ).bind(formId, version, metric, option, delta);
}

async function saveValidatedResponse(env, formId, payload) {
  const { id, answers, demographics = {}, metadata } = payload;
  const submissionId = typeof id === 'string' && id.length >= 8 && id.length <= 64 ? id : crypto.randomUUID();

  const existing = await env.DB.prepare('SELECT 1 FROM responses WHERE id = ?').bind(submissionId).first();
  if (existing) return { duplicate: true, id: submissionId };

  const completionTime = Number(metadata?.completionTime);
  if (!Number.isInteger(completionTime) || completionTime < 2 || completionTime > 600) {
    throw Object.assign(new Error('Invalid completionTime'), { status: 400 });
  }
  if (!VALID_DEVICES.has(metadata?.deviceType)) {
    throw Object.assign(new Error('Invalid deviceType'), { status: 400 });
  }

  const targetVersion = Number(metadata.surveyVersion);
  const surveyRow = Number.isInteger(targetVersion)
    ? await env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? AND version = ?').bind(formId, targetVersion).first()
    : await env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(formId).first();

  if (!surveyRow) throw Object.assign(new Error('Unknown survey version for this form'), { status: 400 });

  const questions = JSON.parse(surveyRow.questions_json).filter(q => q.active).sort((a, b) => a.order - b.order);
  const cleanAnswers = {};
  const aggStmts = [];
  const visibleMap = new Map();

  for (const q of questions) {
    const visible = isQuestionVisible(q, visibleMap, cleanAnswers);
    visibleMap.set(q.id, visible);
    if (!visible) continue;

    const val = answers?.[q.id];
    const missing = val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0);
    if (missing) {
      if (q.required) throw Object.assign(new Error(`Missing answer: ${q.prompt}`), { status: 400 });
      continue;
    }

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
    `INSERT INTO responses (id, org_id, survey_version, answers_json, demographics_json, device_type, completion_time, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(submissionId, formId, surveyRow.version, JSON.stringify(cleanAnswers), JSON.stringify(cleanDemo), metadata.deviceType, completionTime, new Date().toISOString());

  await env.DB.batch([insertResp, ...aggStmts]);
  return { duplicate: false, id: submissionId };
}

async function handlePostResponse(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON' }, 400);
  const form = await resolvePublicForm(body.form || body.org, env);
  const res = await saveValidatedResponse(env, form.id, body);
  return json({ ok: true, ...res }, res.duplicate ? 200 : 201);
}

// --- Admin Form Management ---

async function handleCreateForm(request, session, env) {
  const body = await request.json().catch(() => null);
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : '';
  let slug = cleanSlug(body?.slug || name);
  if (name.length < 2 || slug.length < 2) return json({ error: 'Exhibition / School name and URL code (min 2 chars) required' }, 400);

  if (session.role !== 'super') {
    const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM forms WHERE owner_id = ?').bind(session.adminId).first();
    if ((cnt?.c || 0) >= 15) return json({ error: 'Max 15 forms per account reached' }, 400);
  }

  const exists = await env.DB.prepare('SELECT 1 FROM forms WHERE slug = ? OR id = ?').bind(slug, slug).first();
  if (exists) slug = `${slug.slice(0, 32)}-${crypto.randomUUID().slice(0, 4)}`;

  const formId = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare('INSERT INTO forms (id, slug, name, owner_id, owner_username, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(formId, slug, name, session.adminId, session.username, now).run();

  await seedFormDefaults(env.DB, formId, name);
  await logActivity(env.DB, session, { id: formId, name }, 'Created Form', `URL code: ${slug}`);
  return json({ ok: true, form: { id: formId, slug, name } }, 201);
}

async function handleRenameForm(request, session, env) {
  const body = await request.json().catch(() => null);
  const formId = body?.id;
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : '';
  const slug = cleanSlug(body?.slug || name);
  if (!formId || name.length < 2 || slug.length < 2) return json({ error: 'Form name and URL code (min 2 chars) required' }, 400);

  const form = await env.DB.prepare('SELECT * FROM forms WHERE id = ?').bind(formId).first();
  if (!form) return json({ error: 'Form not found' }, 404);
  if (session.role !== 'super' && form.owner_id !== session.adminId) return json({ error: 'Forbidden' }, 403);

  const conflict = await env.DB.prepare('SELECT 1 FROM forms WHERE slug = ? AND id != ?').bind(slug, formId).first();
  if (conflict) return json({ error: `URL code "${slug}" is already used` }, 409);

  await env.DB.prepare('UPDATE forms SET name = ?, slug = ? WHERE id = ?').bind(name, slug, formId).run();

  // Keep default_page pointer synced if this form was the default
  const cfg = await getDefaultPageConfig(env);
  if (cfg.formSlug === form.slug && form.slug !== slug) {
    cfg.formSlug = slug;
    await env.DB.prepare(`UPDATE settings SET value_json = ?, updated_at = ? WHERE org_id = 'platform' AND key = 'default_page'`)
      .bind(JSON.stringify(cfg), new Date().toISOString()).run();
  }

  await logActivity(env.DB, session, { id: formId, name }, 'Renamed Form', `Slug: ${slug}`);
  return json({ ok: true, form: { id: formId, name, slug } });
}

async function handleDeleteForm(url, session, env) {
  const formId = url.searchParams.get('id');
  if (!formId) return json({ error: 'Missing form id' }, 400);

  const form = await env.DB.prepare('SELECT * FROM forms WHERE id = ?').bind(formId).first();
  if (!form) return json({ error: 'Form not found' }, 404);
  if (session.role !== 'super' && form.owner_id !== session.adminId) return json({ error: 'Forbidden' }, 403);

  const totalRes = await env.DB.prepare('SELECT COUNT(*) AS c FROM forms').first();
  if ((totalRes?.c || 0) <= 1) {
    return json({ error: 'Cannot delete the last remaining form' }, 400);
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM surveys WHERE org_id = ?').bind(formId),
    env.DB.prepare('DELETE FROM responses WHERE org_id = ?').bind(formId),
    env.DB.prepare('DELETE FROM starts WHERE org_id = ?').bind(formId),
    env.DB.prepare('DELETE FROM aggregates WHERE org_id = ?').bind(formId),
    env.DB.prepare('DELETE FROM settings WHERE org_id = ?').bind(formId),
    env.DB.prepare('DELETE FROM forms WHERE id = ?').bind(formId)
  ]);

  // Re-point default page if deleted form was the default
  const cfg = await getDefaultPageConfig(env);
  if (cfg.formSlug === form.slug) {
    const nextForm = await env.DB.prepare('SELECT slug FROM forms ORDER BY created_at ASC LIMIT 1').first();
    if (nextForm) {
      cfg.formSlug = nextForm.slug;
      await env.DB.prepare(`UPDATE settings SET value_json = ?, updated_at = ? WHERE org_id = 'platform' AND key = 'default_page'`)
        .bind(JSON.stringify(cfg), new Date().toISOString()).run();
    }
  }

  await logActivity(env.DB, session, form, 'Deleted Form', `Removed ${form.slug}`);
  return json({ ok: true });
}

async function handleUpdateWelcome(request, form, session, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid payload' }, 400);
  const headline = typeof body.headline === 'string' ? body.headline.trim().slice(0, 120) : '';
  if (!headline) return json({ error: 'Headline is required' }, 400);

  const clean = {
    enabled: body.enabled !== false,
    badge: typeof body.badge === 'string' ? body.badge.trim().slice(0, 50) : '',
    headline,
    description: typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '',
    highlights: Array.isArray(body.highlights) ? body.highlights.map(h => String(h).trim().slice(0, 45)).filter(Boolean).slice(0, 4) : [],
    buttonText: (typeof body.buttonText === 'string' && body.buttonText.trim()) ? body.buttonText.trim().slice(0, 40) : 'Start Survey →',
    footerNote: typeof body.footerNote === 'string' ? body.footerNote.trim().slice(0, 120) : ''
  };

  await env.DB.prepare(
    `INSERT INTO settings (org_id, key, value_json, updated_at) VALUES (?, 'welcome', ?, ?)
     ON CONFLICT(org_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).bind(form.id, JSON.stringify(clean), new Date().toISOString()).run();

  await logActivity(env.DB, session, form, 'Updated Welcome Page', headline);
  return json({ ok: true, welcome: clean });
}

async function handleUpdateExperience(request, form, session, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid payload' }, 400);

  const clean = {
    themePreset: VALID_THEMES.has(body.themePreset) ? body.themePreset : 'cyber',
    brandName: typeof body.brandName === 'string' ? body.brandName.trim().slice(0, 60) : '',
    logoUrl: sanitizeUrl(body.logoUrl),
    showLiveResults: body.showLiveResults !== false,
    thankYouTitle: (typeof body.thankYouTitle === 'string' && body.thankYouTitle.trim()) ? body.thankYouTitle.trim().slice(0, 80) : 'Thank You!',
    thankYouMessage: (typeof body.thankYouMessage === 'string' && body.thankYouMessage.trim()) ? body.thankYouMessage.trim().slice(0, 300) : 'Your response has been recorded.',
    boothBadge: typeof body.boothBadge === 'string' ? body.boothBadge.trim().slice(0, 100) : ''
  };

  await env.DB.prepare(
    `INSERT INTO settings (org_id, key, value_json, updated_at) VALUES (?, 'experience', ?, ?)
     ON CONFLICT(org_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).bind(form.id, JSON.stringify(clean), new Date().toISOString()).run();

  await logActivity(env.DB, session, form, 'Updated Theme', `Theme: ${clean.themePreset}`);
  return json({ ok: true, experience: clean });
}

async function handleUpdateSurvey(request, form, session, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.title !== 'string' || !Array.isArray(body.questions)) return json({ error: 'Invalid survey payload' }, 400);

  const title = body.title.trim().slice(0, 120);
  const subtitle = (typeof body.subtitle === 'string' ? body.subtitle : '').trim().slice(0, 180);
  if (!title || body.questions.length < 1 || body.questions.length > 20) return json({ error: 'Survey needs a title and 1–20 questions' }, 400);

  const seenIds = new Set();
  const sanitized = body.questions.map((q, idx) => {
    const type = VALID_TYPES.has(q.type) ? q.type : 'single_choice';
    const prompt = typeof q.prompt === 'string' ? q.prompt.trim().slice(0, 240) : '';
    if (!prompt) throw Object.assign(new Error('Every question must have prompt text'), { status: 400 });

    let options = [];
    if (type === 'rating_5') options = ['1', '2', '3', '4', '5'];
    else if (type !== 'short_text') {
      options = [...new Set((Array.isArray(q.options) ? q.options : []).map(o => String(o).trim().slice(0, 80)).filter(Boolean))].slice(0, 12);
      if (options.length < 2) throw Object.assign(new Error(`"${prompt}" needs at least 2 unique options`), { status: 400 });
    }

    const id = typeof q.id === 'string' && /^[a-zA-Z0-9_-]{3,36}$/.test(q.id) ? q.id : `q_${crypto.randomUUID().slice(0, 8)}`;
    let condition = null;
    if (q.condition && typeof q.condition.questionId === 'string' && seenIds.has(q.condition.questionId)) {
      const val = typeof q.condition.value === 'string' ? q.condition.value.trim().slice(0, 80) : '';
      if (val) condition = { questionId: q.condition.questionId, operator: q.condition.operator === 'not_equals' ? 'not_equals' : 'equals', value: val };
    }
    seenIds.add(id);

    return { id, order: idx + 1, active: q.active !== false, type, required: q.required !== false, prompt, options, condition };
  });

  if (!sanitized.some(q => q.active)) return json({ error: 'At least one question must remain active' }, 400);

  const row = await env.DB.prepare(
    'INSERT INTO surveys (org_id, title, subtitle, questions_json, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING version'
  ).bind(form.id, title, subtitle, JSON.stringify(sanitized), new Date().toISOString()).first();

  await logActivity(env.DB, session, form, 'Published Questions', `v${row.version} (${sanitized.filter(q => q.active).length} active)`);
  return json({ ok: true, version: row.version, title, subtitle, questions: sanitized });
}

async function handleGetStats(url, session, env) {
  const { results: forms } = session.role === 'super'
    ? await env.DB.prepare('SELECT * FROM forms ORDER BY created_at ASC').all()
    : await env.DB.prepare('SELECT * FROM forms WHERE owner_id = ? ORDER BY created_at ASC').bind(session.adminId).all();

  if (forms.length === 0) {
    return json({ session: { role: session.role, username: session.username }, forms: [], needsFirstForm: true });
  }

  const requested = cleanSlug(url.searchParams.get('form') || url.searchParams.get('org'));
  const form = forms.find(f => f.slug === requested || f.id === requested) || forms[0];

  const latest = await getLatestSurvey(env, form.id);
  const vParam = url.searchParams.get('version');
  const filterVersion = vParam === 'all' ? null : (Number(vParam) || latest.version);

  const targetRow = filterVersion && filterVersion !== latest.version
    ? await env.DB.prepare('SELECT version, title, subtitle, questions_json, updated_at FROM surveys WHERE org_id = ? AND version = ?').bind(form.id, filterVersion).first()
    : null;

  const displaySurvey = targetRow
    ? { version: targetRow.version, formId: form.id, title: targetRow.title, subtitle: targetRow.subtitle, questions: JSON.parse(targetRow.questions_json), updatedAt: targetRow.updated_at }
    : latest;

  const [aggRes, startsRes, versionsRes, recentTextRes, welcomeRes, expRes] = await env.DB.batch([
    filterVersion
      ? env.DB.prepare('SELECT metric_key, option_key, count FROM aggregates WHERE org_id = ? AND survey_version = ?').bind(form.id, filterVersion)
      : env.DB.prepare('SELECT metric_key, option_key, SUM(count) AS count FROM aggregates WHERE org_id = ? GROUP BY metric_key, option_key').bind(form.id),
    env.DB.prepare('SELECT COUNT(*) AS totalStarts FROM starts WHERE org_id = ?').bind(form.id),
    env.DB.prepare('SELECT version, title, updated_at FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 20').bind(form.id),
    filterVersion
      ? env.DB.prepare('SELECT answers_json, submitted_at FROM responses WHERE org_id = ? AND survey_version = ? ORDER BY submitted_at DESC LIMIT 20').bind(form.id, filterVersion)
      : env.DB.prepare('SELECT answers_json, submitted_at FROM responses WHERE org_id = ? ORDER BY submitted_at DESC LIMIT 20').bind(form.id),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(form.id, 'welcome'),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(form.id, 'experience')
  ]);

  const shortTextIds = new Set(displaySurvey.questions.filter(q => q.type === 'short_text').map(q => q.id));
  const textFeed = {};
  for (const r of recentTextRes.results) {
    const ans = JSON.parse(r.answers_json);
    for (const qid of shortTextIds) {
      if (ans[qid]) (textFeed[qid] ||= []).push({ text: ans[qid], submittedAt: r.submitted_at });
    }
  }

  return json({
    needsFirstForm: false,
    session: { role: session.role, username: session.username },
    form,
    forms,
    latestSurvey: latest,
    displaySurvey,
    welcome: parseSetting(welcomeRes.results[0], DEFAULT_WELCOME),
    experience: parseSetting(expRes.results[0], DEFAULT_EXPERIENCE),
    versions: versionsRes.results,
    activeVersionFilter: filterVersion ?? 'all',
    totalStarts: startsRes.results[0]?.totalStarts || 0,
    aggregates: aggRes.results,
    textFeed
  });
}

async function handleExportCsv(url, form, env) {
  const latest = await getLatestSurvey(env, form.id);
  const vParam = url.searchParams.get('version');
  const filterVersion = vParam === 'all' ? null : (Number(vParam) || latest.version);

  const [surveysRes, respRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? ORDER BY version ASC').bind(form.id),
    filterVersion
      ? env.DB.prepare('SELECT * FROM responses WHERE org_id = ? AND survey_version = ? ORDER BY submitted_at DESC').bind(form.id, filterVersion)
      : env.DB.prepare('SELECT * FROM responses WHERE org_id = ? ORDER BY submitted_at DESC').bind(form.id)
  ]);

  const qMap = new Map();
  for (const s of surveysRes.results) {
    if (filterVersion && s.version !== filterVersion) continue;
    for (const q of JSON.parse(s.questions_json)) qMap.set(q.id, q.prompt);
  }
  const qIds = [...qMap.keys()];
  const escapeCsv = val => {
    let s = Array.isArray(val) ? val.join('; ') : String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };

  const headers = ['ID', 'Form', 'Version', 'Submitted At', 'Device', 'Completion (s)', 'Age', 'Gender', 'Occupation', ...qIds.map(id => qMap.get(id))];
  const lines = [headers.map(escapeCsv).join(',')];
  for (const r of respRes.results) {
    const ans = JSON.parse(r.answers_json);
    const demo = JSON.parse(r.demographics_json);
    lines.push([r.id, form.slug, r.survey_version, r.submitted_at, r.device_type, r.completion_time, demo.ageGroup, demo.gender, demo.occupation, ...qIds.map(id => ans[id] ?? '')].map(escapeCsv).join(','));
  }

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${form.slug}-${filterVersion ?? 'all'}.csv"` }
  });
}

async function handleSimulate(request, form, session, env) {
  const body = await request.json().catch(() => ({}));
  const count = Math.min(Math.max(Number(body.count) || 25, 1), 50);
  const survey = await getLatestSurvey(env, form.id);
  const activeQs = survey.questions.filter(q => q.active).sort((a, b) => a.order - b.order);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  for (let i = 0; i < count; i++) {
    const deviceType = pick(['Mobile', 'Mobile', 'Mobile', 'Tablet', 'Desktop']);
    await env.DB.prepare('INSERT INTO starts (id, org_id, device_type, started_at) VALUES (?, ?, ?, ?)')
      .bind(crypto.randomUUID(), form.id, deviceType, new Date().toISOString()).run();

    const answers = {};
    const visibleMap = new Map();
    for (const q of activeQs) {
      const visible = isQuestionVisible(q, visibleMap, answers);
      visibleMap.set(q.id, visible);
      if (!visible) continue;
      if (!q.required && Math.random() < 0.25) continue;
      if (q.type === 'single_choice' || q.type === 'rating_5') answers[q.id] = pick(q.options);
      else if (q.type === 'multi_choice') answers[q.id] = [...q.options].sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * Math.min(3, q.options.length)));
      else if (q.type === 'short_text') answers[q.id] = pick(['Great exhibition!', 'Loved the interactive setup.', 'Very insightful data.']);
    }
    await saveValidatedResponse(env, form.id, {
      id: crypto.randomUUID(), answers,
      demographics: { ageGroup: pick(['Under 18', '18–24', '25–34', '35–49', '50+', 'Skipped']), gender: pick(['Female', 'Male', 'Non-binary', 'Skipped']), occupation: 'Visitor' },
      metadata: { surveyVersion: survey.version, deviceType, completionTime: 18 + Math.floor(Math.random() * 90) }
    });
  }
  await logActivity(env.DB, session, form, 'Simulated Responses', `Added ${count} test responses`);
  return json({ ok: true, simulated: count });
}

async function handleClearData(form, session, env) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM responses WHERE org_id = ?').bind(form.id),
    env.DB.prepare('DELETE FROM starts WHERE org_id = ?').bind(form.id),
    env.DB.prepare('DELETE FROM aggregates WHERE org_id = ?').bind(form.id)
  ]);
  await logActivity(env.DB, session, form, 'Reset Responses', 'Cleared all responses & counts to 0');
  return json({ ok: true });
}

// --- Super Admin Oversight & Default Page ---

async function handleSuperOverview(env) {
  const [formsRes, adminsRes, logsRes, totalsRes, defaultCfg] = await Promise.all([
    env.DB.prepare(`SELECT f.*,
      (SELECT COUNT(*) FROM starts s WHERE s.org_id = f.id) AS starts_count,
      (SELECT COUNT(*) FROM responses r WHERE r.org_id = f.id) AS responses_count
      FROM forms f ORDER BY f.created_at DESC`).all(),
    env.DB.prepare(`SELECT a.id, a.username, a.role, a.active, a.created_at, a.last_login_at,
      (SELECT COUNT(*) FROM forms f WHERE f.owner_id = a.id) AS form_count
      FROM admins a WHERE a.role != 'super' ORDER BY a.created_at DESC`).all(),
    env.DB.prepare(`SELECT * FROM activity_logs ORDER BY id DESC LIMIT 60`).all(),
    env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM forms) AS total_forms,
      (SELECT COUNT(*) FROM admins WHERE role != 'super') AS total_admins,
      (SELECT COUNT(*) FROM starts) AS total_starts,
      (SELECT COUNT(*) FROM responses) AS total_responses`).first(),
    getDefaultPageConfig(env)
  ]);

  return json({
    defaultPage: defaultCfg,
    totals: totalsRes,
    forms: formsRes.results,
    admins: adminsRes.results,
    logs: logsRes.results
  });
}

async function handleUpdateDefaultPage(request, session, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid payload' }, 400);

  const mode = body.mode === 'directory' ? 'directory' : 'form';
  const formSlug = cleanSlug(body.formSlug) || 'default';
  if (mode === 'form') {
    const exists = await env.DB.prepare('SELECT 1 FROM forms WHERE slug = ?').bind(formSlug).first();
    if (!exists) return json({ error: `Form "${formSlug}" not found` }, 404);
  }

  const clean = {
    mode,
    formSlug,
    hubTitle: (typeof body.hubTitle === 'string' && body.hubTitle.trim()) ? body.hubTitle.trim().slice(0, 100) : DEFAULT_PAGE_CFG.hubTitle,
    hubSubtitle: typeof body.hubSubtitle === 'string' ? body.hubSubtitle.trim().slice(0, 220) : DEFAULT_PAGE_CFG.hubSubtitle
  };

  await env.DB.prepare(
    `INSERT INTO settings (org_id, key, value_json, updated_at) VALUES ('platform', 'default_page', ?, ?)
     ON CONFLICT(org_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).bind(JSON.stringify(clean), new Date().toISOString()).run();

  await logActivity(env.DB, session, null, 'Updated Default Page', mode === 'directory' ? 'Directory Hub at /' : `Default form: /?form=${formSlug}`);
  return json({ ok: true, defaultPage: clean });
}

async function handleToggleAdmin(request, session, env) {
  const body = await request.json().catch(() => null);
  if (!body?.id || body.id === 'super') return json({ error: 'Invalid admin id' }, 400);
  await env.DB.prepare('UPDATE admins SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END WHERE id = ?').bind(body.id).run();
  await logActivity(env.DB, session, null, 'Toggled Admin Status', body.id);
  return json({ ok: true });
}

async function handleSuperUpdateAdmin(request, session, env) {
  const body = await request.json().catch(() => null);
  const id = body?.id;
  if (!id || id === 'super') return json({ error: 'Invalid admin id' }, 400);

  const row = await env.DB.prepare('SELECT * FROM admins WHERE id = ?').bind(id).first();
  if (!row) return json({ error: 'Admin not found' }, 404);

  const newUsername = typeof body.username === 'string' ? body.username.trim().toLowerCase() : row.username;
  if (!/^[a-z0-9_.-]{3,30}$/.test(newUsername)) {
    return json({ error: 'Username must be 3–30 chars (letters, numbers, _ . -)' }, 400);
  }
  const taken = await isUsernameTaken(newUsername, id, env);
  if (taken) return json({ error: `Username "${newUsername}" is already taken` }, 409);

  if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
    if (body.newPassword.length < 6) return json({ error: 'New password must be at least 6 characters' }, 400);
    const hash = await hashPassword(body.newPassword);
    await env.DB.prepare('UPDATE admins SET username = ?, password_hash = ? WHERE id = ?').bind(newUsername, hash, id).run();
  } else {
    await env.DB.prepare('UPDATE admins SET username = ? WHERE id = ?').bind(newUsername, id).run();
  }

  if (newUsername !== row.username) {
    await env.DB.prepare('UPDATE forms SET owner_username = ? WHERE owner_id = ?').bind(newUsername, id).run();
  }

  await logActivity(env.DB, session, null, 'Edited Admin Account', `@${row.username} -> @${newUsername}`);
  return json({ ok: true });
}

async function handleDeleteAdmin(url, session, env) {
  const id = url.searchParams.get('id');
  if (!id || id === 'super') return json({ error: 'Invalid admin id' }, 400);
  await env.DB.prepare('DELETE FROM admins WHERE id = ?').bind(id).run();
  await logActivity(env.DB, session, null, 'Deleted Admin', id);
  return json({ ok: true });
}

// --- Self-Service Account (Unique Username + Password for Super Admin & Admins) ---

async function isUsernameTaken(username, excludeId, env) {
  const existing = await env.DB.prepare('SELECT id FROM admins WHERE username = ? AND id != ?').bind(username, excludeId).first();
  if (existing) return true;
  // Reserve 'superadmin' if super hasn't created a custom row yet
  if (username === 'superadmin' && excludeId !== 'super') {
    const superRow = await env.DB.prepare(`SELECT 1 FROM admins WHERE id = 'super'`).first();
    if (!superRow) return true;
  }
  return false;
}

async function handleUpdateOwnAccount(request, url, session, env) {
  const body = await request.json().catch(() => null);
  const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
  const newUsername = typeof body?.newUsername === 'string' ? body.newUsername.trim().toLowerCase() : session.username;
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

  if (!currentPassword) return json({ error: 'Current password is required to save account changes' }, 400);
  if (!/^[a-z0-9_.-]{3,30}$/.test(newUsername)) {
    return json({ error: 'Username must be 3–30 chars (letters, numbers, _ . -)' }, 400);
  }
  if (newPassword && newPassword.length < 6) {
    return json({ error: 'New password must be at least 6 characters' }, 400);
  }

  const existingRow = await env.DB.prepare('SELECT * FROM admins WHERE id = ?').bind(session.adminId).first();
  let currentValid = false;

  if (existingRow) {
    currentValid = await verifyPassword(currentPassword, existingRow.password_hash);
  } else if (session.role === 'super' && env.ADMIN_PASSWORD) {
    const [a, b] = await Promise.all([sha256Bytes(currentPassword), sha256Bytes(env.ADMIN_PASSWORD)]);
    currentValid = timingSafeEqualBytes(a, b);
  }

  if (!currentValid) return json({ error: 'Current password is incorrect' }, 401);

  if (await isUsernameTaken(newUsername, session.adminId, env)) {
    return json({ error: `Username "${newUsername}" is already taken` }, 409);
  }

  const nextHash = newPassword
    ? await hashPassword(newPassword)
    : (existingRow ? existingRow.password_hash : await hashPassword(currentPassword));

  const now = new Date().toISOString();
  if (existingRow) {
    await env.DB.prepare('UPDATE admins SET username = ?, password_hash = ? WHERE id = ?')
      .bind(newUsername, nextHash, session.adminId).run();
  } else {
    // First-time Super Admin custom credentials stored in D1
    await env.DB.prepare(
      `INSERT INTO admins (id, username, role, password_hash, active, created_at, last_login_at)
       VALUES ('super', ?, 'super', ?, 1, ?, ?)`
    ).bind(newUsername, nextHash, now, now).run();
  }

  if (newUsername !== session.username) {
    await env.DB.prepare('UPDATE forms SET owner_username = ? WHERE owner_id = ?').bind(newUsername, session.adminId).run();
  }

  const nextSession = { ...session, username: newUsername, exp: Date.now() + 43200000 };
  await logActivity(env.DB, nextSession, null, 'Updated Own Account', `@${session.username} -> @${newUsername}${newPassword ? ' (password changed)' : ''}`);

  return json({ ok: true, username: newUsername }, 200, {
    'Set-Cookie': await makeSessionCookie(nextSession, url, env)
  });
}

// --- Auth (Username + Password) ---

async function sha256Bytes(str) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)));
}

function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function toHex(bytes) {
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return arr;
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 10000, hash: 'SHA-256' }, key, 256);
  return `${toHex(salt)}:${toHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password, stored) {
  const [saltHex, hashHex] = String(stored || '').split(':');
  if (!saltHex || !hashHex) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromHex(saltHex), iterations: 10000, hash: 'SHA-256' }, key, 256);
  return timingSafeEqualBytes(new Uint8Array(bits), fromHex(hashHex));
}

async function makeSessionCookie(sessionObj, url, env) {
  const payload = btoa(JSON.stringify(sessionObj));
  const sig = await signHmac(payload, env.SESSION_SECRET);
  const sec = url.protocol === 'https:' ? '; Secure' : '';
  return `admin_session=${payload}.${sig}; Path=/; HttpOnly${sec}; SameSite=Strict; Max-Age=43200`;
}

async function handleAdminSignup(request, url, env) {
  if (!env.SESSION_SECRET) return json({ error: 'SESSION_SECRET not configured' }, 500);
  const body = await request.json().catch(() => null);
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!/^[a-z0-9_.-]{3,30}$/.test(username)) {
    return json({ error: 'Username must be 3–30 chars (letters, numbers, _ . -)' }, 400);
  }
  if (password.length < 6) return json({ error: 'Password must be at least 6 characters' }, 400);
  if (await isUsernameTaken(username, '', env)) return json({ error: `Username "${username}" is already taken` }, 409);

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const hash = await hashPassword(password);

  await env.DB.prepare(
    'INSERT INTO admins (id, username, role, password_hash, active, created_at, last_login_at) VALUES (?, ?, ?, ?, 1, ?, ?)'
  ).bind(id, username, 'admin', hash, now, now).run();

  const sessionObj = { role: 'admin', adminId: id, username, exp: Date.now() + 43200000 };
  await logActivity(env.DB, sessionObj, null, 'Admin Signed Up', `@${username}`);
  return json({ ok: true, role: 'admin' }, 201, { 'Set-Cookie': await makeSessionCookie(sessionObj, url, env) });
}

async function handleAdminLogin(request, url, env) {
  if (!env.SESSION_SECRET) return json({ error: 'SESSION_SECRET not configured' }, 500);
  const body = await request.json().catch(() => null);
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!password) return json({ error: 'Password is required' }, 400);

  let sessionObj = null;
  const customSuper = await env.DB.prepare(`SELECT * FROM admins WHERE id = 'super'`).first();

  if (!customSuper && (!username || username === 'superadmin') && env.ADMIN_PASSWORD) {
    const [a, b] = await Promise.all([sha256Bytes(password), sha256Bytes(env.ADMIN_PASSWORD)]);
    if (timingSafeEqualBytes(a, b)) {
      sessionObj = { role: 'super', adminId: 'super', username: 'superadmin', exp: Date.now() + 43200000 };
    }
  }

  if (!sessionObj && username) {
    const adminRow = await env.DB.prepare('SELECT * FROM admins WHERE username = ?').bind(username).first();
    if (adminRow && (await verifyPassword(password, adminRow.password_hash))) {
      if (!adminRow.active) return json({ error: 'Account disabled by Super Admin' }, 403);
      await env.DB.prepare('UPDATE admins SET last_login_at = ? WHERE id = ?').bind(new Date().toISOString(), adminRow.id).run();
      sessionObj = { role: adminRow.role, adminId: adminRow.id, username: adminRow.username, exp: Date.now() + 43200000 };
      if (adminRow.role !== 'super') await logActivity(env.DB, sessionObj, null, 'Admin Logged In', `@${adminRow.username}`);
    }
  }

  if (!sessionObj) return json({ error: 'Invalid username or password' }, 401);
  return json({ ok: true, role: sessionObj.role }, 200, { 'Set-Cookie': await makeSessionCookie(sessionObj, url, env) });
}

async function verifySessionCookie(request, env) {
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/admin_session=([^;]+)/);
  if (!match || !env.SESSION_SECRET) return null;
  const [payload, sig] = match[1].split('.');
  if (!payload || !sig) return null;
  if (sig !== (await signHmac(payload, env.SESSION_SECRET))) return null;
  try {
    const data = JSON.parse(atob(payload));
    return data.exp > Date.now() ? data : null;
  } catch { return null; }
}

async function signHmac(data, secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extraHeaders } });
}