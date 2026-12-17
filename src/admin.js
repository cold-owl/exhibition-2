import QRCode from 'qrcode';

const root = document.getElementById('admin-app');

let authed = false;
let tab = 'analytics'; // 'analytics' | 'welcome' | 'builder' | 'tools'
let stats = null;
let draftSurvey = null;
let draftWelcome = null;
let versionFilter = '';
let paused = false;
let qrModalMode = null; // null | 'visitor' | 'kiosk'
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

async function fetchStats() {
  const q = versionFilter ? `?version=${encodeURIComponent(versionFilter)}` : '';
  const res = await fetch(`/api/admin/stats${q}`);
  if (res.status === 401) {
    authed = false;
    render();
    return;
  }
  if (!res.ok) return;
  authed = true;
  stats = await res.json();
  if (!draftSurvey) draftSurvey = structuredClone(stats.latestSurvey);
  if (!draftWelcome) draftWelcome = structuredClone(stats.welcome);
  render();
}

function aggLookup(metric, option) {
  const found = stats.aggregates.find(a => a.metric_key === metric && a.option_key === option);
  return found ? found.count : 0;
}

async function resetAllData() {
  if (!confirm('Reset all responses, QR starts, and chart counts to 0?\n\nYour welcome screen and questions will stay intact.')) return;
  const res = await fetch('/api/admin/responses', { method: 'DELETE' });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    statusMsg = `Error: ${d.error || 'Could not reset data'}`;
    render();
    return;
  }
  statusMsg = 'All responses and counts reset to 0 — ready to start collecting again!';
  await fetchStats();
}

function resetBuilderToDefault() {
  if (!confirm('Replace your current draft with the original 5 Sports & Society questions?')) return;
  draftSurvey = {
    ...draftSurvey,
    title: 'Sports & Society Exhibition Survey',
    subtitle: 'Share your thoughts in under 60 seconds',
    questions: [
      { id: 'q_interest', order: 1, active: true, type: 'single_choice', required: true, prompt: 'Do you follow or play any sport regularly?', options: ['Yes', 'No', 'Not Sure'] },
      { id: 'q_impact', order: 2, active: true, type: 'single_choice', required: true, prompt: 'What is the biggest impact of sports on society?', options: ['Health & Fitness', 'National Pride', 'Jobs & Economy', 'Entertainment'] },
      { id: 'q_schools', order: 3, active: true, type: 'single_choice', required: true, prompt: 'Should schools dedicate more time to sports?', options: ['Yes', 'No', 'Maybe'] },
      { id: 'q_support', order: 4, active: true, type: 'single_choice', required: true, prompt: 'Who do you most enjoy cheering for?', options: ['My Country', 'My State/Region', 'Favorite Players', 'Family/Friends Support It'] },
      { id: 'q_inspire', order: 5, active: true, type: 'single_choice', required: true, prompt: 'Has a sporting event ever inspired you to get active?', options: ['Yes', 'No', 'Sometimes'] }
    ]
  };
  statusMsg = 'Default questions loaded — click "Publish Survey" to make them live.';
  render();
}

