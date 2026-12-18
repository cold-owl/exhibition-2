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

let schemaReadyPromise = null;

async function ensureSchema(db) {
  if (!db) throw Object.assign(new Error('D1 binding DB is not configured'), { status: 500 });
  if (!schemaReadyPromise) {
    const defaultQs = JSON.stringify([
      { id: 'q_interest', order: 1, active: true, type: 'single_choice', required: true, prompt: 'Do you follow or play any sport regularly?', options: ['Yes', 'No', 'Not Sure'], condition: null },
      { id: 'q_impact', order: 2, active: true, type: 'single_choice', required: true, prompt: 'What is the biggest impact of sports on society?', options: ['Health & Fitness', 'National Pride', 'Jobs & Economy', 'Entertainment'], condition: null },
      { id: 'q_schools', order: 3, active: true, type: 'single_choice', required: true, prompt: 'Should schools dedicate more time to sports?', options: ['Yes', 'No', 'Maybe'], condition: null },
      { id: 'q_support', order: 4, active: true, type: 'single_choice', required: true, prompt: 'Who do you most enjoy cheering for?', options: ['My Country', 'My State/Region', 'Favorite Players', 'Family/Friends Support It'], condition: null },
      { id: 'q_inspire', order: 5, active: true, type: 'single_choice', required: true, prompt: 'Has a sporting event ever inspired you to get active?', options: ['Yes', 'No', 'Sometimes'], condition: null }
    ]);

    const now = new Date().toISOString();
    schemaReadyPromise = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS surveys (
        version INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL,
        questions_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS responses (
        id TEXT PRIMARY KEY,
        survey_version INTEGER NOT NULL,
        answers_json TEXT NOT NULL,
        demographics_json TEXT NOT NULL,
        device_type TEXT NOT NULL,
        completion_time INTEGER NOT NULL,
        submitted_at TEXT NOT NULL
      )`),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_responses_version ON responses(survey_version, submitted_at DESC)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS starts (
        id TEXT PRIMARY KEY,
        device_type TEXT NOT NULL,
        started_at TEXT NOT NULL
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS aggregates (
        survey_version INTEGER NOT NULL,
        metric_key TEXT NOT NULL,
        option_key TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (survey_version, metric_key, option_key)
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`),
      db.prepare(`INSERT INTO surveys (title, subtitle, questions_json, updated_at)
        SELECT ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM surveys)`
      ).bind('Sports & Society Exhibition Survey', 'Share your thoughts in under 60 seconds', defaultQs, now),
      db.prepare(`INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)`)
        .bind('welcome', JSON.stringify(DEFAULT_WELCOME), now),
      db.prepare(`INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)`)
        .bind('experience', JSON.stringify(DEFAULT_EXPERIENCE), now)
    ]).catch(err => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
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

      if (pathname === '/api/survey' && request.method === 'GET') {
        return await handleGetSurvey(env);
      }
      if (pathname === '/api/results' && request.method === 'GET') {
        return await handleGetPublicResults(env);
      }
      if (pathname === '/api/starts' && request.method === 'POST') {
        return await handlePostStart(request, env);
      }
      if (pathname === '/api/responses' && request.method === 'POST') {
        return await handlePostResponse(request, env);
      }
      if (pathname === '/api/admin/login' && request.method === 'POST') {
        return await handleAdminLogin(request, url, env);
      }
      if (pathname === '/api/admin/logout' && request.method === 'POST') {
        const sec = url.protocol === 'https:' ? '; Secure' : '';
        return json({ ok: true }, 200, {
          'Set-Cookie': `admin_session=; Path=/; HttpOnly${sec}; SameSite=Strict; Max-Age=0`
        });
      }

      if (pathname.startsWith('/api/admin/')) {
        if (!(await verifySessionCookie(request, env))) {
          return json({ error: 'Unauthorized' }, 401);
        }
        if (pathname === '/api/admin/survey' && request.method === 'PUT') {
          return await handleUpdateSurvey(request, env);
        }
        if (pathname === '/api/admin/welcome' && request.method === 'PUT') {
          return await handleUpdateWelcome(request, env);
        }
        if (pathname === '/api/admin/experience' && request.method === 'PUT') {
          return await handleUpdateExperience(request, env);
        }
        if (pathname === '/api/admin/stats' && request.method === 'GET') {
          return await handleGetStats(url, env);
        }
        if (pathname === '/api/admin/export' && request.method === 'GET') {
          return await handleExportCsv(url, env);
        }
        if (pathname === '/api/admin/simulate' && request.method === 'POST') {
          return await handleSimulate(request, env);
        }
        if (pathname === '/api/admin/responses' && request.method === 'DELETE') {
          return await handleClearData(env);
        }
      }

      return json({ error: 'Not found' }, 404);
    } catch (err) {
      return json({ error: err.message || 'Server error' }, err.status || 500);
    }
  }
};

