const params = new URLSearchParams(location.search);
const explicitForm = (params.get('form') || params.get('org') || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
const isKiosk = params.get('kiosk') === '1';

const CACHE_SURVEY_KEY = `exhibition_form_cache_${explicitForm || '__home__'}`;
const QUEUE_KEY = 'exhibition_offline_queue';
const root = document.getElementById('app');

let survey = null;
let stage = 'welcome';
let answers = {};
let demographics = { ageGroup: 'Skipped', gender: 'Skipped', occupation: 'Skipped' };
let startTime = Date.now();
let flushing = false;
let submittedState = null;

function activeSlug() {
  return survey?.form?.slug || explicitForm || 'default';
}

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

function getDeviceType() {
  const w = window.innerWidth;
  return w < 768 ? 'Mobile' : w < 1024 ? 'Tablet' : 'Desktop';
}

function getQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; }
}

function setQueue(q) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
}

async function enqueueOrSend(url, body) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (res.ok) return { sent: true, offline: false };
    if (res.status >= 400 && res.status < 500) {
      const err = await res.json().catch(() => ({}));
      throw Object.assign(new Error(err.error || 'Validation failed'), { isValidation: true });
    }
    throw new Error('Server unavailable');
  } catch (err) {
    if (err.isValidation) throw err;
    const q = getQueue();
    q.push({ url, body });
    setQueue(q);
    return { sent: false, offline: true };
  }
}

async function flushQueue() {
  if (flushing || !navigator.onLine) return;
  flushing = true;
  try {
    const q = getQueue();
    const remaining = [];
    for (const item of q) {
      try {
        const res = await fetch(item.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.body)
        });
        if (!res.ok && res.status >= 500) remaining.push(item);
      } catch {
        remaining.push(item);
      }
    }
    setQueue(remaining);
  } finally {
    flushing = false;
  }
}

function getVisibleQuestions() {
  if (!survey || survey.isDirectory) return [];
  const visibleMap = new Map();
  const visibleQs = [];

  for (const q of survey.questions) {
    if (q.active === false) { visibleMap.set(q.id, false); continue; }
    let show = true;
    const cond = q.condition;
    if (cond && cond.questionId) {
      if (!visibleMap.get(cond.questionId)) show = false;
      else {
        const pval = answers[cond.questionId];
        const empty = pval === undefined || pval === null || pval === '' || (Array.isArray(pval) && pval.length === 0);
        if (empty) show = false;
        else {
          const matches = Array.isArray(pval) ? pval.includes(cond.value) : pval === cond.value;
          show = cond.operator === 'not_equals' ? !matches : matches;
        }
      }
    }
    visibleMap.set(q.id, show);
    if (show) visibleQs.push(q);
    else delete answers[q.id];
  }
  return visibleQs;
}

function beginSurvey() {
  stage = 'survey';
  startTime = Date.now();
  enqueueOrSend('/api/starts', { id: crypto.randomUUID(), form: activeSlug(), deviceType: getDeviceType() }).catch(() => {});
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadSurvey() {
  try {
    const cached = localStorage.getItem(CACHE_SURVEY_KEY);
    if (cached) {
      survey = JSON.parse(cached);
      applyTheme(survey.experience);
      if (!survey.isDirectory && survey.welcome?.enabled === false) { stage = 'survey'; startTime = Date.now(); }
      render();
    }
  } catch {
    localStorage.removeItem(CACHE_SURVEY_KEY);
  }

  try {
    const endpoint = explicitForm ? `/api/survey?form=${encodeURIComponent(explicitForm)}` : '/api/survey';
    const res = await fetch(endpoint);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      if (!survey) renderError(d.error || `Server error (${res.status}).`);
      return;
    }
    const fresh = await res.json();
    const prevVersion = survey?.version;
    survey = fresh;
    localStorage.setItem(CACHE_SURVEY_KEY, JSON.stringify(survey));

    if (fresh.isDirectory) {
      applyTheme({ themePreset: 'cyber' });
      document.title = fresh.directory?.hubTitle || 'School Exhibition Portal';
      render();
      return;
    }

    applyTheme(survey.experience);
    document.title = survey.form?.name || survey.title || 'Exhibition Survey';
    if (prevVersion && prevVersion !== fresh.version) answers = {};
    if (stage === 'welcome' && fresh.welcome?.enabled === false) { beginSurvey(); return; }
    if (stage !== 'done') render();
  } catch (err) {
    if (!survey) renderError(`Unable to load survey (${err?.message || 'offline'}). Please check your connection.`);
  }
}