function renderLogin() {
  const pw = el('input', { type: 'password', placeholder: 'Admin Password', autocomplete: 'current-password' });
  const err = el('p', { style: 'color:#fda4af; display:none;' });
  const form = el('form', {
    class: 'card',
    style: 'max-width:420px; margin: 4rem auto;',
    onsubmit: async e => {
      e.preventDefault();
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pw.value })
      });
      if (res.ok) {
        draftSurvey = null;
        draftWelcome = null;
        await fetchStats();
      } else {
        const d = await res.json().catch(() => ({}));
        err.textContent = d.error || 'Invalid password';
        err.style.display = 'block';
      }
    }
  }, [
    el('h1', {}, 'Organizer Login'),
    el('p', { class: 'muted' }, 'Sign in to customize your welcome page, questions, and live analytics.'),
    pw,
    err,
    el('button', { type: 'submit', class: 'primary', style: 'width:100%; margin-top:0.85rem;' }, 'Sign In')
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
        items.length
          ? el('div', {}, items.map(it => el('p', { style: 'border-bottom:1px solid var(--border); padding-bottom:0.4rem;' }, `"${it.text}"`)))
          : el('p', { class: 'muted' }, 'No text responses yet.')
      ]);
    }

    const counts = q.options.map(opt => ({ opt, count: aggLookup(q.id, opt) }));
    const denom = q.type === 'multi_choice'
      ? Math.max(1, totalResp)
      : Math.max(1, counts.reduce((s, c) => s + c.count, 0));

    let extraBadge = null;
    if (q.type === 'rating_5') {
      const sum = counts.reduce((s, c) => s + Number(c.opt) * c.count, 0);
      const n = counts.reduce((s, c) => s + c.count, 0);
      extraBadge = el('span', { class: 'badge ok' }, `Avg: ${n ? (sum / n).toFixed(2) : '0.00'} / 5`);
    }

    return el('div', { class: 'card' }, [
      el('div', { class: 'row between' }, [
        el('h3', {}, `${idx + 1}. ${q.prompt}${q.active ? '' : ' (Archived)'}`),
        extraBadge
      ]),
      ...counts.map(c => {
        const pct = Math.round((c.count / denom) * 100);
        return el('div', { class: 'bar-row' }, [
          el('div', { class: 'row between' }, [el('span', {}, c.opt), el('span', { class: 'muted' }, `${c.count} (${pct}%)`)]),
          el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: `width:${pct}%` }))
        ]);
      })
    ]);
  });

  const makeBreakdownCard = (title, metric, opts) => el('div', { class: 'card' }, [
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

  const devCard = makeBreakdownCard('Devices', 'device', ['Mobile', 'Tablet', 'Desktop']);
  const ageCard = makeBreakdownCard('Age Groups', 'demo.ageGroup', ['Under 18', '18–24', '25–34', '35–49', '50+', 'Skipped']);
  const genderCard = makeBreakdownCard('Gender', 'demo.gender', ['Female', 'Male', 'Non-binary', 'Prefer not to say', 'Skipped']);

  return el('div', {}, [kpis, el('div', { class: 'grid-2' }, [...cards, devCard, ageCard, genderCard])]);
}

function renderWelcomeEditor() {
  const previewHost = el('div', { class: 'preview-frame' });

  const updatePreview = () => {
    if (!draftWelcome.enabled) {
      previewHost.replaceChildren(el('div', { class: 'card' }, [
        el('h3', {}, 'Welcome Page Disabled'),
        el('p', { class: 'muted' }, 'Visitors will go directly to Question 1 when scanning the QR code.')
      ]));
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
    const inp = isArea
      ? el('textarea', { oninput: e => { onInput(e.target.value); updatePreview(); } })
      : el('input', { type: 'text', value: val || '', oninput: e => { onInput(e.target.value); updatePreview(); } });
    if (isArea) inp.value = val || '';
    return el('div', { style: 'margin-top:0.65rem;' }, [el('label', { class: 'muted' }, label), inp]);
  };

  while ((draftWelcome.highlights || []).length < 3) {
    (draftWelcome.highlights ||= []).push('');
  }

  updatePreview();

  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('div', { class: 'row between' }, [
        el('h3', {}, 'Welcome Page Settings'),
        el('button', {
          class: `sm ${draftWelcome.enabled ? 'primary' : ''}`,
          onclick: () => { draftWelcome.enabled = !draftWelcome.enabled; render(); }
        }, draftWelcome.enabled ? 'Welcome Page: ON' : 'Welcome Page: OFF')
      ]),
      field('Top Badge', draftWelcome.badge, v => { draftWelcome.badge = v; }),
      field('Main Headline', draftWelcome.headline, v => { draftWelcome.headline = v; }),
      field('Welcome Message', draftWelcome.description, v => { draftWelcome.description = v; }, true),
      el('label', { class: 'muted', style: 'display:block; margin-top:0.75rem;' }, 'Highlight Pills (up to 3)'),
      ...draftWelcome.highlights.slice(0, 3).map((h, i) =>
        el('input', {
          type: 'text',
          style: 'margin-top:0.4rem;',
          placeholder: `Highlight ${i + 1} (e.g. ⚡ Under 60 seconds)`,
          value: h,
          oninput: e => { draftWelcome.highlights[i] = e.target.value; updatePreview(); }
        })
      ),
      field('Start Button Text', draftWelcome.buttonText, v => { draftWelcome.buttonText = v; }),
      field('Small Note Below Button', draftWelcome.footerNote, v => { draftWelcome.footerNote = v; }),
      el('div', { class: 'row', style: 'margin-top:1rem;' }, [
        el('button', {
          class: 'primary',
          onclick: async () => {
            const res = await fetch('/api/admin/welcome', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(draftWelcome)
            });
            const d = await res.json().catch(() => ({}));
            if (!res.ok) {
              statusMsg = `Error: ${d.error || 'Could not save welcome page'}`;
            } else {
              draftWelcome = structuredClone(d.welcome);
              statusMsg = 'Welcome page updated live!';
              await fetchStats();
              return;
            }
            render();
          }
        }, 'Save Welcome Page'),
        el('button', {
          class: 'sm',
          onclick: () => {
            draftWelcome = {
              enabled: true,
              badge: 'INTERACTIVE EXHIBITION',
              headline: 'Sports & Society Exhibition',
              description: 'Share your perspective in under 60 seconds and watch our live exhibition insights update in real time.',
              highlights: ['⚡ Under 60 seconds', '🔒 100% Anonymous', '📊 Live Wall Results'],
              buttonText: 'Start Survey →',
              footerNote: 'Tap above to begin'
            };
            render();
          }
        }, 'Reset Defaults')
      ])
    ]),
    el('div', {}, [
      el('h3', {}, 'Live Welcome Preview'),
      previewHost
    ])
  ]);
}

