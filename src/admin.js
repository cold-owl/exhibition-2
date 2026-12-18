import QRCode from 'qrcode';

const root = document.getElementById('admin-app');
const urlForm = new URLSearchParams(location.search).get('form') || new URLSearchParams(location.search).get('org') || '';

let authed = false;
let authMode = 'login'; // 'login' | 'signup'
let tab = 'analytics'; // 'analytics' | 'welcome' | 'builder' | 'experience' | 'tools' | 'account' | 'oversee'
let stats = null;
let superOverview = null;
let activeFormSlug = urlForm;
let draftSurvey = null;
let draftWelcome = null;
let draftExp = null;
let draftDefaultPage = null;
let versionFilter = '';
let paused = false;
let qrModalMode = null;
let qrTargetForm = null;
let showNewFormModal = false;
let editingAdmin = null;
let statusMsg = '';

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

function applyTheme(exp) {
  document.documentElement.dataset.theme = exp?.themePreset || 'cyber';
}

function formQuery(extra = '') {
  const p = new URLSearchParams();
  if (activeFormSlug) p.set('form', activeFormSlug);
  if (extra) {
    for (const [k, v] of new URLSearchParams(extra)) p.set(k, v);
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

function formUrl(slug, kiosk = false) {
  const q = [`form=${encodeURIComponent(slug)}`];
  if (kiosk) q.push('kiosk=1');
  return `${location.origin}/?${q.join('&')}`;
}

async function fetchStats() {
  try {
    const res = await fetch(`/api/admin/stats${formQuery(versionFilter ? `version=${encodeURIComponent(versionFilter)}` : '')}`);
    if (res.status === 401) { authed = false; render(); return; }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      root.replaceChildren(el('div', { class: 'card', style: 'max-width:520px; margin:3rem auto;' }, [
        el('h2', {}, 'Notice'),
        el('p', { class: 'muted' }, d.error || `Server returned HTTP ${res.status}`),
        el('div', { class: 'row', style: 'margin-top:1rem;' }, [
          el('button', { class: 'primary', onclick: fetchStats }, 'Retry'),
          el('button', { onclick: async () => { await fetch('/api/admin/logout', { method: 'POST' }); authed = false; render(); } }, 'Back to Login')
        ])
      ]));
      return;
    }
    authed = true;
    stats = await res.json();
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
      el('h2', {}, 'Connection Error'),
      el('p', { class: 'muted' }, err?.message || 'Could not reach server.'),
      el('button', { class: 'primary', style: 'margin-top:1rem;', onclick: fetchStats }, 'Retry')
    ]));
  }
}

async function fetchSuperOverview() {
  const res = await fetch('/api/super/overview');
  if (res.ok) {
    superOverview = await res.json();
    if (!draftDefaultPage) draftDefaultPage = structuredClone(superOverview.defaultPage);
    render();
  }
}

function aggLookup(metric, option) {
  const found = stats.aggregates.find(a => a.metric_key === metric && a.option_key === option);
  return found ? found.count : 0;
}

async function resetAllData() {
  if (!confirm(`Reset all responses, QR starts, and chart counts to 0 for "${stats.form.name}"?`)) return;
  const res = await fetch(`/api/admin/responses${formQuery()}`, { method: 'DELETE' });
  if (!res.ok) {
    statusMsg = `Error: ${(await res.json().catch(() => ({}))).error || 'Could not reset data'}`;
    render(); return;
  }
  statusMsg = 'All responses and counts reset to 0!';
  await fetchStats();
}

function resetBuilderToDefault() {
  if (!confirm('Replace your current draft with the original 5 starter questions?')) return;
  draftSurvey = {
    ...draftSurvey,
    title: `${stats.form.name} Survey`,
    subtitle: 'Share your thoughts in under 60 seconds',
    questions: [
      { id: 'q_interest', order: 1, active: true, type: 'single_choice', required: true, prompt: 'Do you follow or play any sport regularly?', options: ['Yes', 'No', 'Not Sure'], condition: null },
      { id: 'q_impact', order: 2, active: true, type: 'single_choice', required: true, prompt: 'What is the biggest impact of sports on society?', options: ['Health & Fitness', 'National Pride', 'Jobs & Economy', 'Entertainment'], condition: null },
      { id: 'q_schools', order: 3, active: true, type: 'single_choice', required: true, prompt: 'Should schools dedicate more time to sports?', options: ['Yes', 'No', 'Maybe'], condition: null },
      { id: 'q_support', order: 4, active: true, type: 'single_choice', required: true, prompt: 'Who do you most enjoy cheering for?', options: ['My Country', 'My State/Region', 'Favorite Players', 'Family/Friends Support It'], condition: null },
      { id: 'q_inspire', order: 5, active: true, type: 'single_choice', required: true, prompt: 'Has a sporting event ever inspired you to get active?', options: ['Yes', 'No', 'Sometimes'], condition: null }
    ]
  };
  statusMsg = 'Default questions loaded — click "Publish Survey" to make them live.';
  render();
}

function renderAuth() {
  const userIn = el('input', { type: 'text', placeholder: 'Unique Username (e.g. rahul, or superadmin)', autocomplete: 'username' });
  const pwIn = el('input', { type: 'password', placeholder: 'Password (min 6 chars)', autocomplete: authMode === 'signup' ? 'new-password' : 'current-password' });
  const pw2In = authMode === 'signup' ? el('input', { type: 'password', placeholder: 'Confirm Password', autocomplete: 'new-password' }) : null;
  const err = el('p', { style: 'color:#f43f5e; display:none;' });

  const form = el('form', {
    class: 'card',
    style: 'max-width:440px; margin: 3.5rem auto;',
    onsubmit: async e => {
      e.preventDefault();
      if (authMode === 'signup' && pwIn.value !== pw2In.value) {
        err.textContent = 'Passwords do not match'; err.style.display = 'block'; return;
      }
      const endpoint = authMode === 'signup' ? '/api/admin/signup' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: userIn.value, password: pwIn.value })
      });
      if (res.ok) {
        draftSurvey = null; draftWelcome = null; draftExp = null; draftDefaultPage = null;
        await fetchStats();
      } else {
        const d = await res.json().catch(() => ({}));
        err.textContent = d.error || 'Authentication failed';
        err.style.display = 'block';
      }
    }
  }, [
    el('div', { class: 'tabs', style: 'margin-bottom:1rem;' }, [
      el('button', { type: 'button', class: `tab sm ${authMode === 'login' ? 'active' : ''}`, style: 'flex:1;', onclick: () => { authMode = 'login'; render(); } }, 'Sign In'),
      el('button', { type: 'button', class: `tab sm ${authMode === 'signup' ? 'active' : ''}`, style: 'flex:1;', onclick: () => { authMode = 'signup'; render(); } }, 'Sign Up')
    ]),
    el('h1', {}, authMode === 'signup' ? 'Create Admin Account' : 'Admin Sign In'),
    el('p', { class: 'muted' }, authMode === 'signup'
      ? 'Pick a unique username and password to create & manage your own school exhibition forms.'
      : 'Sign in with your username & password (default Super Admin username: superadmin).'),
    el('div', { style: 'margin-top:0.75rem;' }, userIn),
    el('div', { style: 'margin-top:0.65rem;' }, pwIn),
    pw2In ? el('div', { style: 'margin-top:0.65rem;' }, pw2In) : null,
    err,
    el('button', { type: 'submit', class: 'primary', style: 'width:100%; margin-top:0.95rem;' }, authMode === 'signup' ? 'Create Account & Start' : 'Sign In')
  ]);
  root.replaceChildren(form);
}

