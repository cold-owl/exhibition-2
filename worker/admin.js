import {
  VALID_TYPES, VALID_THEMES, DEFAULT_WELCOME, DEFAULT_EXPERIENCE, DEFAULT_PAGE_CFG,
  cleanSlug, parseSetting, sanitizeUrl, isQuestionVisible, logActivity, json
} from './utils.js';
import { seedFormDefaults, getDefaultPageConfig, getLatestSurvey, saveValidatedResponse } from './db.js';
import { hashPassword, isUsernameTaken } from './auth.js';

export async function handleCreateForm(request, session, env) {
  const body = await request.json().catch(() => null);
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : '';
  let slug = cleanSlug(body?.slug || name);
  if (name.length < 2 || slug.length < 2) return json({ error: 'Name and URL code (min 2 chars) required' }, 400);

  if (session.role !== 'super') {
    const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM forms WHERE owner_id = ?').bind(session.adminId).first();
    if ((cnt?.c || 0) >= 15) return json({ error: 'Max 15 forms per account reached' }, 400);
  }
  if (await env.DB.prepare('SELECT 1 FROM forms WHERE slug = ? OR id = ?').bind(slug, slug).first()) {
    slug = `${slug.slice(0, 32)}-${crypto.randomUUID().slice(0, 4)}`;
  }

  const formId = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO forms (id, slug, name, owner_id, owner_username, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(formId, slug, name, session.adminId, session.username, new Date().toISOString()).run();
  await seedFormDefaults(env.DB, formId, name);
  await logActivity(env.DB, session, { id: formId, name }, 'Created Form', `URL code: ${slug}`);
  return json({ ok: true, form: { id: formId, slug, name } }, 201);
}

export async function handleRenameForm(request, session, env) {
  const body = await request.json().catch(() => null);
  const formId = body?.id, name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : '', slug = cleanSlug(body?.slug || name);
  if (!formId || name.length < 2 || slug.length < 2) return json({ error: 'Form name and URL code required' }, 400);

  const form = await env.DB.prepare('SELECT * FROM forms WHERE id = ?').bind(formId).first();
  if (!form) return json({ error: 'Form not found' }, 404);
  if (session.role !== 'super' && form.owner_id !== session.adminId) return json({ error: 'Forbidden' }, 403);
  if (await env.DB.prepare('SELECT 1 FROM forms WHERE slug = ? AND id != ?').bind(slug, formId).first()) return json({ error: `URL code "${slug}" is already used` }, 409);

  await env.DB.prepare('UPDATE forms SET name = ?, slug = ? WHERE id = ?').bind(name, slug, formId).run();
  const cfg = await getDefaultPageConfig(env);
  if (cfg.formSlug === form.slug && form.slug !== slug) {
    cfg.formSlug = slug;
    await env.DB.prepare(`UPDATE settings SET value_json = ?, updated_at = ? WHERE org_id = 'platform' AND key = 'default_page'`).bind(JSON.stringify(cfg), new Date().toISOString()).run();
  }
  await logActivity(env.DB, session, { id: formId, name }, 'Renamed Form', `Slug: ${slug}`);
  return json({ ok: true, form: { id: formId, name, slug } });
}

export async function handleDeleteForm(url, session, env) {
  const formId = url.searchParams.get('id');
  if (!formId) return json({ error: 'Missing form id' }, 400);
  const form = await env.DB.prepare('SELECT * FROM forms WHERE id = ?').bind(formId).first();
  if (!form) return json({ error: 'Form not found' }, 404);
  if (session.role !== 'super' && form.owner_id !== session.adminId) return json({ error: 'Forbidden' }, 403);
  if (((await env.DB.prepare('SELECT COUNT(*) AS c FROM forms').first())?.c || 0) <= 1) return json({ error: 'Cannot delete the last remaining form' }, 400);

  await env.DB.batch([
    env.DB.prepare('DELETE FROM surveys WHERE org_id = ?').bind(formId),
    env.DB.prepare('DELETE FROM responses WHERE org_id = ?').bind(formId),
    env.DB.prepare('DELETE FROM starts WHERE org_id = ?').bind(formId),
    env.DB.prepare('DELETE FROM aggregates WHERE org_id = ?').bind(formId),
    env.DB.prepare('DELETE FROM settings WHERE org_id = ?').bind(formId),
    env.DB.prepare('DELETE FROM forms WHERE id = ?').bind(formId)
  ]);

  const cfg = await getDefaultPageConfig(env);
  if (cfg.formSlug === form.slug) {
    const nextForm = await env.DB.prepare('SELECT slug FROM forms ORDER BY created_at ASC LIMIT 1').first();
    if (nextForm) {
      cfg.formSlug = nextForm.slug;
      await env.DB.prepare(`UPDATE settings SET value_json = ?, updated_at = ? WHERE org_id = 'platform' AND key = 'default_page'`).bind(JSON.stringify(cfg), new Date().toISOString()).run();
    }
  }
  await logActivity(env.DB, session, form, 'Deleted Form', `Removed ${form.slug}`);
  return json({ ok: true });
}

export async function handleUpdateWelcome(request, form, session, env) {
  const body = await request.json().catch(() => null);
  const headline = typeof body?.headline === 'string' ? body.headline.trim().slice(0, 120) : '';
  if (!headline) return json({ error: 'Headline is required' }, 400);
  const clean = {
    enabled: body.enabled !== false,
    showcaseMode: body.showcaseMode !== false,
    showLiveCount: body.showLiveCount !== false,
    showDemoCard: body.showDemoCard !== false,
    demoPrompt: typeof body.demoPrompt === 'string' ? body.demoPrompt.trim().slice(0, 140) : DEFAULT_WELCOME.demoPrompt,
    badge: typeof body.badge === 'string' ? body.badge.trim().slice(0, 50) : '',
    headline,
    description: typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '',
    highlights: Array.isArray(body.highlights) ? body.highlights.map(h => String(h).trim().slice(0, 45)).filter(Boolean).slice(0, 4) : [],
    buttonText: (typeof body.buttonText === 'string' && body.buttonText.trim()) ? body.buttonText.trim().slice(0, 40) : 'Start Survey →',
    footerNote: typeof body.footerNote === 'string' ? body.footerNote.trim().slice(0, 120) : ''
  };
  await env.DB.prepare(`INSERT INTO settings (org_id, key, value_json, updated_at) VALUES (?, 'welcome', ?, ?) ON CONFLICT(org_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
    .bind(form.id, JSON.stringify(clean), new Date().toISOString()).run();
  await logActivity(env.DB, session, form, 'Updated Welcome Page', headline);
  return json({ ok: true, welcome: clean });
}

export async function handleUpdateExperience(request, form, session, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid payload' }, 400);
  const clean = {
    themePreset: VALID_THEMES.has(body.themePreset) ? body.themePreset : 'cyber',
    brandName: typeof body.brandName === 'string' ? body.brandName.trim().slice(0, 60) : '',
    logoUrl: sanitizeUrl(body.logoUrl),
    showLiveResults: body.showLiveResults !== false,
    soundEnabled: body.soundEnabled !== false,
    limitOnePerDevice: Boolean(body.limitOnePerDevice),
    thankYouTitle: (typeof body.thankYouTitle === 'string' && body.thankYouTitle.trim()) ? body.thankYouTitle.trim().slice(0, 80) : 'Thank You!',
    thankYouMessage: (typeof body.thankYouMessage === 'string' && body.thankYouMessage.trim()) ? body.thankYouMessage.trim().slice(0, 300) : 'Your response has been recorded.',
    boothBadge: typeof body.boothBadge === 'string' ? body.boothBadge.trim().slice(0, 100) : ''
  };
  await env.DB.prepare(`INSERT INTO settings (org_id, key, value_json, updated_at) VALUES (?, 'experience', ?, ?) ON CONFLICT(org_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
    .bind(form.id, JSON.stringify(clean), new Date().toISOString()).run();
  await logActivity(env.DB, session, form, 'Updated Theme', `Theme: ${clean.themePreset}`);
  return json({ ok: true, experience: clean });
}

export async function handleUpdateSurvey(request, form, session, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.title !== 'string' || !Array.isArray(body.questions)) return json({ error: 'Invalid survey payload' }, 400);
  const title = body.title.trim().slice(0, 120), subtitle = (typeof body.subtitle === 'string' ? body.subtitle : '').trim().slice(0, 180);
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
    if (q.active !== false && type !== 'short_text') seenIds.add(id);
    return { id, order: idx + 1, active: q.active !== false, type, required: q.required !== false, prompt, options, condition };
  });
  if (!sanitized.some(q => q.active)) return json({ error: 'At least one question must remain active' }, 400);

  if (body.inPlace) {
    const latest = await env.DB.prepare('SELECT version FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(form.id).first();
    if (latest) {
      await env.DB.prepare('UPDATE surveys SET title = ?, subtitle = ?, questions_json = ?, updated_at = ? WHERE org_id = ? AND version = ?')
        .bind(title, subtitle, JSON.stringify(sanitized), new Date().toISOString(), form.id, latest.version).run();
      await logActivity(env.DB, session, form, 'Updated Questions In-Place', `v${latest.version}`);
      return json({ ok: true, version: latest.version, inPlace: true, title, subtitle, questions: sanitized });
    }
  }

  const row = await env.DB.prepare('INSERT INTO surveys (org_id, title, subtitle, questions_json, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING version')
    .bind(form.id, title, subtitle, JSON.stringify(sanitized), new Date().toISOString()).first();
  await logActivity(env.DB, session, form, 'Published Questions', `v${row.version}`);
  return json({ ok: true, version: row.version, title, subtitle, questions: sanitized });
}

export async function handleGetStats(url, session, env) {
  const { results: forms } = session.role === 'super'
    ? await env.DB.prepare('SELECT * FROM forms ORDER BY created_at ASC').all()
    : await env.DB.prepare('SELECT * FROM forms WHERE owner_id = ? ORDER BY created_at ASC').bind(session.adminId).all();
  if (forms.length === 0) return json({ session: { role: session.role, username: session.username }, forms: [], needsFirstForm: true });

  const requested = cleanSlug(url.searchParams.get('form') || url.searchParams.get('org'));
  const form = forms.find(f => f.slug === requested || f.id === requested) || forms[0];
  const latest = await getLatestSurvey(env, form.id);
  const vParam = url.searchParams.get('version'), filterVersion = vParam === 'all' ? null : (Number(vParam) || latest.version);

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
    filterVersion
      ? env.DB.prepare('SELECT COUNT(*) AS totalStarts FROM starts WHERE org_id = ? AND survey_version = ?').bind(form.id, filterVersion)
      : env.DB.prepare('SELECT COUNT(*) AS totalStarts FROM starts WHERE org_id = ?').bind(form.id),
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
    for (const qid of shortTextIds) if (ans[qid]) (textFeed[qid] ||= []).push({ text: ans[qid], submittedAt: r.submitted_at });
  }

  return json({
    needsFirstForm: false, session: { role: session.role, username: session.username }, form, forms,
    latestSurvey: latest, displaySurvey,
    welcome: parseSetting(welcomeRes.results[0], DEFAULT_WELCOME),
    experience: parseSetting(expRes.results[0], DEFAULT_EXPERIENCE),
    versions: versionsRes.results, activeVersionFilter: filterVersion ?? 'all',
    totalStarts: startsRes.results[0]?.totalStarts || 0, aggregates: aggRes.results, textFeed
  });
}