function renderBuilder() {
  const titleIn = el('input', { type: 'text', value: draftSurvey.title, oninput: e => { draftSurvey.title = e.target.value; updatePreview(); } });
  const subIn = el('input', { type: 'text', value: draftSurvey.subtitle, oninput: e => { draftSurvey.subtitle = e.target.value; updatePreview(); } });

  const qEditors = draftSurvey.questions.map((q, idx) => {
    const promptIn = el('input', {
      type: 'text',
      value: q.prompt,
      placeholder: 'Enter question prompt…',
      oninput: e => { q.prompt = e.target.value; updatePreview(); }
    });

    const typeSel = el('select', {
      onchange: e => {
        q.type = e.target.value;
        if (q.type === 'rating_5') q.options = ['1', '2', '3', '4', '5'];
        else if (q.type !== 'short_text' && (!q.options || q.options.length < 2)) q.options = ['Option 1', 'Option 2'];
        render();
      }
    }, [
      ['single_choice', 'Single Choice'],
      ['multi_choice', 'Multiple Choice'],
      ['rating_5', 'Rating (1–5)'],
      ['short_text', 'Short Text']
    ].map(([val, lbl]) => el('option', { value: val, selected: q.type === val ? 'selected' : null }, lbl)));

    const optsSection = (q.type === 'single_choice' || q.type === 'multi_choice')
      ? el('div', { style: 'margin-top:0.65rem;' }, [
          ...q.options.map((opt, oIdx) => el('div', { class: 'row', style: 'margin-top:0.4rem;' }, [
            el('input', {
              type: 'text',
              style: 'flex:1;',
              value: opt,
              oninput: e => { q.options[oIdx] = e.target.value; updatePreview(); }
            }),
            el('button', {
              class: 'sm danger',
              disabled: q.options.length <= 2 ? 'disabled' : null,
              onclick: () => { q.options.splice(oIdx, 1); render(); }
            }, '✕')
          ])),
          el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [
            el('button', { class: 'sm', onclick: () => { q.options.push(`Option ${q.options.length + 1}`); render(); } }, '+ Add Option'),
            el('button', { class: 'sm', onclick: () => { q.options = ['Yes', 'No', 'Not Sure']; render(); } }, 'Preset: Yes/No'),
            el('button', { class: 'sm', onclick: () => { q.options = ['Strongly Agree', 'Agree', 'Neutral', 'Disagree']; render(); } }, 'Preset: Agree')
          ])
        ])
      : el('p', { class: 'muted', style: 'margin-top:0.5rem;' }, q.type === 'rating_5' ? 'Options fixed: 1 to 5' : 'Visitors enter up to 300 characters.');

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
      optsSection
    ]);
  });

  const previewHost = el('div', { class: 'preview-frame', id: 'live-preview' });
  const updatePreview = () => {
    previewHost.replaceChildren(
      el('h3', {}, draftSurvey.title || 'Untitled Survey'),
      el('p', { class: 'muted' }, draftSurvey.subtitle),
      ...draftSurvey.questions.filter(q => q.active).map((q, i) =>
        el('div', { class: 'card' }, [
          el('strong', {}, `${i + 1}. ${q.prompt}`),
          ...(q.type === 'short_text'
            ? [el('p', { class: 'muted' }, '[Text box]')]
            : q.options.map(o => el('div', { class: 'badge', style: 'display:block; margin-top:0.35rem;' }, o)))
        ])
      )
    );
  };
  updatePreview();

  const publishBtn = el('button', {
    class: 'primary',
    onclick: async () => {
      const res = await fetch('/api/admin/survey', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draftSurvey)
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        statusMsg = `Error: ${d.error || 'Could not save'}`;
      } else {
        statusMsg = `Published Survey v${d.version}!`;
        versionFilter = '';
        draftSurvey = null;
        await fetchStats();
        return;
      }
      render();
    }
  }, 'Publish Survey (New Version)');

  return el('div', { class: 'grid-2' }, [
    el('div', {}, [
      el('div', { class: 'card' }, [
        el('h3', {}, 'Survey Header'),
        el('label', { class: 'muted' }, 'Title'), titleIn,
        el('label', { class: 'muted', style: 'margin-top:0.5rem; display:block;' }, 'Subtitle'), subIn
      ]),
      ...qEditors,
      el('div', { class: 'row' }, [
        el('button', {
          onclick: () => {
            draftSurvey.questions.push({
              id: `q_${crypto.randomUUID().slice(0, 8)}`,
              order: draftSurvey.questions.length + 1,
              active: true,
              type: 'single_choice',
              required: true,
              prompt: 'New Question',
              options: ['Option A', 'Option B']
            });
            render();
          }
        }, '+ Add Question'),
        publishBtn,
        el('button', { class: 'danger sm', onclick: resetBuilderToDefault }, 'Reset to Default')
      ])
    ]),
    el('div', {}, [
      el('h3', {}, 'Live Mobile Preview'),
      previewHost
    ])
  ]);
}

