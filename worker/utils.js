export const VALID_DEVICES = new Set(['Mobile', 'Tablet', 'Desktop']);
export const VALID_TYPES = new Set(['single_choice', 'multi_choice', 'rating_5', 'short_text']);
export const VALID_THEMES = new Set(['cyber', 'emerald', 'sunset', 'royal', 'daylight']);

export const DEFAULT_WELCOME = {
  enabled: true,
  showcaseMode: true,
  showLiveCount: true,
  showDemoCard: true,
  demoPrompt: 'Tap a mood below to test the interactive sound & glow:',
  badge: 'INTERACTIVE EXHIBITION',
  headline: 'Sports & Society Exhibition',
  description: 'Share your perspective in under 60 seconds and watch our live exhibition insights update in real time.',
  highlights: ['⚡ Under 60 seconds', '🔒 100% Anonymous', '📊 Live Wall Results'],
  buttonText: 'Start Survey →',
  footerNote: 'No login required • Works on any phone'
};

export const DEFAULT_EXPERIENCE = {
  themePreset: 'cyber', brandName: '', logoUrl: '', showLiveResults: true, soundEnabled: true, limitOnePerDevice: false,
  thankYouTitle: 'Thank You!', thankYouMessage: 'Your response has been recorded for the exhibition.', boothBadge: ''
};

export const DEFAULT_PAGE_CFG = {
  mode: 'form', formSlug: 'default',
  hubTitle: 'School Exhibition Portal',
  hubSubtitle: 'Choose a school or exhibition booth below to start the survey.'
};

export const DEFAULT_QUESTIONS = [
  { id: 'q_interest', order: 1, active: true, type: 'single_choice', required: true, prompt: 'Do you follow or play any sport regularly?', options: ['Yes', 'No', 'Not Sure'], condition: null },
  { id: 'q_impact', order: 2, active: true, type: 'single_choice', required: true, prompt: 'What is the biggest impact of sports on society?', options: ['Health & Fitness', 'National Pride', 'Jobs & Economy', 'Entertainment'], condition: null },
  { id: 'q_schools', order: 3, active: true, type: 'single_choice', required: true, prompt: 'Should schools dedicate more time to sports?', options: ['Yes', 'No', 'Maybe'], condition: null },
  { id: 'q_support', order: 4, active: true, type: 'single_choice', required: true, prompt: 'Who do you most enjoy cheering for?', options: ['My Country', 'My State/Region', 'Favorite Players', 'Family/Friends Support It'], condition: null },
  { id: 'q_inspire', order: 5, active: true, type: 'single_choice', required: true, prompt: 'Has a sporting event ever inspired you to get active?', options: ['Yes', 'No', 'Sometimes'], condition: null }
];

export function cleanSlug(s) {
  return String(s || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

export function parseSetting(row, defaults) {
  if (!row) return { ...defaults };
  try { return { ...defaults, ...JSON.parse(row.value_json) }; } catch { return { ...defaults }; }
}

export function sanitizeUrl(u) {
  if (typeof u !== 'string') return '';
  const s = u.trim().slice(0, 300);
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const p = new URL(s);
    return (p.protocol === 'https:' || p.protocol === 'http:') ? p.href : '';
  } catch { return ''; }
}

export function isQuestionVisible(q, visibleMap, answers) {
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

export async function logActivity(db, session, form, action, details = '') {
  try {
    await db.prepare(
      `INSERT INTO activity_logs (admin_id, username, form_id, form_name, action, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(session.adminId, session.username, form?.id || null, form?.name || null, action, details.slice(0, 200), new Date().toISOString()).run();
  } catch { /* non-fatal */ }
}

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extraHeaders } });
}