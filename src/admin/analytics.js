import { el, formUrl } from '../shared/dom.js';
import { animateCount } from '../shared/effects.js';
let prevKpi = { resp: 0, starts: 0, rate: 0, avg: 0 };

export function renderAnalytics(stats) {
  const agg = (m, o) => stats.aggregates.find(a => a.metric_key === m && a.option_key === o)?.count || 0;
  const totalResp = agg('meta', 'total'), avgSec = totalResp ? Math.round(agg('meta', 'completionTimeSum') / totalResp) : 0;
  const convRate = stats.totalStarts ? Math.min(100, Math.round((totalResp / stats.totalStarts) * 100)) : 0;

  const v1 = el('div', { class: 'kpi-val' }, String(prevKpi.resp));
  const v2 = el('div', { class: 'kpi-val' }, String(prevKpi.starts));
  const v3 = el('div', { class: 'kpi-val' }, `${prevKpi.rate}%`);
  const v4 = el('div', { class: 'kpi-val' }, `${prevKpi.avg}s`);

  animateCount(v1, prevKpi.resp, totalResp);
  animateCount(v2, prevKpi.starts, stats.totalStarts);
  animateCount(v3, prevKpi.rate, convRate, '%');
  animateCount(v4, prevKpi.avg, avgSec, 's');
  prevKpi = { resp: totalResp, starts: stats.totalStarts, rate: convRate, avg: avgSec };

  const kpis = el('div', { class: 'grid-kpi' }, [
    el('div', { class: 'card anim-in', style: '--i:0' }, [el('div', { class: 'muted' }, 'Total Responses'), v1]),
    el('div', { class: 'card anim-in', style: '--i:1' }, [el('div', { class: 'muted' }, 'QR Starts'), v2]),
    el('div', { class: 'card anim-in', style: '--i:2' }, [el('div', { class: 'muted' }, 'Completion Rate'), v3]),
    el('div', { class: 'card anim-in', style: '--i:3' }, [el('div', { class: 'muted' }, 'Avg Time'), v4])
  ]);

  const cards = stats.displaySurvey.questions.map((q, idx) => {
    if (q.type === 'short_text') {
      const items = stats.textFeed?.[q.id] || [];
      return el('div', { class: 'card' }, [
        el('h3', {}, `${idx + 1}. ${q.prompt}`),
        items.length ? el('div', {}, items.map(it => el('p', { style: 'border-bottom:1px solid var(--border); padding-bottom:0.4rem;' }, `"${it.text}"`))) : el('p', { class: 'muted' }, 'No text responses yet.')
      ]);
    }
    const counts = q.options.map(opt => ({ opt, count: agg(q.id, opt) }));
    const denom = q.type === 'multi_choice' ? Math.max(1, totalResp) : Math.max(1, counts.reduce((s, c) => s + c.count, 0));
    let badge = null;
    if (q.type === 'rating_5') {
      const sum = counts.reduce((s, c) => s + Number(c.opt) * c.count, 0), n = counts.reduce((s, c) => s + c.count, 0);
      badge = el('span', { class: 'badge ok' }, `Avg: ${n ? (sum / n).toFixed(2) : '0.00'} / 5`);
    }
    return el('div', { class: 'card' }, [
      el('div', { class: 'row between' }, [el('h3', {}, `${idx + 1}. ${q.prompt}${q.active ? '' : ' (Archived)'}`), badge]),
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
      const c = agg(metric, opt), pct = totalResp ? Math.round((c / totalResp) * 100) : 0;
      return el('div', { class: 'bar-row' }, [
        el('div', { class: 'row between' }, [el('span', {}, opt), el('span', { class: 'muted' }, `${c} (${pct}%)`)]),
        el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: `width:${pct}%` }))
      ]);
    })
  ]);

  return el('div', {}, [kpis, el('div', { class: 'grid-2' }, [
    ...cards,
    makeBreakdown('Devices', 'device', ['Mobile', 'Tablet', 'Desktop']),
    makeBreakdown('Age Groups', 'demo.ageGroup', ['Under 18', '18–24', '25–34', '35–49', '50+', 'Skipped']),
    makeBreakdown('Gender', 'demo.gender', ['Female', 'Male', 'Non-binary', 'Prefer not to say', 'Skipped'])
  ])]);
}