function parseSetting(row, defaults) {
  if (!row) return { ...defaults };
  try {
    return { ...defaults, ...JSON.parse(row.value_json) };
  } catch {
    return { ...defaults };
  }
}

function sanitizeUrl(u) {
  if (typeof u !== 'string') return '';
  const s = u.trim().slice(0, 300);
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const p = new URL(s);
    return (p.protocol === 'https:' || p.protocol === 'http:') ? p.href : '';
  } catch {
    return '';
  }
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

async function getLatestSurvey(env) {
  const row = await env.DB.prepare(
    'SELECT version, title, subtitle, questions_json, updated_at FROM surveys ORDER BY version DESC LIMIT 1'
  ).first();
  return {
    version: row.version,
    title: row.title,
    subtitle: row.subtitle,
    questions: JSON.parse(row.questions_json),
    updatedAt: row.updated_at
  };
}

async function handleGetSurvey(env) {
  const [surveyRes, welcomeRes, expRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, title, subtitle, questions_json, updated_at FROM surveys ORDER BY version DESC LIMIT 1'),
    env.DB.prepare('SELECT value_json FROM settings WHERE key = ?').bind('welcome'),
    env.DB.prepare('SELECT value_json FROM settings WHERE key = ?').bind('experience')
  ]);
  const s = surveyRes.results[0];
  const questions = JSON.parse(s.questions_json).filter(q => q.active).sort((a, b) => a.order - b.order);
  return json(
    {
      version: s.version,
      title: s.title,
      subtitle: s.subtitle,
      questions,
      welcome: parseSetting(welcomeRes.results[0], DEFAULT_WELCOME),
      experience: parseSetting(expRes.results[0], DEFAULT_EXPERIENCE),
      updatedAt: s.updated_at
    },
    200,
    { 'Cache-Control': 'public, max-age=5' }
  );
}

async function handleGetPublicResults(env) {
  const [surveyRes, expRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, questions_json FROM surveys ORDER BY version DESC LIMIT 1'),
    env.DB.prepare('SELECT value_json FROM settings WHERE key = ?').bind('experience')
  ]);

  const exp = parseSetting(expRes.results[0], DEFAULT_EXPERIENCE);
  if (!exp.showLiveResults) {
    return json({ enabled: false });
  }

  const s = surveyRes.results[0];
  const questions = JSON.parse(s.questions_json).filter(q => q.active && q.type !== 'short_text').sort((a, b) => a.order - b.order);
  const { results: aggRows } = await env.DB.prepare(
    'SELECT metric_key, option_key, count FROM aggregates WHERE survey_version = ?'
  ).bind(s.version).all();

  const lookup = (m, o) => aggRows.find(r => r.metric_key === m && r.option_key === o)?.count || 0;
  const totalResponses = lookup('meta', 'total');

  return json(
    {
      enabled: true,
      version: s.version,
      totalResponses,
      questions: questions.map(q => ({
        id: q.id,
        prompt: q.prompt,
        type: q.type,
        options: q.options,
        counts: Object.fromEntries(q.options.map(opt => [opt, lookup(q.id, opt)]))
      }))
    },
    200,
    { 'Cache-Control': 'public, max-age=3' }
  );
}

