import { VALID_DEVICES, DEFAULT_WELCOME, DEFAULT_EXPERIENCE, cleanSlug, parseSetting, json } from './utils.js';
import { getDefaultPageConfig, resolvePublicForm, saveValidatedResponse } from './db.js';

export async function handleGetSurvey(url, env) {
  const explicitKey = cleanSlug(url.searchParams.get('form') || url.searchParams.get('org'));
  if (!explicitKey) {
    const cfg = await getDefaultPageConfig(env);
    if (cfg.mode === 'directory') {
      const { results: forms } = await env.DB.prepare('SELECT id, slug, name, owner_username FROM forms ORDER BY created_at ASC').all();
      return json({ isDirectory: true, directory: cfg, forms }, 200, { 'Cache-Control': 'public, max-age=5' });
    }
  }

  const form = await resolvePublicForm(explicitKey, env);
  const [surveyRes, welcomeRes, expRes, totalRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, title, subtitle, questions_json, updated_at FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(form.id),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(form.id, 'welcome'),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(form.id, 'experience'),
    env.DB.prepare(`SELECT SUM(count) AS total FROM aggregates WHERE org_id = ? AND metric_key = 'meta' AND option_key = 'total'`).bind(form.id)
  ]);
  const s = surveyRes.results[0];
  return json({
    isDirectory: false,
    form: { id: form.id, slug: form.slug, name: form.name },
    version: s.version, title: s.title, subtitle: s.subtitle,
    totalResponses: totalRes.results[0]?.total || 0,
    questions: JSON.parse(s.questions_json).filter(q => q.active).sort((a, b) => a.order - b.order),
    welcome: parseSetting(welcomeRes.results[0], DEFAULT_WELCOME),
    experience: parseSetting(expRes.results[0], DEFAULT_EXPERIENCE),
    updatedAt: s.updated_at
  }, 200, { 'Cache-Control': 'public, max-age=5' });
}

export async function handleGetPublicResults(url, env) {
  const form = await resolvePublicForm(url.searchParams.get('form') || url.searchParams.get('org'), env);
  const [surveyRes, expRes] = await env.DB.batch([
    env.DB.prepare('SELECT version, questions_json FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(form.id),
    env.DB.prepare('SELECT value_json FROM settings WHERE org_id = ? AND key = ?').bind(form.id, 'experience')
  ]);
  const exp = parseSetting(expRes.results[0], DEFAULT_EXPERIENCE);
  if (!exp.showLiveResults) return json({ enabled: false });

  const s = surveyRes.results[0];
  const questions = JSON.parse(s.questions_json).filter(q => q.active && q.type !== 'short_text').sort((a, b) => a.order - b.order);
  const { results: aggRows } = await env.DB.prepare('SELECT metric_key, option_key, count FROM aggregates WHERE org_id = ? AND survey_version = ?').bind(form.id, s.version).all();
  const lookup = (m, o) => aggRows.find(r => r.metric_key === m && r.option_key === o)?.count || 0;

  return json({
    enabled: true, version: s.version, totalResponses: lookup('meta', 'total'),
    questions: questions.map(q => ({
      id: q.id, prompt: q.prompt, type: q.type, options: q.options,
      counts: Object.fromEntries(q.options.map(opt => [opt, lookup(q.id, opt)]))
    }))
  }, 200, { 'Cache-Control': 'public, max-age=3' });
}

export async function handlePostStart(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || !VALID_DEVICES.has(body.deviceType)) return json({ error: 'Invalid deviceType' }, 400);
  const form = await resolvePublicForm(body.form || body.org, env);
  const id = typeof body.id === 'string' && body.id.length <= 64 ? body.id : crypto.randomUUID();

  let ver = Number(body.surveyVersion);
  if (!Number.isInteger(ver) || ver <= 0) {
    const s = await env.DB.prepare('SELECT version FROM surveys WHERE org_id = ? ORDER BY version DESC LIMIT 1').bind(form.id).first();
    ver = s?.version || 0;
  }

  await env.DB.prepare('INSERT OR IGNORE INTO starts (id, org_id, survey_version, device_type, started_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, form.id, ver, body.deviceType, new Date().toISOString()).run();
  return json({ ok: true }, 201);
}

export async function handlePostResponse(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON' }, 400);
  const form = await resolvePublicForm(body.form || body.org, env);
  const res = await saveValidatedResponse(env, form.id, body);
  return json({ ok: true, ...res }, res.duplicate ? 200 : 201);
}