export async function handleExportCsv(url, form, env) {
  const latest = await getLatestSurvey(env, form.id);
  const vParam = url.searchParams.get('version'), filterVersion = vParam === 'all' ? null : (Number(vParam) || latest.version);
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
  const esc = v => { let s = Array.isArray(v) ? v.join('; ') : String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const headers = ['ID', 'Form', 'Version', 'Submitted At', 'Device', 'Completion (s)', 'Age', 'Gender', 'Occupation', ...qIds.map(id => qMap.get(id))];
  const lines = [headers.map(esc).join(',')];

  for (const r of respRes.results) {
    const ans = JSON.parse(r.answers_json), demo = JSON.parse(r.demographics_json);
    lines.push([r.id, form.slug, r.survey_version, r.submitted_at, r.device_type, r.completion_time, demo.ageGroup, demo.gender, demo.occupation, ...qIds.map(id => ans[id] ?? '')].map(esc).join(','));
  }
  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${form.slug}-${filterVersion ?? 'all'}.csv"` }
  });
}

export async function handleSimulate(request, form, session, env) {
  const count = Math.min(Math.max(Number((await request.json().catch(() => ({}))).count) || 25, 1), 50);
  const survey = await getLatestSurvey(env, form.id);
  const activeQs = survey.questions.filter(q => q.active).sort((a, b) => a.order - b.order);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  for (let i = 0; i < count; i++) {
    const deviceType = pick(['Mobile', 'Mobile', 'Mobile', 'Tablet', 'Desktop']);
    await env.DB.prepare('INSERT INTO starts (id, org_id, survey_version, device_type, started_at) VALUES (?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), form.id, survey.version, deviceType, new Date().toISOString()).run();
    const answers = {}, visibleMap = new Map();
    for (const q of activeQs) {
      const visible = isQuestionVisible(q, visibleMap, answers);
      visibleMap.set(q.id, visible);
      if (!visible || (!q.required && Math.random() < 0.25)) continue;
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
  await logActivity(env.DB, session, form, 'Simulated Responses', `Added ${count}`);
  return json({ ok: true, simulated: count });
}

export async function handleClearData(form, session, env) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM responses WHERE org_id = ?').bind(form.id),
    env.DB.prepare('DELETE FROM starts WHERE org_id = ?').bind(form.id),
    env.DB.prepare('DELETE FROM aggregates WHERE org_id = ?').bind(form.id)
  ]);
  await logActivity(env.DB, session, form, 'Reset Responses', 'Cleared all responses to 0');
  return json({ ok: true });
}