async function handleUpdateWelcome(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid payload' }, 400);

  const headline = typeof body.headline === 'string' ? body.headline.trim().slice(0, 120) : '';
  if (!headline) return json({ error: 'Headline is required' }, 400);

  const clean = {
    enabled: body.enabled !== false,
    badge: typeof body.badge === 'string' ? body.badge.trim().slice(0, 50) : '',
    headline,
    description: typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '',
    highlights: Array.isArray(body.highlights)
      ? body.highlights.map(h => String(h).trim().slice(0, 45)).filter(Boolean).slice(0, 4)
      : [],
    buttonText: (typeof body.buttonText === 'string' && body.buttonText.trim())
      ? body.buttonText.trim().slice(0, 40) : 'Start Survey →',
    footerNote: typeof body.footerNote === 'string' ? body.footerNote.trim().slice(0, 120) : ''
  };

  await env.DB.prepare(
    `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).bind('welcome', JSON.stringify(clean), new Date().toISOString()).run();

  return json({ ok: true, welcome: clean });
}

async function handleUpdateExperience(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid payload' }, 400);

  const clean = {
    themePreset: VALID_THEMES.has(body.themePreset) ? body.themePreset : 'cyber',
    brandName: typeof body.brandName === 'string' ? body.brandName.trim().slice(0, 60) : '',
    logoUrl: sanitizeUrl(body.logoUrl),
    showLiveResults: body.showLiveResults !== false,
    thankYouTitle: (typeof body.thankYouTitle === 'string' && body.thankYouTitle.trim())
      ? body.thankYouTitle.trim().slice(0, 80) : 'Thank You!',
    thankYouMessage: (typeof body.thankYouMessage === 'string' && body.thankYouMessage.trim())
      ? body.thankYouMessage.trim().slice(0, 300) : 'Your response has been recorded for the exhibition.',
    boothBadge: typeof body.boothBadge === 'string' ? body.boothBadge.trim().slice(0, 100) : ''
  };

  await env.DB.prepare(
    `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).bind('experience', JSON.stringify(clean), new Date().toISOString()).run();

  return json({ ok: true, experience: clean });
}

async function handlePostStart(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || !VALID_DEVICES.has(body.deviceType)) {
    return json({ error: 'Invalid deviceType' }, 400);
  }
  const id = typeof body.id === 'string' && body.id.length <= 64 ? body.id : crypto.randomUUID();
  await env.DB.prepare('INSERT OR IGNORE INTO starts (id, device_type, started_at) VALUES (?, ?, ?)')
    .bind(id, body.deviceType, new Date().toISOString())
    .run();
  return json({ ok: true }, 201);
}

function incAggStmt(env, version, metric, option, delta = 1) {
  return env.DB.prepare(
    `INSERT INTO aggregates (survey_version, metric_key, option_key, count)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(survey_version, metric_key, option_key)
     DO UPDATE SET count = count + excluded.count`
  ).bind(version, metric, option, delta);
}

