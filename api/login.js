import {
  authenticateUser,
  buildSessionCookie,
  issueSessionToken,
  loadSupabaseState,
  readBodyJson,
  saveSupabaseState,
  sendApiJson
} from './_lib/supabaseStore.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendApiJson(res, 405, { ok: false, error: 'Method not allowed' });
  }
  try {
    const body = await readBodyJson(req);
    const { state, version } = await loadSupabaseState();
    const auth = authenticateUser(state, body.username, body.password);
    if (!auth.ok) {
      return sendApiJson(res, 401, { ok: false, error: auth.error });
    }
    if (auth.upgraded) {
      try {
        await saveSupabaseState(state, version);
      } catch {
        // não bloqueia login caso ocorra concorrência na atualização do hash
      }
    }
    const token = issueSessionToken(auth.user);
    return sendApiJson(res, 200, { ok: true, user: auth.user, token }, {
      'Set-Cookie': buildSessionCookie(token)
    });
  } catch (err) {
    return sendApiJson(res, 500, { ok: false, error: err.message });
  }
}
