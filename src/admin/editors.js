import { el, applyTheme, formUrl } from '../shared/dom.js';

export function renderWelcomeEditor(ctx) {
  const { draftWelcome, formQuery } = ctx;
  const previewHost = el('div', { class: 'preview-frame' });
  const updatePreview = () => {
    if (!draftWelcome.enabled) { previewHost.replaceChildren(el('div', { class: 'card' }, [el('h3', {}, 'Welcome Page Disabled'), el('p', { class: 'muted' }, 'Visitors go directly to Question 1.')])); return; }
    previewHost.replaceChildren(...[
      el('div', { class: 'card welcome-hero', style: 'margin-top:0;' }, [
        draftWelcome.showLiveCount !== false ? el('div', { style: 'margin-bottom:0.65rem;' }, el('span', { class: 'badge ok' }, '● LIVE • 42 Responses')) : null,
        draftWelcome.badge ? el('div', { class: 'welcome-badge' }, draftWelcome.badge) : null,
        el('h1', {}, draftWelcome.headline || 'Welcome'),
        draftWelcome.description ? el('p', { class: 'welcome-desc' }, draftWelcome.description) : null,
        el('button', { type: 'button', class: 'primary welcome-cta' }, draftWelcome.buttonText || 'Start Survey →'),
        draftWelcome.footerNote ? el('p', { class: 'muted', style: 'margin-top:0.85rem;' }, draftWelcome.footerNote) : null
      ]),
      (draftWelcome.showcaseMode !== false && draftWelcome.showDemoCard !== false) ? el('div', { class: 'demo-box' }, [
        el('div', { class: 'muted' }, draftWelcome.demoPrompt || 'Tap a mood below to test sound & glow:'),
        el('div', { class: 'demo-pill-row' }, ['🔥 Excited', '💡 Curious', '🚀 Inspired'].map(m => el('span', { class: 'highlight-pill' }, m)))
      ]) : null,
      draftWelcome.highlights?.length ? el('div', { class: 'demo-grid' }, draftWelcome.highlights.filter(Boolean).slice(0, 3).map((h, i) =>
        el('div', { class: 'card demo-step-card' }, [el('div', { class: 'demo-step-num' }, `0${i + 1} / HIGHLIGHT`), el('strong', {}, h)])
      )) : null
    ].filter(Boolean));
  };
  const field = (label, val, onInput, isArea = false) => {
    const inp = isArea ? el('textarea', { oninput: e => { onInput(e.target.value); updatePreview(); } }) : el('input', { type: 'text', value: val || '', oninput: e => { onInput(e.target.value); updatePreview(); } });
    if (isArea) inp.value = val || '';
    return el('div', { style: 'margin-top:0.65rem;' }, [el('label', { class: 'muted' }, label), inp]);
  };
  while ((draftWelcome.highlights || []).length < 3) (draftWelcome.highlights ||= []).push('');
  updatePreview();

  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('h3', {}, 'Welcome / Demo Page Settings'),
      el('div', { class: 'row', style: 'margin:0.5rem 0;' }, [
        el('button', { class: `sm ${draftWelcome.enabled ? 'primary' : ''}`, onclick: () => { draftWelcome.enabled = !draftWelcome.enabled; ctx.render(); } }, draftWelcome.enabled ? 'Welcome: ON' : 'Welcome: OFF'),
        el('button', { class: `sm ${draftWelcome.showcaseMode !== false ? 'primary' : ''}`, onclick: () => { draftWelcome.showcaseMode = draftWelcome.showcaseMode === false; ctx.render(); } }, draftWelcome.showcaseMode !== false ? 'Demo Showcase: ON' : 'Classic Card'),
        el('button', { class: `sm ${draftWelcome.showLiveCount !== false ? 'primary' : ''}`, onclick: () => { draftWelcome.showLiveCount = draftWelcome.showLiveCount === false; ctx.render(); } }, draftWelcome.showLiveCount !== false ? 'Live Count: ON' : 'Live Count: OFF'),
        el('button', { class: `sm ${draftWelcome.showDemoCard !== false ? 'primary' : ''}`, onclick: () => { draftWelcome.showDemoCard = draftWelcome.showDemoCard === false; ctx.render(); } }, draftWelcome.showDemoCard !== false ? 'Interactive Demo Box: ON' : 'Demo Box: OFF')
      ]),
      field('Top Badge', draftWelcome.badge, v => { draftWelcome.badge = v; }),
      field('Main Headline', draftWelcome.headline, v => { draftWelcome.headline = v; }),
      field('Welcome Message', draftWelcome.description, v => { draftWelcome.description = v; }, true),
      field('Interactive Demo Prompt', draftWelcome.demoPrompt, v => { draftWelcome.demoPrompt = v; }),
      el('label', { class: 'muted', style: 'display:block; margin-top:0.75rem;' }, 'Showcase Feature Cards (up to 3)'),
      ...draftWelcome.highlights.slice(0, 3).map((h, i) => el('input', { type: 'text', style: 'margin-top:0.4rem;', value: h, oninput: e => { draftWelcome.highlights[i] = e.target.value; updatePreview(); } })),
      field('Start Button Text', draftWelcome.buttonText, v => { draftWelcome.buttonText = v; }),
      field('Small Note Below Button', draftWelcome.footerNote, v => { draftWelcome.footerNote = v; }),
      el('button', {
        class: 'primary', style: 'margin-top:1rem;',
        onclick: async () => {
          const res = await fetch(`/api/admin/welcome${formQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draftWelcome) });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) return ctx.notify(`Error: ${d.error}`);
          await ctx.reload('Welcome demo page updated live!', { welcome: d.welcome });
        }
      }, 'Save Welcome Page')
    ]),
    el('div', {}, [el('h3', {}, 'Live Welcome Preview'), previewHost])
  ]);
}

export function renderExperienceEditor(ctx) {
  const { draftExp, formQuery } = ctx;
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
        ? el('div', { class: 'card', style: 'text-align:left; margin-top:1rem;' }, [el('strong', {}, 'Live Results (Preview)'), el('div', { class: 'bar-row' }, [el('div', { class: 'row between' }, [el('span', {}, 'Option A'), el('span', { class: 'muted' }, '64%')]), el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: 'width:64%' }))])])
        : el('p', { class: 'muted', style: 'margin-top:0.75rem;' }, 'Live results hidden.')
    ]));
  };
  const field = (label, val, onInput, ph = '', isArea = false) => {
    const inp = isArea ? el('textarea', { placeholder: ph, oninput: e => { onInput(e.target.value); updatePreview(); } }) : el('input', { type: 'text', placeholder: ph, value: val || '', oninput: e => { onInput(e.target.value); updatePreview(); } });
    if (isArea) inp.value = val || '';
    return el('div', { style: 'margin-top:0.65rem;' }, [el('label', { class: 'muted' }, label), inp]);
  };
  updatePreview();

  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('h3', {}, 'Theme, Sound & School Branding'),
      el('div', { class: 'row', style: 'margin-top:0.45rem;' }, presets.map(([id, lbl]) => el('button', { type: 'button', class: `sm ${draftExp.themePreset === id ? 'primary' : ''}`, onclick: () => { draftExp.themePreset = id; ctx.render(); } }, lbl))),
      field('School / Booth Name', draftExp.brandName, v => { draftExp.brandName = v; }, 'e.g. St. Xavier Science Booth'),
      field('Logo Image URL (https://...)', draftExp.logoUrl, v => { draftExp.logoUrl = v; }, 'https://example.com/logo.png'),
      el('hr', { style: 'border:0; border-top:1px solid var(--border); margin:1.1rem 0;' }),
      el('div', { class: 'row between' }, [
        el('h3', { style: 'margin:0;' }, 'Audio, Rules & After-Submit'),
        el('div', { class: 'row' }, [
          el('button', { type: 'button', class: `sm ${draftExp.soundEnabled !== false ? 'primary' : ''}`, onclick: () => { draftExp.soundEnabled = draftExp.soundEnabled === false; ctx.render(); } }, draftExp.soundEnabled !== false ? '🔊 Sound FX: ON' : '🔇 Sound FX: OFF'),
          el('button', { type: 'button', class: `sm ${draftExp.showLiveResults ? 'primary' : ''}`, onclick: () => { draftExp.showLiveResults = !draftExp.showLiveResults; ctx.render(); } }, draftExp.showLiveResults ? 'Live Results: ON' : 'Live Results: OFF'),
          el('button', { type: 'button', class: `sm ${draftExp.limitOnePerDevice ? 'primary' : ''}`, onclick: () => { draftExp.limitOnePerDevice = !draftExp.limitOnePerDevice; ctx.render(); } }, draftExp.limitOnePerDevice ? '1 Vote/Device: ON' : '1 Vote/Device: OFF')
        ])
      ]),
      field('Thank-You Headline', draftExp.thankYouTitle, v => { draftExp.thankYouTitle = v; }),
      field('Thank-You Message', draftExp.thankYouMessage, v => { draftExp.thankYouMessage = v; }, '', true),
      field('Reward / Booth Pass Badge', draftExp.boothBadge, v => { draftExp.boothBadge = v; }, 'e.g. Show at Desk 2 for a sticker!'),
      el('button', {
        class: 'primary', style: 'margin-top:1rem;',
        onclick: async () => {
          const res = await fetch(`/api/admin/experience${formQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draftExp) });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) return ctx.notify(`Error: ${d.error}`);
          await ctx.reload('Theme, sound & rules saved live!', { exp: d.experience });
        }
      }, 'Save Theme & Experience')
    ]),
    el('div', {}, [el('h3', {}, 'Live Preview'), previewHost])
  ]);
}