async function saveValidatedResponse(env, payload) {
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
    ? await env.DB.prepare('SELECT version, questions_json FROM surveys WHERE version = ?').bind(targetVersion).first()
    : await env.DB.prepare('SELECT version, questions_json FROM surveys ORDER BY version DESC LIMIT 1').first();

  if (!surveyRow) throw Object.assign(new Error('Unknown survey version'), { status: 400 });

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
      if (typeof val !== 'string' || !q.options.includes(val)) {
        throw Object.assign(new Error(`Invalid option for ${q.id}`), { status: 400 });
      }
      cleanAnswers[q.id] = val;
      aggStmts.push(incAggStmt(env, surveyRow.version, q.id, val));
    } else if (q.type === 'multi_choice') {
      if (!Array.isArray(val) || val.length > q.options.length) {
        throw Object.assign(new Error(`Invalid multi-choice for ${q.id}`), { status: 400 });
      }
      const unique = [...new Set(val)];
      if (!unique.every(v => typeof v === 'string' && q.options.includes(v))) {
        throw Object.assign(new Error(`Invalid multi-choice option for ${q.id}`), { status: 400 });
      }
      cleanAnswers[q.id] = unique;
      for (const opt of unique) aggStmts.push(incAggStmt(env, surveyRow.version, q.id, opt));
    } else if (q.type === 'short_text') {
      if (typeof val !== 'string' || val.trim().length > 300) {
        throw Object.assign(new Error(`Invalid text for ${q.id}`), { status: 400 });
      }
      cleanAnswers[q.id] = val.trim();
      aggStmts.push(incAggStmt(env, surveyRow.version, q.id, '_answered'));
    }
  }

  const cleanDemo = {
    ageGroup: typeof demographics.ageGroup === 'string' && demographics.ageGroup ? demographics.ageGroup.slice(0, 32) : 'Skipped',
    gender: typeof demographics.gender === 'string' && demographics.gender ? demographics.gender.slice(0, 32) : 'Skipped',
    occupation: typeof demographics.occupation === 'string' && demographics.occupation ? demographics.occupation.slice(0, 48) : 'Skipped'
  };

  aggStmts.push(
    incAggStmt(env, surveyRow.version, 'meta', 'total', 1),
    incAggStmt(env, surveyRow.version, 'meta', 'completionTimeSum', completionTime),
    incAggStmt(env, surveyRow.version, 'device', metadata.deviceType, 1),
    incAggStmt(env, surveyRow.version, 'demo.ageGroup', cleanDemo.ageGroup, 1),
    incAggStmt(env, surveyRow.version, 'demo.gender', cleanDemo.gender, 1)
  );

  const insertResp = env.DB.prepare(
    `INSERT INTO responses (id, survey_version, answers_json, demographics_json, device_type, completion_time, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    submissionId,
    surveyRow.version,
    JSON.stringify(cleanAnswers),
    JSON.stringify(cleanDemo),
    metadata.deviceType,
    completionTime,
    new Date().toISOString()
  );

  await env.DB.batch([insertResp, ...aggStmts]);
  return { duplicate: false, id: submissionId };
}

async function handlePostResponse(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON' }, 400);
  const res = await saveValidatedResponse(env, body);
  return json({ ok: true, ...res }, res.duplicate ? 200 : 201);
}

async function handleUpdateSurvey(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.title !== 'string' || !Array.isArray(body.questions)) {
    return json({ error: 'Invalid survey payload' }, 400);
  }

  const title = body.title.trim().slice(0, 120);
  const subtitle = (typeof body.subtitle === 'string' ? body.subtitle : '').trim().slice(0, 180);
  if (!title || body.questions.length < 1 || body.questions.length > 20) {
    return json({ error: 'Survey needs a title and 1–20 questions' }, 400);
  }

  const seenIds = new Set();
  const sanitized = body.questions.map((q, idx) => {
    const type = VALID_TYPES.has(q.type) ? q.type : 'single_choice';
    const prompt = typeof q.prompt === 'string' ? q.prompt.trim().slice(0, 240) : '';
    if (!prompt) throw Object.assign(new Error('Every question must have prompt text'), { status: 400 });

    let options = [];
    if (type === 'rating_5') {
      options = ['1', '2', '3', '4', '5'];
    } else if (type !== 'short_text') {
      if (!Array.isArray(q.options)) throw Object.assign(new Error('Missing options array'), { status: 400 });
      options = [...new Set(q.options.map(o => String(o).trim().slice(0, 80)).filter(Boolean))].slice(0, 12);
      if (options.length < 2) throw Object.assign(new Error(`"${prompt}" needs at least 2 unique options`), { status: 400 });
    }

    const id = typeof q.id === 'string' && /^[a-zA-Z0-9_-]{3,36}$/.test(q.id)
      ? q.id : `q_${crypto.randomUUID().slice(0, 8)}`;

    let condition = null;
    if (q.condition && typeof q.condition.questionId === 'string' && seenIds.has(q.condition.questionId)) {
      const val = typeof q.condition.value === 'string' ? q.condition.value.trim().slice(0, 80) : '';
      if (val) {
        condition = {
          questionId: q.condition.questionId,
          operator: q.condition.operator === 'not_equals' ? 'not_equals' : 'equals',
          value: val
        };
      }
    }
    seenIds.add(id);

    return {
      id,
      order: idx + 1,
      active: q.active !== false,
      type,
      required: q.required !== false,
      prompt,
      options,
      condition
    };
  });

  if (!sanitized.some(q => q.active)) {
    return json({ error: 'At least one question must remain active' }, 400);
  }

  const row = await env.DB.prepare(
    'INSERT INTO surveys (title, subtitle, questions_json, updated_at) VALUES (?, ?, ?, ?) RETURNING version'
  ).bind(title, subtitle, JSON.stringify(sanitized), new Date().toISOString()).first();

  return json({ ok: true, version: row.version, title, subtitle, questions: sanitized });
}

async function handleGetStats(url, env) {
  const latest = await getLatestSurvey(env);
  const vParam = url.searchParams.get('version');
  const filterVersion = vParam === 'all' ? null : (Number(vParam) || latest.version);

  const targetSurveyRow = filterVersion && filterVersion !== latest.version
    ? await env.DB.prepare('SELECT version, title, subtitle, questions_json, updated_at FROM surveys WHERE version = ?').bind(filterVersion).first()
    : null;

  const displaySurvey = targetSurveyRow
    ? {
        version: targetSurveyRow.version,
        title: targetSurveyRow.title,
        subtitle: targetSurveyRow.subtitle,
        questions: JSON.parse(targetSurveyRow.questions_json),
        updatedAt: targetSurveyRow.updated_at
      }
    : latest;

  const [aggResult, startsResult, versionsResult, recentTextResult, welcomeResult, expResult] = await env.DB.batch([
    filterVersion
      ? env.DB.prepare('SELECT metric_key, option_key, count FROM aggregates WHERE survey_version = ?').bind(filterVersion)
      : env.DB.prepare('SELECT metric_key, option_key, SUM(count) AS count FROM aggregates GROUP BY metric_key, option_key'),
    env.DB.prepare('SELECT COUNT(*) AS totalStarts FROM starts'),
    env.DB.prepare('SELECT version, title, updated_at FROM surveys ORDER BY version DESC LIMIT 20'),
    filterVersion
      ? env.DB.prepare('SELECT answers_json, submitted_at FROM responses WHERE survey_version = ? ORDER BY submitted_at DESC LIMIT 20').bind(filterVersion)
      : env.DB.prepare('SELECT answers_json, submitted_at FROM responses ORDER BY submitted_at DESC LIMIT 20'),
    env.DB.prepare('SELECT value_json FROM settings WHERE key = ?').bind('welcome'),
    env.DB.prepare('SELECT value_json FROM settings WHERE key = ?').bind('experience')
  ]);

  const shortTextIds = new Set(displaySurvey.questions.filter(q => q.type === 'short_text').map(q => q.id));
  const textFeed = {};
  if (shortTextIds.size > 0) {
    for (const r of recentTextResult.results) {
      const ans = JSON.parse(r.answers_json);
      for (const qid of shortTextIds) {
        if (ans[qid]) {
          (textFeed[qid] ||= []).push({ text: ans[qid], submittedAt: r.submitted_at });
        }
      }
    }
  }

  return json({
    latestSurvey: latest,
    displaySurvey,
    welcome: parseSetting(welcomeResult.results[0], DEFAULT_WELCOME),
    experience: parseSetting(expResult.results[0], DEFAULT_EXPERIENCE),
    versions: versionsResult.results,
    activeVersionFilter: filterVersion ?? 'all',
    totalStarts: startsResult.results[0]?.totalStarts || 0,
    aggregates: aggResult.results,
    textFeed
  });
}

async function handleExportCsv(url, env) {
  const latest = await getLatestSurvey(env);
  const vParam = url.searchParams.get('version');
  const filterVersion = vParam === 'all' ? null : (Number(vParam) || latest.version);

  const [surveysRes, respRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, questions_json FROM surveys ORDER BY version ASC'),
    filterVersion
      ? env.DB.prepare('SELECT * FROM responses WHERE survey_version = ? ORDER BY submitted_at DESC').bind(filterVersion)
      : env.DB.prepare('SELECT * FROM responses ORDER BY submitted_at DESC')
  ]);

  const questionMap = new Map();
  for (const s of surveysRes.results) {
    if (filterVersion && s.version !== filterVersion) continue;
    for (const q of JSON.parse(s.questions_json)) {
      questionMap.set(q.id, q.prompt);
    }
  }
  const qIds = [...questionMap.keys()];

  const escapeCsv = (val) => {
    let s = Array.isArray(val) ? val.join('; ') : String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };

  const headers = ['ID', 'Version', 'Submitted At', 'Device', 'Completion (s)', 'Age', 'Gender', 'Occupation', ...qIds.map(id => questionMap.get(id))];
  const lines = [headers.map(escapeCsv).join(',')];

  for (const r of respRes.results) {
    const ans = JSON.parse(r.answers_json);
    const demo = JSON.parse(r.demographics_json);
    lines.push([
      r.id, r.survey_version, r.submitted_at, r.device_type, r.completion_time,
      demo.ageGroup, demo.gender, demo.occupation,
      ...qIds.map(id => ans[id] ?? '')
    ].map(escapeCsv).join(','));
  }

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="exhibition-${filterVersion ?? 'all'}.csv"`
    }
  });
}

