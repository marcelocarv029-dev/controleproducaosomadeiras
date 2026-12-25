import { getSupabaseConfig, sendApiJson } from './_lib/supabaseStore.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendApiJson(res, 405, { ok: false, error: 'Method not allowed' });
  }
  const cfg = getSupabaseConfig();
  const wantsPing = String(req.url || '').includes('ping=1');
  let keepAlive = null;

  if (wantsPing && cfg.configured) {
    try {
      const headers = { apikey: cfg.key };
      if (String(cfg.key).startsWith('eyJ')) {
        headers.Authorization = `Bearer ${cfg.key}`;
      }
      const pingRes = await fetch(`${cfg.url}/rest/v1/cp_state?select=id&limit=1`, {
        method: 'GET',
        headers
      });
      keepAlive = pingRes.ok ? 'ok' : `status_${pingRes.status}`;
    } catch {
      keepAlive = 'error';
    }
  }

  return sendApiJson(res, 200, {
    ok: true,
    backend: 'supabase',
    configured: cfg.configured,
    ...(keepAlive ? { keepAlive } : {}),
    time: new Date().toISOString()
  });
}
