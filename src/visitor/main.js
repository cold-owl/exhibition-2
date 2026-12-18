import { el, applyTheme, getDeviceType, getQueue, enqueueOrSend, flushQueue } from '../shared/dom.js';
import { isMuted, toggleMute, playTap, playStart, playSuccess, playError } from '../shared/sound.js';

const params = new URLSearchParams(location.search);
const explicitForm = (params.get('form') || params.get('org') || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
const isKiosk = params.get('kiosk') === '1';
const CACHE_SURVEY_KEY = `exhibition_form_cache_${explicitForm || '__home__'}`;
const root = document.getElementById('app');

let survey = null, stage = 'welcome', answers = {}, demographics = { ageGroup: 'Skipped', gender: 'Skipped', occupation: 'Skipped' };
let startTime = Date.now(), submittedState = null, demoMood = '', welcomeResults = null, showWelcomeResults = false;

const activeSlug = () => survey?.form?.slug || explicitForm || 'default';
const soundOn = () => survey?.experience?.soundEnabled !== false;

function getVisibleQuestions() {
  if (!survey || survey.isDirectory) return [];
  const visibleMap = new Map(), visibleQs = [];
  for (const q of survey.questions) {
    if (q.active === false) { visibleMap.set(q.id, false); continue; }
    let show = true;
    const cond = q.condition;
    if (cond?.questionId) {
      if (!visibleMap.get(cond.questionId)) show = false;
      else {
        const pval = answers[cond.questionId], empty = pval === undefined || pval === null || pval === '' || (Array.isArray(pval) && pval.length === 0);
        if (empty) show = false;
        else {
          const matches = Array.isArray(pval) ? pval.includes(cond.value) : pval === cond.value;
          show = cond.operator === 'not_equals' ? !matches : matches;
        }
      }
    }
    visibleMap.set(q.id, show);
    if (show) visibleQs.push(q); else delete answers[q.id];
  }
  return visibleQs;
}

function beginSurvey() {
  playStart(soundOn());
  stage = 'survey'; startTime = Date.now(); showWelcomeResults = false;
  enqueueOrSend('/api/starts', { id: crypto.randomUUID(), form: activeSlug(), deviceType: getDeviceType() }).catch(() => {});
  render(); window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadSurvey() {
  try {
    const cached = localStorage.getItem(CACHE_SURVEY_KEY);
    if (cached) {
      survey = JSON.parse(cached); applyTheme(survey.experience);
      if (!survey.isDirectory && survey.welcome?.enabled === false) { stage = 'survey'; startTime = Date.now(); }
      render();
    }
  } catch { localStorage.removeItem(CACHE_SURVEY_KEY); }

  try {
    const res = await fetch(explicitForm ? `/api/survey?form=${encodeURIComponent(explicitForm)}` : '/api/survey');
    if (!res.ok) { const d = await res.json().catch(() => ({})); if (!survey) renderError(d.error || `Server error (${res.status}).`); return; }
    const fresh = await res.json(), prevVersion = survey?.version;
    survey = fresh;
    localStorage.setItem(CACHE_SURVEY_KEY, JSON.stringify(survey));
    if (fresh.isDirectory) { applyTheme({ themePreset: 'cyber' }); document.title = fresh.directory?.hubTitle || 'Exhibition Portal'; render(); return; }
    applyTheme(survey.experience);
    document.title = survey.form?.name || survey.title || 'Exhibition Survey';
    if (prevVersion && prevVersion !== fresh.version) answers = {};
    if (stage === 'welcome' && fresh.welcome?.enabled === false) { beginSurvey(); return; }
    if (stage !== 'done') render();
  } catch (err) {
    if (!survey) renderError(`Unable to load survey (${err?.message || 'offline'}).`);
  }
}

const renderError = msg => root.replaceChildren(el('div', { class: 'card', style: 'margin-top:2rem;' }, [
  el('h2', {}, 'Notice'), el('p', { class: 'muted' }, msg),
  el('button', { class: 'primary', style: 'margin-top:0.75rem;', onclick: loadSurvey }, 'Retry')
]));

const isAnswered = q => q.type === 'multi_choice' ? (Array.isArray(answers[q.id]) && answers[q.id].length > 0) : (typeof answers[q.id] === 'string' && answers[q.id].trim().length > 0);

function resetSurvey() {
  answers = {}; demographics = { ageGroup: 'Skipped', gender: 'Skipped', occupation: 'Skipped' };
  submittedState = null; demoMood = ''; showWelcomeResults = false;
  if (survey?.welcome?.enabled !== false) { stage = 'welcome'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  else beginSurvey();
}

function soundToggleBtn() {
  if (!soundOn()) return null;
  const muted = isMuted();
  return el('button', {
    type: 'button', class: 'sm',
    onclick: () => {
      const nowMuted = toggleMute();
      if (!nowMuted) playTap(true);
      render();
    }
  }, muted ? '🔇 Muted' : '🔊 Sound');
}

function renderBrandHeader() {
  const exp = survey?.experience || {};
  if (!exp.logoUrl && !exp.brandName) return null;
  return el('div', { class: 'brand-bar' }, [
    exp.logoUrl ? el('img', { src: exp.logoUrl, alt: exp.brandName || 'Logo', class: 'brand-logo', onerror: e => { e.target.style.display = 'none'; } }) : null,
    exp.brandName ? el('span', { class: 'brand-name' }, exp.brandName) : null
  ]);
}

function renderDirectory() {
  const dir = survey.directory || {}, forms = survey.forms || [];
  root.replaceChildren(...[
    el('section', { class: 'card welcome-hero' }, [
      el('div', { class: 'welcome-badge' }, 'EXHIBITION DIRECTORY'),
      el('h1', {}, dir.hubTitle || 'School Exhibition Portal'),
      el('p', { class: 'welcome-desc' }, dir.hubSubtitle || 'Choose a school or booth below to begin.')
    ]),
    el('div', { class: 'grid-2' }, forms.map(f => el('div', { class: 'card' }, [
      el('h3', {}, f.name), el('p', { class: 'muted' }, `Hosted by @${f.owner_username}`),
      el('a', { class: 'btn primary', style: 'width:100%; margin-top:0.75rem;', href: `/survey.html?form=${encodeURIComponent(f.slug)}` }, 'Open Survey →')
    ]))),
    isKiosk ? null : el('p', { class: 'muted', style: 'text-align:center; margin-top:1.25rem;' }, el('a', { href: '/', class: 'muted' }, 'Organizer Sign In / Sign Up'))
  ].filter(Boolean));
}

function renderLiveResultsBlock(results) {
  if (!results) return el('p', { class: 'muted', style: 'margin-top:1rem;' }, 'Loading live exhibition poll…');
  if (!results.enabled) return null;
  return el('div', { style: 'margin-top:1.25rem; text-align:left;' }, [
    el('div', { class: 'row between', style: 'margin-bottom:0.75rem;' }, [el('h2', {}, 'Live Exhibition Results'), el('span', { class: 'badge ok' }, `${results.totalResponses} total votes`)]),
    ...results.questions.map((q, idx) => {
      const denom = q.type === 'multi_choice' ? Math.max(1, results.totalResponses) : Math.max(1, q.options.reduce((s, o) => s + (q.counts[o] || 0), 0));
      return el('div', { class: 'card' }, [
        el('strong', {}, `${idx + 1}. ${q.prompt}`),
        ...q.options.map(opt => {
          const c = q.counts[opt] || 0, pct = Math.round((c / denom) * 100);
          return el('div', { class: 'bar-row' }, [
            el('div', { class: 'row between' }, [el('span', {}, opt), el('span', { class: 'muted' }, `${pct}% (${c})`)]),
            el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: `width:${pct}%` }))
          ]);
        })
      ]);
    })
  ]);
}