function renderFirstFormPrompt() {
  const nameIn = el('input', { type: 'text', placeholder: 'School / Exhibition Name (e.g. DPS Science Fair)' });
  const slugIn = el('input', { type: 'text', placeholder: 'Short URL code (e.g. dps-fair)' });
  const err = el('p', { style: 'color:#f43f5e; display:none;' });

  root.replaceChildren(el('div', { class: 'card', style: 'max-width:520px; margin:3rem auto;' }, [
    el('div', { class: 'row between' }, [
      el('span', { class: 'badge ok' }, `Signed in as @${stats.session.username}`),
      el('button', { class: 'sm', onclick: async () => { await fetch('/api/admin/logout', { method: 'POST' }); authed = false; render(); } }, 'Logout')
    ]),
    el('h1', { style: 'margin-top:0.75rem;' }, 'Create Your First Exhibition Form'),
    el('p', { class: 'muted' }, 'Each school or booth gets its own link and QR code. You can customize everything next.'),
    el('div', { style: 'margin-top:0.75rem;' }, nameIn),
    el('div', { style: 'margin-top:0.65rem;' }, slugIn),
    err,
    el('button', {
      class: 'primary', style: 'width:100%; margin-top:1rem;',
      onclick: async () => {
        const res = await fetch('/api/admin/forms', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: nameIn.value, slug: slugIn.value })
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) { err.textContent = d.error || 'Could not create form'; err.style.display = 'block'; return; }
        activeFormSlug = d.form.slug;
        draftSurvey = null; draftWelcome = null; draftExp = null;
        await fetchStats();
      }
    }, 'Create Exhibition Form')
  ]));
}

function renderAnalytics() {
  const totalResp = aggLookup('meta', 'total');
  const timeSum = aggLookup('meta', 'completionTimeSum');
  const avgSec = totalResp ? Math.round(timeSum / totalResp) : 0;
  const convRate = stats.totalStarts ? Math.min(100, Math.round((totalResp / stats.totalStarts) * 100)) : 0;

  const kpis = el('div', { class: 'grid-kpi' }, [
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'Total Responses'), el('div', { class: 'kpi-val' }, String(totalResp))]),
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'QR Starts'), el('div', { class: 'kpi-val' }, String(stats.totalStarts))]),
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'Completion Rate'), el('div', { class: 'kpi-val' }, `${convRate}%`)]),
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'Avg Time'), el('div', { class: 'kpi-val' }, `${avgSec}s`)])
  ]);

  const cards = stats.displaySurvey.questions.map((q, idx) => {
    if (q.type === 'short_text') {
      const items = stats.textFeed?.[q.id] || [];
      return el('div', { class: 'card' }, [
        el('h3', {}, `${idx + 1}. ${q.prompt}`),
        items.length ? el('div', {}, items.map(it => el('p', { style: 'border-bottom:1px solid var(--border); padding-bottom:0.4rem;' }, `"${it.text}"`)))
          : el('p', { class: 'muted' }, 'No text responses yet.')
      ]);
    }
    const counts = q.options.map(opt => ({ opt, count: aggLookup(q.id, opt) }));
    const denom = q.type === 'multi_choice' ? Math.max(1, totalResp) : Math.max(1, counts.reduce((s, c) => s + c.count, 0));
    let extraBadge = null;
    if (q.type === 'rating_5') {
      const sum = counts.reduce((s, c) => s + Number(c.opt) * c.count, 0);
      const n = counts.reduce((s, c) => s + c.count, 0);
      extraBadge = el('span', { class: 'badge ok' }, `Avg: ${n ? (sum / n).toFixed(2) : '0.00'} / 5`);
    }
    return el('div', { class: 'card' }, [
      el('div', { class: 'row between' }, [el('h3', {}, `${idx + 1}. ${q.prompt}${q.active ? '' : ' (Archived)'}`), extraBadge]),
      ...counts.map(c => {
        const pct = Math.round((c.count / denom) * 100);
        return el('div', { class: 'bar-row' }, [
          el('div', { class: 'row between' }, [el('span', {}, c.opt), el('span', { class: 'muted' }, `${c.count} (${pct}%)`)]),
          el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: `width:${pct}%` }))
        ]);
      })
    ]);
  });

  const makeBreakdown = (title, metric, opts) => el('div', { class: 'card' }, [
    el('h3', {}, title),
    ...opts.map(opt => {
      const c = aggLookup(metric, opt);
      const pct = totalResp ? Math.round((c / totalResp) * 100) : 0;
      return el('div', { class: 'bar-row' }, [
        el('div', { class: 'row between' }, [el('span', {}, opt), el('span', { class: 'muted' }, `${c} (${pct}%)`)]),
        el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: `width:${pct}%` }))
      ]);
    })
  ]);

  return el('div', {}, [
    kpis,
    el('div', { class: 'grid-2' }, [
      ...cards,
      makeBreakdown('Devices', 'device', ['Mobile', 'Tablet', 'Desktop']),
      makeBreakdown('Age Groups', 'demo.ageGroup', ['Under 18', '18–24', '25–34', '35–49', '50+', 'Skipped']),
      makeBreakdown('Gender', 'demo.gender', ['Female', 'Male', 'Non-binary', 'Prefer not to say', 'Skipped'])
    ])
  ]);
}