function renderTools() {
  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('h3', {}, 'QR Code & Kiosk Posters'),
      el('p', { class: 'muted' }, 'Generate printable QR codes that work offline on your tablet or signage.'),
      el('div', { class: 'row', style: 'margin-top:0.75rem;' }, [
        el('button', { class: 'primary', onclick: () => { qrModalMode = 'visitor'; render(); } }, 'Visitor QR Poster'),
        el('button', { onclick: () => { qrModalMode = 'kiosk'; render(); } }, 'Kiosk Mode QR (?kiosk=1)')
      ])
    ]),
    el('div', { class: 'card' }, [
      el('h3', {}, 'Testing & Reset'),
      el('p', { class: 'muted' }, 'Simulate responses against your active questions or reset everything back to 0 before starting fresh.'),
      el('div', { class: 'row', style: 'margin-top:0.75rem;' }, [
        el('button', {
          onclick: async () => {
            statusMsg = 'Simulating 25 responses…'; render();
            const res = await fetch('/api/admin/simulate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ count: 25 })
            });
            statusMsg = res.ok ? 'Added 25 simulated responses!' : 'Simulation failed.';
            await fetchStats();
          }
        }, 'Simulate 25 Responses'),
        el('button', { class: 'danger', onclick: resetAllData }, 'Reset All Responses')
      ])
    ])
  ]);
}

