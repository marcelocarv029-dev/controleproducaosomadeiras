import {
  loadSupabaseState,
  signPublicTermWithSupabase,
  buildPublicTermPayload,
  readBodyJson,
  sendApiJson
} from './_lib/supabaseStore.js';

export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const token = String(req.query?.t || reqUrl.searchParams.get('t') || '').trim();
      if (!token) {
        return sendApiJson(res, 400, { ok: false, error: 'Link de assinatura inválido.' });
      }
      const { state } = await loadSupabaseState();
      const termo = (state?.termosProducao || []).find((t) => t.assinaturaToken === token);
      if (!termo) {
        return sendApiJson(res, 404, { ok: false, error: 'Termo de produção não encontrado ou link expirado.' });
      }
      return sendApiJson(res, 200, { ok: true, termo: buildPublicTermPayload(termo) });
    } catch (err) {
      return sendApiJson(res, 500, { ok: false, error: err.message });
    }
  }

  if (req.method === 'POST') {
    try {
      const body = await readBodyJson(req);
      const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
      const userAgent = String(req.headers['user-agent'] || '');
      const result = await signPublicTermWithSupabase({
        token: body?.token,
        nomeAssinante: body?.nomeAssinante,
        imagemDataUrl: body?.imagemDataUrl,
        ip,
        userAgent
      });
      if (!result.ok) {
        return sendApiJson(res, result.status || 400, { ok: false, error: result.error });
      }
      return sendApiJson(res, 200, { ok: true, termo: buildPublicTermPayload(result.termo) });
    } catch (err) {
      return sendApiJson(res, 500, { ok: false, error: err.message });
    }
  }

  return sendApiJson(res, 405, { ok: false, error: 'Method not allowed' });
}
