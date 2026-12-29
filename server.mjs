import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createInitialDatabase } from './public/js/seed.js';
import {
  applySyncOp,
  purgeDemoData,
  authenticateUser,
  sanitizeStateForClient,
  mergeUserSecretsOnRestore,
  canUserExecuteSyncOp,
  buildPublicTermPayload,
  applyPublicTermSignature
} from './public/js/logic.js';
import {
  getSupabaseConfig,
  getAuthenticatedSession,
  issueSessionToken,
  buildSessionCookie,
  clearSessionCookie,
  loadSupabaseState,
  saveSupabaseState,
  syncOpsWithSupabase,
  signPublicTermWithSupabase,
  uploadPhotoToSupabaseStorage
} from './api/_lib/supabaseStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

export function loadOrCreateDb(dbFilePath = DB_FILE) {
  const dir = path.dirname(dbFilePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(dbFilePath)) {
    const initial = createInitialDatabase();
    fs.writeFileSync(dbFilePath, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(dbFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    const { changed } = purgeDemoData(parsed);
    if (changed) {
      saveDb(parsed, dbFilePath);
    }
    return parsed;
  } catch {
    const initial = createInitialDatabase();
    fs.writeFileSync(dbFilePath, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
}

export function saveDb(db, dbFilePath = DB_FILE) {
  const dir = path.dirname(dbFilePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpFile = `${dbFilePath}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, dbFilePath);
}

function readJsonBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload muito grande'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

export function createAppServer(options = {}) {
  const dbFilePath = options.dbFilePath || DB_FILE;
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const sbConfig = getSupabaseConfig(env);
  const useSupabase = sbConfig.configured;

  let db = useSupabase ? null : loadOrCreateDb(dbFilePath);

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const pathname = decodeURIComponent(urlObj.pathname);

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        backend: useSupabase ? 'supabase' : 'local-file',
        configured: true,
        time: new Date().toISOString()
      });
    }

    if (req.method === 'POST' && pathname === '/api/login') {
      try {
        const body = await readJsonBody(req);
        if (useSupabase) {
          const { state, version } = await loadSupabaseState(fetchImpl, env);
          const auth = authenticateUser(state, body.username, body.password);
          if (!auth.ok) return sendJson(res, 401, { ok: false, error: auth.error });
          if (auth.upgraded) {
            try { await saveSupabaseState(state, version, fetchImpl, env); } catch {}
          }
          const token = issueSessionToken(auth.user, env);
          return sendJson(res, 200, { ok: true, user: auth.user, token }, { 'Set-Cookie': buildSessionCookie(token) });
        }
        const auth = authenticateUser(db, body.username, body.password);
        if (!auth.ok) return sendJson(res, 401, { ok: false, error: auth.error });
        if (auth.upgraded) {
          saveDb(db, dbFilePath);
        }
        const token = issueSessionToken(auth.user, env);
        return sendJson(res, 200, { ok: true, user: auth.user, token }, { 'Set-Cookie': buildSessionCookie(token) });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/logout') {
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
    }

    if (req.method === 'POST' && pathname === '/api/upload-photo') {
      const session = getAuthenticatedSession(req, env);
      if (!session) return sendJson(res, 401, { ok: false, error: 'Sessão expirada ou não autenticada.' });
      try {
        const body = await readJsonBody(req);
        const dataUrl = String(body.dataUrl || '');
        if (!dataUrl.startsWith('data:image/')) {
          return sendJson(res, 400, { ok: false, error: 'Imagem inválida' });
        }
        const uploaded = await uploadPhotoToSupabaseStorage(dataUrl, body.prefix || 'prod', fetchImpl, env);
        return sendJson(res, 200, { ok: true, ...uploaded });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'GET' && pathname === '/api/state') {
      const session = getAuthenticatedSession(req, env);
      if (!session) return sendJson(res, 401, { ok: false, error: 'Sessão expirada ou não autenticada.' });
      try {
        if (useSupabase) {
          const { state } = await loadSupabaseState(fetchImpl, env);
          return sendJson(res, 200, { ok: true, state: sanitizeStateForClient(state) });
        }
        return sendJson(res, 200, { ok: true, state: sanitizeStateForClient(db) });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/sync') {
      const session = getAuthenticatedSession(req, env);
      if (!session) return sendJson(res, 401, { ok: false, error: 'Sessão expirada ou não autenticada.' });
      try {
        const body = await readJsonBody(req);
        const ops = Array.isArray(body.ops) ? body.ops : [];

        if (useSupabase) {
          const result = await syncOpsWithSupabase(ops, fetchImpl, env, session);
          if (result?.state) result.state = sanitizeStateForClient(result.state);
          return sendJson(res, 200, result);
        }

        const liveUser = (db.usuarios || []).find((u) => u.id === session.uid);
        const results = [];
        let changed = false;

        for (const op of ops) {
          if (!liveUser || liveUser.ativo === false || !canUserExecuteSyncOp(liveUser, op?.type)) {
            results.push({ opId: op?.opId, ok: false, error: 'Sem permissão para executar esta operação.' });
            continue;
          }
          const r = applySyncOp(db, op);
          results.push({ opId: op?.opId, ...r });
          if (r.ok && !r.duplicate) {
            changed = true;
          }
        }

        if (changed) {
          saveDb(db, dbFilePath);
        }

        return sendJson(res, 200, { ok: true, results, state: sanitizeStateForClient(db) });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'GET' && pathname === '/api/termo-publico') {
      try {
        const token = String(urlObj.searchParams.get('t') || '').trim();
        if (!token) {
          return sendJson(res, 400, { ok: false, error: 'Link de assinatura inválido.' });
        }
        const snapshot = useSupabase ? (await loadSupabaseState(fetchImpl, env)).state : db;
        const termo = (snapshot?.termosProducao || []).find((t) => t.assinaturaToken === token);
        if (!termo) {
          return sendJson(res, 404, { ok: false, error: 'Termo de produção não encontrado ou link expirado.' });
        }
        return sendJson(res, 200, { ok: true, termo: buildPublicTermPayload(termo) });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/termo-publico') {
      try {
        const body = await readJsonBody(req);
        const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
        const userAgent = String(req.headers['user-agent'] || '');

        if (useSupabase) {
          const result = await signPublicTermWithSupabase(
            {
              token: body?.token,
              nomeAssinante: body?.nomeAssinante,
              imagemDataUrl: body?.imagemDataUrl,
              ip,
              userAgent
            },
            fetchImpl,
            env
          );
          if (!result.ok) {
            return sendJson(res, result.status || 400, { ok: false, error: result.error });
          }
          return sendJson(res, 200, { ok: true, termo: buildPublicTermPayload(result.termo) });
        }

        const result = applyPublicTermSignature(db, {
          token: body?.token,
          nomeAssinante: body?.nomeAssinante,
          imagemUrl: body?.imagemDataUrl,
          ip,
          userAgent
        });
        if (!result.ok) {
          return sendJson(res, result.status || 400, { ok: false, error: result.error });
        }
        saveDb(db, dbFilePath);
        return sendJson(res, 200, { ok: true, termo: buildPublicTermPayload(result.termo) });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'GET' && pathname === '/api/backup') {
      const session = getAuthenticatedSession(req, env);
      if (!session || session.perfil !== 'ADMIN') {
        return sendJson(res, 403, { ok: false, error: 'Apenas Administradores podem baixar backup.' });
      }
      try {
        const dateStr = new Date().toISOString().slice(0, 10);
        const snapshot = useSupabase ? (await loadSupabaseState(fetchImpl, env)).state : db;
        return sendJson(res, 200, sanitizeStateForClient(snapshot), {
          'Content-Disposition': `attachment; filename="controle-producao-backup-${dateStr}.json"`
        });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/restore') {
      const session = getAuthenticatedSession(req, env);
      if (!session || session.perfil !== 'ADMIN') {
        return sendJson(res, 403, { ok: false, error: 'Apenas Administradores podem restaurar backup.' });
      }
      try {
        const body = await readJsonBody(req);
        const candidate = body.state || body;
        if (!candidate || !Array.isArray(candidate.usuarios) || !Array.isArray(candidate.produtos) || !Array.isArray(candidate.producoes)) {
          return sendJson(res, 400, { ok: false, error: 'Arquivo de backup inválido' });
        }
        candidate.updatedAt = new Date().toISOString();

        if (useSupabase) {
          const { state: existingState } = await loadSupabaseState(fetchImpl, env);
          mergeUserSecretsOnRestore(candidate, existingState);
          const saved = await saveSupabaseState(candidate, null, fetchImpl, env);
          return sendJson(res, 200, { ok: true, state: sanitizeStateForClient(saved.state) });
        }

        mergeUserSecretsOnRestore(candidate, db);
        db = candidate;
        saveDb(db, dbFilePath);
        return sendJson(res, 200, { ok: true, state: sanitizeStateForClient(db) });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    // Serve static files from public/
    let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const safePath = path.normalize(path.join(PUBLIC_DIR, relPath));
    if (!safePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Acesso negado');
      return;
    }

    let targetFile = safePath;
    if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
      // SPA fallback for client routes
      targetFile = path.join(PUBLIC_DIR, 'index.html');
    }

    const ext = path.extname(targetFile).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const cacheHeader = relPath === 'sw.js' ? 'no-cache, no-store, must-revalidate' : 'public, max-age=300';

    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': cacheHeader
    });
    fs.createReadStream(targetFile).pipe(res);
  });

  return server;
}

function getLocalNetworkUrls(port) {
  const urls = [`http://localhost:${port}`];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  const PORT = Number(process.env.PORT) || 3000;
  const sbCfg = getSupabaseConfig();
  const server = createAppServer();
  server.listen(PORT, '0.0.0.0', () => {
    console.log('\n=================================================');
    console.log('  CONTROLE DE PRODUÇÃO - SOMADEIRAS (PWA)');
    console.log('=================================================');
    for (const url of getLocalNetworkUrls(PORT)) {
      console.log(`  Acesse: ${url}`);
    }
    console.log(`  Banco de dados: ${sbCfg.configured ? 'Supabase (nuvem)' : 'data/db.json (local)'}`);
    console.log('=================================================\n');
  });
}
