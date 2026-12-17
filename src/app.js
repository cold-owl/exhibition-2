const CACHE_SURVEY_KEY = 'exhibition_survey_cache';
const QUEUE_KEY = 'exhibition_offline_queue';

const isKiosk = new URLSearchParams(location.search).get('kiosk') === '1';
const root = document.getElementById('app');

let survey = null;
let answers = {};
let demographics = { ageGroup: 'Skipped', gender: 'Skipped', occupation: 'Skipped' };
let startTime = Date.now();
let flushing = false;
let submittedState = null;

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
      throw new Error(err.error || 'Validation failed');
    }
    throw new Error('Server unavailable');
  } catch (err) {
    if (err.message && !err.message.includes('fetch') && !err.message.includes('unavailable') && navigator.onLine) {
      throw err; // Real validation error from server
    }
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
    let q = getQueue();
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

async function loadSurvey() {
  const cached = localStorage.getItem(CACHE_SURVEY_KEY);
  if (cached) {
    survey = JSON.parse(cached);
    render();
  }
  try {
    const res = await fetch('/api/survey');
    if (res.ok) {
      survey = await res.json();
      localStorage.setItem(CACHE_SURVEY_KEY, JSON.stringify(survey));
      if (!submittedState) render();
    }
  } catch {
    if (!survey) renderError('Unable to load survey offline. Please connect once to cache.');
  }
  enqueueOrSend('/api/starts', { id: crypto.randomUUID(), deviceType: getDeviceType() }).catch(() => {});
}

function renderError(msg) {
  root.replaceChildren(el('div', { class: 'card' }, [el('h2', {}, 'Notice'), el('p', { class: 'muted' }, msg)]));
}

function isAnswered(q) {
  const v = answers[q.id];
  if (q.type === 'multi_choice') return Array.isArray(v) && v.length > 0;
  return typeof v === 'string' && v.trim().length > 0;
}

function resetSurvey() {
  answers = {};
  demographics = { ageGroup: 'Skipped', gender: 'Skipped', occupation: 'Skipped' };
  startTime = Date.now();
  submittedState = null;
  enqueueOrSend('/api/starts', { id: crypto.randomUUID(), deviceType: getDeviceType() }).catch(() => {});
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function render() {
  if (!survey) return;

  if (submittedState) {
    const card = el('div', { class: 'card', style: 'text-align:center; padding: 2rem 1.25rem;' }, [
      el('h1', {}, 'Thank You!'),
      el('p', { class: 'muted' }, submittedState.offline
        ? 'Wi-Fi is offline — your response is saved safely and will sync automatically when connected.'
        : 'Your response has been recorded for the exhibition.'),
      submittedState.countdown !== undefined
        ? el('p', { class: 'badge ok', style: 'margin:1rem auto;' }, `Next visitor in ${submittedState.countdown}s…`)
        : el('button', { class: 'primary', style: 'margin-top:1rem;', onclick: resetSurvey }, 'Submit Another Response')
    ]);
    root.replaceChildren(card);
    return;
  }

  const requiredQs = survey.questions.filter(q => q.required);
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
    el('h1', {}, survey.title),
    el('p', { class: 'muted' }, survey.subtitle)
  ]);

  const qCards = survey.questions.map((q, idx) => {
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
          onclick: () => {
            answers[q.id] = active ? sel.filter(x => x !== opt) : [...sel, opt];
            render();
          }
        }, `${active ? '☑ ' : '☐ '}${opt}`));
      });
    } else if (q.type === 'short_text') {
      const ta = el('textarea', {
        maxlength: '300',
        placeholder: 'Write a brief response (max 300 characters)…',
        oninput: e => { answers[q.id] = e.target.value; }
      });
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

  const errorBanner = el('p', { id: 'submit-err', style: 'color:#fca5a5; display:none;' });
  const submitBtn = el('button', {
    class: 'primary',
    style: 'width:100%; font-size:1.05rem;',
    onclick: async () => {
      const missing = survey.questions.find(q => q.required && !isAnswered(q));
      if (missing) {
        errorBanner.textContent = `Please answer: "${missing.prompt}"`;
        errorBanner.style.display = 'block';
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = 'Submitting…';
      try {
        const completionTime = Math.max(2, Math.min(600, Math.round((Date.now() - startTime) / 1000)));
        const res = await enqueueOrSend('/api/responses', {
          id: crypto.randomUUID(),
          answers,
          demographics,
          metadata: { surveyVersion: survey.version, deviceType: getDeviceType(), completionTime }
        });
        submittedState = { offline: res.offline, countdown: isKiosk ? 4 : undefined };
        render();
        if (isKiosk) {
          const timer = setInterval(() => {
            if (!submittedState) return clearInterval(timer);
            submittedState.countdown -= 1;
            if (submittedState.countdown <= 0) {
              clearInterval(timer);
              resetSurvey();
            } else {
              render();
            }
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

  const footer = isKiosk ? null : el('p', { class: 'muted', style: 'text-align:center; margin-top:1.5rem;' },
    el('a', { href: '/admin.html', class: 'muted' }, 'Organizer Admin Dashboard')
  );

  root.replaceChildren(header, intro, ...qCards, demoCard, errorBanner, submitBtn, footer);
}

window.addEventListener('online', () => { flushQueue().then(render); });
window.addEventListener('offline', render);
flushQueue();
loadSurvey();