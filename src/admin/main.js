import QRCode from 'qrcode';
import { el, applyTheme, formUrl } from '../shared/dom.js';
import { renderAuth, renderFirstFormPrompt } from './auth.js';
import { renderAnalytics, renderOverseeAll, renderEditAdminModal } from './analytics.js';
import { renderWelcomeEditor, renderExperienceEditor, renderBuilder, renderTools, renderAccountTab } from './editors.js';
import { initCoolEffects } from '../shared/effects.js';

const root = document.getElementById('admin-app');
const urlForm = new URLSearchParams(location.search).get('form') || new URLSearchParams(location.search).get('org') || '';

let authed = false, authMode = 'login', tab = 'analytics';
let stats = null, superOverview = null, activeFormSlug = urlForm;
let draftSurvey = null, draftWelcome = null, draftExp = null, draftDefaultPage = null;
let versionFilter = '', paused = false, qrModalMode = null, qrTargetForm = null, showNewFormModal = false, editingAdmin = null, statusMsg = '';

function clearSessionState() {
  authed = false;
  stats = null;
  superOverview = null;
  draftSurvey = null;
  draftWelcome = null;
  draftExp = null;
  draftDefaultPage = null;
  versionFilter = '';
  activeFormSlug = urlForm;
  tab = 'analytics';
  statusMsg = '';
  qrModalMode = null;
  qrTargetForm = null;
  showNewFormModal = false;
  editingAdmin = null;
  applyTheme({ themePreset: 'cyber' });
}

const formQuery = (extra = '') => {
  const p = new URLSearchParams();
  if (activeFormSlug) p.set('form', activeFormSlug);
  if (extra) for (const [k, v] of new URLSearchParams(extra)) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};

async function fetchStats() {
  try {
    const res = await fetch(`/api/admin/stats${formQuery(versionFilter ? `version=${encodeURIComponent(versionFilter)}` : '')}`);
    if (res.status === 401) { clearSessionState(); render(); return; }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      root.replaceChildren(el('div', { class: 'card', style: 'max-width:520px; margin:3rem auto;' }, [
        el('h2', {}, 'Notice'), el('p', { class: 'muted' }, d.error || `HTTP ${res.status}`),
        el('div', { class: 'row', style: 'margin-top:1rem;' }, [
          el('button', { class: 'primary', onclick: fetchStats }, 'Retry'),
          el('button', { onclick: ctx.logout }, 'Back to Login')
        ])
      ]));
      return;
    }
    authed = true; stats = await res.json();
    if (!stats.needsFirstForm && stats.form) {
      activeFormSlug = stats.form.slug;
      if (!draftSurvey) draftSurvey = structuredClone(stats.latestSurvey);
      if (!draftWelcome) draftWelcome = structuredClone(stats.welcome);
      if (!draftExp) draftExp = structuredClone(stats.experience);
      applyTheme(draftExp || stats.experience);
    }
    render();
  } catch (err) {
    root.replaceChildren(el('div', { class: 'card', style: 'max-width:520px; margin:3rem auto;' }, [
      el('h2', {}, 'Connection Error'), el('p', { class: 'muted' }, err?.message || 'Offline'),
      el('button', { class: 'primary', style: 'margin-top:1rem;', onclick: fetchStats }, 'Retry')
    ]));
  }
}

async function fetchSuperOverview() {
  const res = await fetch('/api/super/overview');
  if (res.ok) { superOverview = await res.json(); if (!draftDefaultPage) draftDefaultPage = structuredClone(superOverview.defaultPage); render(); }
}