export function renderBuilder(ctx) {
  const { stats, draftSurvey, formQuery } = ctx;
  const fNameIn = el('input', { type: 'text', value: stats.form.name });
  const fSlugIn = el('input', { type: 'text', value: stats.form.slug });
  const titleIn = el('input', { type: 'text', value: draftSurvey.title, oninput: e => { draftSurvey.title = e.target.value; updatePreview(); } });
  const subIn = el('input', { type: 'text', value: draftSurvey.subtitle, oninput: e => { draftSurvey.subtitle = e.target.value; updatePreview(); } });

  const sanitizeDraftConditions = () => {
    const validParents = new Set();
    for (const q of draftSurvey.questions) {
      if (q.condition && !validParents.has(q.condition.questionId)) q.condition = null;
      if (q.active !== false && q.type !== 'short_text') validParents.add(q.id);
    }
  };

  const qEditors = draftSurvey.questions.map((q, idx) => {
    const promptIn = el('input', { type: 'text', value: q.prompt, placeholder: 'Enter question prompt…', oninput: e => { q.prompt = e.target.value; updatePreview(); } });
    const typeSel = el('select', {
      onchange: e => {
        q.type = e.target.value;
        if (q.type === 'rating_5') q.options = ['1', '2', '3', '4', '5'];
        else if (q.type !== 'short_text' && (!q.options || q.options.length < 2)) q.options = ['Option 1', 'Option 2'];
        sanitizeDraftConditions();
        ctx.render();
      }
    }, [['single_choice', 'Single Choice'], ['multi_choice', 'Multiple Choice'], ['rating_5', 'Rating (1–5)'], ['short_text', 'Short Text']].map(([v, l]) => el('option', { value: v, selected: q.type === v ? 'selected' : null }, l)));

    const optsSection = (q.type === 'single_choice' || q.type === 'multi_choice')
      ? el('div', { style: 'margin-top:0.65rem;' }, [
          ...q.options.map((opt, oIdx) => el('div', { class: 'row', style: 'margin-top:0.4rem;' }, [
            el('input', { type: 'text', style: 'flex:1;', value: opt, oninput: e => { q.options[oIdx] = e.target.value; updatePreview(); } }),
            el('button', { class: 'sm danger', disabled: q.options.length <= 2 ? 'disabled' : null, onclick: () => { q.options.splice(oIdx, 1); ctx.render(); } }, '✕')
          ])),
          el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [
            el('button', { class: 'sm', onclick: () => { q.options.push(`Option ${q.options.length + 1}`); ctx.render(); } }, '+ Add Option'),
            el('button', { class: 'sm', onclick: () => { q.options = ['Yes', 'No', 'Not Sure']; ctx.render(); } }, 'Preset: Yes/No')
          ])
        ])
      : el('p', { class: 'muted', style: 'margin-top:0.5rem;' }, q.type === 'rating_5' ? 'Options fixed: 1 to 5' : 'Visitors enter up to 300 characters.');

    const earlier = draftSurvey.questions.slice(0, idx).filter(pq => pq.active !== false && pq.type !== 'short_text' && pq.options?.length);
    const cond = q.condition, parentQ = cond ? earlier.find(pq => pq.id === cond.questionId) : null;
    const condBlock = earlier.length ? el('div', { style: 'margin-top:0.75rem; padding-top:0.65rem; border-top:1px solid var(--border);' }, [
      el('div', { class: 'row between' }, [
        el('span', { class: 'muted' }, 'Conditional Logic'),
        el('button', { type: 'button', class: `sm ${cond ? 'primary' : ''}`, onclick: () => { q.condition = q.condition ? null : { questionId: earlier[0].id, operator: 'equals', value: earlier[0].options[0] }; ctx.render(); } }, cond ? 'Conditional: ON' : 'Always Show')
      ]),
      cond ? el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [
        el('select', { style: 'flex:1;', onchange: e => { const c = earlier.find(pq => pq.id === e.target.value); q.condition.questionId = e.target.value; if (c && !c.options.includes(q.condition.value)) q.condition.value = c.options[0]; ctx.render(); } },
          earlier.map(pq => el('option', { value: pq.id, selected: cond.questionId === pq.id ? 'selected' : null }, `If: ${pq.prompt.slice(0, 28)}…`))),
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
          el('button', { class: 'sm', disabled: idx === 0 ? 'disabled' : null, onclick: () => { [draftSurvey.questions[idx - 1], draftSurvey.questions[idx]] = [q, draftSurvey.questions[idx - 1]]; sanitizeDraftConditions(); ctx.render(); } }, '↑'),
          el('button', { class: 'sm', disabled: idx === draftSurvey.questions.length - 1 ? 'disabled' : null, onclick: () => { [draftSurvey.questions[idx + 1], draftSurvey.questions[idx]] = [q, draftSurvey.questions[idx + 1]]; sanitizeDraftConditions(); ctx.render(); } }, '↓'),
          el('button', { class: 'sm', onclick: () => { q.active = !q.active; sanitizeDraftConditions(); ctx.render(); } }, q.active ? 'Archive' : 'Restore')
        ])
      ]),
      promptIn,
      el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [el('div', { style: 'flex:1;' }, typeSel), el('button', { class: 'sm', onclick: () => { q.required = !q.required; ctx.render(); } }, q.required ? 'Required: ON' : 'Required: OFF')]),
      optsSection, condBlock
    ]);
  });

  const previewHost = el('div', { class: 'preview-frame' });
  const updatePreview = () => {
    const qLookup = new Map(draftSurvey.questions.map((q, i) => [q.id, i + 1]));
    previewHost.replaceChildren(
      el('h3', {}, draftSurvey.title || 'Untitled Survey'), el('p', { class: 'muted' }, draftSurvey.subtitle),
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
        el('label', { class: 'muted', style: 'margin-top:0.5rem; display:block;' }, 'Custom URL Code (survey.html?form=...)'), fSlugIn,
        el('div', { class: 'row', style: 'margin-top:0.65rem;' }, [
          el('button', {
            class: 'sm primary',
            onclick: async () => {
              const res = await fetch('/api/admin/forms', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: stats.form.id, name: fNameIn.value, slug: fSlugIn.value }) });
              const d = await res.json().catch(() => ({}));
              if (!res.ok) return ctx.notify(`Error: ${d.error}`);
              await ctx.switchForm(d.form.slug, `Renamed to "${d.form.name}"`);
            }
          }, 'Save Name & Link'),
          stats.forms.length > 1 ? el('button', {
            class: 'sm danger',
            onclick: async () => {
              if (!confirm(`Delete form "${stats.form.name}" and all responses?`)) return;
              const res = await fetch(`/api/admin/forms?id=${encodeURIComponent(stats.form.id)}`, { method: 'DELETE' });
              if (!res.ok) return ctx.notify(`Error: ${(await res.json().catch(() => ({}))).error}`);
              await ctx.afterFormDeleted(stats.form.slug);
            }
          }, 'Delete Form') : null
        ])
      ]),
      el('div', { class: 'card' }, [el('h3', {}, 'Survey Header'), el('label', { class: 'muted' }, 'Title'), titleIn, el('label', { class: 'muted', style: 'margin-top:0.5rem; display:block;' }, 'Subtitle'), subIn]),
      ...qEditors,
      el('div', { class: 'row' }, [
        el('button', { onclick: () => { draftSurvey.questions.push({ id: `q_${crypto.randomUUID().slice(0, 8)}`, order: draftSurvey.questions.length + 1, active: true, type: 'single_choice', required: true, prompt: 'New Question', options: ['Option A', 'Option B'], condition: null }); ctx.render(); } }, '+ Add Question'),
        el('button', {
          class: 'primary',
          onclick: async () => {
            const res = await fetch(`/api/admin/survey${formQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...draftSurvey, inPlace: true }) });
            const d = await res.json().catch(() => ({}));
            if (!res.ok) return ctx.notify(`Error: ${d.error}`);
            await ctx.reload(`Updated v${d.version} in-place (stats kept)!`, { resetSurveyDraft: true });
          }
        }, 'Update Live (Keep Stats)'),
        el('button', {
          onclick: async () => {
            if (!confirm('Publish as a brand new version? (Starts a fresh chart view for the new version)')) return;
            const res = await fetch(`/api/admin/survey${formQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...draftSurvey, inPlace: false }) });
            const d = await res.json().catch(() => ({}));
            if (!res.ok) return ctx.notify(`Error: ${d.error}`);
            await ctx.reload(`Published New Version v${d.version}!`, { resetSurveyDraft: true });
          }
        }, 'Publish New Version'),
        el('button', { class: 'danger sm', onclick: ctx.resetBuilderToDefault }, 'Reset to Default')
      ])
    ]),
    el('div', {}, [el('h3', {}, 'Live Mobile Preview'), previewHost])
  ]);
}

