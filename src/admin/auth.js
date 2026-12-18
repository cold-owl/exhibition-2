import { el } from '../shared/dom.js';

export function renderAuth(ctx) {
  const userIn = el('input', { type: 'text', placeholder: 'Unique Username (e.g. rahul, or superadmin)', autocomplete: 'username' });
  const pwIn = el('input', { type: 'password', placeholder: 'Password (min 6 chars)', autocomplete: ctx.authMode === 'signup' ? 'new-password' : 'current-password' });
  const pw2In = ctx.authMode === 'signup' ? el('input', { type: 'password', placeholder: 'Confirm Password', autocomplete: 'new-password' }) : null;
  const err = el('p', { style: 'color:#f43f5e; display:none;' });

  return el('form', {
    class: 'card', style: 'max-width:440px; margin: 3.5rem auto;',
    onsubmit: async e => {
      e.preventDefault();
      if (ctx.authMode === 'signup' && pwIn.value !== pw2In.value) { err.textContent = 'Passwords do not match'; err.style.display = 'block'; return; }
      const res = await fetch(ctx.authMode === 'signup' ? '/api/admin/signup' : '/api/admin/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: userIn.value, password: pwIn.value })
      });
      if (res.ok) await ctx.onAuthSuccess();
      else { err.textContent = (await res.json().catch(() => ({}))).error || 'Authentication failed'; err.style.display = 'block'; }
    }
  }, [
    el('div', { class: 'tabs', style: 'margin-bottom:1rem;' }, [
      el('button', { type: 'button', class: `tab sm ${ctx.authMode === 'login' ? 'active' : ''}`, style: 'flex:1;', onclick: () => ctx.setAuthMode('login') }, 'Sign In'),
      el('button', { type: 'button', class: `tab sm ${ctx.authMode === 'signup' ? 'active' : ''}`, style: 'flex:1;', onclick: () => ctx.setAuthMode('signup') }, 'Sign Up')
    ]),
    el('h1', {}, ctx.authMode === 'signup' ? 'Create Admin Account' : 'Admin Sign In'),
    el('p', { class: 'muted' }, ctx.authMode === 'signup'
      ? 'Pick a unique username and password to create & manage your own school exhibition forms.'
      : 'Sign in with your username & password (default Super Admin username: superadmin).'),
    el('div', { style: 'margin-top:0.75rem;' }, userIn),
    el('div', { style: 'margin-top:0.65rem;' }, pwIn),
    pw2In ? el('div', { style: 'margin-top:0.65rem;' }, pw2In) : null,
    err,
    el('button', { type: 'submit', class: 'primary', style: 'width:100%; margin-top:0.95rem;' }, ctx.authMode === 'signup' ? 'Create Account & Start' : 'Sign In')
  ]);
}

export function renderFirstFormPrompt(ctx) {
  const nameIn = el('input', { type: 'text', placeholder: 'School / Exhibition Name (e.g. DPS Science Fair)' });
  const slugIn = el('input', { type: 'text', placeholder: 'Short URL code (e.g. dps-fair)' });
  const err = el('p', { style: 'color:#f43f5e; display:none;' });

  return el('div', { class: 'card', style: 'max-width:520px; margin:3rem auto;' }, [
    el('div', { class: 'row between' }, [
      el('span', { class: 'badge ok' }, `Signed in as @${ctx.stats.session.username}`),
      el('button', { class: 'sm', onclick: ctx.logout }, 'Logout')
    ]),
    el('h1', { style: 'margin-top:0.75rem;' }, 'Create Your First Exhibition Form'),
    el('p', { class: 'muted' }, 'Each school or booth gets its own link and QR code.'),
    el('div', { style: 'margin-top:0.75rem;' }, nameIn),
    el('div', { style: 'margin-top:0.65rem;' }, slugIn),
    err,
    el('button', {
      class: 'primary', style: 'width:100%; margin-top:1rem;',
      onclick: async () => {
        const res = await fetch('/api/admin/forms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nameIn.value, slug: slugIn.value }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) { err.textContent = d.error || 'Could not create form'; err.style.display = 'block'; return; }
        await ctx.switchForm(d.form.slug);
      }
    }, 'Create Exhibition Form')
  ]);
}