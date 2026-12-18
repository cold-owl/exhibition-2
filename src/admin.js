import QRCode from 'qrcode';

const root = document.getElementById('admin-app');
const urlOrg = new URLSearchParams(location.search).get('org') || '';

let authed = false;
let tab = 'analytics'; // 'analytics' | 'welcome' | 'builder' | 'experience' | 'tools' | 'team' | 'companies'
let stats = null;
let teamList = [];
let superData = null;
let activeOrgCode = urlOrg;
let draftSurvey = null;
let draftWelcome = null;
let draftExp = null;
let versionFilter = '';
let paused = false;
let qrModalMode = null;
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

function orgQuery(extra = '') {
  const params = new URLSearchParams();
  if (activeOrgCode) params.set('org', activeOrgCode);
  if (extra) {
    for (const [k, v] of new URLSearchParams(extra)) params.set(k, v);
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

async function fetchStats() {
  try {
    const res = await fetch(`/api/admin/stats${orgQuery(versionFilter ? `version=${encodeURIComponent(versionFilter)}` : '')}`);
    if (res.status === 401) { authed = false; render(); return; }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      root.replaceChildren(el('div', { class: 'card', style: 'max-width:520px; margin:3rem auto;' }, [
        el('h2', {}, 'Server Error'),
        el('p', { class: 'muted' }, d.error || `API returned HTTP ${res.status}`),
        el('div', { class: 'row', style: 'margin-top:1rem;' }, [
          el('button', { class: 'primary', onclick: fetchStats }, 'Retry'),
          el('button', { onclick: () => { authed = false; render(); } }, 'Go to Login')
        ])
      ]));
      return;
    }
    authed = true;
    stats = await res.json();
    activeOrgCode = stats.org.slug;
    if (!draftSurvey) draftSurvey = structuredClone(stats.latestSurvey);
    if (!draftWelcome) draftWelcome = structuredClone(stats.welcome);
    if (!draftExp) draftExp = structuredClone(stats.experience);
    applyTheme(draftExp || stats.experience);
    render();
  } catch (err) {
    root.replaceChildren(el('div', { class: 'card', style: 'max-width:520px; margin:3rem auto;' }, [
      el('h2', {}, 'Connection Error'),
      el('p', { class: 'muted' }, err?.message || 'Could not reach server.'),
      el('button', { class: 'primary', style: 'margin-top:1rem;', onclick: fetchStats }, 'Retry')
    ]));
  }
}

async function fetchTeam() {
  const res = await fetch(`/api/admin/team${orgQuery()}`);
  if (res.ok) { teamList = (await res.json()).admins || []; render(); }
}

async function fetchSuperData() {
  const res = await fetch('/api/super/orgs');
  if (res.ok) { superData = await res.json(); render(); }
}

function aggLookup(metric, option) {
  const found = stats.aggregates.find(a => a.metric_key === metric && a.option_key === option);
  return found ? found.count : 0;
}

async function resetAllData() {
  if (!confirm(`Reset all responses, QR starts, and chart counts to 0 for "${stats.org.name}"?`)) return;
  const res = await fetch(`/api/admin/responses${orgQuery()}`, { method: 'DELETE' });
  if (!res.ok) {
    statusMsg = `Error: ${(await res.json().catch(() => ({}))).error || 'Could not reset data'}`;
    render(); return;
  }
  statusMsg = 'All responses and counts reset to 0!';
  await fetchStats();
}

function resetBuilderToDefault() {
  if (!confirm('Replace your current draft with the original 5 Sports & Society questions?')) return;
  draftSurvey = {
    ...draftSurvey,
    title: `${stats.org.name} Survey`,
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

function renderLogin() {
  const orgIn = el('input', { type: 'text', placeholder: 'Company Code (optional for Super Admin)', value: urlOrg });
  const userIn = el('input', { type: 'text', placeholder: 'Username / Email (blank for Super Admin)', autocomplete: 'username' });
  const pwIn = el('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password' });
  const err = el('p', { style: 'color:#f43f5e; display:none;' });

  const form = el('form', {
    class: 'card',
    style: 'max-width:440px; margin: 3.5rem auto;',
    onsubmit: async e => {
      e.preventDefault();
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orgCode: orgIn.value, username: userIn.value, password: pwIn.value })
      });
      if (res.ok) {
        draftSurvey = null; draftWelcome = null; draftExp = null;
        activeOrgCode = orgIn.value.trim().toLowerCase() || urlOrg;
        await fetchStats();
      } else {
        const d = await res.json().catch(() => ({}));
        err.textContent = d.error || 'Invalid credentials';
        err.style.display = 'block';
      }
    }
  }, [
    el('h1', {}, 'Organizer Login'),
    el('p', { class: 'muted' }, 'Company Admins: enter Company Code, Username & Password. Platform Owner: enter Super Admin Password only.'),
    el('div', { style: 'margin-top:0.65rem;' }, orgIn),
    el('div', { style: 'margin-top:0.65rem;' }, userIn),
    el('div', { style: 'margin-top:0.65rem;' }, pwIn),
    err,
    el('button', { type: 'submit', class: 'primary', style: 'width:100%; margin-top:0.95rem;' }, 'Sign In')
  ]);
  root.replaceChildren(form);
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
            const res = await fetch(`/api/admin/welcome${orgQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draftWelcome) });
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
  const presets = [
    ['cyber', 'Cyber Neon'], ['emerald', 'Emerald Gold'], ['sunset', 'Sunset Heat'], ['royal', 'Royal Blue'], ['daylight', 'Daylight Light']
  ];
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
      el('h3', {}, 'Theme & Branding'),
      el('div', { class: 'row', style: 'margin-top:0.45rem;' }, presets.map(([id, label]) =>
        el('button', { type: 'button', class: `sm ${draftExp.themePreset === id ? 'primary' : ''}`, onclick: () => { draftExp.themePreset = id; render(); } }, label)
      )),
      field('Organization / Booth Name', draftExp.brandName, v => { draftExp.brandName = v; }, 'e.g. Acme Booth #4'),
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
            const res = await fetch(`/api/admin/experience${orgQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draftExp) });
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
      el('div', { class: 'card' }, [el('h3', {}, 'Survey Header'), el('label', { class: 'muted' }, 'Title'), titleIn, el('label', { class: 'muted', style: 'margin-top:0.5rem; display:block;' }, 'Subtitle'), subIn]),
      ...qEditors,
      el('div', { class: 'row' }, [
        el('button', { onclick: () => { draftSurvey.questions.push({ id: `q_${crypto.randomUUID().slice(0, 8)}`, order: draftSurvey.questions.length + 1, active: true, type: 'single_choice', required: true, prompt: 'New Question', options: ['Option A', 'Option B'], condition: null }); render(); } }, '+ Add Question'),
        el('button', {
          class: 'primary',
          onclick: async () => {
            const res = await fetch(`/api/admin/survey${orgQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draftSurvey) });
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
  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('h3', {}, 'QR Code & Kiosk Posters'),
      el('p', { class: 'muted' }, `Generates QR codes locked specifically to "${stats.org.name}".`),
      el('div', { class: 'row', style: 'margin-top:0.75rem;' }, [
        el('button', { class: 'primary', onclick: () => { qrModalMode = 'visitor'; render(); } }, 'Visitor QR Poster'),
        el('button', { onclick: () => { qrModalMode = 'kiosk'; render(); } }, 'Kiosk Mode QR')
      ])
    ]),
    el('div', { class: 'card' }, [
      el('h3', {}, 'Testing & Reset'),
      el('p', { class: 'muted' }, 'Simulate responses or reset this company’s data back to 0.'),
      el('div', { class: 'row', style: 'margin-top:0.75rem;' }, [
        el('button', {
          onclick: async () => {
            statusMsg = 'Simulating 25 responses…'; render();
            const res = await fetch(`/api/admin/simulate${orgQuery()}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ count: 25 }) });
            statusMsg = res.ok ? 'Added 25 simulated responses!' : 'Simulation failed.';
            await fetchStats();
          }
        }, 'Simulate 25 Responses'),
        el('button', { class: 'danger', onclick: resetAllData }, 'Reset All Responses')
      ])
    ])
  ]);
}

