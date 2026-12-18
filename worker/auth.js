import { json, logActivity } from './utils.js';

async function sha256Bytes(str) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)));
}

function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const toHex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
const fromHex = hex => new Uint8Array(hex.match(/.{2}/g).map(b => parseInt(b, 16)));

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 10000, hash: 'SHA-256' }, key, 256);
  return `${toHex(salt)}:${toHex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password, stored) {
  const [saltHex, hashHex] = String(stored || '').split(':');
  if (!saltHex || !hashHex) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromHex(saltHex), iterations: 10000, hash: 'SHA-256' }, key, 256);
  return timingSafeEqualBytes(new Uint8Array(bits), fromHex(hashHex));
}

async function signHmac(data, secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

async function makeSessionCookie(sessionObj, url, env) {
  const payload = btoa(JSON.stringify(sessionObj));
  const sig = await signHmac(payload, env.SESSION_SECRET);
  const sec = url.protocol === 'https:' ? '; Secure' : '';
  return `admin_session=${payload}.${sig}; Path=/; HttpOnly${sec}; SameSite=Strict; Max-Age=43200`;
}

export async function isUsernameTaken(username, excludeId, env) {
  const existing = await env.DB.prepare('SELECT id FROM admins WHERE username = ? AND id != ?').bind(username, excludeId).first();
  if (existing) return true;
  if (username === 'superadmin' && excludeId !== 'super') {
    const superRow = await env.DB.prepare(`SELECT 1 FROM admins WHERE id = 'super'`).first();
    if (!superRow) return true;
  }
  return false;
}

export async function handleAdminSignup(request, url, env) {
  if (!env.SESSION_SECRET) return json({ error: 'SESSION_SECRET not configured' }, 500);
  const body = await request.json().catch(() => null);
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!/^[a-z0-9_.-]{3,30}$/.test(username)) return json({ error: 'Username must be 3–30 chars (letters, numbers, _ . -)' }, 400);
  if (password.length < 6) return json({ error: 'Password must be at least 6 characters' }, 400);
  if (await isUsernameTaken(username, '', env)) return json({ error: `Username "${username}" is already taken` }, 409);

  const id = crypto.randomUUID(), now = new Date().toISOString(), hash = await hashPassword(password);
  await env.DB.prepare(
    'INSERT INTO admins (id, username, role, password_hash, active, created_at, last_login_at) VALUES (?, ?, ?, ?, 1, ?, ?)'
  ).bind(id, username, 'admin', hash, now, now).run();

  const sessionObj = { role: 'admin', adminId: id, username, exp: Date.now() + 43200000 };
  await logActivity(env.DB, sessionObj, null, 'Admin Signed Up', `@${username}`);
  return json({ ok: true, role: 'admin' }, 201, { 'Set-Cookie': await makeSessionCookie(sessionObj, url, env) });
}

export async function handleAdminLogin(request, url, env) {
  if (!env.SESSION_SECRET) return json({ error: 'SESSION_SECRET not configured' }, 500);
  const body = await request.json().catch(() => null);
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!password) return json({ error: 'Password is required' }, 400);

  let sessionObj = null;
  const customSuper = await env.DB.prepare(`SELECT * FROM admins WHERE id = 'super'`).first();

  if (!customSuper && (!username || username === 'superadmin') && env.ADMIN_PASSWORD) {
    const [a, b] = await Promise.all([sha256Bytes(password), sha256Bytes(env.ADMIN_PASSWORD)]);
    if (timingSafeEqualBytes(a, b)) sessionObj = { role: 'super', adminId: 'super', username: 'superadmin', exp: Date.now() + 43200000 };
  }

  if (!sessionObj && username) {
    const adminRow = await env.DB.prepare('SELECT * FROM admins WHERE username = ?').bind(username).first();
    if (adminRow && (await verifyPassword(password, adminRow.password_hash))) {
      if (!adminRow.active) return json({ error: 'Account disabled by Super Admin' }, 403);
      await env.DB.prepare('UPDATE admins SET last_login_at = ? WHERE id = ?').bind(new Date().toISOString(), adminRow.id).run();
      sessionObj = { role: adminRow.role, adminId: adminRow.id, username: adminRow.username, exp: Date.now() + 43200000 };
      if (adminRow.role !== 'super') await logActivity(env.DB, sessionObj, null, 'Admin Logged In', `@${adminRow.username}`);
    }
  }

  if (!sessionObj) return json({ error: 'Invalid username or password' }, 401);
  return json({ ok: true, role: sessionObj.role }, 200, { 'Set-Cookie': await makeSessionCookie(sessionObj, url, env) });
}

export function handleLogout(url) {
  const sec = url.protocol === 'https:' ? '; Secure' : '';
  return json({ ok: true }, 200, { 'Set-Cookie': `admin_session=; Path=/; HttpOnly${sec}; SameSite=Strict; Max-Age=0` });
}

export async function verifySessionCookie(request, env) {
  const match = (request.headers.get('Cookie') || '').match(/admin_session=([^;]+)/);
  if (!match || !env.SESSION_SECRET) return null;
  const [payload, sig] = match[1].split('.');
  if (!payload || !sig || sig !== (await signHmac(payload, env.SESSION_SECRET))) return null;
  try {
    const data = JSON.parse(atob(payload));
    return data.exp > Date.now() ? data : null;
  } catch { return null; }
}

export async function handleUpdateOwnAccount(request, url, session, env) {
  const body = await request.json().catch(() => null);
  const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
  const newUsername = typeof body?.newUsername === 'string' ? body.newUsername.trim().toLowerCase() : session.username;
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

  if (!currentPassword) return json({ error: 'Current password is required' }, 400);
  if (!/^[a-z0-9_.-]{3,30}$/.test(newUsername)) return json({ error: 'Username must be 3–30 chars (letters, numbers, _ . -)' }, 400);
  if (newPassword && newPassword.length < 6) return json({ error: 'New password must be at least 6 characters' }, 400);

  const existingRow = await env.DB.prepare('SELECT * FROM admins WHERE id = ?').bind(session.adminId).first();
  let currentValid = false;
  if (existingRow) currentValid = await verifyPassword(currentPassword, existingRow.password_hash);
  else if (session.role === 'super' && env.ADMIN_PASSWORD) {
    const [a, b] = await Promise.all([sha256Bytes(currentPassword), sha256Bytes(env.ADMIN_PASSWORD)]);
    currentValid = timingSafeEqualBytes(a, b);
  }
  if (!currentValid) return json({ error: 'Current password is incorrect' }, 401);
  if (await isUsernameTaken(newUsername, session.adminId, env)) return json({ error: `Username "${newUsername}" is already taken` }, 409);

  const nextHash = newPassword ? await hashPassword(newPassword) : (existingRow ? existingRow.password_hash : await hashPassword(currentPassword));
  const now = new Date().toISOString();

  if (existingRow) {
    await env.DB.prepare('UPDATE admins SET username = ?, password_hash = ? WHERE id = ?').bind(newUsername, nextHash, session.adminId).run();
  } else {
    await env.DB.prepare(`INSERT INTO admins (id, username, role, password_hash, active, created_at, last_login_at) VALUES ('super', ?, 'super', ?, 1, ?, ?)`)
      .bind(newUsername, nextHash, now, now).run();
  }
  if (newUsername !== session.username) {
    await env.DB.prepare('UPDATE forms SET owner_username = ? WHERE owner_id = ?').bind(newUsername, session.adminId).run();
  }

  const nextSession = { ...session, username: newUsername, exp: Date.now() + 43200000 };
  await logActivity(env.DB, nextSession, null, 'Updated Own Account', `@${session.username} -> @${newUsername}`);
  return json({ ok: true, username: newUsername }, 200, { 'Set-Cookie': await makeSessionCookie(nextSession, url, env) });
}