async function handleSimulate(request, env) {
  const body = await request.json().catch(() => ({}));
  const count = Math.min(Math.max(Number(body.count) || 25, 1), 50);
  const survey = await getLatestSurvey(env);
  const activeQs = survey.questions.filter(q => q.active).sort((a, b) => a.order - b.order);
  const devices = ['Mobile', 'Mobile', 'Mobile', 'Tablet', 'Desktop'];
  const ages = ['Under 18', '18–24', '25–34', '35–49', '50+', 'Skipped'];
  const genders = ['Female', 'Male', 'Non-binary', 'Skipped'];
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  for (let i = 0; i < count; i++) {
    const deviceType = pick(devices);
    await env.DB.prepare('INSERT INTO starts (id, device_type, started_at) VALUES (?, ?, ?)')
      .bind(crypto.randomUUID(), deviceType, new Date().toISOString())
      .run();

    const answers = {};
    const visibleMap = new Map();
    for (const q of activeQs) {
      const visible = isQuestionVisible(q, visibleMap, answers);
      visibleMap.set(q.id, visible);
      if (!visible) continue;
      if (!q.required && Math.random() < 0.25) continue;

      if (q.type === 'single_choice' || q.type === 'rating_5') {
        answers[q.id] = pick(q.options);
      } else if (q.type === 'multi_choice') {
        const shuffled = [...q.options].sort(() => Math.random() - 0.5);
        answers[q.id] = shuffled.slice(0, 1 + Math.floor(Math.random() * Math.min(3, shuffled.length)));
      } else if (q.type === 'short_text') {
        answers[q.id] = pick(['Great exhibition!', 'Loved the interactive setup.', 'Very insightful data.']);
      }
    }

    await saveValidatedResponse(env, {
      id: crypto.randomUUID(),
      answers,
      demographics: { ageGroup: pick(ages), gender: pick(genders), occupation: 'Visitor' },
      metadata: {
        surveyVersion: survey.version,
        deviceType,
        completionTime: 18 + Math.floor(Math.random() * 90)
      }
    });
  }
  return json({ ok: true, simulated: count });
}