function renderWelcomeEditor() {
  const previewHost = el('div', { class: 'preview-frame' });
  const updatePreview = () => {
    if (!draftWelcome.enabled) {
      previewHost.replaceChildren(el('div', { class: 'card' }, [el('h3', {}, 'Welcome Page Disabled'), el('p', { class: 'muted' }, 'Visitors go directly to Question 1.')]));
      return;
    }
    previewHost.replaceChildren(el('div', { class: 'card welcome-card', style: 'margin-top:0;' }, [
      draftWelcome.badge ? el('div', { class: 'welcome-badge' }, draftWelcome.badge) : null,
      el('h1', {}, draftWelcome.headline || 'Welcome'),
      draftWelcome.description ? el('p', { class: 'welcome-desc' }, draftWelcome.description) : null,
      Array.isArray(draftWelcome.highlights) && draftWelcome.highlights.length
        ? el('div', { class: 'highlight-pills' }, draftWelcome.highlights.filter(Boolean).map(h => el('span', { class: 'highlight-pill' }, h)))
        : null,
      el('button', { type: 'button', class: 'primary welcome-cta' }, draftWelcome.buttonText || 'Start Survey →'),
      draftWelcome.footerNote ? el('p', { class: 'muted', style: 'margin-top:1rem;' }, draftWelcome.footerNote) : null
    ]));
  };
  const field = (label, val, onInput, isArea = false) => {
    const inp = isArea ? el('textarea', { oninput: e => { onInput(e.target.value); updatePreview(); } })
      : el('input', { type: 'text', value: val || '', oninput: e => { onInput(e.target.value); updatePreview(); } });
    if (isArea) inp.value = val || '';
    return el('div', { style: 'margin-top:0.65rem;' }, [el('label', { class: 'muted' }, label), inp]);
  };
  while ((draftWelcome.highlights || []).length < 3) (draftWelcome.highlights ||= []).push('');
  updatePreview();

  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('div', { class: 'row between' }, [
        el('h3', {}, 'Welcome Page Settings'),
        el('button', { class: `sm ${draftWelcome.enabled ? 'primary' : ''}`, onclick: () => { draftWelcome.enabled = !draftWelcome.enabled; render(); } }, draftWelcome.enabled ? 'Welcome Page: ON' : 'Welcome Page: OFF')
      ]),
      field('Top Badge', draftWelcome.badge, v => { draftWelcome.badge = v; }),
      field('Main Headline', draftWelcome.headline, v => { draftWelcome.headline = v; }),
      field('Welcome Message', draftWelcome.description, v => { draftWelcome.description = v; }, true),
      el('label', { class: 'muted', style: 'display:block; margin-top:0.75rem;' }, 'Highlight Pills (up to 3)'),
      ...draftWelcome.highlights.slice(0, 3).map((h, i) =>
        el('input', { type: 'text', style: 'margin-top:0.4rem;', placeholder: `Highlight ${i + 1}`, value: h, oninput: e => { draftWelcome.highlights[i] = e.target.value; updatePreview(); } })
      ),
      field('Start Button Text', draftWelcome.buttonText, v => { draftWelcome.buttonText = v; }),
      field('Small Note Below Button', draftWelcome.footerNote, v => { draftWelcome.footerNote = v; }),
      el('div', { class: 'row', style: 'margin-top:1rem;' }, [
        el('button', {
          class: 'primary',
          onclick: async () => {
            const res = await fetch(`/api/admin/welcome${formQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draftWelcome) });
            const d = await res.json().catch(() => ({}));
            if (!res.ok) statusMsg = `Error: ${d.error || 'Could not save'}`;
            else { draftWelcome = structuredClone(d.welcome); statusMsg = 'Welcome page updated live!'; await fetchStats(); return; }
            render();
          }
        }, 'Save Welcome Page')
      ])
    ]),
    el('div', {}, [el('h3', {}, 'Live Welcome Preview'), previewHost])
  ]);
}

function renderExperienceEditor() {
  const presets = [['cyber', 'Cyber Neon'], ['emerald', 'Emerald Gold'], ['sunset', 'Sunset Heat'], ['royal', 'Royal Blue'], ['daylight', 'Daylight Light']];
  const previewHost = el('div', { class: 'preview-frame' });
  const updatePreview = () => {
    applyTheme(draftExp);
    previewHost.replaceChildren(el('div', { class: 'card', style: 'text-align:center;' }, [
      (draftExp.logoUrl || draftExp.brandName) ? el('div', { class: 'brand-bar' }, [
        draftExp.logoUrl ? el('img', { src: draftExp.logoUrl, class: 'brand-logo', alt: 'Logo', onerror: e => { e.target.style.display = 'none'; } }) : null,
        draftExp.brandName ? el('span', { class: 'brand-name' }, draftExp.brandName) : null
      ]) : null,
      el('h1', {}, draftExp.thankYouTitle || 'Thank You!'),
      el('p', { class: 'muted' }, draftExp.thankYouMessage || 'Your response has been recorded.'),
      draftExp.boothBadge ? el('div', { class: 'badge ok', style: 'margin:0.5rem auto;' }, draftExp.boothBadge) : null,
      draftExp.showLiveResults
        ? el('div', { class: 'card', style: 'text-align:left; margin-top:1rem;' }, [
            el('strong', {}, 'Live Exhibition Results (Preview)'),
            el('div', { class: 'bar-row' }, [el('div', { class: 'row between' }, [el('span', {}, 'Option A'), el('span', { class: 'muted' }, '64%')]), el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: 'width:64%' }))])
          ])
        : el('p', { class: 'muted', style: 'margin-top:0.75rem;' }, 'Live visitor results are hidden.')
    ]));
  };
  const field = (label, val, onInput, placeholder = '', isArea = false) => {
    const inp = isArea ? el('textarea', { placeholder, oninput: e => { onInput(e.target.value); updatePreview(); } })
      : el('input', { type: 'text', placeholder, value: val || '', oninput: e => { onInput(e.target.value); updatePreview(); } });
    if (isArea) inp.value = val || '';
    return el('div', { style: 'margin-top:0.65rem;' }, [el('label', { class: 'muted' }, label), inp]);
  };
  updatePreview();

  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('h3', {}, 'Theme & School Branding'),
      el('div', { class: 'row', style: 'margin-top:0.45rem;' }, presets.map(([id, label]) =>
        el('button', { type: 'button', class: `sm ${draftExp.themePreset === id ? 'primary' : ''}`, onclick: () => { draftExp.themePreset = id; render(); } }, label)
      )),
      field('School / Booth Name', draftExp.brandName, v => { draftExp.brandName = v; }, 'e.g. St. Xavier Science Booth'),
      field('Logo Image URL (https://...)', draftExp.logoUrl, v => { draftExp.logoUrl = v; }, 'https://example.com/logo.png'),
      el('hr', { style: 'border:0; border-top:1px solid var(--border); margin:1.1rem 0;' }),
      el('div', { class: 'row between' }, [
        el('h3', { style: 'margin:0;' }, 'After-Submit Experience'),
        el('button', { type: 'button', class: `sm ${draftExp.showLiveResults ? 'primary' : ''}`, onclick: () => { draftExp.showLiveResults = !draftExp.showLiveResults; render(); } }, draftExp.showLiveResults ? 'Show Live Results: ON' : 'Show Live Results: OFF')
      ]),
      field('Thank-You Headline', draftExp.thankYouTitle, v => { draftExp.thankYouTitle = v; }),
      field('Thank-You Message', draftExp.thankYouMessage, v => { draftExp.thankYouMessage = v; }, '', true),
      field('Reward / Booth Pass Badge', draftExp.boothBadge, v => { draftExp.boothBadge = v; }, 'e.g. Show at Desk 2 for a sticker!'),
      el('div', { class: 'row', style: 'margin-top:1rem;' }, [
        el('button', {
          class: 'primary',
          onclick: async () => {
            const res = await fetch(`/api/admin/experience${formQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draftExp) });
            const d = await res.json().catch(() => ({}));
            if (!res.ok) statusMsg = `Error: ${d.error || 'Could not save'}`;
            else { draftExp = structuredClone(d.experience); applyTheme(draftExp); statusMsg = 'Theme & branding saved live!'; await fetchStats(); return; }
            render();
          }
        }, 'Save Theme & Experience')
      ])
    ]),
    el('div', {}, [el('h3', {}, 'Live Preview'), previewHost])
  ]);
}