function renderError(msg) {
  root.replaceChildren(el('div', { class: 'card', style: 'margin-top:2rem;' }, [
    el('h2', {}, 'Notice'),
    el('p', { class: 'muted' }, msg),
    el('button', { class: 'primary', style: 'margin-top:0.75rem;', onclick: loadSurvey }, 'Retry')
  ]));
}

function isAnswered(q) {
  const v = answers[q.id];
  if (q.type === 'multi_choice') return Array.isArray(v) && v.length > 0;
  return typeof v === 'string' && v.trim().length > 0;
}

function resetSurvey() {
  answers = {};
  demographics = { ageGroup: 'Skipped', gender: 'Skipped', occupation: 'Skipped' };
  submittedState = null;
  if (survey?.welcome?.enabled !== false) {
    stage = 'welcome';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else {
    beginSurvey();
  }
}

function renderDirectory() {
  const dir = survey.directory || {};
  const forms = survey.forms || [];
  const header = el('section', { class: 'card welcome-card' }, [
    el('div', { class: 'welcome-badge' }, 'EXHIBITION DIRECTORY'),
    el('h1', {}, dir.hubTitle || 'School Exhibition Portal'),
    el('p', { class: 'welcome-desc' }, dir.hubSubtitle || 'Choose a school or booth below to begin.')
  ]);

  const cards = el('div', { class: 'grid-2' }, forms.map(f =>
    el('div', { class: 'card' }, [
      el('h3', {}, f.name),
      el('p', { class: 'muted' }, `Hosted by @${f.owner_username}`),
      el('a', { class: 'btn primary', style: 'width:100%; margin-top:0.75rem;', href: `/?form=${encodeURIComponent(f.slug)}` }, 'Open Survey →')
    ])
  ));

  const adminLink = isKiosk ? null : el('p', { class: 'muted', style: 'text-align:center; margin-top:1.25rem;' },
    el('a', { href: '/admin.html', class: 'muted' }, 'Organizer Sign In / Sign Up')
  );

  root.replaceChildren(...[header, cards, adminLink].filter(Boolean));
}

function renderBrandHeader() {
  const exp = survey?.experience || {};
  if (!exp.logoUrl && !exp.brandName) return null;
  const img = exp.logoUrl
    ? el('img', { src: exp.logoUrl, alt: exp.brandName || 'Logo', class: 'brand-logo', onerror: e => { e.target.style.display = 'none'; } })
    : null;
  return el('div', { class: 'brand-bar' }, [img, exp.brandName ? el('span', { class: 'brand-name' }, exp.brandName) : null]);
}

function renderWelcome() {
  const w = survey.welcome || {};
  const card = el('section', { class: 'card welcome-card' }, [
    renderBrandHeader(),
    w.badge ? el('div', { class: 'welcome-badge' }, w.badge) : null,
    el('h1', {}, w.headline || survey.title),
    w.description ? el('p', { class: 'welcome-desc' }, w.description) : null,
    Array.isArray(w.highlights) && w.highlights.length
      ? el('div', { class: 'highlight-pills' }, w.highlights.map(h => el('span', { class: 'highlight-pill' }, h)))
      : null,
    el('button', { class: 'primary welcome-cta', onclick: beginSurvey }, w.buttonText || 'Start Survey →'),
    w.footerNote ? el('p', { class: 'muted', style: 'margin-top:1.1rem;' }, w.footerNote) : null
  ]);

  const adminHref = `/admin.html?form=${encodeURIComponent(activeSlug())}`;
  const adminLink = isKiosk ? null : el('p', { class: 'muted', style: 'text-align:center; margin-top:1.25rem;' },
    el('a', { href: adminHref, class: 'muted' }, 'Organizer Admin Dashboard')
  );
  root.replaceChildren(...[card, adminLink].filter(Boolean));
}

function renderLiveResultsBlock(results) {
  if (!results) return el('p', { class: 'muted', style: 'margin-top:1rem;' }, 'Loading live exhibition poll…');
  if (!results.enabled) return null;

  return el('div', { style: 'margin-top:1.5rem; text-align:left;' }, [
    el('div', { class: 'row between', style: 'margin-bottom:0.75rem;' }, [
      el('h2', {}, 'Live Exhibition Results'),
      el('span', { class: 'badge ok' }, `${results.totalResponses} total votes`)
    ]),
    ...results.questions.map((q, idx) => {
      const denom = q.type === 'multi_choice'
        ? Math.max(1, results.totalResponses)
        : Math.max(1, q.options.reduce((s, o) => s + (q.counts[o] || 0), 0));
      return el('div', { class: 'card' }, [
        el('strong', {}, `${idx + 1}. ${q.prompt}`),
        ...q.options.map(opt => {
          const c = q.counts[opt] || 0;
          const pct = Math.round((c / denom) * 100);
          return el('div', { class: 'bar-row' }, [
            el('div', { class: 'row between' }, [el('span', {}, opt), el('span', { class: 'muted' }, `${pct}% (${c})`)]),
            el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: `width:${pct}%` }))
          ]);
        })
      ]);
    })
  ]);
}

