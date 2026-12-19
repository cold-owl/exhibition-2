import { uid, el, applyTheme, getDeviceType, getDeviceId, getQueue, enqueueOrSend, flushQueue } from '../shared/dom.js';
import { isMuted, toggleMute, playTap, playStart, playSuccess, playError } from '../shared/sound.js';
import {
  launchConfetti,
  initCoolEffects,
  pulseScene,
  setSceneProgress,
  celebrateScene,
  syncSceneTheme,
  triggerHaptic
} from '../shared/effects.js';

const params = new URLSearchParams(location.search);
const explicitForm = (params.get('form') || params.get('org') || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
const isKiosk = params.get('kiosk') === '1';
const CACHE_SURVEY_KEY = `exhibition_form_cache_${explicitForm || '__home__'}`;
const root = document.getElementById('app');

let survey = null, stage = 'welcome', answers = {}, demographics = { ageGroup: 'Skipped', gender: 'Skipped', occupation: 'Skipped' };
let startTime = Date.now(), submittedState = null, demoMood = '', welcomeResults = null, showWelcomeResults = false;
let surveyDom = null;

const activeSlug = () => survey?.form?.slug || explicitForm || 'default';
const soundOn = () => survey?.experience?.soundEnabled !== false;
const votedKey = () => `exhibition_voted_${activeSlug()}`;

function applyAndSyncTheme(exp) {
  applyTheme(exp);
  syncSceneTheme();
}

function hasAlreadyVoted() {
  if (isKiosk || !survey?.experience?.limitOnePerDevice) return false;
  try {
    const v = JSON.parse(localStorage.getItem(votedKey()) || 'null');
    return Boolean(v && v.version === survey.version);
  } catch { return false; }
}

function getVisibleSet() {
  const visibleMap = new Map();
  if (!survey || survey.isDirectory) return visibleMap;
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
    if (!show) delete answers[q.id];
  }
  return visibleMap;
}