function renderBuilder() {
  const fNameIn = el('input', { type: 'text', value: stats.form.name });
  const fSlugIn = el('input', { type: 'text', value: stats.form.slug });
  const titleIn = el('input', { type: 'text', value: draftSurvey.title, oninput: e => { draftSurvey.title = e.target.value; updatePreview(); } });
  const subIn = el('input', { type: 'text', value: draftSurvey.subtitle, oninput: e => { draftSurvey.subtitle = e.target.value; updatePreview(); } });

  const qEditors = draftSurvey.questions.map((q, idx) => {
    const promptIn = el('input', { type: 'text', value: q.prompt, placeholder: 'Enter question prompt…', oninput: e => { q.prompt = e.target.value; updatePreview(); } });
    const typeSel = el('select', {
      onchange: e => {
        q.type = e.target.value;
        if (q.type === 'rating_5') q.options = ['1', '2', '3', '4', '5'];
        else if (q.type !== 'short_text' && (!q.options || q.options.length < 2)) q.options = ['Option 1', 'Option 2'];
        render();
      }
    }, [['single_choice', 'Single Choice'], ['multi_choice', 'Multiple Choice'], ['rating_5', 'Rating (1–5)'], ['short_text', 'Short Text']]
      .map(([val, lbl]) => el('option', { value: val, selected: q.type === val ? 'selected' : null }, lbl)));

    const optsSection = (q.type === 'single_choice' || q.type === 'multi_choice')
      ? el('div', { style: 'margin-top:0.65rem;' }, [
          ...q.options.map((opt, oIdx) => el('div', { class: 'row', style: 'margin-top:0.4rem;' }, [
            el('input', { type: 'text', style: 'flex:1;', value: opt, oninput: e => { q.options[oIdx] = e.target.value; updatePreview(); } }),
            el('button', { class: 'sm danger', disabled: q.options.length <= 2 ? 'disabled' : null, onclick: () => { q.options.splice(oIdx, 1); render(); } }, '✕')
          ])),
          el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [
            el('button', { class: 'sm', onclick: () => { q.options.push(`Option ${q.options.length + 1}`); render(); } }, '+ Add Option'),
            el('button', { class: 'sm', onclick: () => { q.options = ['Yes', 'No', 'Not Sure']; render(); } }, 'Preset: Yes/No')
          ])
        ])
      : el('p', { class: 'muted', style: 'margin-top:0.5rem;' }, q.type === 'rating_5' ? 'Options fixed: 1 to 5' : 'Visitors enter up to 300 characters.');

    const earlierChoices = draftSurvey.questions.slice(0, idx).filter(pq => pq.active && pq.type !== 'short_text' && pq.options?.length);
    const cond = q.condition;
    const parentQ = cond ? earlierChoices.find(pq => pq.id === cond.questionId) : null;
    const conditionBlock = earlierChoices.length ? el('div', { style: 'margin-top:0.75rem; padding-top:0.65rem; border-top:1px solid var(--border);' }, [
      el('div', { class: 'row between' }, [
        el('span', { class: 'muted' }, 'Conditional Logic'),
        el('button', {
          type: 'button', class: `sm ${cond ? 'primary' : ''}`,
          onclick: () => { q.condition = q.condition ? null : { questionId: earlierChoices[0].id, operator: 'equals', value: earlierChoices[0].options[0] }; render(); }
        }, cond ? 'Conditional: ON' : 'Always Show')
      ]),
      cond ? el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [
        el('select', {
          style: 'flex:1;',
          onchange: e => {
            const chosen = earlierChoices.find(pq => pq.id === e.target.value);
            q.condition.questionId = e.target.value;
            if (chosen && !chosen.options.includes(q.condition.value)) q.condition.value = chosen.options[0];
            render();
          }
        }, earlierChoices.map(pq => el('option', { value: pq.id, selected: cond.questionId === pq.id ? 'selected' : null }, `If: ${pq.prompt.slice(0, 30)}…`))),
        el('select', { style: 'width:auto;', onchange: e => { q.condition.operator = e.target.value; updatePreview(); } }, [
          el('option', { value: 'equals', selected: cond.operator !== 'not_equals' ? 'selected' : null }, 'equals'),
          el('option', { value: 'not_equals', selected: cond.operator === 'not_equals' ? 'selected' : null }, 'is not')
        ]),
        el('select', { style: 'flex:1;', onchange: e => { q.condition.value = e.target.value; updatePreview(); } },
          (parentQ?.options || []).map(o => el('option', { value: o, selected: cond.value === o ? 'selected' : null }, o)))
      ]) : null
    ]) : null;

    return el('div', { class: 'card', style: q.active ? '' : 'opacity:0.6;' }, [
      el('div', { class: 'row between', style: 'margin-bottom:0.5rem;' }, [
        el('strong', {}, `Question ${idx + 1} ${q.active ? '' : '(Archived)'}`),
        el('div', { class: 'row' }, [
          el('button', { class: 'sm', disabled: idx === 0 ? 'disabled' : null, onclick: () => { [draftSurvey.questions[idx - 1], draftSurvey.questions[idx]] = [q, draftSurvey.questions[idx - 1]]; render(); } }, '↑'),
          el('button', { class: 'sm', disabled: idx === draftSurvey.questions.length - 1 ? 'disabled' : null, onclick: () => { [draftSurvey.questions[idx + 1], draftSurvey.questions[idx]] = [q, draftSurvey.questions[idx + 1]]; render(); } }, '↓'),
          el('button', { class: 'sm', onclick: () => { q.active = !q.active; render(); } }, q.active ? 'Archive' : 'Restore')
        ])
      ]),
      promptIn,
      el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [
        el('div', { style: 'flex:1;' }, typeSel),
        el('button', { class: 'sm', onclick: () => { q.required = !q.required; render(); } }, q.required ? 'Required: ON' : 'Required: OFF')
      ]),
      optsSection,
      conditionBlock
    ]);
  });

  const previewHost = el('div', { class: 'preview-frame' });
  const updatePreview = () => {
    const qLookup = new Map(draftSurvey.questions.map((q, i) => [q.id, i + 1]));
    previewHost.replaceChildren(
      el('h3', {}, draftSurvey.title || 'Untitled Survey'),
      el('p', { class: 'muted' }, draftSurvey.subtitle),
      ...draftSurvey.questions.filter(q => q.active).map((q, i) => el('div', { class: 'card' }, [
        q.condition ? el('div', { class: 'badge warn', style: 'margin-bottom:0.4rem;' }, `If Q${qLookup.get(q.condition.questionId) || '?'} ${q.condition.operator === 'not_equals' ? '≠' : '='} "${q.condition.value}"`) : null,
        el('strong', { style: 'display:block;' }, `${i + 1}. ${q.prompt}`),
        ...(q.type === 'short_text' ? [el('p', { class: 'muted' }, '[Text box]')] : q.options.map(o => el('div', { class: 'badge', style: 'display:block; margin-top:0.35rem;' }, o)))
      ]))
    );
  };
  updatePreview();

  return el('div', { class: 'grid-2' }, [
    el('div', {}, [
      el('div', { class: 'card' }, [
        el('h3', {}, 'Exhibition Name & Link'),
        el('label', { class: 'muted' }, 'School / Exhibition Name'), fNameIn,
        el('label', { class: 'muted', style: 'margin-top:0.5rem; display:block;' }, 'Custom URL Code (?form=...)'), fSlugIn,
        el('div', { class: 'row', style: 'margin-top:0.65rem;' }, [
          el('button', {
            class: 'sm primary',
            onclick: async () => {
              const res = await fetch('/api/admin/forms', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: stats.form.id, name: fNameIn.value, slug: fSlugIn.value })
              });
              const d = await res.json().catch(() => ({}));
              if (!res.ok) { statusMsg = `Error: ${d.error}`; render(); return; }
              activeFormSlug = d.form.slug;
              statusMsg = `Renamed to "${d.form.name}" (Link: /?form=${d.form.slug})`;
              await fetchStats();
            }
          }, 'Save Name & Link'),
          stats.forms.length > 1 ? el('button', {
            class: 'sm danger',
            onclick: async () => {
              if (!confirm(`Delete form "${stats.form.name}" and all its responses?`)) return;
              const res = await fetch(`/api/admin/forms?id=${encodeURIComponent(stats.form.id)}`, { method: 'DELETE' });
              const d = await res.json().catch(() => ({}));
              if (!res.ok) { statusMsg = `Error: ${d.error}`; render(); return; }
              activeFormSlug = ''; draftSurvey = null; draftWelcome = null; draftExp = null; tab = 'analytics';
              statusMsg = 'Form deleted.';
              await fetchStats();
            }
          }, 'Delete Form') : null
        ])
      ]),
      el('div', { class: 'card' }, [el('h3', {}, 'Survey Header'), el('label', { class: 'muted' }, 'Title'), titleIn, el('label', { class: 'muted', style: 'margin-top:0.5rem; display:block;' }, 'Subtitle'), subIn]),
      ...qEditors,
      el('div', { class: 'row' }, [
        el('button', { onclick: () => { draftSurvey.questions.push({ id: `q_${crypto.randomUUID().slice(0, 8)}`, order: draftSurvey.questions.length + 1, active: true, type: 'single_choice', required: true, prompt: 'New Question', options: ['Option A', 'Option B'], condition: null }); render(); } }, '+ Add Question'),
        el('button', {
          class: 'primary',
          onclick: async () => {
            const res = await fetch(`/api/admin/survey${formQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draftSurvey) });
            const d = await res.json().catch(() => ({}));
            if (!res.ok) statusMsg = `Error: ${d.error || 'Could not save'}`;
            else { statusMsg = `Published Survey v${d.version}!`; versionFilter = ''; draftSurvey = null; await fetchStats(); return; }
            render();
          }
        }, 'Publish Survey (New Version)'),
        el('button', { class: 'danger sm', onclick: resetBuilderToDefault }, 'Reset to Default')
      ])
    ]),
    el('div', {}, [el('h3', {}, 'Live Mobile Preview'), previewHost])
  ]);
}

function renderTools() {
  const vUrl = formUrl(stats.form.slug, false);
  const kUrl = formUrl(stats.form.slug, true);
  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('h3', {}, 'Unique Links & QR Codes'),
      el('p', { class: 'muted' }, `Dedicated link for "${stats.form.name}":`),
      el('p', { style: 'word-break:break-all; font-size:0.88rem;' }, vUrl),
      el('div', { class: 'row', style: 'margin-top:0.75rem;' }, [
        el('button', { class: 'primary', onclick: () => { qrTargetForm = stats.form; qrModalMode = 'visitor'; render(); } }, 'Visitor QR Poster'),
        el('button', { onclick: () => { qrTargetForm = stats.form; qrModalMode = 'kiosk'; render(); } }, 'Kiosk QR Poster'),
        el('button', { class: 'sm', onclick: () => { navigator.clipboard?.writeText(vUrl); statusMsg = 'Link copied!'; render(); } }, 'Copy Link'),
        el('button', { class: 'sm', onclick: () => { navigator.clipboard?.writeText(kUrl); statusMsg = 'Kiosk link copied!'; render(); } }, 'Copy Kiosk Link')
      ])
    ]),
    el('div', { class: 'card' }, [
      el('h3', {}, 'Testing & Reset'),
      el('p', { class: 'muted' }, 'Simulate responses or reset this form’s data back to 0.'),
      el('div', { class: 'row', style: 'margin-top:0.75rem;' }, [
        el('button', {
          onclick: async () => {
            statusMsg = 'Simulating 25 responses…'; render();
            const res = await fetch(`/api/admin/simulate${formQuery()}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ count: 25 }) });
            statusMsg = res.ok ? 'Added 25 simulated responses!' : 'Simulation failed.';
            await fetchStats();
          }
        }, 'Simulate 25 Responses'),
        el('button', { class: 'danger', onclick: resetAllData }, 'Reset All Responses')
      ])
    ])
  ]);
}