export function renderOverseeAll(ctx) {
  if (!ctx.superOverview) return el('div', { class: 'card' }, 'Loading oversight dashboard…');
  const { totals, forms, admins, logs, defaultPage } = ctx.superOverview;
  const dp = ctx.draftDefaultPage || defaultPage;

  const kpis = el('div', { class: 'grid-kpi' }, [
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'Total Forms'), el('div', { class: 'kpi-val' }, String(totals.total_forms))]),
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'Other Admins'), el('div', { class: 'kpi-val' }, String(totals.total_admins))]),
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'All QR Starts'), el('div', { class: 'kpi-val' }, String(totals.total_starts))]),
    el('div', { class: 'card' }, [el('div', { class: 'muted' }, 'All Responses'), el('div', { class: 'kpi-val' }, String(totals.total_responses))])
  ]);

  const defaultCard = el('div', { class: 'card' }, [
    el('h3', {}, `Default Survey Portal (/survey.html) — Note: / always opens Admin Login`),
    el('div', { class: 'row', style: 'margin-top:0.5rem;' }, [
      el('div', { style: 'flex:1; min-width:220px;' }, [
        el('label', { class: 'muted' }, 'Portal Mode'),
        el('select', { onchange: e => { dp.mode = e.target.value; ctx.render(); } }, [
          el('option', { value: 'form', selected: dp.mode !== 'directory' ? 'selected' : null }, 'Open a Specific Default Form'),
          el('option', { value: 'directory', selected: dp.mode === 'directory' ? 'selected' : null }, 'Show All-Forms Directory Hub')
        ])
      ]),
      dp.mode !== 'directory' ? el('div', { style: 'flex:1; min-width:220px;' }, [
        el('label', { class: 'muted' }, 'Default Form'),
        el('select', { onchange: e => { dp.formSlug = e.target.value; } },
          forms.map(f => el('option', { value: f.slug, selected: dp.formSlug === f.slug ? 'selected' : null }, `${f.name} (${f.slug})`)))
      ]) : null
    ]),
    dp.mode === 'directory' ? el('div', { class: 'row', style: 'margin-top:0.65rem;' }, [
      el('div', { style: 'flex:1; min-width:220px;' }, [el('label', { class: 'muted' }, 'Portal Title'), el('input', { type: 'text', value: dp.hubTitle || '', oninput: e => { dp.hubTitle = e.target.value; } })]),
      el('div', { style: 'flex:1; min-width:220px;' }, [el('label', { class: 'muted' }, 'Portal Subtitle'), el('input', { type: 'text', value: dp.hubSubtitle || '', oninput: e => { dp.hubSubtitle = e.target.value; } })])
    ]) : null,
    el('button', {
      class: 'primary sm', style: 'margin-top:0.85rem;',
      onclick: async () => {
        const res = await fetch('/api/super/default-page', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dp) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) return ctx.notify(`Error: ${d.error}`);
        ctx.setDefaultPage(d.defaultPage);
        ctx.notify('Default survey portal settings saved!');
        await ctx.refreshOverview();
      }
    }, 'Save Default Portal')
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
            isDef ? el('span', { class: 'badge ok', style: 'margin-left:0.5rem;' }, 'Default Form') : null,
            el('div', { class: 'muted', style: 'font-size:0.84rem;' }, `Owner: @${f.owner_username} • /survey.html?form=${f.slug} • ${f.responses_count}/${f.starts_count} (${rate}%)`)
          ]),
          el('div', { class: 'row' }, [
            el('a', { class: 'btn sm', href: formUrl(f.slug), target: '_blank' }, 'Open ↗'),
            el('button', { class: 'sm', onclick: () => ctx.openQr(f) }, 'QR'),
            !isDef ? el('button', {
              class: 'sm',
              onclick: async () => {
                await fetch('/api/super/default-page', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...dp, mode: 'form', formSlug: f.slug }) });
                ctx.setDefaultPage(null); ctx.notify(`"${f.name}" is now the Default Form!`); await ctx.refreshOverview();
              }
            }, 'Make Default') : null,
            el('button', { class: 'sm primary', onclick: () => ctx.inspectForm(f.slug) }, 'Inspect'),
            forms.length > 1 ? el('button', {
              class: 'sm danger',
              onclick: async () => {
                if (!confirm(`Delete "${f.name}" and ALL its responses?`)) return;
                const res = await fetch(`/api/admin/forms?id=${encodeURIComponent(f.id)}`, { method: 'DELETE' });
                if (!res.ok) return ctx.notify(`Error: ${(await res.json().catch(() => ({}))).error}`);
                ctx.notify(`Deleted "${f.name}".`);
                await ctx.afterFormDeleted(f.slug);
              }
            }, 'Delete') : null
          ])
        ])
      ]);
    })
  ]);

  const adminsCard = el('div', { class: 'card' }, [
    el('h3', {}, 'All Signed-Up Admins'),
    admins.length === 0 ? el('p', { class: 'muted' }, 'No other admins signed up yet.') : null,
    ...admins.map(a => el('div', { class: 'row between', style: 'padding:0.65rem 0; border-bottom:1px solid var(--border);' }, [
      el('div', {}, [
        el('strong', {}, `@${a.username}`),
        el('span', { class: `badge ${a.active ? 'ok' : 'warn'}`, style: 'margin-left:0.5rem;' }, a.active ? 'Active' : 'Disabled'),
        el('div', { class: 'muted', style: 'font-size:0.82rem;' }, `${a.form_count} forms • Last login: ${a.last_login_at ? a.last_login_at.slice(0, 16).replace('T', ' ') : '—'}`)
      ]),
      el('div', { class: 'row' }, [
        el('button', { class: 'sm', onclick: () => ctx.editAdmin(a) }, 'Edit'),
        el('button', { class: 'sm', onclick: async () => { await fetch('/api/super/admin-toggle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: a.id }) }); await ctx.refreshOverview(); } }, a.active ? 'Disable' : 'Enable'),
        el('button', { class: 'sm danger', onclick: async () => { if (!confirm(`Delete @${a.username}?`)) return; await fetch(`/api/super/admins?id=${encodeURIComponent(a.id)}`, { method: 'DELETE' }); await ctx.refreshOverview(); } }, 'Delete')
      ])
    ]))
  ]);

  const logsCard = el('div', { class: 'card' }, [
    el('h3', {}, 'Live Admin Activity Log'),
    logs.length === 0 ? el('p', { class: 'muted' }, 'No admin activity logged yet.') : null,
    ...logs.map(l => el('div', { style: 'padding:0.5rem 0; border-bottom:1px solid var(--border); font-size:0.88rem;' }, [
      el('strong', {}, `@${l.username}`), el('span', {}, ` — ${l.action}`),
      l.form_name ? el('span', { class: 'muted' }, ` on "${l.form_name}"`) : null,
      l.details ? el('span', { class: 'muted' }, ` (${l.details})`) : null,
      el('div', { class: 'muted', style: 'font-size:0.76rem;' }, l.created_at.slice(0, 19).replace('T', ' ') + ' UTC')
    ]))
  ]);

  return el('div', {}, [kpis, defaultCard, formsCard, el('div', { class: 'grid-2' }, [adminsCard, logsCard])]);
}

export function renderEditAdminModal(admin, onClose, onSaved) {
  const userIn = el('input', { type: 'text', value: admin.username, placeholder: 'Unique Username' });
  const pwIn = el('input', { type: 'password', placeholder: 'New Password (leave blank to keep)' });
  const err = el('p', { style: 'color:#f43f5e; display:none;' });

  return el('div', { class: 'modal-backdrop' }, el('div', { class: 'card modal-card', style: 'text-align:left;' }, [
    el('h2', {}, `Edit Admin @${admin.username}`),
    el('label', { class: 'muted', style: 'display:block; margin-top:0.5rem;' }, 'Unique Username'), userIn,
    el('label', { class: 'muted', style: 'display:block; margin-top:0.55rem;' }, 'Reset Password (optional)'), pwIn,
    err,
    el('div', { class: 'row', style: 'margin-top:1rem; justify-content:flex-end;' }, [
      el('button', { onclick: onClose }, 'Cancel'),
      el('button', {
        class: 'primary',
        onclick: async () => {
          const res = await fetch('/api/super/admin-update', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: admin.id, username: userIn.value, newPassword: pwIn.value }) });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) { err.textContent = d.error || 'Failed'; err.style.display = 'block'; return; }
          await onSaved();
        }
      }, 'Save Changes')
    ])
  ]));
}