function renderWelcomeShowcase() {
  const w = survey.welcome || {}, exp = survey.experience || {};
  const liveCount = survey.totalResponses ?? 0;
  const qCount = survey.questions?.length || 0;

  const topStrip = el('div', { class: 'welcome-top-bar' }, [
    w.showLiveCount !== false
      ? el('span', { class: 'badge ok' }, [el('span', { class: 'live-dot' }), `LIVE • ${liveCount} Responses`])
      : el('span', {}),
    soundToggleBtn()
  ]);

  const heroCard = el('section', { class: 'card welcome-hero' }, [
    renderBrandHeader(),
    w.badge ? el('div', { class: 'welcome-badge' }, w.badge) : null,
    el('h1', {}, w.headline || survey.title),
    w.description ? el('p', { class: 'welcome-desc' }, w.description) : null,
    el('div', { class: 'hero-actions' }, [
      el('button', { class: 'primary welcome-cta', onclick: beginSurvey }, w.buttonText || 'Start Survey →'),
      exp.showLiveResults ? el('button', {
        type: 'button',
        onclick: () => {
          playTap(soundOn());
          showWelcomeResults = !showWelcomeResults;
          render();
          if (showWelcomeResults && !welcomeResults) {
            fetch(`/api/results?form=${encodeURIComponent(activeSlug())}`).then(r => r.ok ? r.json() : null).then(d => { welcomeResults = d; render(); }).catch(() => {});
          }
        }
      }, showWelcomeResults ? 'Hide Live Poll' : '📊 Live Poll Peek') : null
    ]),
    w.footerNote ? el('p', { class: 'muted', style: 'margin-top:1rem;' }, w.footerNote) : null
  ]);

  const resultsPeek = showWelcomeResults ? renderLiveResultsBlock(welcomeResults) : null;

  const demoWidget = (w.showcaseMode !== false && w.showDemoCard !== false) ? el('div', { class: 'demo-box' }, [
    el('div', { class: 'muted', style: 'font-weight:600;' }, w.demoPrompt || 'Tap a mood below to test the interactive sound & glow:'),
    el('div', { class: 'demo-pill-row' }, ['🔥 Excited', '💡 Curious', '🚀 Inspired'].map(m =>
      el('button', {
        type: 'button',
        class: `option-btn ${demoMood === m ? 'selected' : ''}`,
        onclick: () => { demoMood = m; playTap(soundOn()); render(); }
      }, m)
    )),
    demoMood ? el('p', { class: 'muted', style: 'margin:0.65rem 0 0; color:var(--cyan);' }, `Selected "${demoMood}" — tap "${w.buttonText || 'Start Survey →'}" above to begin!`) : null
  ]) : null;

  const stepsGrid = (w.showcaseMode !== false && w.highlights?.length) ? el('div', { class: 'demo-grid' }, [
    ...w.highlights.slice(0, 3).map((h, i) => el('div', { class: 'card demo-step-card' }, [
      el('div', { class: 'demo-step-num' }, `0${i + 1} / HIGHLIGHT`),
      el('strong', {}, h)
    ])),
    w.highlights.length < 3 ? el('div', { class: 'card demo-step-card' }, [
      el('div', { class: 'demo-step-num' }, 'QUESTIONS'),
      el('strong', {}, `${qCount} Quick Questions`)
    ]) : null
  ]) : (w.highlights?.length ? el('div', { class: 'highlight-pills' }, w.highlights.map(h => el('span', { class: 'highlight-pill' }, h))) : null);

  const adminLink = isKiosk ? null : el('p', { class: 'muted', style: 'text-align:center; margin-top:1.35rem;' },
    el('a', { href: `/admin.html?form=${encodeURIComponent(activeSlug())}`, class: 'muted' }, 'Organizer Admin Dashboard')
  );

  root.replaceChildren(...[topStrip, heroCard, resultsPeek, demoWidget, stepsGrid, adminLink].filter(Boolean));
}