function renderAccountTab() {
  const newUserIn = el('input', { type: 'text', value: stats.session.username, placeholder: 'Unique Username (3–30 chars)' });
  const curPwIn = el('input', { type: 'password', placeholder: 'Current Password (required)', autocomplete: 'current-password' });
  const newPwIn = el('input', { type: 'password', placeholder: 'New Password (optional, min 6 chars)', autocomplete: 'new-password' });
  const newPw2In = el('input', { type: 'password', placeholder: 'Confirm New Password', autocomplete: 'new-password' });

  return el('div', { class: 'card', style: 'max-width:520px;' }, [
    el('h3', {}, 'Account Settings'),
    el('p', { class: 'muted' }, `Signed in as @${stats.session.username} (${stats.session.role === 'super' ? 'Super Admin' : 'Admin'}). Your username must be unique across all admins.`),
    el('label', { class: 'muted', style: 'display:block; margin-top:0.75rem;' }, 'Username'), newUserIn,
    el('label', { class: 'muted', style: 'display:block; margin-top:0.65rem;' }, 'Current Password'), curPwIn,
    el('label', { class: 'muted', style: 'display:block; margin-top:0.65rem;' }, 'New Password (leave blank to keep current)'), newPwIn,
    el('label', { class: 'muted', style: 'display:block; margin-top:0.65rem;' }, 'Confirm New Password'), newPw2In,
    el('button', {
      class: 'primary', style: 'margin-top:1rem; width:100%;',
      onclick: async () => {
        if (newPwIn.value && newPwIn.value !== newPw2In.value) {
          statusMsg = 'Error: New passwords do not match.'; render(); return;
        }
        const res = await fetch('/api/admin/account', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPassword: curPwIn.value,
            newUsername: newUserIn.value,
            newPassword: newPwIn.value
          })
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) { statusMsg = `Error: ${d.error || 'Could not update account'}`; render(); return; }
        statusMsg = `Account updated! Signed in as @${d.username}.`;
        await fetchStats();
      }
    }, 'Save Username & Password')
  ]);
}

