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

const DEFAULT_QUESTIONS = [
  { id: 'q_interest', order: 1, active: true, type: 'single_choice', required: true, prompt: 'Do you follow or play any sport regularly?', options: ['Yes', 'No', 'Not Sure'], condition: null },
  { id: 'q_impact', order: 2, active: true, type: 'single_choice', required: true, prompt: 'What is the biggest impact of sports on society?', options: ['Health & Fitness', 'National Pride', 'Jobs & Economy', 'Entertainment'], condition: null },
  { id: 'q_schools', order: 3, active: true, type: 'single_choice', required: true, prompt: 'Should schools dedicate more time to sports?', options: ['Yes', 'No', 'Maybe'], condition: null },
  { id: 'q_support', order: 4, active: true, type: 'single_choice', required: true, prompt: 'Who do you most enjoy cheering for?', options: ['My Country', 'My State/Region', 'Favorite Players', 'Family/Friends Support It'], condition: null },
  { id: 'q_inspire', order: 5, active: true, type: 'single_choice', required: true, prompt: 'Has a sporting event ever inspired you to get active?', options: ['Yes', 'No', 'Sometimes'], condition: null }
];

let schemaReadyPromise = null;

async function hasCol(db, table, col) {
  const info = await db.prepare(`PRAGMA table_info(${table})`).all();
  return info.results.length === 0 ? null : info.results.some(c => c.name === col);
}