function render() {
  if (!survey) return;
  if (survey.isDirectory) return renderDirectory();
  const exp = survey.experience || {};

  if (stage === 'done' && submittedState) {
    root.replaceChildren(...[
      el('div', { class: 'card', style: 'text-align:center; padding: 2.25rem 1.25rem; margin-top:1.25rem;' }, [
        renderBrandHeader(),
        el('h1', {}, exp.thankYouTitle || 'Thank You!'),
        el('p', { class: 'muted' }, submittedState.offline ? 'Wi-Fi is offline — saved safely and will sync automatically.' : (exp.thankYouMessage || 'Your response has been recorded.')),
        exp.boothBadge ? el('div', { class: 'badge ok', style: 'margin:0.85rem auto;' }, exp.boothBadge) : null,
        submittedState.countdown !== undefined
          ? el('div', { style: 'margin-top:0.75rem;' }, [el('span', { class: 'badge' }, `Next visitor in ${submittedState.countdown}s…`), el('div', { style: 'margin-top:0.75rem;' }, el('button', { class: 'sm', onclick: resetSurvey }, 'Done / Next Visitor'))])
          : el('div', { style: 'margin-top:1rem;' }, el('button', { class: 'primary', onclick: resetSurvey }, 'Back to Welcome'))
      ]),
      (!submittedState.offline && exp.showLiveResults) ? renderLiveResultsBlock(submittedState.liveResults) : null
    ].filter(Boolean));
    return;
  }

  if (stage === 'welcome' && survey.welcome?.enabled !== false) return renderWelcomeShowcase();

  const visibleQs = getVisibleQuestions(), requiredQs = visibleQs.filter(q => q.required);
  const doneReq = requiredQs.filter(isAnswered).length, pct = requiredQs.length ? Math.round((doneReq / requiredQs.length) * 100) : 100, pendingCount = getQueue().length;

  const qCards = visibleQs.map((q, idx) => {
    const children = [el('div', { class: 'row between' }, [el('strong', {}, `${idx + 1}. ${q.prompt}`), el('span', { class: 'muted' }, q.required ? 'Required' : 'Optional')])];
    if (q.type === 'single_choice') q.options.forEach(opt => children.push(el('button', { type: 'button', class: `option-btn ${answers[q.id] === opt ? 'selected' : ''}`, onclick: () => { answers[q.id] = opt; playTap(soundOn()); render(); } }, opt)));
    else if (q.type === 'rating_5') children.push(el('div', { class: 'rating-row' }, q.options.map(opt => el('button', { type: 'button', class: `option-btn ${answers[q.id] === opt ? 'selected' : ''}`, onclick: () => { answers[q.id] = opt; playTap(soundOn()); render(); } }, opt))));
    else if (q.type === 'multi_choice') {
      const sel = Array.isArray(answers[q.id]) ? answers[q.id] : [];
      q.options.forEach(opt => {
        const active = sel.includes(opt);
        children.push(el('button', { type: 'button', class: `option-btn ${active ? 'selected' : ''}`, onclick: () => { answers[q.id] = active ? sel.filter(x => x !== opt) : [...sel, opt]; playTap(soundOn()); render(); } }, `${active ? '☑ ' : '☐ '}${opt}`));
      });
    } else if (q.type === 'short_text') {
      const ta = el('textarea', { maxlength: '300', placeholder: 'Write a brief response (max 300 characters)…', oninput: e => { answers[q.id] = e.target.value; } });
      ta.value = answers[q.id] || ''; children.push(el('div', { style: 'margin-top:0.6rem;' }, ta));
    }
    return el('section', { class: 'card' }, children);
  });

  const makeSelect = (label, key, opts) => el('div', { style: 'flex:1; min-width:150px;' }, [
    el('label', { class: 'muted' }, label),
    el('select', { onchange: e => { demographics[key] = e.target.value; playTap(soundOn()); } }, opts.map(o => el('option', { value: o, selected: demographics[key] === o ? 'selected' : null }, o)))
  ]);

  const errorBanner = el('p', { style: 'color:#f43f5e; display:none;' });
  const submitBtn = el('button', {
    class: 'primary', style: 'width:100%; font-size:1.05rem;',
    onclick: async () => {
      const missing = getVisibleQuestions().find(q => q.required && !isAnswered(q));
      if (missing) { playError(soundOn()); errorBanner.textContent = `Please answer: "${missing.prompt}"`; errorBanner.style.display = 'block'; return; }
      submitBtn.disabled = true; submitBtn.textContent = 'Submitting…';
      try {
        const completionTime = Math.max(2, Math.min(600, Math.round((Date.now() - startTime) / 1000)));
        const res = await enqueueOrSend('/api/responses', { id: crypto.randomUUID(), form: activeSlug(), answers, demographics, metadata: { surveyVersion: survey.version, deviceType: getDeviceType(), completionTime } });
        playSuccess(soundOn());
        stage = 'done'; submittedState = { offline: res.offline, countdown: isKiosk ? (exp.showLiveResults ? 8 : 4) : undefined, liveResults: null }; render();
        if (!res.offline && exp.showLiveResults) {
          fetch(`/api/results?form=${encodeURIComponent(activeSlug())}`).then(r => r.ok ? r.json() : null).then(data => { if (stage === 'done' && submittedState) { submittedState.liveResults = data; render(); } }).catch(() => {});
        }
        if (isKiosk) {
          const t = setInterval(() => {
            if (!submittedState || stage !== 'done') return clearInterval(t);
            submittedState.countdown -= 1;
            if (submittedState.countdown <= 0) { clearInterval(t); resetSurvey(); } else render();
          }, 1000);
        }
      } catch (err) {
        playError(soundOn());
        errorBanner.textContent = err.message; errorBanner.style.display = 'block';
        submitBtn.disabled = false; submitBtn.textContent = 'Submit Survey';
      }
    }
  }, 'Submit Survey');

  root.replaceChildren(...[
    el('div', { class: 'sticky-bar' }, [
      el('div', { class: 'row between' }, [
        el('span', { class: `badge ${navigator.onLine ? 'ok' : 'warn'}` }, navigator.onLine ? (pendingCount ? `Syncing ${pendingCount}…` : '● Online') : '● Offline Queue Active'),
        el('div', { class: 'row', style: 'gap:0.45rem;' }, [
          soundToggleBtn(),
          isKiosk ? el('span', { class: 'badge' }, 'Kiosk Mode') : el('span', { class: 'muted' }, `${doneReq}/${requiredQs.length} required`)
        ])
      ]),
      el('div', { class: 'progress-track' }, el('div', { class: 'progress-fill', style: `width:${pct}%` }))
    ]),
    el('div', { class: 'card' }, [
      renderBrandHeader(),
      el('div', { class: 'row between' }, [el('h1', {}, survey.title), survey.welcome?.enabled !== false ? el('button', { class: 'sm', onclick: () => { playTap(soundOn()); stage = 'welcome'; render(); } }, '← Welcome') : null]),
      el('p', { class: 'muted' }, survey.subtitle)
    ]),
    ...qCards,
    el('section', { class: 'card' }, [
      el('h3', {}, 'Optional Demographics'),
      el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [
        makeSelect('Age Group', 'ageGroup', ['Skipped', 'Under 18', '18–24', '25–34', '35–49', '50+']),
        makeSelect('Gender', 'gender', ['Skipped', 'Female', 'Male', 'Non-binary', 'Prefer not to say']),
        makeSelect('Background', 'occupation', ['Skipped', 'Student', 'Educator', 'Athlete', 'Professional', 'Other'])
      ])
    ]),
    errorBanner, submitBtn,
    isKiosk ? null : el('p', { class: 'muted', style: 'text-align:center; margin-top:1.5rem;' }, el('a', { href: `/admin.html?form=${encodeURIComponent(activeSlug())}`, class: 'muted' }, 'Organizer Admin Dashboard'))
  ].filter(Boolean));
}

window.addEventListener('online', () => flushQueue().then(render));
window.addEventListener('offline', render);
flushQueue();
loadSurvey();