function renderOverseeAll() {
  if (!superOverview) return el('div', { class: 'card' }, 'Loading oversight dashboard…');
  const { totals, forms, admins, logs, defaultPage } = superOverview;
  const dp = draftDefaultPage || defaultPage;

  const kpis = el('div', { class: 'grid-kpi' }, [
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'Total Forms'), el('div', { class: 'kpi-val' }, String(totals.total_forms))]),
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'Other Admins'), el('div', { class: 'kpi-val' }, String(totals.total_admins))]),
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'All QR Starts'), el('div', { class: 'kpi-val' }, String(totals.total_starts))]),
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'All Responses'), el('div', { class: 'kpi-val' }, String(totals.total_responses))])
  ]);

  // Default Home Page (/) Configurator
  const modeSel = el('select', {
    onchange: e => { dp.mode = e.target.value; render(); }
  }, [
    el('option', { value: 'form', selected: dp.mode !== 'directory' ? 'selected' : null }, 'Open a Specific Form at /'),
    el('option', { value: 'directory', selected: dp.mode === 'directory' ? 'selected' : null }, 'Show Exhibition Hub Directory at / (lists all forms)')
  ]);
  const formPickSel = el('select', {
    onchange: e => { dp.formSlug = e.target.value; }
  }, forms.map(f => el('option', { value: f.slug, selected: dp.formSlug === f.slug ? 'selected' : null }, `${f.name} (/?form=${f.slug})`)));
  const hubTitleIn = el('input', { type: 'text', value: dp.hubTitle || '', placeholder: 'Hub Title', oninput: e => { dp.hubTitle = e.target.value; } });
  const hubSubIn = el('input', { type: 'text', value: dp.hubSubtitle || '', placeholder: 'Hub Subtitle', oninput: e => { dp.hubSubtitle = e.target.value; } });

  const defaultPageCard = el('div', { class: 'card' }, [
    el('h3', {}, `Default Page Settings (what visitors see at ${location.origin}/)`),
    el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [
      el('div', { style: 'flex:1; min-width:220px;' }, [el('label', { class: 'muted' }, 'Home Page Mode'), modeSel]),
      dp.mode !== 'directory'
        ? el('div', { style: 'flex:1; min-width:220px;' }, [el('label', { class: 'muted' }, 'Default Form'), formPickSel])
        : null
    ]),
    dp.mode === 'directory' ? el('div', { class: 'row', style: 'margin-top:0.65rem;' }, [
      el('div', { style: 'flex:1; min-width:220px;' }, [el('label', { class: 'muted' }, 'Portal Title'), hubTitleIn]),
      el('div', { style: 'flex:1; min-width:220px;' }, [el('label', { class: 'muted' }, 'Portal Subtitle'), hubSubIn])
    ]) : null,
    el('button', {
      class: 'primary sm', style: 'margin-top:0.85rem;',
      onclick: async () => {
        const res = await fetch('/api/super/default-page', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(dp)
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) { statusMsg = `Error: ${d.error}`; render(); return; }
        draftDefaultPage = structuredClone(d.defaultPage);
        statusMsg = d.defaultPage.mode === 'directory'
          ? 'Default Page (/) set to Exhibition Hub Directory!'
          : `Default Page (/) set to "${d.defaultPage.formSlug}"!`;
        await fetchSuperOverview();
      }
    }, 'Save Default Page')
  ]);

  const formsCard = el('div', { class: 'card' }, [
    el('h3', {}, 'All School / Exhibition Forms'),
    ...forms.map(f => {
      const rate = f.starts_count ? Math.min(100, Math.round((f.responses_count / f.starts_count) * 100)) : 0;
      const isDef = defaultPage.mode === 'form' && defaultPage.formSlug === f.slug;
      return el('div', { style: 'padding:0.75rem 0; border-bottom:1px solid var(--border);' }, [
        el('div', { class: 'row between' }, [
          el('div', {}, [
            el('strong', {}, f.name),
            isDef ? el('span', { class: 'badge ok', style: 'margin-left:0.5rem;' }, 'Default /') : null,
            el('div', { class: 'muted', style: 'font-size:0.84rem;' },
              `Owner: @${f.owner_username} • /?form=${f.slug} • ${f.responses_count} responses / ${f.starts_count} starts (${rate}%)`)
          ]),
          el('div', { class: 'row' }, [
            el('a', { class: 'btn sm', href: formUrl(f.slug), target: '_blank' }, 'Open ↗'),
            el('button', { class: 'sm', onclick: () => { qrTargetForm = f; qrModalMode = 'visitor'; render(); } }, 'QR'),
            !isDef ? el('button', {
              class: 'sm',
              onclick: async () => {
                await fetch('/api/super/default-page', {
                  method: 'PUT', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ ...dp, mode: 'form', formSlug: f.slug })
                });
                draftDefaultPage = null;
                statusMsg = `"${f.name}" is now the Default Page at /`;
                await fetchSuperOverview();
              }
            }, 'Make Default') : null,
            el('button', {
              class: 'sm primary',
              onclick: async () => {
                activeFormSlug = f.slug; versionFilter = '';
                draftSurvey = null; draftWelcome = null; draftExp = null;
                tab = 'analytics';
                await fetchStats();
              }
            }, 'Inspect'),
            forms.length > 1 ? el('button', {
              class: 'sm danger',
              onclick: async () => {
                if (!confirm(`Delete "${f.name}" and ALL its questions & responses permanently?`)) return;
                const res = await fetch(`/api/admin/forms?id=${encodeURIComponent(f.id)}`, { method: 'DELETE' });
                const d = await res.json().catch(() => ({}));
                if (!res.ok) { statusMsg = `Error: ${d.error}`; render(); return; }
                if (activeFormSlug === f.slug) activeFormSlug = '';
                draftSurvey = null; draftWelcome = null; draftExp = null; draftDefaultPage = null;
                statusMsg = `Deleted form "${f.name}".`;
                await Promise.all([fetchSuperOverview(), fetchStats()]);
              }
            }, 'Delete') : null
          ])
        ])
      ]);
    })
  ]);

  const adminsCard = el('div', { class: 'card' }, [
    el('h3', {}, 'All Signed-Up Admins'),
    admins.length === 0 ? el('p', { class: 'muted' }, 'No admins have signed up yet.') : null,
    ...admins.map(a => el('div', { class: 'row between', style: 'padding:0.65rem 0; border-bottom:1px solid var(--border);' }, [
      el('div', {}, [
        el('strong', {}, `@${a.username}`),
        el('span', { class: `badge ${a.active ? 'ok' : 'warn'}`, style: 'margin-left:0.5rem;' }, a.active ? 'Active' : 'Disabled'),
        el('div', { class: 'muted', style: 'font-size:0.82rem;' }, `${a.form_count} forms • Last login: ${a.last_login_at ? a.last_login_at.slice(0, 16).replace('T', ' ') : '—'}`)
      ]),
      el('div', { class: 'row' }, [
        el('button', { class: 'sm', onclick: () => { editingAdmin = { ...a }; render(); } }, 'Edit'),
        el('button', {
          class: 'sm',
          onclick: async () => {
            await fetch('/api/super/admin-toggle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: a.id }) });
            await fetchSuperOverview();
          }
        }, a.active ? 'Disable' : 'Enable'),
        el('button', {
          class: 'sm danger',
          onclick: async () => {
            if (!confirm(`Delete admin @${a.username}?`)) return;
            await fetch(`/api/super/admins?id=${encodeURIComponent(a.id)}`, { method: 'DELETE' });
            await fetchSuperOverview();
          }
        }, 'Delete')
      ])
    ]))
  ]);

  const logsCard = el('div', { class: 'card' }, [
    el('h3', {}, 'Live Admin Activity Log'),
    logs.length === 0 ? el('p', { class: 'muted' }, 'No admin activity logged yet.') : null,
    ...logs.map(l => el('div', { style: 'padding:0.5rem 0; border-bottom:1px solid var(--border); font-size:0.88rem;' }, [
      el('strong', {}, `@${l.username}`),
      el('span', {}, ` — ${l.action}`),
      l.form_name ? el('span', { class: 'muted' }, ` on "${l.form_name}"`) : null,
      l.details ? el('span', { class: 'muted' }, ` (${l.details})`) : null,
      el('div', { class: 'muted', style: 'font-size:0.76rem;' }, l.created_at.slice(0, 19).replace('T', ' ') + ' UTC')
    ]))
  ]);

  return el('div', {}, [kpis, defaultPageCard, formsCard, el('div', { class: 'grid-2' }, [adminsCard, logsCard])]);
}