export async function handleSuperOverview(env) {
  const [formsRes, adminsRes, logsRes, totalsRes, defaultPage] = await Promise.all([
    env.DB.prepare(`SELECT f.*, (SELECT COUNT(*) FROM starts s WHERE s.org_id = f.id) AS starts_count, (SELECT COUNT(*) FROM responses r WHERE r.org_id = f.id) AS responses_count FROM forms f ORDER BY f.created_at DESC`).all(),
    env.DB.prepare(`SELECT a.id, a.username, a.role, a.active, a.created_at, a.last_login_at, (SELECT COUNT(*) FROM forms f WHERE f.owner_id = a.id) AS form_count FROM admins a WHERE a.role != 'super' ORDER BY a.created_at DESC`).all(),
    env.DB.prepare(`SELECT * FROM activity_logs ORDER BY id DESC LIMIT 60`).all(),
    env.DB.prepare(`SELECT (SELECT COUNT(*) FROM forms) AS total_forms, (SELECT COUNT(*) FROM admins WHERE role != 'super') AS total_admins, (SELECT COUNT(*) FROM starts) AS total_starts, (SELECT COUNT(*) FROM responses) AS total_responses`).first(),
    getDefaultPageConfig(env)
  ]);
  return json({ defaultPage, totals: totalsRes, forms: formsRes.results, admins: adminsRes.results, logs: logsRes.results });
}