function renderQrModal() {
  const targetUrl = qrModalMode === 'kiosk' ? `${location.origin}/?kiosk=1` : `${location.origin}/`;
  const canvas = el('canvas', { style: 'margin:1rem auto; display:block; background:#fff; padding:12px; border-radius:12px;' });
  QRCode.toCanvas(canvas, targetUrl, { width: 260, margin: 1 });

  return el('div', { class: 'modal-backdrop' }, el('div', { class: 'card modal-card' }, [
    el('h2', {}, stats.latestSurvey.title),
    el('p', { class: 'muted' }, qrModalMode === 'kiosk' ? 'Kiosk Tablet URL (auto-resets after each visitor)' : 'Scan to participate in our 60-second survey'),
    canvas,
    el('p', { class: 'muted', style: 'word-break:break-all; font-size:0.8rem;' }, targetUrl),
    el('div', { class: 'row no-print', style: 'justify-content:center; margin-top:1rem;' }, [
      el('button', { class: 'primary', onclick: () => window.print() }, 'Print Poster'),
      el('button', {
        onclick: () => {
          const a = document.createElement('a');
          a.download = `exhibition-${qrModalMode}-qr.png`;
          a.href = canvas.toDataURL('image/png');
          a.click();
        }
      }, 'Download PNG'),
      el('button', { onclick: () => { qrModalMode = null; render(); } }, 'Close')
    ])
  ]));
}

function render() {
  if (!authed) return renderLogin();
  if (!stats) return;

  const vSelect = el('select', {
    style: 'width:auto; min-height:40px;',
    onchange: e => { versionFilter = e.target.value; fetchStats(); }
  }, [
    el('option', { value: 'all', selected: stats.activeVersionFilter === 'all' ? 'selected' : null }, 'All Versions'),
    ...stats.versions.map(v => el('option', {
      value: String(v.version),
      selected: stats.activeVersionFilter === v.version ? 'selected' : null
    }, `Version ${v.version}`))
  ]);

  const topBar = el('div', { class: 'row between no-print', style: 'margin-bottom:1rem;' }, [
    el('div', {}, [
      el('h1', {}, 'Exhibition Dashboard'),
      el('span', { class: 'badge ok' }, paused ? 'Live Paused' : '● Live (4s polling)')
    ]),
    el('div', { class: 'row no-present' }, [
      vSelect,
      el('button', { class: 'sm', onclick: () => { paused = !paused; render(); } }, paused ? 'Resume' : 'Pause'),
      el('button', {
        class: 'sm',
        onclick: () => {
          document.body.classList.toggle('presentation');
          if (document.body.classList.contains('presentation')) document.documentElement.requestFullscreen?.().catch(() => {});
          else document.exitFullscreen?.().catch(() => {});
        }
      }, 'Present'),
      el('a', {
        class: 'btn sm',
        href: `/api/admin/export?version=${encodeURIComponent(stats.activeVersionFilter)}`
      }, 'Export CSV'),
      el('button', { class: 'sm danger', onclick: resetAllData }, 'Reset Data'),
      el('button', {
        class: 'sm',
        onclick: async () => { await fetch('/api/admin/logout', { method: 'POST' }); authed = false; render(); }
      }, 'Logout')
    ])
  ]);

  const tabs = el('div', { class: 'tabs no-present no-print' }, [
    el('button', { class: `tab sm ${tab === 'analytics' ? 'active' : ''}`, onclick: () => { tab = 'analytics'; render(); } }, 'Live Analytics'),
    el('button', { class: `tab sm ${tab === 'welcome' ? 'active' : ''}`, onclick: () => { tab = 'welcome'; render(); } }, 'Welcome Page'),
    el('button', { class: `tab sm ${tab === 'builder' ? 'active' : ''}`, onclick: () => { tab = 'builder'; render(); } }, 'Question Builder'),
    el('button', { class: `tab sm ${tab === 'tools' ? 'active' : ''}`, onclick: () => { tab = 'tools'; render(); } }, 'QR & Testing')
  ]);

  const notice = statusMsg
    ? el('div', { class: 'card row between no-present', style: 'border-color:var(--cyan);' }, [
        el('span', {}, statusMsg),
        el('button', { class: 'sm', onclick: () => { statusMsg = ''; render(); } }, '✕')
      ])
    : null;

  const body =
    tab === 'analytics' ? renderAnalytics()
    : tab === 'welcome' ? renderWelcomeEditor()
    : tab === 'builder' ? renderBuilder()
    : renderTools();

  root.replaceChildren(topBar, tabs, notice, body, qrModalMode ? renderQrModal() : null);
}

setInterval(() => {
  if (authed && tab === 'analytics' && !paused && !document.hidden && !qrModalMode) {
    fetchStats();
  }
}, 4000);

fetchStats();