function render() {
  if (!survey) return;
  if (survey.isDirectory) { renderDirectory(); return; }
  const exp = survey.experience || {};

  if (stage === 'done' && submittedState) {
    const card = el('div', { class: 'card', style: 'text-align:center; padding: 2.25rem 1.25rem; margin-top:1.25rem;' }, [
      renderBrandHeader(),
      el('h1', {}, exp.thankYouTitle || 'Thank You!'),
      el('p', { class: 'muted' }, submittedState.offline
        ? 'Wi-Fi is offline — your response is saved safely and will sync automatically when connected.'
        : (exp.thankYouMessage || 'Your response has been recorded for the exhibition.')),
      exp.boothBadge ? el('div', { class: 'badge ok', style: 'margin:0.85rem auto;' }, exp.boothBadge) : null,
      submittedState.countdown !== undefined
        ? el('div', { style: 'margin-top:0.75rem;' }, [
            el('span', { class: 'badge' }, `Next visitor in ${submittedState.countdown}s…`),
            el('div', { style: 'margin-top:0.75rem;' }, el('button', { class: 'sm', onclick: resetSurvey }, 'Done / Next Visitor'))
          ])
        : el('div', { style: 'margin-top:1rem;' }, el('button', { class: 'primary', onclick: resetSurvey }, 'Back to Welcome'))
    ]);

    const resultsBlock = (!submittedState.offline && exp.showLiveResults)
      ? renderLiveResultsBlock(submittedState.liveResults)
      : null;

    root.replaceChildren(...[card, resultsBlock].filter(Boolean));
    return;
  }

  if (stage === 'welcome' && survey.welcome?.enabled !== false) { renderWelcome(); return; }

  const visibleQs = getVisibleQuestions();
  const requiredQs = visibleQs.filter(q => q.required);
  const doneReq = requiredQs.filter(isAnswered).length;
  const pct = requiredQs.length ? Math.round((doneReq / requiredQs.length) * 100) : 100;
  const pendingCount = getQueue().length;

  const header = el('div', { class: 'sticky-bar' }, [
    el('div', { class: 'row between' }, [
      el('span', { class: `badge ${navigator.onLine ? 'ok' : 'warn'}` },
        navigator.onLine ? (pendingCount ? `Syncing ${pendingCount}…` : '● Online') : '● Offline Queue Active'),
      isKiosk ? el('span', { class: 'badge' }, 'Kiosk Mode') : el('span', { class: 'muted' }, `${doneReq}/${requiredQs.length} required`)
    ]),
    el('div', { class: 'progress-track' }, el('div', { class: 'progress-fill', style: `width:${pct}%` }))
  ]);

  const intro = el('div', { class: 'card' }, [
    renderBrandHeader(),
    el('div', { class: 'row between' }, [
      el('h1', {}, survey.title),
      survey.welcome?.enabled !== false ? el('button', { class: 'sm', onclick: () => { stage = 'welcome'; render(); } }, '← Welcome') : null
    ]),
    el('p', { class: 'muted' }, survey.subtitle)
  ]);

  const qCards = visibleQs.map((q, idx) => {
    const children = [
      el('div', { class: 'row between' }, [
        el('strong', {}, `${idx + 1}. ${q.prompt}`),
        q.required ? el('span', { class: 'muted' }, 'Required') : el('span', { class: 'muted' }, 'Optional')
      ])
    ];

    if (q.type === 'single_choice') {
      q.options.forEach(opt => {
        children.push(el('button', {
          type: 'button',
          class: `option-btn ${answers[q.id] === opt ? 'selected' : ''}`,
          onclick: () => { answers[q.id] = opt; render(); }
        }, opt));
      });
    } else if (q.type === 'rating_5') {
      children.push(el('div', { class: 'rating-row' }, q.options.map(opt =>
        el('button', {
          type: 'button',
          class: `option-btn ${answers[q.id] === opt ? 'selected' : ''}`,
          onclick: () => { answers[q.id] = opt; render(); }
        }, opt)
      )));
    } else if (q.type === 'multi_choice') {
      const sel = Array.isArray(answers[q.id]) ? answers[q.id] : [];
      q.options.forEach(opt => {
        const active = sel.includes(opt);
        children.push(el('button', {
          type: 'button',
          class: `option-btn ${active ? 'selected' : ''}`,
          onclick: () => { answers[q.id] = active ? sel.filter(x => x !== opt) : [...sel, opt]; render(); }
        }, `${active ? '☑ ' : '☐ '}${opt}`));
      });
    } else if (q.type === 'short_text') {
      const ta = el('textarea', { maxlength: '300', placeholder: 'Write a brief response (max 300 characters)…', oninput: e => { answers[q.id] = e.target.value; } });
      ta.value = answers[q.id] || '';
      children.push(el('div', { style: 'margin-top:0.6rem;' }, ta));
    }
    return el('section', { class: 'card' }, children);
  });

  const makeSelect = (label, key, opts) => {
    const s = el('select', { onchange: e => { demographics[key] = e.target.value; } },
      opts.map(o => el('option', { value: o, selected: demographics[key] === o ? 'selected' : null }, o))
    );
    return el('div', { style: 'flex:1; min-width:150px;' }, [el('label', { class: 'muted' }, label), s]);
  };

  const demoCard = el('section', { class: 'card' }, [
    el('h3', {}, 'Optional Demographics'),
    el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [
      makeSelect('Age Group', 'ageGroup', ['Skipped', 'Under 18', '18–24', '25–34', '35–49', '50+']),
      makeSelect('Gender', 'gender', ['Skipped', 'Female', 'Male', 'Non-binary', 'Prefer not to say']),
      makeSelect('Background', 'occupation', ['Skipped', 'Student', 'Educator', 'Athlete', 'Professional', 'Other'])
    ])
  ]);

  const errorBanner = el('p', { id: 'submit-err', style: 'color:#f43f5e; display:none;' });
  const submitBtn = el('button', {
    class: 'primary',
    style: 'width:100%; font-size:1.05rem;',
    onclick: async () => {
      const currentVisible = getVisibleQuestions();
      const missing = currentVisible.find(q => q.required && !isAnswered(q));
      if (missing) { errorBanner.textContent = `Please answer: "${missing.prompt}"`; errorBanner.style.display = 'block'; return; }
      submitBtn.disabled = true;
      submitBtn.textContent = 'Submitting…';
      try {
        const completionTime = Math.max(2, Math.min(600, Math.round((Date.now() - startTime) / 1000)));
        const res = await enqueueOrSend('/api/responses', {
          id: crypto.randomUUID(), form: activeSlug(), answers, demographics,
          metadata: { surveyVersion: survey.version, deviceType: getDeviceType(), completionTime }
        });
        stage = 'done';
        const autoResetSec = isKiosk ? (exp.showLiveResults ? 8 : 4) : undefined;
        submittedState = { offline: res.offline, countdown: autoResetSec, liveResults: null };
        render();

        if (!res.offline && exp.showLiveResults) {
          fetch(`/api/results?form=${encodeURIComponent(activeSlug())}`).then(r => r.ok ? r.json() : null).then(data => {
            if (stage === 'done' && submittedState) { submittedState.liveResults = data; render(); }
          }).catch(() => {});
        }
        if (isKiosk) {
          const timer = setInterval(() => {
            if (!submittedState || stage !== 'done') return clearInterval(timer);
            submittedState.countdown -= 1;
            if (submittedState.countdown <= 0) { clearInterval(timer); resetSurvey(); }
            else render();
          }, 1000);
        }
      } catch (err) {
        errorBanner.textContent = err.message;
        errorBanner.style.display = 'block';
        submitBtn.disabled = false;
        submitBtn.textContent = 'Submit Survey';
      }
    }
  }, 'Submit Survey');

  const adminHref = `/admin.html?form=${encodeURIComponent(activeSlug())}`;
  const footer = isKiosk ? null : el('p', { class: 'muted', style: 'text-align:center; margin-top:1.5rem;' },
    el('a', { href: adminHref, class: 'muted' }, 'Organizer Admin Dashboard')
  );

  root.replaceChildren(...[header, intro, ...qCards, demoCard, errorBanner, submitBtn, footer].filter(Boolean));
}

window.addEventListener('online', () => { flushQueue().then(render); });
window.addEventListener('offline', render);
flushQueue();
loadSurvey();