async function handleClearData(env) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM responses'),
    env.DB.prepare('DELETE FROM starts'),
    env.DB.prepare('DELETE FROM aggregates')
  ]);
  return json({ ok: true });
}

async function sha256Bytes(str) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)));
}

async function handleAdminLogin(request, url, env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
    return json({ error: 'Server secrets ADMIN_PASSWORD / SESSION_SECRET not configured' }, 500);
  }
  const body = await request.json().catch(() => null);
  const supplied = typeof body?.password === 'string' ? body.password : '';
  const [a, b] = await Promise.all([sha256Bytes(supplied), sha256Bytes(env.ADMIN_PASSWORD)]);

  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  if (diff !== 0) return json({ error: 'Invalid password' }, 401);

  const payload = btoa(JSON.stringify({ role: 'admin', exp: Date.now() + 43200000 }));
  const sig = await signHmac(payload, env.SESSION_SECRET);
  const sec = url.protocol === 'https:' ? '; Secure' : '';

  return json({ ok: true }, 200, {
    'Set-Cookie': `admin_session=${payload}.${sig}; Path=/; HttpOnly${sec}; SameSite=Strict; Max-Age=43200`
  });
}

async function verifySessionCookie(request, env) {
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/admin_session=([^;]+)/);
  if (!match || !env.SESSION_SECRET) return false;
  const [payload, sig] = match[1].split('.');
  if (!payload || !sig) return false;
  if (sig !== (await signHmac(payload, env.SESSION_SECRET))) return false;
  try {
    const data = JSON.parse(atob(payload));
    return data.role === 'admin' && data.exp > Date.now();
  } catch {
    return false;
  }
}

async function signHmac(data, secret) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders }
  });
}