async function ensureSchema(db) {
  if (!db) throw Object.assign(new Error('D1 binding DB is not configured'), { status: 500 });
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const now = new Date().toISOString();

      // Safe in-place migration if upgrading from single-tenant D1
      const surveysHasOrg = await hasCol(db, 'surveys', 'org_id');
      if (surveysHasOrg === false) {
        await db.prepare(`ALTER TABLE surveys ADD COLUMN org_id TEXT NOT NULL DEFAULT 'default'`).run();
      }
      if ((await hasCol(db, 'responses', 'org_id')) === false) {
        await db.prepare(`ALTER TABLE responses ADD COLUMN org_id TEXT NOT NULL DEFAULT 'default'`).run();
      }
      if ((await hasCol(db, 'starts', 'org_id')) === false) {
        await db.prepare(`ALTER TABLE starts ADD COLUMN org_id TEXT NOT NULL DEFAULT 'default'`).run();
      }
      if ((await hasCol(db, 'aggregates', 'org_id')) === false) {
        await db.batch([
          db.prepare(`CREATE TABLE aggregates_v2 (
            org_id TEXT NOT NULL, survey_version INTEGER NOT NULL, metric_key TEXT NOT NULL,
            option_key TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (org_id, survey_version, metric_key, option_key)
          )`),
          db.prepare(`INSERT INTO aggregates_v2 (org_id, survey_version, metric_key, option_key, count)
            SELECT 'default', survey_version, metric_key, option_key, count FROM aggregates`),
          db.prepare(`DROP TABLE aggregates`),
          db.prepare(`ALTER TABLE aggregates_v2 RENAME TO aggregates`)
        ]);
      }
      if ((await hasCol(db, 'settings', 'org_id')) === false) {
        await db.batch([
          db.prepare(`CREATE TABLE settings_v2 (
            org_id TEXT NOT NULL, key TEXT NOT NULL, value_json TEXT NOT NULL, updated_at TEXT NOT NULL,
            PRIMARY KEY (org_id, key)
          )`),
          db.prepare(`INSERT INTO settings_v2 (org_id, key, value_json, updated_at)
            SELECT 'default', key, value_json, updated_at FROM settings`),
          db.prepare(`DROP TABLE settings`),
          db.prepare(`ALTER TABLE settings_v2 RENAME TO settings`)
        ]);
      }

      await db.batch([
        db.prepare(`CREATE TABLE IF NOT EXISTS organizations (
          id TEXT PRIMARY KEY,
          slug TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          created_at TEXT NOT NULL
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS admins (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          username TEXT NOT NULL,
          name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'admin',
          password_hash TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          UNIQUE (org_id, username)
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS surveys (
          version INTEGER PRIMARY KEY AUTOINCREMENT,
          org_id TEXT NOT NULL DEFAULT 'default',
          title TEXT NOT NULL,
          subtitle TEXT NOT NULL,
          questions_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS responses (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL DEFAULT 'default',
          survey_version INTEGER NOT NULL,
          answers_json TEXT NOT NULL,
          demographics_json TEXT NOT NULL,
          device_type TEXT NOT NULL,
          completion_time INTEGER NOT NULL,
          submitted_at TEXT NOT NULL
        )`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_responses_org_ver ON responses(org_id, survey_version, submitted_at DESC)`),
        db.prepare(`CREATE TABLE IF NOT EXISTS starts (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL DEFAULT 'default',
          device_type TEXT NOT NULL,
          started_at TEXT NOT NULL
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS aggregates (
          org_id TEXT NOT NULL,
          survey_version INTEGER NOT NULL,
          metric_key TEXT NOT NULL,
          option_key TEXT NOT NULL,
          count INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (org_id, survey_version, metric_key, option_key)
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS settings (
          org_id TEXT NOT NULL,
          key TEXT NOT NULL,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (org_id, key)
        )`),
        db.prepare(`INSERT OR IGNORE INTO organizations (id, slug, name, created_at) VALUES ('default', 'default', 'Sports & Society Exhibition', ?)`).bind(now)
      ]);

      await seedOrgDefaults(db, 'default', 'Sports & Society Exhibition');
    })().catch(err => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

async function seedOrgDefaults(db, orgId, orgName) {
  const now = new Date().toISOString();
  const welcome = { ...DEFAULT_WELCOME, headline: orgName };
  await db.batch([
    db.prepare(`INSERT INTO surveys (org_id, title, subtitle, questions_json, updated_at)
      SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM surveys WHERE org_id = ?)`
    ).bind(orgId, `${orgName} Survey`, 'Share your thoughts in under 60 seconds', JSON.stringify(DEFAULT_QUESTIONS), now, orgId),
    db.prepare(`INSERT OR IGNORE INTO settings (org_id, key, value_json, updated_at) VALUES (?, 'welcome', ?, ?)`).bind(orgId, JSON.stringify(welcome), now),
    db.prepare(`INSERT OR IGNORE INTO settings (org_id, key, value_json, updated_at) VALUES (?, 'experience', ?, ?)`).bind(orgId, JSON.stringify({ ...DEFAULT_EXPERIENCE, brandName: orgName }), now)
  ]);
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

      // Public endpoints
      if (pathname === '/api/survey' && request.method === 'GET') return await handleGetSurvey(url, env);
      if (pathname === '/api/results' && request.method === 'GET') return await handleGetPublicResults(url, env);
      if (pathname === '/api/starts' && request.method === 'POST') return await handlePostStart(request, env);
      if (pathname === '/api/responses' && request.method === 'POST') return await handlePostResponse(request, env);

      // Auth endpoints
      if (pathname === '/api/admin/login' && request.method === 'POST') return await handleAdminLogin(request, url, env);
      if (pathname === '/api/admin/logout' && request.method === 'POST') {
        const sec = url.protocol === 'https:' ? '; Secure' : '';
        return json({ ok: true }, 200, { 'Set-Cookie': `admin_session=; Path=/; HttpOnly${sec}; SameSite=Strict; Max-Age=0` });
      }

      // Protected Admin & Super-Admin endpoints
      if (pathname.startsWith('/api/admin/') || pathname.startsWith('/api/super/')) {
        const session = await verifySessionCookie(request, env);
        if (!session) return json({ error: 'Unauthorized' }, 401);

        if (pathname.startsWith('/api/super/')) {
          if (session.role !== 'super') return json({ error: 'Super Admin required' }, 403);
          if (pathname === '/api/super/orgs' && request.method === 'GET') return await handleListOrgs(env);
          if (pathname === '/api/super/orgs' && request.method === 'POST') return await handleCreateOrg(request, env);
          if (pathname === '/api/super/orgs' && request.method === 'DELETE') return await handleDeleteOrg(url, env);
          if (pathname === '/api/super/admins' && request.method === 'POST') return await handleCreateAdmin(request, session, env);
          if (pathname === '/api/super/admins' && request.method === 'DELETE') return await handleDeleteAdmin(url, session, env);
          return json({ error: 'Not found' }, 404);
        }

        const targetOrg = await resolveAdminOrg(url, session, env);
        const canEdit = session.role === 'super' || session.role === 'admin';

        if (pathname === '/api/admin/stats' && request.method === 'GET') return await handleGetStats(url, targetOrg, session, env);
        if (pathname === '/api/admin/export' && request.method === 'GET') return await handleExportCsv(url, targetOrg, env);

        if (!canEdit) return json({ error: 'Read-only viewer role cannot modify data' }, 403);

        if (pathname === '/api/admin/survey' && request.method === 'PUT') return await handleUpdateSurvey(request, targetOrg, env);
        if (pathname === '/api/admin/welcome' && request.method === 'PUT') return await handleUpdateWelcome(request, targetOrg, env);
        if (pathname === '/api/admin/experience' && request.method === 'PUT') return await handleUpdateExperience(request, targetOrg, env);
        if (pathname === '/api/admin/simulate' && request.method === 'POST') return await handleSimulate(request, targetOrg, env);
        if (pathname === '/api/admin/responses' && request.method === 'DELETE') return await handleClearData(targetOrg, env);
        if (pathname === '/api/admin/team' && request.method === 'GET') return await handleListTeam(targetOrg, env);
        if (pathname === '/api/admin/team' && request.method === 'POST') return await handleCreateAdmin(request, session, env, targetOrg.id);
        if (pathname === '/api/admin/team' && request.method === 'DELETE') return await handleDeleteAdmin(url, session, env, targetOrg.id);
      }

      return json({ error: 'Not found' }, 404);
    } catch (err) {
      return json({ error: err.message || 'Server error' }, err.status || 500);
    }
  }
};

// --- Organization & Helpers ---

function cleanSlug(s) {
  return String(s || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
}

async function resolvePublicOrg(slugOrId, env) {
  const key = cleanSlug(slugOrId) || 'default';
  const org = await env.DB.prepare('SELECT id, slug, name FROM organizations WHERE slug = ? OR id = ?').bind(key, key).first();
  if (!org) throw Object.assign(new Error('Company / Exhibition not found'), { status: 404 });
  return org;
}

async function resolveAdminOrg(url, session, env) {
  if (session.role === 'super') {
    const requested = cleanSlug(url.searchParams.get('org')) || 'default';
    const org = await env.DB.prepare('SELECT id, slug, name FROM organizations WHERE slug = ? OR id = ?').bind(requested, requested).first();
    if (org) return org;
    return await env.DB.prepare('SELECT id, slug, name FROM organizations ORDER BY created_at ASC LIMIT 1').first();
  }
  const org = await env.DB.prepare('SELECT id, slug, name FROM organizations WHERE id = ?').bind(session.orgId).first();
  if (!org) throw Object.assign(new Error('Organization not found'), { status: 404 });
  return org;
}

function parseSetting(row, defaults) {
  if (!row) return { ...defaults };
  try { return { ...defaults, ...JSON.parse(row.value_json) }; } catch { return { ...defaults }; }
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

async function getLatestSurvey(env, orgId) {
  const row = await env.DB.prepare(
    'SELECT version, org_id, title, subtitle, questions_json, updated_at FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1'
  ).bind(orgId).first();
  return {
    version: row.version,
    orgId: row.org_id,
    title: row.title,
    subtitle: row.subtitle,
    questions: JSON.parse(row.questions_json),
    updatedAt: row.updated_at
  };
}

// --- Public Handlers ---

async function handleGetSurvey(url, env) {
  const org = await resolvePublicOrg(url.searchParams.get('org'), env);
  const [surveyRes, welcomeRes, expRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, title, subtitle, questions_json, updated_at FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(org.id),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(org.id, 'welcome'),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(org.id, 'experience')
  ]);
  const s = surveyRes.results[0];
  const questions = JSON.parse(s.questions_json).filter(q => q.active).sort((a, b) => a.order - b.order);
  return json({
    org,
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
  const org = await resolvePublicOrg(url.searchParams.get('org'), env);
  const [surveyRes, expRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(org.id),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(org.id, 'experience')
  ]);
  const exp = parseSetting(expRes.results[0], DEFAULT_EXPERIENCE);
  if (!exp.showLiveResults) return json({ enabled: false });

  const s = surveyRes.results[0];
  const questions = JSON.parse(s.questions_json).filter(q => q.active && q.type !== 'short_text').sort((a, b) => a.order - b.order);
  const { results: aggRows } = await env.DB.prepare(
    'SELECT metric_key, option_key, count FROM aggregates WHERE org_id = ? AND survey_version = ?'
  ).bind(org.id, s.version).all();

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
  const org = await resolvePublicOrg(body.org, env);
  const id = typeof body.id === 'string' && body.id.length <= 64 ? body.id : crypto.randomUUID();
  await env.DB.prepare('INSERT OR IGNORE INTO starts (id, org_id, device_type, started_at) VALUES (?, ?, ?, ?)')
    .bind(id, org.id, body.deviceType, new Date().toISOString()).run();
  return json({ ok: true }, 201);
}

function incAggStmt(env, orgId, version, metric, option, delta = 1) {
  return env.DB.prepare(
    `INSERT INTO aggregates (org_id, survey_version, metric_key, option_key, count)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(org_id, survey_version, metric_key, option_key)
     DO UPDATE SET count = count + excluded.count`
  ).bind(orgId, version, metric, option, delta);
}

async function saveValidatedResponse(env, orgId, payload) {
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
    ? await env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? AND version = ?').bind(orgId, targetVersion).first()
    : await env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(orgId).first();

  if (!surveyRow) throw Object.assign(new Error('Unknown survey version for this company'), { status: 400 });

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
      aggStmts.push(incAggStmt(env, orgId, surveyRow.version, q.id, val));
    } else if (q.type === 'multi_choice') {
      if (!Array.isArray(val) || val.length > q.options.length) throw Object.assign(new Error(`Invalid multi-choice for ${q.id}`), { status: 400 });
      const unique = [...new Set(val)];
      if (!unique.every(v => typeof v === 'string' && q.options.includes(v))) throw Object.assign(new Error(`Invalid option for ${q.id}`), { status: 400 });
      cleanAnswers[q.id] = unique;
      for (const opt of unique) aggStmts.push(incAggStmt(env, orgId, surveyRow.version, q.id, opt));
    } else if (q.type === 'short_text') {
      if (typeof val !== 'string' || val.trim().length > 300) throw Object.assign(new Error(`Invalid text for ${q.id}`), { status: 400 });
      cleanAnswers[q.id] = val.trim();
      aggStmts.push(incAggStmt(env, orgId, surveyRow.version, q.id, '_answered'));
    }
  }

  const cleanDemo = {
    ageGroup: typeof demographics.ageGroup === 'string' && demographics.ageGroup ? demographics.ageGroup.slice(0, 32) : 'Skipped',
    gender: typeof demographics.gender === 'string' && demographics.gender ? demographics.gender.slice(0, 32) : 'Skipped',
    occupation: typeof demographics.occupation === 'string' && demographics.occupation ? demographics.occupation.slice(0, 48) : 'Skipped'
  };

  aggStmts.push(
    incAggStmt(env, orgId, surveyRow.version, 'meta', 'total', 1),
    incAggStmt(env, orgId, surveyRow.version, 'meta', 'completionTimeSum', completionTime),
    incAggStmt(env, orgId, surveyRow.version, 'device', metadata.deviceType, 1),
    incAggStmt(env, orgId, surveyRow.version, 'demo.ageGroup', cleanDemo.ageGroup, 1),
    incAggStmt(env, orgId, surveyRow.version, 'demo.gender', cleanDemo.gender, 1)
  );

  const insertResp = env.DB.prepare(
    `INSERT INTO responses (id, org_id, survey_version, answers_json, demographics_json, device_type, completion_time, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(submissionId, orgId, surveyRow.version, JSON.stringify(cleanAnswers), JSON.stringify(cleanDemo), metadata.deviceType, completionTime, new Date().toISOString());

  await env.DB.batch([insertResp, ...aggStmts]);
  return { duplicate: false, id: submissionId };
}

async function handlePostResponse(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON' }, 400);
  const org = await resolvePublicOrg(body.org, env);
  const res = await saveValidatedResponse(env, org.id, body);
  return json({ ok: true, ...res }, res.duplicate ? 200 : 201);
}

// --- Admin Handlers ---

async function handleUpdateWelcome(request, org, env) {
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
  ).bind(org.id, JSON.stringify(clean), new Date().toISOString()).run();
  return json({ ok: true, welcome: clean });
}

async function handleUpdateExperience(request, org, env) {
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
  ).bind(org.id, JSON.stringify(clean), new Date().toISOString()).run();
  return json({ ok: true, experience: clean });
}

async function handleUpdateSurvey(request, org, env) {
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
  ).bind(org.id, title, subtitle, JSON.stringify(sanitized), new Date().toISOString()).first();

  return json({ ok: true, version: row.version, title, subtitle, questions: sanitized });
}

async function handleGetStats(url, org, session, env) {
  const latest = await getLatestSurvey(env, org.id);
  const vParam = url.searchParams.get('version');
  const filterVersion = vParam === 'all' ? null : (Number(vParam) || latest.version);

  const targetRow = filterVersion && filterVersion !== latest.version
    ? await env.DB.prepare('SELECT version, title, subtitle, questions_json, updated_at FROM surveys WHERE org_id = ? AND version = ?').bind(org.id, filterVersion).first()
    : null;

  const displaySurvey = targetRow
    ? { version: targetRow.version, orgId: org.id, title: targetRow.title, subtitle: targetRow.subtitle, questions: JSON.parse(targetRow.questions_json), updatedAt: targetRow.updated_at }
    : latest;

  const stmts = [
    filterVersion
      ? env.DB.prepare('SELECT metric_key, option_key, count FROM aggregates WHERE org_id = ? AND survey_version = ?').bind(org.id, filterVersion)
      : env.DB.prepare('SELECT metric_key, option_key, SUM(count) AS count FROM aggregates WHERE org_id = ? GROUP BY metric_key, option_key').bind(org.id),
    env.DB.prepare('SELECT COUNT(*) AS totalStarts FROM starts WHERE org_id = ?').bind(org.id),
    env.DB.prepare('SELECT version, title, updated_at FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 20').bind(org.id),
    filterVersion
      ? env.DB.prepare('SELECT answers_json, submitted_at FROM responses WHERE org_id = ? AND survey_version = ? ORDER BY submitted_at DESC LIMIT 20').bind(org.id, filterVersion)
      : env.DB.prepare('SELECT answers_json, submitted_at FROM responses WHERE org_id = ? ORDER BY submitted_at DESC LIMIT 20').bind(org.id),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(org.id, 'welcome'),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(org.id, 'experience')
  ];
  if (session.role === 'super') {
    stmts.push(env.DB.prepare('SELECT id, slug, name, created_at FROM organizations ORDER BY created_at ASC'));
  }

  const results = await env.DB.batch(stmts);
  const [aggRes, startsRes, versionsRes, recentTextRes, welcomeRes, expRes, orgsRes] = results;

  const shortTextIds = new Set(displaySurvey.questions.filter(q => q.type === 'short_text').map(q => q.id));
  const textFeed = {};
  for (const r of recentTextRes.results) {
    const ans = JSON.parse(r.answers_json);
    for (const qid of shortTextIds) {
      if (ans[qid]) (textFeed[qid] ||= []).push({ text: ans[qid], submittedAt: r.submitted_at });
    }
  }

  return json({
    session: { role: session.role, name: session.name, orgId: org.id },
    org,
    orgs: orgsRes ? orgsRes.results : [org],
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

async function handleExportCsv(url, org, env) {
  const latest = await getLatestSurvey(env, org.id);
  const vParam = url.searchParams.get('version');
  const filterVersion = vParam === 'all' ? null : (Number(vParam) || latest.version);

  const [surveysRes, respRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? ORDER BY version ASC').bind(org.id),
    filterVersion
      ? env.DB.prepare('SELECT * FROM responses WHERE org_id = ? AND survey_version = ? ORDER BY submitted_at DESC').bind(org.id, filterVersion)
      : env.DB.prepare('SELECT * FROM responses WHERE org_id = ? ORDER BY submitted_at DESC').bind(org.id)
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

  const headers = ['ID', 'Company', 'Version', 'Submitted At', 'Device', 'Completion (s)', 'Age', 'Gender', 'Occupation', ...qIds.map(id => qMap.get(id))];
  const lines = [headers.map(escapeCsv).join(',')];
  for (const r of respRes.results) {
    const ans = JSON.parse(r.answers_json);
    const demo = JSON.parse(r.demographics_json);
    lines.push([r.id, org.slug, r.survey_version, r.submitted_at, r.device_type, r.completion_time, demo.ageGroup, demo.gender, demo.occupation, ...qIds.map(id => ans[id] ?? '')].map(escapeCsv).join(','));
  }

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${org.slug}-${filterVersion ?? 'all'}.csv"` }
  });
}

async function handleSimulate(request, org, env) {
  const body = await request.json().catch(() => ({}));
  const count = Math.min(Math.max(Number(body.count) || 25, 1), 50);
  const survey = await getLatestSurvey(env, org.id);
  const activeQs = survey.questions.filter(q => q.active).sort((a, b) => a.order - b.order);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  for (let i = 0; i < count; i++) {
    const deviceType = pick(['Mobile', 'Mobile', 'Mobile', 'Tablet', 'Desktop']);
    await env.DB.prepare('INSERT INTO starts (id, org_id, device_type, started_at) VALUES (?, ?, ?, ?)')
      .bind(crypto.randomUUID(), org.id, deviceType, new Date().toISOString()).run();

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
    await saveValidatedResponse(env, org.id, {
      id: crypto.randomUUID(), answers,
      demographics: { ageGroup: pick(['Under 18', '18–24', '25–34', '35–49', '50+', 'Skipped']), gender: pick(['Female', 'Male', 'Non-binary', 'Skipped']), occupation: 'Visitor' },
      metadata: { surveyVersion: survey.version, deviceType, completionTime: 18 + Math.floor(Math.random() * 90) }
    });
  }
  return json({ ok: true, simulated: count });
}

async function handleClearData(org, env) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM responses WHERE org_id = ?').bind(org.id),
    env.DB.prepare('DELETE FROM starts WHERE org_id = ?').bind(org.id),
    env.DB.prepare('DELETE FROM aggregates WHERE org_id = ?').bind(org.id)
  ]);
  return json({ ok: true });
}

// --- Multi-Company & Multi-Admin Management ---

async function handleListOrgs(env) {
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.slug, o.name, o.created_at,
      (SELECT COUNT(*) FROM admins a WHERE a.org_id = o.id) AS admin_count,
      (SELECT COUNT(*) FROM responses r WHERE r.org_id = o.id) AS response_count
     FROM organizations o ORDER BY o.created_at ASC`
  ).all();
  const { results: admins } = await env.DB.prepare(
    'SELECT id, org_id, username, name, role, active, created_at FROM admins ORDER BY created_at ASC'
  ).all();
  return json({ orgs: results, admins });
}

async function handleCreateOrg(request, env) {
  const body = await request.json().catch(() => null);
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : '';
  const slug = cleanSlug(body?.slug || name);
  if (name.length < 2 || slug.length < 2 || slug.length > 40) {
    return json({ error: 'Company name & slug (2–40 chars, letters/numbers/hyphens) required' }, 400);
  }
  const exists = await env.DB.prepare('SELECT 1 FROM organizations WHERE slug = ? OR id = ?').bind(slug, slug).first();
  if (exists) return json({ error: `Company code "${slug}" already exists` }, 409);

  const orgId = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare('INSERT INTO organizations (id, slug, name, created_at) VALUES (?, ?, ?, ?)').bind(orgId, slug, name, now).run();
  await seedOrgDefaults(env.DB, orgId, name);

  // Optionally create first company admin right away
  const username = typeof body?.adminUsername === 'string' ? body.adminUsername.trim().toLowerCase().slice(0, 80) : '';
  const adminPassword = typeof body?.adminPassword === 'string' ? body.adminPassword : '';
  if (username && adminPassword.length >= 6) {
    const hash = await hashPassword(adminPassword);
    await env.DB.prepare(
      'INSERT INTO admins (id, org_id, username, name, role, password_hash, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
    ).bind(crypto.randomUUID(), orgId, username, body.adminName?.trim().slice(0, 60) || username, 'admin', hash, now).run();
  }

  return json({ ok: true, org: { id: orgId, slug, name } }, 201);
}

async function handleDeleteOrg(url, env) {
  const orgId = url.searchParams.get('id');
  if (!orgId || orgId === 'default') return json({ error: 'Cannot delete default company' }, 400);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM admins WHERE org_id = ?').bind(orgId),
    env.DB.prepare('DELETE FROM surveys WHERE org_id = ?').bind(orgId),
    env.DB.prepare('DELETE FROM responses WHERE org_id = ?').bind(orgId),
    env.DB.prepare('DELETE FROM starts WHERE org_id = ?').bind(orgId),
    env.DB.prepare('DELETE FROM aggregates WHERE org_id = ?').bind(orgId),
    env.DB.prepare('DELETE FROM settings WHERE org_id = ?').bind(orgId),
    env.DB.prepare('DELETE FROM organizations WHERE id = ?').bind(orgId)
  ]);
  return json({ ok: true });
}

async function handleListTeam(org, env) {
  const { results } = await env.DB.prepare(
    'SELECT id, org_id, username, name, role, active, created_at FROM admins WHERE org_id = ? ORDER BY created_at ASC'
  ).bind(org.id).all();
  return json({ admins: results });
}

async function handleCreateAdmin(request, session, env, forcedOrgId = null) {
  const body = await request.json().catch(() => null);
  const orgId = forcedOrgId || body?.orgId;
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase().slice(0, 80) : '';
  const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : username;
  const role = body?.role === 'viewer' ? 'viewer' : 'admin';
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!orgId || username.length < 2 || password.length < 6) {
    return json({ error: 'Company, username (min 2 chars), and password (min 6 chars) are required' }, 400);
  }
  const orgExists = await env.DB.prepare('SELECT 1 FROM organizations WHERE id = ?').bind(orgId).first();
  if (!orgExists) return json({ error: 'Company not found' }, 404);

  const hash = await hashPassword(password);
  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      'INSERT INTO admins (id, org_id, username, name, role, password_hash, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
    ).bind(id, orgId, username, name, role, hash, new Date().toISOString()).run();
  } catch {
    return json({ error: `Username "${username}" already exists in this company` }, 409);
  }
  return json({ ok: true, admin: { id, org_id: orgId, username, name, role } }, 201);
}

async function handleDeleteAdmin(url, session, env, forcedOrgId = null) {
  const id = url.searchParams.get('id');
  if (!id) return json({ error: 'Missing admin id' }, 400);
  if (id === session.adminId) return json({ error: 'You cannot delete your own active account' }, 400);

  if (forcedOrgId) {
    await env.DB.prepare('DELETE FROM admins WHERE id = ? AND org_id = ?').bind(id, forcedOrgId).run();
  } else {
    await env.DB.prepare('DELETE FROM admins WHERE id = ?').bind(id).run();
  }
  return json({ ok: true });
}

// --- Auth & PBKDF2 Helpers ---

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

async function handleAdminLogin(request, url, env) {
  if (!env.SESSION_SECRET) return json({ error: 'SESSION_SECRET not configured' }, 500);
  const body = await request.json().catch(() => null);
  const orgCode = cleanSlug(body?.orgCode);
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!password) return json({ error: 'Password is required' }, 400);

  let sessionObj = null;

  // 1. Check Super Admin password (when no username, or username === 'superadmin')
  if ((!username || username === 'superadmin') && env.ADMIN_PASSWORD) {
    const [a, b] = await Promise.all([sha256Bytes(password), sha256Bytes(env.ADMIN_PASSWORD)]);
    if (timingSafeEqualBytes(a, b)) {
      sessionObj = { role: 'super', adminId: 'super', orgId: orgCode || 'default', name: 'Super Admin', exp: Date.now() + 43200000 };
    }
  }

  // 2. Otherwise check Company Admin account
  if (!sessionObj && username) {
    let adminRow = null;
    if (orgCode) {
      adminRow = await env.DB.prepare(
        `SELECT a.* FROM admins a JOIN organizations o ON o.id = a.org_id
         WHERE (o.slug = ? OR o.id = ?) AND a.username = ? AND a.active = 1`
      ).bind(orgCode, orgCode, username).first();
    } else {
      const { results } = await env.DB.prepare(
        'SELECT * FROM admins WHERE username = ? AND active = 1'
      ).bind(username).all();
      if (results.length > 1) return json({ error: 'Multiple companies use that username — enter your Company Code' }, 400);
      adminRow = results[0] || null;
    }

    if (adminRow && (await verifyPassword(password, adminRow.password_hash))) {
      sessionObj = { role: adminRow.role, adminId: adminRow.id, orgId: adminRow.org_id, name: adminRow.name, exp: Date.now() + 43200000 };
    }
  }

  if (!sessionObj) return json({ error: 'Invalid credentials' }, 401);

  const payload = btoa(JSON.stringify(sessionObj));
  const sig = await signHmac(payload, env.SESSION_SECRET);
  const sec = url.protocol === 'https:' ? '; Secure' : '';

  return json({ ok: true, role: sessionObj.role }, 200, {
    'Set-Cookie': `admin_session=${payload}.${sig}; Path=/; HttpOnly${sec}; SameSite=Strict; Max-Age=43200`
  });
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