export function renderTools(ctx) {
  const { stats, formQuery } = ctx;
  const vUrl = formUrl(stats.form.slug, false), kUrl = formUrl(stats.form.slug, true);
  return el('div', { class: 'grid-2' }, [
    el('div', { class: 'card' }, [
      el('h3', {}, 'Unique Links & QR Codes'),
      el('p', { class: 'muted' }, `Dedicated link for "${stats.form.name}":`),
      el('p', { style: 'word-break:break-all; font-size:0.88rem;' }, vUrl),
      el('div', { class: 'row', style: 'margin-top:0.75rem;' }, [
        el('button', { class: 'primary', onclick: () => ctx.openQr(stats.form, 'visitor') }, 'Visitor QR Poster'),
        el('button', { onclick: () => ctx.openQr(stats.form, 'kiosk') }, 'Kiosk QR Poster'),
        el('button', { class: 'sm', onclick: () => { navigator.clipboard?.writeText(vUrl); ctx.notify('Link copied!'); } }, 'Copy Link'),
        el('button', { class: 'sm', onclick: () => { navigator.clipboard?.writeText(kUrl); ctx.notify('Kiosk link copied!'); } }, 'Copy Kiosk Link')
      ])
    ]),
    el('div', { class: 'card' }, [
      el('h3', {}, 'Testing & Reset'),
      el('p', { class: 'muted' }, 'Simulate responses or reset this form’s data back to 0.'),
      el('div', { class: 'row', style: 'margin-top:0.75rem;' }, [
        el('button', {
          onclick: async () => {
            ctx.notify('Simulating 25 responses…');
            const res = await fetch(`/api/admin/simulate${formQuery()}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ count: 25 }) });
            await ctx.reload(res.ok ? 'Added 25 simulated responses!' : 'Simulation failed.');
          }
        }, 'Simulate 25 Responses'),
        el('button', { class: 'danger', onclick: ctx.resetAllData }, 'Reset All Responses')
      ])
    ])
  ]);
}

export function renderAccountTab(ctx) {
  const { stats } = ctx;
  const newUserIn = el('input', { type: 'text', value: stats.session.username, placeholder: 'Unique Username (3–30 chars)' });
  const curPwIn = el('input', { type: 'password', placeholder: 'Current Password (required)', autocomplete: 'current-password' });
  const newPwIn = el('input', { type: 'password', placeholder: 'New Password (optional, min 6 chars)', autocomplete: 'new-password' });
  const newPw2In = el('input', { type: 'password', placeholder: 'Confirm New Password', autocomplete: 'new-password' });

  return el('div', { class: 'card', style: 'max-width:520px;' }, [
    el('h3', {}, 'Account Settings'),
    el('p', { class: 'muted' }, `Signed in as @${stats.session.username} (${stats.session.role === 'super' ? 'Super Admin' : 'Admin'}). Username must be unique across all admins.`),
    el('label', { class: 'muted', style: 'display:block; margin-top:0.75rem;' }, 'Username'), newUserIn,
    el('label', { class: 'muted', style: 'display:block; margin-top:0.65rem;' }, 'Current Password'), curPwIn,
    el('label', { class: 'muted', style: 'display:block; margin-top:0.65rem;' }, 'New Password (leave blank to keep current)'), newPwIn,
    el('label', { class: 'muted', style: 'display:block; margin-top:0.65rem;' }, 'Confirm New Password'), newPw2In,
    el('button', {
      class: 'primary', style: 'margin-top:1rem; width:100%;',
      onclick: async () => {
        if (newPwIn.value && newPwIn.value !== newPw2In.value) return ctx.notify('Error: New passwords do not match.');
        const res = await fetch('/api/admin/account', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: curPwIn.value, newUsername: newUserIn.value, newPassword: newPwIn.value }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) return ctx.notify(`Error: ${d.error}`);
        await ctx.reload(`Account updated! Signed in as @${d.username}.`);
      }
    }, 'Save Username & Password')
  ]);
}