function beginSurvey() {
  playStart(soundOn());
  pulseScene(0.95);
  triggerHaptic(12);
  stage = 'survey'; startTime = Date.now(); showWelcomeResults = false; surveyDom = null;
  enqueueOrSend('/api/starts', { id: uid(), form: activeSlug(), surveyVersion: survey.version, deviceType: getDeviceType() }).catch(() => {});
  render(); window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadSurvey() {
  try {
    const cached = localStorage.getItem(CACHE_SURVEY_KEY);
    if (cached) {
      survey = JSON.parse(cached);
      applyAndSyncTheme(survey.experience);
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
    if (fresh.isDirectory) {
      applyAndSyncTheme({ themePreset: 'cyber' });
      document.title = fresh.directory?.hubTitle || 'Exhibition Portal';
      render();
      return;
    }
    applyAndSyncTheme(survey.experience);
    document.title = survey.form?.name || survey.title || 'Exhibition Survey';
    if (prevVersion && prevVersion !== fresh.version) { answers = {}; surveyDom = null; }
    if (stage === 'welcome' && fresh.welcome?.enabled === false && !hasAlreadyVoted()) { beginSurvey(); return; }
    if (stage !== 'done' && !surveyDom) render();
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
  submittedState = null; demoMood = ''; showWelcomeResults = false; surveyDom = null;
  setSceneProgress(0);
  pulseScene(0.5);
  if (survey?.welcome?.enabled !== false) { stage = 'welcome'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  else beginSurvey();
}

function makeSoundBtn() {
  if (!soundOn()) return null;
  const btn = el('button', { type: 'button', class: 'sm' }, isMuted() ? '🔇 Muted' : '🔊 Sound');
  btn.onclick = () => {
    const nowMuted = toggleMute();
    btn.textContent = nowMuted ? '🔇 Muted' : '🔊 Sound';
    pulseScene(0.45);
    if (!nowMuted) playTap(true);
  };
  return btn;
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
  setSceneProgress(0.2);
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
  const liveCount = survey.totalResponses ?? 0, qCount = survey.questions?.length || 0;
  setSceneProgress(0);

  const topStrip = el('div', { class: 'welcome-top-bar anim-in', style: '--i:0' }, [
    w.showLiveCount !== false ? el('span', { class: 'badge ok' }, [el('span', { class: 'live-dot' }), `LIVE • ${liveCount} Responses`]) : el('span', {}),
    makeSoundBtn()
  ]);

  const peekHost = el('div');
  const peekBtn = exp.showLiveResults ? el('button', {
    type: 'button',
    onclick: () => {
      playTap(soundOn());
      pulseScene(0.65);
      triggerHaptic(8);
      showWelcomeResults = !showWelcomeResults;
      peekBtn.textContent = showWelcomeResults ? 'Hide Live Poll' : '📊 Live Poll Peek';
      if (!showWelcomeResults) { peekHost.replaceChildren(); return; }
      peekHost.replaceChildren(renderLiveResultsBlock(welcomeResults));
      if (!welcomeResults) {
        fetch(`/api/results?form=${encodeURIComponent(activeSlug())}`).then(r => r.ok ? r.json() : null).then(d => {
          welcomeResults = d;
          if (showWelcomeResults) peekHost.replaceChildren(...[renderLiveResultsBlock(d)].filter(Boolean));
        }).catch(() => {});
      }
    }
  }, '📊 Live Poll Peek') : null;

  const heroCard = el('section', { class: 'card welcome-hero anim-in', style: '--i:1' }, [
    renderBrandHeader(),
    w.badge ? el('div', { class: 'welcome-badge' }, w.badge) : null,
    el('h1', {}, w.headline || survey.title),
    w.description ? el('p', { class: 'welcome-desc' }, w.description) : null,
    el('div', { class: 'hero-actions' }, [
      el('button', { class: 'primary welcome-cta', onclick: beginSurvey }, w.buttonText || 'Start Survey →'),
      peekBtn
    ]),
    w.footerNote ? el('p', { class: 'muted', style: 'margin-top:1rem;' }, w.footerNote) : null
  ]);

  const demoStatus = el('p', { class: 'muted', style: 'margin:0.65rem 0 0; color:var(--cyan); display:none;' });
  const moods = ['🔥 Excited', '💡 Curious', '🚀 Inspired'];
  const demoBtns = moods.map(m => el('button', {
    type: 'button',
    class: `option-btn ${demoMood === m ? 'selected' : ''}`,
    onclick: () => {
      demoMood = m;
      playTap(soundOn());
      pulseScene(0.85);
      triggerHaptic(10);
      demoBtns.forEach((btn, idx) => btn.classList.toggle('selected', moods[idx] === m));
      demoStatus.textContent = `Selected "${m}" — tap "${w.buttonText || 'Start Survey →'}" above to begin!`;
      demoStatus.style.display = 'block';
    }
  }, m));

  const demoWidget = (w.showcaseMode !== false && w.showDemoCard !== false) ? el('div', { class: 'demo-box anim-in', style: '--i:2' }, [
    el('div', { class: 'muted', style: 'font-weight:600;' }, w.demoPrompt || 'Tap a mood below to test the interactive sound & glow:'),
    el('div', { class: 'demo-pill-row' }, demoBtns),
    demoStatus
  ]) : null;

  const stepsGrid = (w.showcaseMode !== false && w.highlights?.length) ? el('div', { class: 'demo-grid' }, [
    ...w.highlights.slice(0, 3).map((h, i) => el('div', { class: 'card demo-step-card anim-in', style: `--i:${i + 3}` }, [
      el('div', { class: 'demo-step-num' }, `0${i + 1} / HIGHLIGHT`),
      el('strong', {}, h)
    ])),
    w.highlights.length < 3 ? el('div', { class: 'card demo-step-card anim-in', style: `--i:${w.highlights.length + 3}` }, [
      el('div', { class: 'demo-step-num' }, 'QUESTIONS'),
      el('strong', {}, `${qCount} Quick Questions`)
    ]) : null
  ]) : (w.highlights?.length ? el('div', { class: 'highlight-pills anim-in', style: '--i:3' }, w.highlights.map(h => el('span', { class: 'highlight-pill' }, h))) : null);

  const adminLink = isKiosk ? null : el('p', { class: 'muted', style: 'text-align:center; margin-top:1.35rem;' },
    el('a', { href: `/admin.html?form=${encodeURIComponent(activeSlug())}`, class: 'muted' }, 'Organizer Admin Dashboard')
  );

  root.replaceChildren(...[topStrip, heroCard, peekHost, demoWidget, stepsGrid, adminLink].filter(Boolean));
}

function updateSurveyUI() {
  if (!surveyDom) return;
  const visibleMap = getVisibleSet();
  let visibleNum = 0, reqTotal = 0, reqDone = 0;

  for (const item of surveyDom.items) {
    const show = visibleMap.get(item.q.id) !== false;
    item.card.style.display = show ? '' : 'none';
    if (!show) continue;
    visibleNum += 1;
    item.titleEl.textContent = `${visibleNum}. ${item.q.prompt}`;
    if (item.q.required) { reqTotal += 1; if (isAnswered(item.q)) reqDone += 1; }

    if (item.q.type === 'single_choice' || item.q.type === 'rating_5') {
      for (const [opt, btn] of item.btnEntries) btn.classList.toggle('selected', answers[item.q.id] === opt);
    } else if (item.q.type === 'multi_choice') {
      const sel = Array.isArray(answers[item.q.id]) ? answers[item.q.id] : [];
      for (const [opt, btn] of item.btnEntries) {
        const active = sel.includes(opt);
        btn.classList.toggle('selected', active);
        btn.textContent = `${active ? '☑ ' : '☐ '}${opt}`;
      }
    }
  }

  const pct = reqTotal ? Math.round((reqDone / reqTotal) * 100) : 100;
  surveyDom.progressFill.style.width = `${pct}%`;
  if (surveyDom.progressLabel) surveyDom.progressLabel.textContent = `${reqDone}/${reqTotal} required`;
  setSceneProgress(pct / 100);
}

function renderSurveyScreen() {
  const pendingCount = getQueue().length;
  const progressFill = el('div', { class: 'progress-fill', style: 'width:0%' });
  const progressLabel = isKiosk ? null : el('span', { class: 'muted' }, '0/0 required');

  const items = survey.questions.map(q => {
    const titleEl = el('strong', {}, q.prompt);
    const children = [el('div', { class: 'row between' }, [titleEl, el('span', { class: 'muted' }, q.required ? 'Required' : 'Optional')])];
    const btnEntries = [];

    if (q.type === 'single_choice') {
      q.options.forEach(opt => {
        const b = el('button', {
          type: 'button',
          class: 'option-btn',
          onclick: () => {
            answers[q.id] = opt;
            playTap(soundOn());
            pulseScene(0.85);
            triggerHaptic(10);
            updateSurveyUI();
          }
        }, opt);
        btnEntries.push([opt, b]); children.push(b);
      });
    } else if (q.type === 'rating_5') {
      const row = el('div', { class: 'rating-row' });
      q.options.forEach(opt => {
        const b = el('button', {
          type: 'button',
          class: 'option-btn',
          onclick: () => {
            answers[q.id] = opt;
            playTap(soundOn());
            pulseScene(0.9);
            triggerHaptic(10);
            updateSurveyUI();
          }
        }, opt);
        btnEntries.push([opt, b]); row.appendChild(b);
      });
      children.push(row);
    } else if (q.type === 'multi_choice') {
      q.options.forEach(opt => {
        const b = el('button', {
          type: 'button', class: 'option-btn',
          onclick: () => {
            const sel = Array.isArray(answers[q.id]) ? answers[q.id] : [];
            answers[q.id] = sel.includes(opt) ? sel.filter(x => x !== opt) : [...sel, opt];
            playTap(soundOn());
            pulseScene(0.85);
            triggerHaptic(10);
            updateSurveyUI();
          }
        }, `☐ ${opt}`);
        btnEntries.push([opt, b]); children.push(b);
      });
    } else if (q.type === 'short_text') {
      const ta = el('textarea', {
        maxlength: '300',
        placeholder: 'Write a brief response (max 300 characters)…',
        oninput: e => {
          const hadText = Boolean(answers[q.id]?.trim());
          answers[q.id] = e.target.value;
          const hasText = Boolean(e.target.value.trim());
          if (hadText !== hasText) {
            pulseScene(0.45);
            updateSurveyUI();
          }
        }
      });
      ta.value = answers[q.id] || '';
      children.push(el('div', { style: 'margin-top:0.6rem;' }, ta));
    }

    return { q, card: el('section', { class: 'card' }, children), titleEl, btnEntries };
  });

  surveyDom = { items, progressFill, progressLabel };

  const makeSelect = (label, key, opts) => el('div', { style: 'flex:1; min-width:150px;' }, [
    el('label', { class: 'muted' }, label),
    el('select', {
      onchange: e => {
        demographics[key] = e.target.value;
        playTap(soundOn());
        pulseScene(0.55);
        triggerHaptic(8);
      }
    }, opts.map(o => el('option', { value: o, selected: demographics[key] === o ? 'selected' : null }, o)))
  ]);

  const errorBanner = el('p', { style: 'color:#f43f5e; display:none;' });
  const submitBtn = el('button', {
    class: 'primary', style: 'width:100%; font-size:1.05rem;',
    onclick: async () => {
      const visibleMap = getVisibleSet();
      const missingItem = items.find(it => visibleMap.get(it.q.id) && it.q.required && !isAnswered(it.q));
      if (missingItem) {
        pulseScene(0.4);
        triggerHaptic([15, 30, 15]);
        playError(soundOn());
        errorBanner.textContent = `Please answer: "${missingItem.q.prompt}"`;
        errorBanner.style.display = 'block';
        missingItem.card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      submitBtn.disabled = true; submitBtn.textContent = 'Submitting…';
      try {
        const completionTime = Math.max(2, Math.min(600, Math.round((Date.now() - startTime) / 1000)));
        const res = await enqueueOrSend('/api/responses', {
          id: uid(), form: activeSlug(), answers, demographics,
          deviceId: getDeviceId(), isKiosk,
          metadata: { surveyVersion: survey.version, deviceType: getDeviceType(), completionTime }
        });
        launchConfetti();
        celebrateScene();
        triggerHaptic(24);
        playSuccess(soundOn());
        if (!isKiosk) localStorage.setItem(votedKey(), JSON.stringify({ version: survey.version, at: Date.now() }));
        surveyDom = null; stage = 'done';
        submittedState = { offline: res.offline, countdown: isKiosk ? (survey.experience?.showLiveResults ? 8 : 4) : undefined, liveResults: null };
        render();
        if (!res.offline && survey.experience?.showLiveResults) {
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
        pulseScene(0.4);
        triggerHaptic([15, 30, 15]);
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
        el('div', { class: 'row', style: 'gap:0.45rem;' }, [makeSoundBtn(), isKiosk ? el('span', { class: 'badge' }, 'Kiosk Mode') : progressLabel])
      ]),
      el('div', { class: 'progress-track' }, progressFill)
    ]),
    el('div', { class: 'card' }, [
      renderBrandHeader(),
      el('div', { class: 'row between' }, [
        el('h1', {}, survey.title),
        survey.welcome?.enabled !== false ? el('button', {
          class: 'sm',
          onclick: () => {
            playTap(soundOn());
            pulseScene(0.5);
            setSceneProgress(0);
            surveyDom = null;
            stage = 'welcome';
            render();
          }
        }, '← Welcome') : null
      ]),
      el('p', { class: 'muted' }, survey.subtitle)
    ]),
    ...items.map(it => it.card),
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

  updateSurveyUI();
}

function render() {
  if (!survey) return;
  if (survey.isDirectory) return renderDirectory();
  const exp = survey.experience || {};

  if (stage !== 'done' && hasAlreadyVoted()) {
    setSceneProgress(1);
    const resultsBox = el('div');
    if (exp.showLiveResults) {
      resultsBox.appendChild(renderLiveResultsBlock(welcomeResults));
      if (!welcomeResults) {
        fetch(`/api/results?form=${encodeURIComponent(activeSlug())}`).then(r => r.ok ? r.json() : null).then(d => {
          welcomeResults = d;
          resultsBox.replaceChildren(...[renderLiveResultsBlock(d)].filter(Boolean));
        }).catch(() => {});
      }
    }
    root.replaceChildren(...[
      el('div', { class: 'card', style: 'text-align:center; padding: 2.25rem 1.25rem; margin-top:1.25rem;' }, [
        renderBrandHeader(),
        el('div', { class: 'welcome-badge' }, 'ALREADY SUBMITTED'),
        el('h1', {}, exp.thankYouTitle || 'Thank You!'),
        el('p', { class: 'muted' }, 'You have already submitted a response for this form from this device.'),
        exp.boothBadge ? el('div', { class: 'badge ok', style: 'margin:0.85rem auto;' }, exp.boothBadge) : null
      ]),
      exp.showLiveResults ? resultsBox : null,
      el('p', { class: 'muted', style: 'text-align:center; margin-top:1.25rem;' }, el('a', { href: `/admin.html?form=${encodeURIComponent(activeSlug())}`, class: 'muted' }, 'Organizer Admin Dashboard'))
    ].filter(Boolean));
    return;
  }

  if (stage === 'done' && submittedState) {
    setSceneProgress(1);
    const canSubmitAnother = isKiosk || !exp.limitOnePerDevice;
    root.replaceChildren(...[
      el('div', { class: 'card', style: 'text-align:center; padding: 2.25rem 1.25rem; margin-top:1.25rem;' }, [
        renderBrandHeader(),
        el('h1', {}, exp.thankYouTitle || 'Thank You!'),
        el('p', { class: 'muted' }, submittedState.offline ? 'Wi-Fi is offline — saved safely and will sync automatically.' : (exp.thankYouMessage || 'Your response has been recorded.')),
        exp.boothBadge ? el('div', { class: 'badge ok', style: 'margin:0.85rem auto;' }, exp.boothBadge) : null,
        submittedState.countdown !== undefined
          ? el('div', { style: 'margin-top:0.75rem;' }, [el('span', { class: 'badge' }, `Next visitor in ${submittedState.countdown}s…`), el('div', { style: 'margin-top:0.75rem;' }, el('button', { class: 'sm', onclick: resetSurvey }, 'Done / Next Visitor'))])
          : (canSubmitAnother ? el('div', { style: 'margin-top:1rem;' }, el('button', { class: 'primary', onclick: resetSurvey }, 'Back to Welcome')) : null)
      ]),
      (!submittedState.offline && exp.showLiveResults) ? renderLiveResultsBlock(submittedState.liveResults) : null
    ].filter(Boolean));
    return;
  }

  if (stage === 'welcome' && survey.welcome?.enabled !== false) return renderWelcomeShowcase();
  renderSurveyScreen();
}

window.addEventListener('online', () => { flushQueue(); if (stage === 'survey' && surveyDom) renderSurveyScreen(); });
window.addEventListener('offline', () => { if (stage === 'survey' && surveyDom) renderSurveyScreen(); });
flushQueue();
initCoolEffects();
loadSurvey();