export async function handleUpdateDefaultPage(request, session, env) {
  const body = await request.json().catch(() => null);
  const mode = body?.mode === 'directory' ? 'directory' : 'form', formSlug = cleanSlug(body?.formSlug) || 'default';
  if (mode === 'form' && !(await env.DB.prepare('SELECT 1 FROM forms WHERE slug = ?').bind(formSlug).first())) return json({ error: `Form "${formSlug}" not found` }, 404);
  const clean = {
    mode, formSlug,
    hubTitle: (typeof body?.hubTitle === 'string' && body.hubTitle.trim()) ? body.hubTitle.trim().slice(0, 100) : DEFAULT_PAGE_CFG.hubTitle,
    hubSubtitle: typeof body?.hubSubtitle === 'string' ? body.hubSubtitle.trim().slice(0, 220) : DEFAULT_PAGE_CFG.hubSubtitle
  };
  await env.DB.prepare(`INSERT INTO settings (org_id, key, value_json, updated_at) VALUES ('platform', 'default_page', ?, ?) ON CONFLICT(org_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
    .bind(JSON.stringify(clean), new Date().toISOString()).run();
  await logActivity(env.DB, session, null, 'Updated Default Survey Page', mode === 'directory' ? 'Directory Hub' : formSlug);
  return json({ ok: true, defaultPage: clean });
}

export async function handleToggleAdmin(request, session, env) {
  const body = await request.json().catch(() => null);
  if (!body?.id || body.id === 'super') return json({ error: 'Invalid admin id' }, 400);
  await env.DB.prepare('UPDATE admins SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END WHERE id = ?').bind(body.id).run();
  await logActivity(env.DB, session, null, 'Toggled Admin Status', body.id);
  return json({ ok: true });
}

export async function handleSuperUpdateAdmin(request, session, env) {
  const body = await request.json().catch(() => null);
  const id = body?.id;
  if (!id || id === 'super') return json({ error: 'Invalid admin id' }, 400);
  const row = await env.DB.prepare('SELECT * FROM admins WHERE id = ?').bind(id).first();
  if (!row) return json({ error: 'Admin not found' }, 404);

  const newUsername = typeof body.username === 'string' ? body.username.trim().toLowerCase() : row.username;
  if (!/^[a-z0-9_.-]{3,30}$/.test(newUsername)) return json({ error: 'Username must be 3–30 chars (letters, numbers, _ . -)' }, 400);
  if (await isUsernameTaken(newUsername, id, env)) return json({ error: `Username "${newUsername}" is already taken` }, 409);

  if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
    if (body.newPassword.length < 6) return json({ error: 'New password must be at least 6 characters' }, 400);
    await env.DB.prepare('UPDATE admins SET username = ?, password_hash = ? WHERE id = ?').bind(newUsername, await hashPassword(body.newPassword), id).run();
  } else {
    await env.DB.prepare('UPDATE admins SET username = ? WHERE id = ?').bind(newUsername, id).run();
  }
  if (newUsername !== row.username) await env.DB.prepare('UPDATE forms SET owner_username = ? WHERE owner_id = ?').bind(newUsername, id).run();
  await logActivity(env.DB, session, null, 'Edited Admin Account', `@${row.username} -> @${newUsername}`);
  return json({ ok: true });
}

export async function handleDeleteAdmin(url, session, env) {
  const id = url.searchParams.get('id');
  if (!id || id === 'super') return json({ error: 'Invalid admin id' }, 400);
  await env.DB.prepare('DELETE FROM admins WHERE id = ?').bind(id).run();
  await logActivity(env.DB, session, null, 'Deleted Admin', id);
  return json({ ok: true });
}