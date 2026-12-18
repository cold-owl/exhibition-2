import { json } from './utils.js';
import { ensureSchema, resolveAdminForm } from './db.js';
import { handleAdminSignup, handleAdminLogin, handleLogout, verifySessionCookie, handleUpdateOwnAccount } from './auth.js';
import { handleGetSurvey, handleGetPublicResults, handlePostStart, handlePostResponse } from './public.js';
import {
  handleCreateForm, handleRenameForm, handleDeleteForm, handleUpdateWelcome, handleUpdateExperience,
  handleUpdateSurvey, handleGetStats, handleExportCsv, handleSimulate, handleClearData,
  handleSuperOverview, handleUpdateDefaultPage, handleToggleAdmin, handleSuperUpdateAdmin, handleDeleteAdmin
} from './admin.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    try {
      await ensureSchema(env.DB);

      if (pathname === '/api/survey' && request.method === 'GET') return await handleGetSurvey(url, env);
      if (pathname === '/api/results' && request.method === 'GET') return await handleGetPublicResults(url, env);
      if (pathname === '/api/starts' && request.method === 'POST') return await handlePostStart(request, env);
      if (pathname === '/api/responses' && request.method === 'POST') return await handlePostResponse(request, env);
      if (pathname === '/api/admin/login' && request.method === 'POST') return await handleAdminLogin(request, url, env);
      if (pathname === '/api/admin/signup' && request.method === 'POST') return await handleAdminSignup(request, url, env);
      if (pathname === '/api/admin/logout' && request.method === 'POST') return handleLogout(url);

      if (pathname.startsWith('/api/admin/') || pathname.startsWith('/api/super/')) {
        const session = await verifySessionCookie(request, env);
        if (!session) return json({ error: 'Unauthorized' }, 401);
        if (session.role !== 'super') {
          const row = await env.DB.prepare('SELECT active FROM admins WHERE id = ?').bind(session.adminId).first();
          if (!row || !row.active) return json({ error: 'Account disabled by Super Admin' }, 403);
        }

        if (pathname === '/api/admin/account' && request.method === 'PUT') return await handleUpdateOwnAccount(request, url, session, env);
        if (pathname.startsWith('/api/super/')) {
          if (session.role !== 'super') return json({ error: 'Super Admin required' }, 403);
          if (pathname === '/api/super/overview' && request.method === 'GET') return await handleSuperOverview(env);
          if (pathname === '/api/super/default-page' && request.method === 'PUT') return await handleUpdateDefaultPage(request, session, env);
          if (pathname === '/api/super/admin-toggle' && request.method === 'POST') return await handleToggleAdmin(request, session, env);
          if (pathname === '/api/super/admin-update' && request.method === 'PUT') return await handleSuperUpdateAdmin(request, session, env);
          if (pathname === '/api/super/admins' && request.method === 'DELETE') return await handleDeleteAdmin(url, session, env);
          return json({ error: 'Not found' }, 404);
        }

        if (pathname === '/api/admin/forms' && request.method === 'POST') return await handleCreateForm(request, session, env);
        if (pathname === '/api/admin/forms' && request.method === 'PATCH') return await handleRenameForm(request, session, env);
        if (pathname === '/api/admin/forms' && request.method === 'DELETE') return await handleDeleteForm(url, session, env);
        if (pathname === '/api/admin/stats' && request.method === 'GET') return await handleGetStats(url, session, env);

        const targetForm = await resolveAdminForm(url, session, env);
        if (pathname === '/api/admin/export' && request.method === 'GET') return await handleExportCsv(url, targetForm, env);
        if (pathname === '/api/admin/survey' && request.method === 'PUT') return await handleUpdateSurvey(request, targetForm, session, env);
        if (pathname === '/api/admin/welcome' && request.method === 'PUT') return await handleUpdateWelcome(request, targetForm, session, env);
        if (pathname === '/api/admin/experience' && request.method === 'PUT') return await handleUpdateExperience(request, targetForm, session, env);
        if (pathname === '/api/admin/simulate' && request.method === 'POST') return await handleSimulate(request, targetForm, session, env);
        if (pathname === '/api/admin/responses' && request.method === 'DELETE') return await handleClearData(targetForm, session, env);
      }

      return json({ error: 'Not found' }, 404);
    } catch (err) {
      return json({ error: err.message || 'Server error' }, err.status || 500);
    }
  }
};