function renderQrModal() {
  const f = qrTargetForm || stats.form, targetUrl = formUrl(f.slug, qrModalMode === 'kiosk');
  const img = el('img', { alt: 'QR Code', style: 'margin:1rem auto; display:block; background:#fff; padding:12px; border-radius:14px; width:260px; height:260px;' });
  const errBox = el('p', { style: 'color:#f43f5e; display:none;' }), dlBtn = el('button', { disabled: 'disabled' }, 'Download PNG');
  const qrLib = QRCode?.toDataURL ? QRCode : QRCode?.default;
  if (!qrLib?.toDataURL) { errBox.textContent = 'QR library missing.'; errBox.style.display = 'block'; }
  else {
    qrLib.toDataURL(targetUrl, { width: 520, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
      .then(url => { img.src = url; dlBtn.disabled = false; dlBtn.onclick = () => { const a = document.createElement('a'); a.download = `${f.slug}-${qrModalMode}-qr.png`; a.href = url; a.click(); }; })
      .catch(e => { errBox.textContent = e?.message || 'QR failed'; errBox.style.display = 'block'; });
  }
  return el('div', { class: 'modal-backdrop' }, el('div', { class: 'card modal-card' }, [
    el('h2', {}, f.name),
    el('div', { class: 'row no-print', style: 'justify-content:center; margin:0.5rem 0;' }, [
      el('button', { class: `sm ${qrModalMode === 'visitor' ? 'primary' : ''}`, onclick: () => { qrModalMode = 'visitor'; render(); } }, 'Visitor QR'),
      el('button', { class: `sm ${qrModalMode === 'kiosk' ? 'primary' : ''}`, onclick: () => { qrModalMode = 'kiosk'; render(); } }, 'Kiosk QR')
    ]),
    el('p', { class: 'muted' }, qrModalMode === 'kiosk' ? 'Kiosk Tablet (auto-resets)' : 'Scan to open this form'),
    img, errBox, el('p', { class: 'muted', style: 'word-break:break-all; font-size:0.8rem;' }, targetUrl),
    el('div', { class: 'row no-print', style: 'justify-content:center; margin-top:1rem;' }, [
      el('button', { class: 'primary', onclick: () => window.print() }, 'Print Poster'), dlBtn,
      el('button', { onclick: () => { qrModalMode = null; qrTargetForm = null; render(); } }, 'Close')
    ])
  ]));
}

function renderNewFormModal() {
  const nameIn = el('input', { type: 'text', placeholder: 'School / Exhibition Name (e.g. St. Marys Fair)' });
  const slugIn = el('input', { type: 'text', placeholder: 'URL Code (e.g. st-marys)' });
  const err = el('p', { style: 'color:#f43f5e; display:none;' });
  return el('div', { class: 'modal-backdrop' }, el('div', { class: 'card modal-card', style: 'text-align:left;' }, [
    el('h2', {}, 'Create New School / Exhibition Form'),
    el('div', { style: 'margin-top:0.65rem;' }, nameIn), el('div', { style: 'margin-top:0.55rem;' }, slugIn), err,
    el('div', { class: 'row', style: 'margin-top:1rem; justify-content:flex-end;' }, [
      el('button', { onclick: () => { showNewFormModal = false; render(); } }, 'Cancel'),
      el('button', {
        class: 'primary',
        onclick: async () => {
          const res = await fetch('/api/admin/forms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nameIn.value, slug: slugIn.value }) });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) { err.textContent = d.error || 'Failed'; err.style.display = 'block'; return; }
          showNewFormModal = false; await ctx.switchForm(d.form.slug, `Created "${d.form.name}"`);
        }
      }, 'Create Form')
    ])
  ]));
}

const ctx = {
  get authMode() { return authMode; },
  get stats() { return stats; },
  get superOverview() { return superOverview; },
  get draftSurvey() { return draftSurvey; },
  get draftWelcome() { return draftWelcome; },
  get draftExp() { return draftExp; },
  get draftDefaultPage() { return draftDefaultPage; },
  formQuery, render,
  setAuthMode: m => { authMode = m; render(); },
  setDefaultPage: dp => { draftDefaultPage = dp ? structuredClone(dp) : null; },
  notify: msg => { statusMsg = msg; render(); },
  onAuthSuccess: async () => { draftSurvey = null; draftWelcome = null; draftExp = null; draftDefaultPage = null; superOverview = null; tab = 'analytics'; await fetchStats(); },
  logout: async () => { await fetch('/api/admin/logout', { method: 'POST' }).catch(() => {}); clearSessionState(); render(); },
  switchForm: async (slug, msg = '') => { activeFormSlug = slug; versionFilter = ''; draftSurvey = null; draftWelcome = null; draftExp = null; if (msg) statusMsg = msg; await fetchStats(); },
  inspectForm: async slug => { tab = 'analytics'; await ctx.switchForm(slug); },
  afterFormDeleted: async slug => { if (activeFormSlug === slug) activeFormSlug = ''; draftSurvey = null; draftWelcome = null; draftExp = null; draftDefaultPage = null; if (tab === 'builder') tab = 'analytics'; await Promise.all([fetchStats(), ...(tab === 'oversee' ? [fetchSuperOverview()] : [])]); },
  refreshOverview: fetchSuperOverview,
  openQr: (form, mode = 'visitor') => { qrTargetForm = form; qrModalMode = mode; render(); },
  editAdmin: a => { editingAdmin = { ...a }; render(); },
  reload: async (msg, opts = {}) => {
    if (msg) statusMsg = msg;
    if (opts.welcome) draftWelcome = structuredClone(opts.welcome);
    if (opts.exp) { draftExp = structuredClone(opts.exp); applyTheme(draftExp); }
    if (opts.resetSurveyDraft) { versionFilter = ''; draftSurvey = null; }
    await fetchStats();
  },
  resetAllData: async () => {
    if (!confirm(`Reset all responses, QR starts, and chart counts to 0 for "${stats.form.name}"?`)) return;
    const res = await fetch(`/api/admin/responses${formQuery()}`, { method: 'DELETE' });
    if (!res.ok) return ctx.notify(`Error: ${(await res.json().catch(() => ({}))).error}`);
    await ctx.reload('All responses and counts reset to 0!');
  },
  resetBuilderToDefault: () => {
    if (!confirm('Replace your current draft with the original 5 starter questions?')) return;
    draftSurvey = { ...draftSurvey, title: `${stats.form.name} Survey`, subtitle: 'Share your thoughts in under 60 seconds', questions: [
      { id: 'q_interest', order: 1, active: true, type: 'single_choice', required: true, prompt: 'Do you follow or play any sport regularly?', options: ['Yes', 'No', 'Not Sure'], condition: null },
      { id: 'q_impact', order: 2, active: true, type: 'single_choice', required: true, prompt: 'What is the biggest impact of sports on society?', options: ['Health & Fitness', 'National Pride', 'Jobs & Economy', 'Entertainment'], condition: null },
      { id: 'q_schools', order: 3, active: true, type: 'single_choice', required: true, prompt: 'Should schools dedicate more time to sports?', options: ['Yes', 'No', 'Maybe'], condition: null },
      { id: 'q_support', order: 4, active: true, type: 'single_choice', required: true, prompt: 'Who do you most enjoy cheering for?', options: ['My Country', 'My State/Region', 'Favorite Players', 'Family/Friends Support It'], condition: null },
      { id: 'q_inspire', order: 5, active: true, type: 'single_choice', required: true, prompt: 'Has a sporting event ever inspired you to get active?', options: ['Yes', 'No', 'Sometimes'], condition: null }
    ] };
    ctx.notify('Default questions loaded — click "Update Live" or "Publish New Version" to apply.');
  }
};

function render() {
  if (!authed) return root.replaceChildren(renderAuth(ctx));
  if (!stats) return;
  if (stats.needsFirstForm) return root.replaceChildren(renderFirstFormPrompt(ctx));

  const isSuper = stats.session.role === 'super';
  const topBar = el('div', { class: 'row between no-print', style: 'margin-bottom:1rem;' }, [
    el('div', {}, [
      el('h1', {}, stats.form.name),
      el('div', { class: 'row', style: 'gap:0.45rem;' }, [el('span', { class: 'badge ok' }, paused ? 'Live Paused' : '● Live (4s)'), el('span', { class: 'badge' }, `@${stats.session.username}${isSuper ? ' (Super)' : ''}`)])
    ]),
    el('div', { class: 'row no-present' }, [
      el('select', { style: 'width:auto; min-height:40px;', onchange: e => ctx.switchForm(e.target.value) },
        stats.forms.map(f => el('option', { value: f.slug, selected: f.slug === stats.form.slug ? 'selected' : null }, `Form: ${f.name}`))),
      el('button', { class: 'sm primary', onclick: () => { showNewFormModal = true; render(); } }, '+ New Form'),
      el('select', { style: 'width:auto; min-height:40px;', onchange: e => { versionFilter = e.target.value; fetchStats(); } }, [
        el('option', { value: 'all', selected: stats.activeVersionFilter === 'all' ? 'selected' : null }, 'All Versions'),
        ...stats.versions.map(v => el('option', { value: String(v.version), selected: stats.activeVersionFilter === v.version ? 'selected' : null }, `Version ${v.version}`))
      ]),
      el('a', { class: 'btn sm', href: formUrl(stats.form.slug) }, '← View Form'),
      el('button', { class: 'sm', onclick: () => ctx.openQr(stats.form, 'visitor') }, 'QR Code'),
      el('button', { class: 'sm', onclick: () => { paused = !paused; render(); } }, paused ? 'Resume' : 'Pause'),
      el('button', { class: 'sm', onclick: () => { document.body.classList.toggle('presentation'); if (document.body.classList.contains('presentation')) document.documentElement.requestFullscreen?.().catch(() => {}); else document.exitFullscreen?.().catch(() => {}); } }, 'Present'),
      el('a', { class: 'btn sm', href: `/api/admin/export${formQuery(`version=${encodeURIComponent(stats.activeVersionFilter)}`)}` }, 'Export CSV'),
      el('button', { class: 'sm danger', onclick: ctx.resetAllData }, 'Reset Data'),
      el('button', { class: 'sm', onclick: ctx.logout }, 'Logout')
    ])
  ]);

  const tabItems = [['analytics', 'Live Analytics'], ['welcome', 'Welcome Page'], ['builder', 'Question Builder'], ['experience', 'Theme & Branding'], ['tools', 'Links, QR & Reset'], ['account', 'Account']];
  if (isSuper) tabItems.push(['oversee', 'Oversee All']);

  const tabs = el('div', { class: 'tabs no-present no-print' }, tabItems.map(([id, lbl]) =>
    el('button', { class: `tab sm ${tab === id ? 'active' : ''}`, onclick: async () => { tab = id; render(); if (id === 'oversee') await fetchSuperOverview(); } }, lbl)
  ));

  const notice = statusMsg ? el('div', { class: 'card row between no-present', style: 'border-color:var(--cyan);' }, [el('span', {}, statusMsg), el('button', { class: 'sm', onclick: () => { statusMsg = ''; render(); } }, '✕')]) : null;
  const body = tab === 'analytics' ? renderAnalytics(stats) : tab === 'welcome' ? renderWelcomeEditor(ctx) : tab === 'builder' ? renderBuilder(ctx) : tab === 'experience' ? renderExperienceEditor(ctx) : tab === 'tools' ? renderTools(ctx) : tab === 'account' ? renderAccountTab(ctx) : renderOverseeAll(ctx);

  root.replaceChildren(...[
    topBar, tabs, notice, body,
    qrModalMode ? renderQrModal() : null,
    showNewFormModal ? renderNewFormModal() : null,
    editingAdmin ? renderEditAdminModal(editingAdmin, () => { editingAdmin = null; render(); }, async () => { editingAdmin = null; statusMsg = 'Admin account updated!'; await Promise.all([fetchSuperOverview(), fetchStats()]); }) : null
  ].filter(Boolean));
}

setInterval(() => {
  if (authed && !paused && !document.hidden && !qrModalMode && !showNewFormModal && !editingAdmin) {
    if (tab === 'analytics') fetchStats();
    else if (tab === 'oversee') fetchSuperOverview();
  }
}, 4000);
initCoolEffects();
fetchStats();