function renderEditAdminModal() {
  const userIn = el('input', { type: 'text', value: editingAdmin.username, placeholder: 'Unique Username' });
  const pwIn = el('input', { type: 'password', placeholder: 'New Password (leave blank to keep current)' });
  const err = el('p', { style: 'color:#f43f5e; display:none;' });

  return el('div', { class: 'modal-backdrop' }, el('div', { class: 'card modal-card', style: 'text-align:left;' }, [
    el('h2', {}, `Edit Admin @${editingAdmin.username}`),
    el('label', { class: 'muted', style: 'display:block; margin-top:0.5rem;' }, 'Unique Username'), userIn,
    el('label', { class: 'muted', style: 'display:block; margin-top:0.55rem;' }, 'Reset Password (optional)'), pwIn,
    err,
    el('div', { class: 'row', style: 'margin-top:1rem; justify-content:flex-end;' }, [
      el('button', { onclick: () => { editingAdmin = null; render(); } }, 'Cancel'),
      el('button', {
        class: 'primary',
        onclick: async () => {
          const res = await fetch('/api/super/admin-update', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: editingAdmin.id, username: userIn.value, newPassword: pwIn.value })
          });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) { err.textContent = d.error || 'Failed'; err.style.display = 'block'; return; }
          editingAdmin = null;
          statusMsg = 'Admin account updated!';
          await Promise.all([fetchSuperOverview(), fetchStats()]);
        }
      }, 'Save Changes')
    ])
  ]));
}

function renderNewFormModal() {
  const nameIn = el('input', { type: 'text', placeholder: 'School / Exhibition Name (e.g. St. Marys Fair)' });
  const slugIn = el('input', { type: 'text', placeholder: 'URL Code (e.g. st-marys)' });
  const err = el('p', { style: 'color:#f43f5e; display:none;' });

  return el('div', { class: 'modal-backdrop' }, el('div', { class: 'card modal-card', style: 'text-align:left;' }, [
    el('h2', {}, 'Create New School / Exhibition Form'),
    el('p', { class: 'muted' }, 'Generates a separate link and QR code for this school or booth.'),
    el('div', { style: 'margin-top:0.65rem;' }, nameIn),
    el('div', { style: 'margin-top:0.55rem;' }, slugIn),
    err,
    el('div', { class: 'row', style: 'margin-top:1rem; justify-content:flex-end;' }, [
      el('button', { onclick: () => { showNewFormModal = false; render(); } }, 'Cancel'),
      el('button', {
        class: 'primary',
        onclick: async () => {
          const res = await fetch('/api/admin/forms', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: nameIn.value, slug: slugIn.value })
          });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) { err.textContent = d.error || 'Failed'; err.style.display = 'block'; return; }
          showNewFormModal = false;
          activeFormSlug = d.form.slug;
          versionFilter = ''; draftSurvey = null; draftWelcome = null; draftExp = null;
          statusMsg = `Created "${d.form.name}" (/?form=${d.form.slug})`;
          await fetchStats();
        }
      }, 'Create Form')
    ])
  ]));
}

