import { readBodyJson, sendApiJson, uploadPhotoToSupabaseStorage } from './_lib/supabaseStore.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendApiJson(res, 405, { ok: false, error: 'Method not allowed' });
  }
  try {
    const body = await readBodyJson(req);
    const dataUrl = String(body.dataUrl || '');
    if (!dataUrl.startsWith('data:image/')) {
      return sendApiJson(res, 400, { ok: false, error: 'Imagem inválida' });
    }
    const result = await uploadPhotoToSupabaseStorage(dataUrl, body.prefix || 'prod');
    return sendApiJson(res, 200, { ok: true, ...result });
  } catch (err) {
    return sendApiJson(res, 500, { ok: false, error: err.message });
  }
}