function renderTeam() {
  const userIn = el('input', { type: 'text', placeholder: 'Username or Email (e.g. priya)' });
  const nameIn = el('input', { type: 'text', placeholder: 'Full Name (e.g. Priya Sharma)' });
  const pwIn = el('input', { type: 'password', placeholder: 'Password (min 6 chars)' });
  const roleSel = el('select', {}, [
    el('option', { value: 'admin' }, 'Admin (Full Edit + Team)'),
    el('option', { value: 'viewer' }, 'Viewer (Read-Only Analytics & CSV)')
  ]);

  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('h3', {}, `Add Admin to "${stats.org.name}"`),
      el('p', { class: 'muted' }, `They will sign in with Company Code: "${stats.org.slug}"`),
      el('div', { style: 'margin-top:0.65rem;' }, userIn),
      el('div', { style: 'margin-top:0.55rem;' }, nameIn),
      el('div', { style: 'margin-top:0.55rem;' }, pwIn),
      el('div', { style: 'margin-top:0.55rem;' }, roleSel),
      el('button', {
        class: 'primary', style: 'margin-top:0.85rem; width:100%;',
        onclick: async () => {
          const res = await fetch(`/api/admin/team${orgQuery()}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: userIn.value, name: nameIn.value, password: pwIn.value, role: roleSel.value })
          });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) { statusMsg = `Error: ${d.error}`; render(); return; }
          statusMsg = `Added ${d.admin.username} (${d.admin.role})!`;
          await fetchTeam();
        }
      }, 'Create Team Admin')
    ]),
    el('div', { class: 'card' }, [
      el('h3', {}, 'Current Team Members'),
      teamList.length === 0 ? el('p', { class: 'muted' }, 'No company admins created yet (Super Admin only).') : null,
      ...teamList.map(a => el('div', { class: 'row between', style: 'padding:0.65rem 0; border-bottom:1px solid var(--border);' }, [
        el('div', {}, [
          el('strong', {}, a.name),
          el('div', { class: 'muted' }, `@${a.username} • ${a.role.toUpperCase()}`)
        ]),
        el('button', {
          class: 'sm danger',
          onclick: async () => {
            if (!confirm(`Remove admin "${a.username}"?`)) return;
            const res = await fetch(`/api/admin/team${orgQuery(`id=${encodeURIComponent(a.id)}`)}`, { method: 'DELETE' });
            const d = await res.json().catch(() => ({}));
            if (!res.ok) { statusMsg = `Error: ${d.error}`; render(); return; }
            await fetchTeam();
          }
        }, 'Remove')
      ]))
    ])
  ]);
}

function renderCompanies() {
  const cName = el('input', { type: 'text', placeholder: 'Company Name (e.g. Acme Tech Expo)' });
  const cSlug = el('input', { type: 'text', placeholder: 'Company Code / Slug (e.g. acme)' });
  const aUser = el('input', { type: 'text', placeholder: 'First Admin Username (optional, e.g. rahul)' });
  const aPass = el('input', { type: 'password', placeholder: 'First Admin Password (min 6 chars)' });

  const orgs = superData?.orgs || [];
  const admins = superData?.admins || [];

  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('h3', {}, 'Create New Company'),
      el('p', { class: 'muted' }, 'Each company gets its own isolated survey, theme, welcome page, analytics, and QR code.'),
      el('div', { style: 'margin-top:0.65rem;' }, cName),
      el('div', { style: 'margin-top:0.55rem;' }, cSlug),
      el('div', { style: 'margin-top:0.55rem;' }, aUser),
      el('div', { style: 'margin-top:0.55rem;' }, aPass),
      el('button', {
        class: 'primary', style: 'margin-top:0.85rem; width:100%;',
        onclick: async () => {
          const res = await fetch('/api/super/orgs', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: cName.value, slug: cSlug.value, adminUsername: aUser.value, adminPassword: aPass.value })
          });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) { statusMsg = `Error: ${d.error}`; render(); return; }
          statusMsg = `Created company "${d.org.name}" (/?org=${d.org.slug})!`;
          await Promise.all([fetchSuperData(), fetchStats()]);
        }
      }, 'Create Company')
    ]),
    el('div', { class: 'card' }, [
      el('h3', {}, `All Companies (${orgs.length})`),
      ...orgs.map(o => {
        const orgAdmins = admins.filter(a => a.org_id === o.id);
        return el('div', { style: 'padding:0.75rem 0; border-bottom:1px solid var(--border);' }, [
          el('div', { class: 'row between' }, [
            el('div', {}, [
              el('strong', {}, o.name),
              el('div', { class: 'muted' }, `Code: ${o.slug} • ${o.response_count} responses • ${o.admin_count} admins`)
            ]),
            el('div', { class: 'row' }, [
              el('button', {
                class: 'sm primary',
                onclick: async () => {
                  activeOrgCode = o.slug; versionFilter = '';
                  draftSurvey = null; draftWelcome = null; draftExp = null;
                  tab = 'analytics';
                  await fetchStats();
                }
              }, 'Manage'),
              o.id !== 'default' ? el('button', {
                class: 'sm danger',
                onclick: async () => {
                  if (!confirm(`Delete "${o.name}" and ALL its surveys/responses/admins?`)) return;
                  await fetch(`/api/super/orgs?id=${encodeURIComponent(o.id)}`, { method: 'DELETE' });
                  if (activeOrgCode === o.slug) activeOrgCode = 'default';
                  await Promise.all([fetchSuperData(), fetchStats()]);
                }
              }, 'Delete') : null
            ])
          ]),
          orgAdmins.length ? el('div', { class: 'muted', style: 'margin-top:0.35rem; font-size:0.82rem;' },
            `Admins: ${orgAdmins.map(a => `${a.username} (${a.role})`).join(', ')}`) : null
        ]);
      })
    ])
  ]);
}

function renderQrModal() {
  const baseOrg = stats.org.slug === 'default' ? '' : `org=${encodeURIComponent(stats.org.slug)}`;
  const targetUrl = qrModalMode === 'kiosk'
    ? `${location.origin}/?${[baseOrg, 'kiosk=1'].filter(Boolean).join('&')}`
    : `${location.origin}/${baseOrg ? `?${baseOrg}` : ''}`;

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
        dlBtn.onclick = () => { const a = document.createElement('a'); a.download = `${stats.org.slug}-${qrModalMode}-qr.png`; a.href = dataUrl; a.click(); };
      })
      .catch(err => { errBox.textContent = `QR error: ${err?.message || 'Failed'}`; errBox.style.display = 'block'; });
  }

  return el('div', { class: 'modal-backdrop' }, el('div', { class: 'card modal-card' }, [
    el('h2', {}, stats.latestSurvey.title),
    el('div', { class: 'row no-print', style: 'justify-content:center; margin:0.5rem 0;' }, [
      el('button', { class: `sm ${qrModalMode === 'visitor' ? 'primary' : ''}`, onclick: () => { qrModalMode = 'visitor'; render(); } }, 'Visitor QR'),
      el('button', { class: `sm ${qrModalMode === 'kiosk' ? 'primary' : ''}`, onclick: () => { qrModalMode = 'kiosk'; render(); } }, 'Kiosk QR')
    ]),
    el('p', { class: 'muted' }, `${stats.org.name} • ${qrModalMode === 'kiosk' ? 'Kiosk auto-reset' : 'Visitor scan'}`),
    img, errBox,
    el('p', { class: 'muted', style: 'word-break:break-all; font-size:0.8rem;' }, targetUrl),
    el('div', { class: 'row no-print', style: 'justify-content:center; margin-top:1rem;' }, [
      el('button', { class: 'primary', onclick: () => window.print() }, 'Print Poster'),
      dlBtn,
      el('button', { onclick: () => { qrModalMode = null; render(); } }, 'Close')
    ])
  ]));
}

function render() {
  if (!authed) return renderLogin();
  if (!stats) return;

  const canEdit = stats.session.role === 'super' || stats.session.role === 'admin';
  const isSuper = stats.session.role === 'super';
  const visitorHref = stats.org.slug === 'default' ? '/' : `/?org=${encodeURIComponent(stats.org.slug)}`;

  const orgSwitcher = isSuper ? el('select', {
    style: 'width:auto; min-height:40px;',
    onchange: async e => {
      activeOrgCode = e.target.value; versionFilter = '';
      draftSurvey = null; draftWelcome = null; draftExp = null;
      await fetchStats();
      if (tab === 'team') await fetchTeam();
    }
  }, stats.orgs.map(o => el('option', { value: o.slug, selected: o.slug === stats.org.slug ? 'selected' : null }, `Company: ${o.name}`))) : null;

  const vSelect = el('select', {
    style: 'width:auto; min-height:40px;',
    onchange: e => { versionFilter = e.target.value; fetchStats(); }
  }, [
    el('option', { value: 'all', selected: stats.activeVersionFilter === 'all' ? 'selected' : null }, 'All Versions'),
    ...stats.versions.map(v => el('option', { value: String(v.version), selected: stats.activeVersionFilter === v.version ? 'selected' : null }, `Version ${v.version}`))
  ]);

  const topBar = el('div', { class: 'row between no-print', style: 'margin-bottom:1rem;' }, [
    el('div', {}, [
      el('h1', {}, stats.org.name),
      el('div', { class: 'row', style: 'gap:0.45rem;' }, [
        el('span', { class: 'badge ok' }, paused ? 'Live Paused' : '● Live (4s)'),
        el('span', { class: 'badge' }, `${stats.session.name} (${stats.session.role})`)
      ])
    ]),
    el('div', { class: 'row no-present' }, [
      orgSwitcher,
      vSelect,
      el('a', { class: 'btn sm', href: visitorHref }, '← Visitor Page'),
      el('button', { class: 'sm', onclick: () => { qrModalMode = 'visitor'; render(); } }, 'QR Code'),
      el('button', { class: 'sm', onclick: () => { paused = !paused; render(); } }, paused ? 'Resume' : 'Pause'),
      el('button', {
        class: 'sm',
        onclick: () => {
          document.body.classList.toggle('presentation');
          if (document.body.classList.contains('presentation')) document.documentElement.requestFullscreen?.().catch(() => {});
          else document.exitFullscreen?.().catch(() => {});
        }
      }, 'Present'),
      el('a', { class: 'btn sm', href: `/api/admin/export${orgQuery(`version=${encodeURIComponent(stats.activeVersionFilter)}`)}` }, 'Export CSV'),
      canEdit ? el('button', { class: 'sm danger', onclick: resetAllData }, 'Reset Data') : null,
      el('button', { class: 'sm', onclick: async () => { await fetch('/api/admin/logout', { method: 'POST' }); authed = false; render(); } }, 'Logout')
    ])
  ]);

  const tabItems = [['analytics', 'Live Analytics']];
  if (canEdit) {
    tabItems.push(['welcome', 'Welcome Page'], ['builder', 'Question Builder'], ['experience', 'Theme & Experience'], ['tools', 'QR & Testing'], ['team', 'Team']);
  }
  if (isSuper) tabItems.push(['companies', 'Companies']);

  const tabs = el('div', { class: 'tabs no-present no-print' }, tabItems.map(([id, lbl]) =>
    el('button', {
      class: `tab sm ${tab === id ? 'active' : ''}`,
      onclick: async () => {
        tab = id; render();
        if (id === 'team') await fetchTeam();
        if (id === 'companies') await fetchSuperData();
      }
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
    : tab === 'team' ? renderTeam()
    : renderCompanies();

  root.replaceChildren(topBar, tabs, notice, body, qrModalMode ? renderQrModal() : null);
}

setInterval(() => {
  if (authed && tab === 'analytics' && !paused && !document.hidden && !qrModalMode) fetchStats();
}, 4000);

fetchStats();