function renderQrModal() {
  const f = qrTargetForm || stats.form;
  const targetUrl = formUrl(f.slug, qrModalMode === 'kiosk');
  const img = el('img', {
    alt: 'Survey QR Code',
    style: 'margin:1rem auto; display:block; background:#fff; padding:12px; border-radius:14px; width:260px; height:260px;'
  });
  const errBox = el('p', { style: 'color:#f43f5e; display:none;' });
  const dlBtn = el('button', { disabled: 'disabled' }, 'Download PNG');

  const qrLib = QRCode?.toDataURL ? QRCode : QRCode?.default;
  if (!qrLib?.toDataURL) {
    errBox.textContent = 'QR library not loaded.'; errBox.style.display = 'block';
  } else {
    qrLib.toDataURL(targetUrl, { width: 520, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
      .then(dataUrl => {
        img.src = dataUrl; dlBtn.disabled = false;
        dlBtn.onclick = () => { const a = document.createElement('a'); a.download = `${f.slug}-${qrModalMode}-qr.png`; a.href = dataUrl; a.click(); };
      })
      .catch(err => { errBox.textContent = `QR error: ${err?.message || 'Failed'}`; errBox.style.display = 'block'; });
  }

  return el('div', { class: 'modal-backdrop' }, el('div', { class: 'card modal-card' }, [
    el('h2', {}, f.name),
    el('div', { class: 'row no-print', style: 'justify-content:center; margin:0.5rem 0;' }, [
      el('button', { class: `sm ${qrModalMode === 'visitor' ? 'primary' : ''}`, onclick: () => { qrModalMode = 'visitor'; render(); } }, 'Visitor QR'),
      el('button', { class: `sm ${qrModalMode === 'kiosk' ? 'primary' : ''}`, onclick: () => { qrModalMode = 'kiosk'; render(); } }, 'Kiosk QR')
    ]),
    el('p', { class: 'muted' }, qrModalMode === 'kiosk' ? 'Kiosk Tablet (auto-resets after submit)' : 'Scan to open this exhibition form'),
    img, errBox,
    el('p', { class: 'muted', style: 'word-break:break-all; font-size:0.8rem;' }, targetUrl),
    el('div', { class: 'row no-print', style: 'justify-content:center; margin-top:1rem;' }, [
      el('button', { class: 'primary', onclick: () => window.print() }, 'Print Poster'),
      dlBtn,
      el('button', { onclick: () => { qrModalMode = null; qrTargetForm = null; render(); } }, 'Close')
    ])
  ]));
}

function render() {
  if (!authed) return renderAuth();
  if (!stats) return;
  if (stats.needsFirstForm) return renderFirstFormPrompt();

  const isSuper = stats.session.role === 'super';

  const formSwitcher = el('select', {
    style: 'width:auto; min-height:40px;',
    onchange: async e => {
      activeFormSlug = e.target.value; versionFilter = '';
      draftSurvey = null; draftWelcome = null; draftExp = null;
      await fetchStats();
    }
  }, stats.forms.map(f => el('option', { value: f.slug, selected: f.slug === stats.form.slug ? 'selected' : null }, `Form: ${f.name}`)));

  const vSelect = el('select', {
    style: 'width:auto; min-height:40px;',
    onchange: e => { versionFilter = e.target.value; fetchStats(); }
  }, [
    el('option', { value: 'all', selected: stats.activeVersionFilter === 'all' ? 'selected' : null }, 'All Versions'),
    ...stats.versions.map(v => el('option', { value: String(v.version), selected: stats.activeVersionFilter === v.version ? 'selected' : null }, `Version ${v.version}`))
  ]);

  const topBar = el('div', { class: 'row between no-print', style: 'margin-bottom:1rem;' }, [
    el('div', {}, [
      el('h1', {}, stats.form.name),
      el('div', { class: 'row', style: 'gap:0.45rem;' }, [
        el('span', { class: 'badge ok' }, paused ? 'Live Paused' : '● Live (4s)'),
        el('span', { class: 'badge' }, `@${stats.session.username}${isSuper ? ' (Super)' : ''}`)
      ])
    ]),
    el('div', { class: 'row no-present' }, [
      formSwitcher,
      el('button', { class: 'sm primary', onclick: () => { showNewFormModal = true; render(); } }, '+ New Form'),
      vSelect,
      el('a', { class: 'btn sm', href: formUrl(stats.form.slug) }, '← View Form'),
      el('button', { class: 'sm', onclick: () => { qrTargetForm = stats.form; qrModalMode = 'visitor'; render(); } }, 'QR Code'),
      el('button', { class: 'sm', onclick: () => { paused = !paused; render(); } }, paused ? 'Resume' : 'Pause'),
      el('button', {
        class: 'sm',
        onclick: () => {
          document.body.classList.toggle('presentation');
          if (document.body.classList.contains('presentation')) document.documentElement.requestFullscreen?.().catch(() => {});
          else document.exitFullscreen?.().catch(() => {});
        }
      }, 'Present'),
      el('a', { class: 'btn sm', href: `/api/admin/export${formQuery(`version=${encodeURIComponent(stats.activeVersionFilter)}`)}` }, 'Export CSV'),
      el('button', { class: 'sm danger', onclick: resetAllData }, 'Reset Data'),
      el('button', { class: 'sm', onclick: async () => { await fetch('/api/admin/logout', { method: 'POST' }); authed = false; render(); } }, 'Logout')
    ])
  ]);

  const tabItems = [
    ['analytics', 'Live Analytics'],
    ['welcome', 'Welcome Page'],
    ['builder', 'Question Builder'],
    ['experience', 'Theme & Branding'],
    ['tools', 'Links, QR & Reset'],
    ['account', 'Account']
  ];
  if (isSuper) tabItems.push(['oversee', 'Oversee All']);

  const tabs = el('div', { class: 'tabs no-present no-print' }, tabItems.map(([id, lbl]) =>
    el('button', {
      class: `tab sm ${tab === id ? 'active' : ''}`,
      onclick: async () => { tab = id; render(); if (id === 'oversee') await fetchSuperOverview(); }
    }, lbl)
  ));

  const notice = statusMsg ? el('div', { class: 'card row between no-present', style: 'border-color:var(--cyan);' }, [
    el('span', {}, statusMsg), el('button', { class: 'sm', onclick: () => { statusMsg = ''; render(); } }, '✕')
  ]) : null;

  const body =
    tab === 'analytics' ? renderAnalytics()
    : tab === 'welcome' ? renderWelcomeEditor()
    : tab === 'builder' ? renderBuilder()
    : tab === 'experience' ? renderExperienceEditor()
    : tab === 'tools' ? renderTools()
    : tab === 'account' ? renderAccountTab()
    : renderOverseeAll();

  root.replaceChildren(...[
    topBar, tabs, notice, body,
    qrModalMode ? renderQrModal() : null,
    showNewFormModal ? renderNewFormModal() : null,
    editingAdmin ? renderEditAdminModal() : null
  ].filter(Boolean));
}

setInterval(() => {
  if (authed && !paused && !document.hidden && !qrModalMode && !showNewFormModal && !editingAdmin) {
    if (tab === 'analytics') fetchStats();
    else if (tab === 'oversee') fetchSuperOverview();
  }
}, 4000);

fetchStats();