import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';

import { createInitialDatabase } from '../public/js/seed.js';
import { mutateAndQueue } from '../public/js/db.js';
import { getLocalDateStr, getLocalTimeStr, addDays, getMonthBounds, hashPassword, verifyPassword } from '../public/js/utils.js';
import {
  SECTORS,
  ROLES,
  PROD_STATUS,
  TERM_SERVICES,
  getMoveisFavoriteProducts,
  filterProductsWithWildcard,
  computeProductionSummary,
  computeDashboardKpis,
  computeOrdersSummary,
  computeSalesOrders,
  parseOrderScreenshotText,
  parseBulkProductsText,
  computeStockBalances,
  computeDatabaseHealth,
  getArchiveCutoffDate,
  extractArchivableSnapshot,
  computeBreakageRanking,
  formatMarceneiros,
  parseVoiceProduction,
  executeGlobalSearch,
  applySyncOp,
  authenticateUser,
  sanitizeStateForClient,
  mergeUserSecretsOnRestore,
  canUserExecuteSyncOp,
  canAccessModule,
  canManageTerms,
  canDeleteTerm,
  canDeleteOrder,
  canUndoStockExit,
  canEditEntry,
  canRegisterProduction,
  getDefaultRouteForUser,
  purgeDemoData,
  buildPublicTermPayload,
  applyPublicTermSignature,
  computeTermIntegrityHash,
  renderTermDocumentHtml
} from '../public/js/logic.js';
import { createAppServer } from '../server.mjs';
import {
  getSupabaseConfig,
  loadSupabaseState,
  syncOpsWithSupabase,
  uploadPhotoToSupabaseStorage
} from '../api/_lib/supabaseStore.js';
import healthHandler from '../api/health.js';

function createTestDatabase() {
  const db = createInitialDatabase();
  const hoje = getLocalDateStr();
  db.produtos = [
    { id: 'prd_canaleta14', nome: 'Canaleta 14', setor: SECTORS.PRE_MOLDADOS, unidade: 'UN', codigo: 'PM001', ativo: true, foto: '' },
    { id: 'prd_manilha30', nome: 'Manilha 30', setor: SECTORS.PRE_MOLDADOS, unidade: 'UN', codigo: 'PM003', ativo: true, foto: '' },
    { id: 'prd_estaca2m', nome: 'Estaca 2M', setor: SECTORS.PRE_MOLDADOS, unidade: 'UN', codigo: 'PM004', ativo: true, foto: '' },
    { id: 'prd_bloco14', nome: 'Bloco 14', setor: SECTORS.PRE_MOLDADOS, unidade: 'UN', codigo: 'PM005', ativo: true, foto: '' },
    { id: 'prd_porta080', nome: 'Porta 0,80 x 2,10', setor: SECTORS.MARCENARIA, unidade: 'UN', codigo: 'MC001', ativo: true, foto: '' },
    { id: 'prd_mesa', nome: 'Mesa de Madeira', setor: SECTORS.MARCENARIA, unidade: 'UN', codigo: 'MC005', ativo: true, foto: '' }
  ];
  db.producoes = [
    {
      id: 'reg_hoje_1', produtoId: 'prd_canaleta14', setor: SECTORS.PRE_MOLDADOS,
      quantidade: 120, quantidadeQuebrada: 8, quantidadeAproveitavel: 112, quantidadeConferida: 112,
      data: hoje, hora: '08:40', usuarioId: 'usr_pre', criadoPorId: 'usr_pre', status: PROD_STATUS.ENTRADA_REALIZADA
    },
    {
      id: 'reg_hoje_2', produtoId: 'prd_manilha30', setor: SECTORS.PRE_MOLDADOS,
      quantidade: 25, quantidadeQuebrada: 0, quantidadeAproveitavel: 25, quantidadeConferida: null,
      data: hoje, hora: '09:50', usuarioId: 'usr_pre', criadoPorId: 'usr_pre', status: PROD_STATUS.PRODUZIDO
    },
    {
      id: 'reg_hoje_3', produtoId: 'prd_estaca2m', setor: SECTORS.PRE_MOLDADOS,
      quantidade: 50, quantidadeQuebrada: 2, quantidadeAproveitavel: 48, quantidadeConferida: 48,
      data: hoje, hora: '11:10', usuarioId: 'usr_pre', criadoPorId: 'usr_pre', status: PROD_STATUS.ENTRADA_REALIZADA
    },
    {
      id: 'reg_hoje_4', produtoId: 'prd_porta080', setor: SECTORS.MARCENARIA,
      quantidade: 8, quantidadeQuebrada: 0, quantidadeAproveitavel: 8, quantidadeConferida: 8,
      data: hoje, hora: '10:05', usuarioId: 'usr_mar', criadoPorId: 'usr_mar', status: PROD_STATUS.ENTRADA_REALIZADA
    },
    {
      id: 'reg_hoje_5', produtoId: 'prd_mesa', setor: SECTORS.MARCENARIA,
      quantidade: 3, quantidadeQuebrada: 0, quantidadeAproveitavel: 3, quantidadeConferida: 3,
      data: hoje, hora: '14:20', usuarioId: 'usr_mar', criadoPorId: 'usr_mar', status: PROD_STATUS.CONFERIDO
    }
  ];
  return db;
}

test('Banco inicial em produção começa limpo (sem produtos nem produções falsas)', () => {
  const db = createInitialDatabase();
  assert.equal(db.produtos.length, 0);
  assert.equal(db.producoes.length, 0);
  assert.equal(db.quebras.length, 0);
  assert.equal(db.entradas.length, 0);
  assert.equal(db.notificacoes.length, 0);
  assert.equal(db.usuarios.length, 5);
});

test('Cálculo automático: produção bruta - quebras = aproveitável e status correto', () => {
  const db = createTestDatabase();
  const actor = db.usuarios[0];

  const r1 = applySyncOp(db, {
    opId: 'op_prod_1',
    type: 'SAVE_PRODUCTION',
    actorId: actor.id,
    actorName: actor.nome,
    payload: { produtoId: 'prd_canaleta14', quantidade: 120 }
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.record.status, PROD_STATUS.PRODUZIDO);

  const r2 = applySyncOp(db, {
    opId: 'op_brk_1',
    type: 'REGISTER_BREAKAGE',
    actorId: actor.id,
    actorName: actor.nome,
    payload: { producaoId: r1.record.id, quantidade: 8, motivo: 'Desenforma' }
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.record.quantidadeQuebrada, 8);
  assert.equal(r2.record.quantidadeAproveitavel, 112);

  const summary = computeProductionSummary(r2.record);
  assert.equal(summary.produzida, 120);
  assert.equal(summary.quebrada, 8);
  assert.equal(summary.aproveitavel, 112);
  assert.equal(summary.entradaRealizada, false);
  assert.equal(summary.statusBadge, '🟠 AGUARDANDO ENTRADA');
});

test('Conferência detecta divergência sem apagar valor original e permite entrada', () => {
  const db = createTestDatabase();
  const confUser = db.usuarios.find((u) => u.perfil === ROLES.CONFERENCIA);

  const r1 = applySyncOp(db, {
    opId: 'op_p2',
    type: 'SAVE_PRODUCTION',
    actorId: 'usr_pre',
    payload: { produtoId: 'prd_canaleta14', quantidade: 120 }
  });
  applySyncOp(db, {
    opId: 'op_b2',
    type: 'REGISTER_BREAKAGE',
    actorId: 'usr_pre',
    payload: { producaoId: r1.record.id, quantidade: 8 }
  });

  const c1 = applySyncOp(db, {
    opId: 'op_c2',
    type: 'CONFIRM_CONFERENCE',
    actorId: confUser.id,
    actorName: confUser.nome,
    payload: { producaoId: r1.record.id, quantidadeConferida: 110 }
  });
  assert.equal(c1.ok, true);
  assert.equal(c1.record.status, PROD_STATUS.DIVERGENCIA);
  assert.equal(c1.record.quantidade, 120);
  assert.equal(c1.record.quantidadeAproveitavel, 112);
  assert.equal(c1.record.quantidadeConferida, 110);
  assert.equal(db.divergencias.length, 1);
  assert.equal(db.divergencias[0].diferenca, -2);

  const e1 = applySyncOp(db, {
    opId: 'op_e2',
    type: 'MARK_ENTRY',
    actorId: confUser.id,
    actorName: confUser.nome,
    payload: { producaoId: r1.record.id }
  });
  assert.equal(e1.ok, true);
  assert.equal(e1.record.status, PROD_STATUS.ENTRADA_REALIZADA);
  assert.equal(e1.entrada.quantidade, 110);
});

test('Idempotência na sincronização offline: mesmo opId não duplica produção', () => {
  const db = createTestDatabase();
  const initialCount = db.producoes.length;

  const op = {
    opId: 'op_sync_dup_1',
    type: 'SAVE_PRODUCTION',
    actorId: 'usr_pre',
    payload: { produtoId: 'prd_manilha30', quantidade: 30 }
  };

  const first = applySyncOp(db, op);
  const second = applySyncOp(db, op);

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal(db.producoes.length, initialCount + 1);
});

test('Auditoria: impede exclusão de produto utilizado e preserva histórico ao corrigir', () => {
  const db = createTestDatabase();

  const delUsed = applySyncOp(db, {
    opId: 'op_del_used',
    type: 'DELETE_PRODUCT',
    actorId: 'usr_admin',
    payload: { id: 'prd_canaleta14' }
  });
  assert.equal(delUsed.ok, false);

  const corr = applySyncOp(db, {
    opId: 'op_corr_1',
    type: 'CORRECT_PRODUCTION',
    actorId: 'usr_admin',
    actorName: 'Admin',
    payload: {
      producaoId: 'reg_hoje_2',
      quantidade: 30,
      quantidadeQuebrada: 2,
      motivo: 'Contagem revisada'
    }
  });
  assert.equal(corr.ok, true);
  assert.equal(corr.record.quantidade, 30);
  assert.equal(corr.record.quantidadeAproveitavel, 28);
  assert.equal(db.historicoAlteracoes.length, 1);
  assert.equal(db.historicoAlteracoes[0].valorAnterior.quantidade, 25);
  assert.equal(db.historicoAlteracoes[0].novoValor.quantidade, 30);
});

test('Comando de voz para produção interpreta corretamente frases em português', () => {
  const db = createTestDatabase();

  const p1 = parseVoiceProduction('Produzi 120 canaletas 14', db.produtos);
  assert.equal(p1.product?.id, 'prd_canaleta14');
  assert.equal(p1.quantity, 120);
  assert.equal(p1.confidence, 'high');

  const p2 = parseVoiceProduction('oito portas 0,80', db.produtos);
  assert.equal(p2.product?.id, 'prd_porta080');
  assert.equal(p2.quantity, 8);
  assert.equal(p2.confidence, 'high');

  const p3 = parseVoiceProduction('cinquenta manilhas 30', db.produtos);
  assert.equal(p3.product?.id, 'prd_manilha30');
  assert.equal(p3.quantity, 50);
  assert.equal(p3.confidence, 'high');
});

test('Busca global interpreta intenções por texto/voz', () => {
  const db = createTestDatabase();
  const admin = db.usuarios.find((u) => u.perfil === ROLES.ADMIN);

  const rTodayCanaleta = executeGlobalSearch(db, 'Quero ver as canaletas produzidas hoje', admin);
  assert.ok(rTodayCanaleta.producoes.some((r) => r.produtoId === 'prd_canaleta14'));

  const rPending = executeGlobalSearch(db, 'O que ainda não entrou?', admin);
  assert.ok(rPending.producoes.length >= 2);
  assert.ok(rPending.producoes.every((r) => r.status !== PROD_STATUS.ENTRADA_REALIZADA));

  const rBroken = executeGlobalSearch(db, 'Produtos quebrados', admin);
  assert.ok(rBroken.producoes.every((r) => (r.quantidadeQuebrada || 0) > 0));

  const rMarcenaria = executeGlobalSearch(db, 'Produção da marcenaria', admin);
  assert.ok(rMarcenaria.producoes.every((r) => r.setor === SECTORS.MARCENARIA));
});

test('Permissões e rotas iniciais por perfil de usuário', () => {
  const db = createTestDatabase();
  const admin = db.usuarios.find((u) => u.perfil === ROLES.ADMIN);
  const patrao = db.usuarios.find((u) => u.perfil === ROLES.PATRAO);
  const conf = db.usuarios.find((u) => u.perfil === ROLES.CONFERENCIA);
  const prodPre = db.usuarios.find((u) => u.usuario === 'premoldados');

  assert.equal(getDefaultRouteForUser(patrao), 'painel');
  assert.equal(getDefaultRouteForUser(conf), 'conferencia');
  assert.equal(getDefaultRouteForUser(prodPre), 'premoldados');
  assert.equal(getDefaultRouteForUser(admin), 'inicio');

  assert.equal(canEditEntry(prodPre), false);
  assert.equal(canEditEntry(conf), true);
  assert.equal(canRegisterProduction(conf), false);
  assert.equal(canRegisterProduction(prodPre), true);
});

test('KPIs do Painel somam corretamente produzidos, quebrados, entradas e pendentes', () => {
  const db = createTestDatabase();
  const kpis = computeDashboardKpis(db.producoes);

  assert.equal(kpis.produzidos, 206);
  assert.equal(kpis.quebrados, 10);
  assert.equal(kpis.entradasRealizadas, 168);
  assert.equal(kpis.pendentes, 28);
});

function invokeServer(server, { method = 'GET', url = '/', body = null, headers = {} }) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = { 'content-type': 'application/json', ...headers };
    req.destroy = () => {};

    const chunks = [];
    const res = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        cb();
      }
    });
    res.statusCode = 200;
    res.headers = {};
    res.writeHead = (code, headers = {}) => {
      res.statusCode = code;
      res.headers = headers;
    };
    res.end = (data) => {
      if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(data));
      resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8')
      });
    };

    server.emit('request', req, res);
    queueMicrotask(() => {
      if (body !== null) {
        req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)));
      }
      req.emit('end');
    });
  });
}

test('Servidor HTTP PWA e API /api/sync funcionam ponta a ponta', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-test-'));
  const tmpDb = path.join(tmpDir, 'db.json');
  const server = createAppServer({ dbFilePath: tmpDb });

  try {
    const htmlRes = await invokeServer(server, { method: 'GET', url: '/' });
    assert.equal(htmlRes.status, 200);
    assert.ok(htmlRes.body.includes('CONTROLE DE PRODUÇÃO'));

    const manifestRes = await invokeServer(server, { method: 'GET', url: '/manifest.webmanifest' });
    assert.equal(manifestRes.status, 200);

    // Sem sessão -> 401
    const unauthSync = await invokeServer(server, { method: 'POST', url: '/api/sync', body: { ops: [] } });
    assert.equal(unauthSync.status, 401);

    const loginRes = await invokeServer(server, {
      method: 'POST',
      url: '/api/login',
      body: { username: 'admin', password: '123' }
    });
    assert.equal(loginRes.status, 200);
    const { token } = JSON.parse(loginRes.body);
    assert.ok(token);
    const authHeaders = { authorization: `Bearer ${token}` };

    const syncRes = await invokeServer(server, {
      method: 'POST',
      url: '/api/sync',
      headers: authHeaders,
      body: {
        ops: [
          {
            opId: 'api_op_prd_1',
            type: 'SAVE_PRODUCT',
            actorId: 'usr_admin',
            payload: { id: 'prd_teste_1', nome: 'Bloco 14', setor: SECTORS.PRE_MOLDADOS, unidade: 'UN', codigo: 'PM001' }
          },
          {
            opId: 'api_op_1',
            type: 'SAVE_PRODUCTION',
            actorId: 'usr_pre',
            payload: { produtoId: 'prd_teste_1', quantidade: 200 }
          }
        ]
      }
    });
    assert.equal(syncRes.status, 200);
    const syncData = JSON.parse(syncRes.body);
    assert.equal(syncData.ok, true);
    assert.ok(syncData.state.producoes.some((r) => r.produtoId === 'prd_teste_1' && r.quantidade === 200));

    const backupRes = await invokeServer(server, { method: 'GET', url: '/api/backup', headers: authHeaders });
    assert.equal(backupRes.status, 200);
    const backupJson = JSON.parse(backupRes.body);
    assert.ok(Array.isArray(backupJson.produtos));
    assert.ok(backupJson.usuarios.every((u) => u.senha === undefined && u.senhaHash === undefined));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Marcenaria lança produto novo com foto e Conferência cadastra automaticamente', () => {
  const db = createTestDatabase();
  const initialProds = db.produtos.length;

  const r1 = applySyncOp(db, {
    opId: 'op_unreg_1',
    type: 'SAVE_UNREGISTERED_PRODUCTION',
    actorId: 'usr_mar',
    actorName: 'Marcos',
    payload: {
      nome: 'Aparador Rústico 1,60m',
      unidade: 'UN',
      setor: SECTORS.MARCENARIA,
      foto: 'data:image/jpeg;base64,FAKEFOTO',
      quantidade: 4
    }
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.record.produtoNaoCadastrado, true);
  assert.equal(r1.record.produtoId, null);
  assert.equal(r1.record.produtoTemp.nome, 'Aparador Rústico 1,60m');
  assert.equal(db.produtos.length, initialProds);

  const reg = applySyncOp(db, {
    opId: 'op_reg_temp_1',
    type: 'REGISTER_TEMP_PRODUCT',
    actorId: 'usr_conf',
    actorName: 'Conferente',
    payload: { producaoId: r1.record.id }
  });
  assert.equal(reg.ok, true);
  assert.equal(db.produtos.length, initialProds + 1);
  assert.equal(reg.produto.nome, 'Aparador Rústico 1,60m');
  assert.equal(reg.produto.setor, SECTORS.MARCENARIA);
  assert.equal(reg.produto.foto, 'data:image/jpeg;base64,FAKEFOTO');
  assert.ok(reg.produto.codigo.startsWith('MC'));
  assert.equal(r1.record.produtoNaoCadastrado, false);
  assert.equal(r1.record.produtoId, reg.produto.id);
});

test('Adaptador Vercel + Supabase inicializa, sincroniza ops e trata conflito de versão', async () => {
  const env = {
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_key'
  };
  const cfg = getSupabaseConfig(env);
  assert.equal(cfg.configured, true);

  const nextPublicCfg = getSupabaseConfig({
    NEXT_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_123'
  });
  assert.equal(nextPublicCfg.configured, true);
  assert.equal(nextPublicCfg.url, 'https://demo.supabase.co');
  assert.equal(nextPublicCfg.key, 'sb_publishable_123');

  let storedRow = null;
  let forceConflictOnce = true;

  const mockFetch = async (url, init = {}) => {
    assert.equal(init.headers.apikey, 'sb_secret_test_key');
    assert.equal(init.headers.Authorization, undefined);
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'GET' && url.includes('/rest/v1/cp_state?id=eq.main')) {
      return {
        ok: true,
        status: 200,
        json: async () => (storedRow ? [JSON.parse(JSON.stringify(storedRow))] : [])
      };
    }
    if (method === 'POST' && url.includes('/rest/v1/cp_state')) {
      const payload = JSON.parse(init.body);
      storedRow = { id: payload.id, data: payload.data, version: payload.version };
      return {
        ok: true,
        status: 201,
        json: async () => [JSON.parse(JSON.stringify(storedRow))]
      };
    }
    if (method === 'PATCH' && url.includes('/rest/v1/cp_state?')) {
      if (forceConflictOnce) {
        forceConflictOnce = false;
        return { ok: true, status: 200, json: async () => [] };
      }
      const payload = JSON.parse(init.body);
      storedRow = { id: 'main', data: payload.data, version: payload.version };
      return {
        ok: true,
        status: 200,
        json: async () => [JSON.parse(JSON.stringify(storedRow))]
      };
    }
    return { ok: false, status: 404, text: async () => 'Not found' };
  };

  const initState = await loadSupabaseState(mockFetch, env);
  assert.equal(initState.version, 1);
  assert.ok(Array.isArray(initState.state.produtos));

  const syncRes = await syncOpsWithSupabase(
    [
      {
        opId: 'sb_op_prd',
        type: 'SAVE_PRODUCT',
        actorId: 'usr_admin',
        payload: { id: 'prd_sb_1', nome: 'Canaleta 14', setor: SECTORS.PRE_MOLDADOS, unidade: 'UN', codigo: 'PM001' }
      },
      {
        opId: 'sb_op_1',
        type: 'SAVE_PRODUCTION',
        actorId: 'usr_pre',
        payload: { produtoId: 'prd_sb_1', quantidade: 75 }
      }
    ],
    mockFetch,
    env
  );
  assert.equal(syncRes.ok, true);
  assert.equal(forceConflictOnce, false);
  assert.ok(syncRes.state.producoes.some((r) => r.quantidade === 75));
  assert.equal(storedRow.version, 2);

  let bodyStr = '';
  const mockRes = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    end(s) { bodyStr = s; }
  };
  await healthHandler({ method: 'GET' }, mockRes);
  const health = JSON.parse(bodyStr);
  assert.equal(health.ok, true);
  assert.equal(health.backend, 'supabase');
});

test('server.mjs (Render) usa Supabase automaticamente quando variáveis estão configuradas', async () => {
  let storedRow = null;
  const env = {
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_render_test'
  };
  const mockFetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'GET' && url.includes('/rest/v1/cp_state?id=eq.main')) {
      return { ok: true, status: 200, json: async () => (storedRow ? [JSON.parse(JSON.stringify(storedRow))] : []) };
    }
    if (method === 'POST' && url.includes('/rest/v1/cp_state')) {
      const payload = JSON.parse(init.body);
      storedRow = { id: payload.id, data: payload.data, version: payload.version };
      return { ok: true, status: 201, json: async () => [JSON.parse(JSON.stringify(storedRow))] };
    }
    if (method === 'PATCH' && url.includes('/rest/v1/cp_state?')) {
      const payload = JSON.parse(init.body);
      storedRow = { id: 'main', data: payload.data, version: payload.version };
      return { ok: true, status: 200, json: async () => [JSON.parse(JSON.stringify(storedRow))] };
    }
    return { ok: false, status: 404, text: async () => 'Not found' };
  };

  const server = createAppServer({ env, fetchImpl: mockFetch });
  const healthRes = await invokeServer(server, { method: 'GET', url: '/api/health' });
  assert.equal(healthRes.status, 200);
  assert.equal(JSON.parse(healthRes.body).backend, 'supabase');

  const loginRes = await invokeServer(server, {
    method: 'POST',
    url: '/api/login',
    body: { username: 'admin', password: '123' }
  });
  assert.equal(loginRes.status, 200);
  const { token } = JSON.parse(loginRes.body);

  const syncRes = await invokeServer(server, {
    method: 'POST',
    url: '/api/sync',
    headers: { authorization: `Bearer ${token}` },
    body: {
      ops: [
        {
          opId: 'render_op_prd',
          type: 'SAVE_PRODUCT',
          actorId: 'usr_admin',
          payload: { id: 'prd_rnd_1', nome: 'Mesa', setor: SECTORS.MARCENARIA, unidade: 'UN', codigo: 'MC001' }
        },
        {
          opId: 'render_op_1',
          type: 'SAVE_PRODUCTION',
          actorId: 'usr_mar',
          payload: { produtoId: 'prd_rnd_1', quantidade: 6 }
        }
      ]
    }
  });
  assert.equal(syncRes.status, 200);
  const syncData = JSON.parse(syncRes.body);
  assert.equal(syncData.ok, true);
  assert.ok(storedRow.data.producoes.some((r) => r.produtoId === 'prd_rnd_1' && r.quantidade === 6));
});

test('Produção para Estoque vs Pedido: validação do número do pedido e persistência', () => {
  const db = createTestDatabase();
  const actor = db.usuarios[0];

  // 1. Produção para Estoque (padrão)
  const rEstoque = applySyncOp(db, {
    opId: 'op_dest_estoque',
    type: 'SAVE_PRODUCTION',
    actorId: actor.id,
    actorName: actor.nome,
    payload: {
      produtoId: 'prd_canaleta14',
      quantidade: 50,
      tipoDestino: 'ESTOQUE'
    }
  });
  assert.equal(rEstoque.ok, true);
  assert.equal(rEstoque.record.tipoDestino, 'ESTOQUE');
  assert.equal(rEstoque.record.numeroPedido, null);

  // 2. Produção para Pedido SEM número de pedido deve falhar com aviso claro
  const rPedidoSemNumero = applySyncOp(db, {
    opId: 'op_dest_ped_err',
    type: 'SAVE_PRODUCTION',
    actorId: actor.id,
    actorName: actor.nome,
    payload: {
      produtoId: 'prd_canaleta14',
      quantidade: 20,
      tipoDestino: 'PEDIDO',
      numeroPedido: ''
    }
  });
  assert.equal(rPedidoSemNumero.ok, false);
  assert.match(rPedidoSemNumero.error, /número do pedido/i);

  // 3. Produção para Pedido COM número do pedido
  const rPedidoOk = applySyncOp(db, {
    opId: 'op_dest_ped_ok',
    type: 'SAVE_PRODUCTION',
    actorId: actor.id,
    actorName: actor.nome,
    payload: {
      produtoId: 'prd_porta080',
      quantidade: 4,
      tipoDestino: 'PEDIDO',
      numeroPedido: '1045'
    }
  });
  assert.equal(rPedidoOk.ok, true);
  assert.equal(rPedidoOk.record.tipoDestino, 'PEDIDO');
  assert.equal(rPedidoOk.record.numeroPedido, '1045');

  // 4. Produção não cadastrada para Pedido
  const rUnregPedido = applySyncOp(db, {
    opId: 'op_unreg_ped',
    type: 'SAVE_UNREGISTERED_PRODUCTION',
    actorId: actor.id,
    actorName: actor.nome,
    payload: {
      nome: 'Armário Especial',
      unidade: 'UN',
      setor: SECTORS.MARCENARIA,
      quantidade: 2,
      tipoDestino: 'PEDIDO',
      numeroPedido: '2088'
    }
  });
  assert.equal(rUnregPedido.ok, true);
  assert.equal(rUnregPedido.record.tipoDestino, 'PEDIDO');
  assert.equal(rUnregPedido.record.numeroPedido, '2088');

  // 5. Busca global encontra registro pelo número do pedido
  const searchResult = executeGlobalSearch(db, '1045', actor);
  assert.ok(searchResult.producoes.some((p) => p.numeroPedido === '1045'));
});

test('Gestão de Usuários no Painel Admin: Marcenaria, Pré-Moldados e permanência do Patrão', () => {
  const db = createInitialDatabase();
  const adminActor = db.usuarios.find((u) => u.perfil === ROLES.ADMIN);

  // 1. Criar marceneiro
  const rMarceneiro = applySyncOp(db, {
    opId: 'op_usr_marceneiro',
    type: 'SAVE_USER',
    actorId: adminActor.id,
    actorName: adminActor.nome,
    payload: {
      nome: 'Carlos Marceneiro',
      usuario: 'carlos',
      senha: '456',
      perfil: ROLES.PRODUCAO,
      setor: SECTORS.MARCENARIA,
      ativo: true
    }
  });
  assert.equal(rMarceneiro.ok, true);
  assert.equal(rMarceneiro.usuario.setor, SECTORS.MARCENARIA);
  assert.equal(rMarceneiro.usuario.perfil, ROLES.PRODUCAO);
  assert.equal(getDefaultRouteForUser(rMarceneiro.usuario), 'marcenaria');

  // 2. Criar operador pré-moldado
  const rPreMoldado = applySyncOp(db, {
    opId: 'op_usr_premoldado',
    type: 'SAVE_USER',
    actorId: adminActor.id,
    actorName: adminActor.nome,
    payload: {
      nome: 'Marcos Premoldado',
      usuario: 'marcos',
      senha: '789',
      perfil: ROLES.PRODUCAO,
      setor: SECTORS.PRE_MOLDADOS,
      ativo: true
    }
  });
  assert.equal(rPreMoldado.ok, true);
  assert.equal(rPreMoldado.usuario.setor, SECTORS.PRE_MOLDADOS);
  assert.equal(rPreMoldado.usuario.perfil, ROLES.PRODUCAO);
  assert.equal(getDefaultRouteForUser(rPreMoldado.usuario), 'premoldados');

  // 3. Usuário do Patrão permanece intacto
  const patrao = db.usuarios.find((u) => u.usuario === 'patrao');
  assert.ok(patrao);
  assert.equal(patrao.perfil, ROLES.PATRAO);
  assert.equal(patrao.setor, 'AMBOS');
  assert.equal(getDefaultRouteForUser(patrao), 'painel');
});

test('purgeDemoData: elimina definitivamente produções, quebras, entradas e notificações fakes', () => {
  const dirtyState = {
    version: 1,
    usuarios: [
      { id: 'usr_admin', nome: 'Admin', usuario: 'admin' },
      { id: 'usr_pre', nome: 'suino', usuario: 'premoldados' },
      { id: 'usr_suino_fake', nome: 'suino', usuario: 'suino' }
    ],
    produtos: [
      { id: 'prd_canaleta14', nome: 'Canaleta 14' },
      { id: 'prd_real_1', nome: 'Produto Real Cadastrado' }
    ],
    producoes: [
      { id: 'reg_hoje_1', quantidade: 120 },
      { id: 'reg_hoje_2', quantidade: 25 },
      { id: 'reg_hoje_3', quantidade: 50 },
      { id: 'prod_real_1', quantidade: 10 }
    ],
    quebras: [
      { id: 'qbr_1', producaoId: 'reg_hoje_1' },
      { id: 'qbr_real_1', producaoId: 'prod_real_1' }
    ],
    entradas: [
      { id: 'ent_1', producaoId: 'reg_hoje_1' },
      { id: 'ent_real_1', producaoId: 'prod_real_1' }
    ],
    notificacoes: [
      { id: 'notif_1', refId: 'reg_hoje_2' }
    ]
  };

  const { state, changed } = purgeDemoData(dirtyState);
  assert.equal(changed, true);

  // Produções fakes removidas, real mantida
  assert.equal(state.producoes.length, 1);
  assert.equal(state.producoes[0].id, 'prod_real_1');

  // Quebras e entradas fakes removidas
  assert.equal(state.quebras.length, 1);
  assert.equal(state.quebras[0].id, 'qbr_real_1');
  assert.equal(state.entradas.length, 1);
  assert.equal(state.entradas[0].id, 'ent_real_1');
  assert.equal(state.notificacoes.length, 0);

  // Produto demo removido, produto real mantido
  assert.equal(state.produtos.length, 1);
  assert.equal(state.produtos[0].id, 'prd_real_1');

  // Nome 'suino' restaurado para 'Produção Pré-Moldados' e usuário fake removido
  assert.equal(state.usuarios.find((u) => u.id === 'usr_pre').nome, 'Produção Pré-Moldados');
  assert.equal(state.usuarios.some((u) => u.id === 'usr_suino_fake'), false);
});

test('Correção de erro: Desfazer Entrada (UNDO_ENTRY) reverte status e remove do estoque', () => {
  const db = createTestDatabase();
  const reg = db.producoes.find((r) => r.id === 'reg_hoje_1');
  assert.equal(reg.status, PROD_STATUS.ENTRADA_REALIZADA);

  // Simula entrada no estoque pré-existente
  db.entradas.push({
    id: 'ent_reg1',
    producaoId: reg.id,
    quantidade: reg.quantidadeAproveitavel,
    data: reg.data,
    hora: reg.hora
  });

  const undoRes = applySyncOp(db, {
    opId: 'op_undo_1',
    type: 'UNDO_ENTRY',
    actorId: 'usr_conf',
    actorName: 'Conferente',
    payload: {
      producaoId: reg.id,
      motivo: 'Apertou sem querer'
    }
  });

  assert.equal(undoRes.ok, true);
  assert.equal(reg.status, PROD_STATUS.CONFERIDO);
  assert.equal(Boolean(reg.entradaData), false);
  assert.equal(db.entradas.some((e) => e.producaoId === reg.id), false);

  // Auditoria registrada
  const audit = db.historicoAlteracoes.find((a) => a.acao === 'DESFAZER_ENTRADA');
  assert.ok(audit);
  assert.equal(audit.motivo, 'Apertou sem querer');
});

test('Correção de erro: Excluir Produção lançada por engano (DELETE_PRODUCTION)', () => {
  const db = createTestDatabase();
  const reg = db.producoes.find((r) => r.id === 'reg_hoje_2');
  assert.equal(reg.status, PROD_STATUS.PRODUZIDO);

  const delRes = applySyncOp(db, {
    opId: 'op_del_1',
    type: 'DELETE_PRODUCTION',
    actorId: 'usr_pre',
    actorName: 'Produção Pré-Moldados',
    payload: {
      producaoId: reg.id,
      motivo: 'Lançado produto errado'
    }
  });

  assert.equal(delRes.ok, true);
  assert.equal(db.producoes.some((p) => p.id === reg.id), false);

  // Auditoria registrada
  const audit = db.historicoAlteracoes.find((a) => a.acao === 'EXCLUIR');
  assert.ok(audit);
  assert.equal(audit.motivo, 'Lançado produto errado');
});

test('Correção de erro: Editar quantidade e tipo de destino (CORRECT_PRODUCTION)', () => {
  const db = createTestDatabase();
  const reg = db.producoes.find((r) => r.id === 'reg_hoje_2');

  const corRes = applySyncOp(db, {
    opId: 'op_cor_1',
    type: 'CORRECT_PRODUCTION',
    actorId: 'usr_pre',
    actorName: 'Produção Pré-Moldados',
    payload: {
      producaoId: reg.id,
      novaQuantidade: 30,
      tipoDestino: 'PEDIDO',
      numeroPedido: '12345',
      motivo: 'Errei a contagem e era para pedido'
    }
  });

  assert.equal(corRes.ok, true);
  assert.equal(reg.quantidade, 30);
  assert.equal(reg.quantidadeAproveitavel, 30);
  assert.equal(reg.tipoDestino, 'PEDIDO');
  assert.equal(reg.numeroPedido, '12345');
});

test('Autenticação com hash SHA-256v2, /api/login, sessão obrigatória e sanitização', async () => {
  const hash = hashPassword('minhaSenha123');
  assert.ok(hash.startsWith('sha256v2$'));
  assert.equal(verifyPassword('minhaSenha123', hash), true);
  assert.equal(verifyPassword('errada', hash), false);

  const db = createInitialDatabase();
  const authOk = authenticateUser(db, 'admin', '123');
  assert.equal(authOk.ok, true);
  assert.equal(authOk.upgraded, true);
  assert.ok(db.usuarios[0].senhaHash.startsWith('sha256v2$'));
  assert.equal(authOk.user.senha, undefined);
  assert.equal(authOk.user.senhaHash, undefined);

  const sanitized = sanitizeStateForClient(db);
  assert.equal(sanitized.usuarios[0].senhaHash, undefined);
  assert.equal(sanitized.usuarios[1].senha, undefined);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-auth-'));
  const tmpDb = path.join(tmpDir, 'db.json');
  const server = createAppServer({ dbFilePath: tmpDb });

  try {
    // Sem token -> 401
    const unauthState = await invokeServer(server, { method: 'GET', url: '/api/state' });
    assert.equal(unauthState.status, 401);

    const badLogin = await invokeServer(server, {
      method: 'POST',
      url: '/api/login',
      body: { username: 'admin', password: 'wrong' }
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await invokeServer(server, {
      method: 'POST',
      url: '/api/login',
      body: { username: 'admin', password: '123' }
    });
    assert.equal(goodLogin.status, 200);
    const loginJson = JSON.parse(goodLogin.body);
    assert.equal(loginJson.ok, true);
    assert.ok(loginJson.token);
    assert.equal(loginJson.user.usuario, 'admin');
    assert.equal(loginJson.user.senha, undefined);
    assert.equal(loginJson.user.senhaHash, undefined);

    const stateRes = await invokeServer(server, {
      method: 'GET',
      url: '/api/state',
      headers: { authorization: `Bearer ${loginJson.token}` }
    });
    assert.equal(stateRes.status, 200);
    const stateData = JSON.parse(stateRes.body);
    assert.equal(stateData.ok, true);
    assert.ok(stateData.state.usuarios.every((u) => u.senha === undefined && u.senhaHash === undefined));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Pedidos: acompanhamento por número, entrega e reabertura (MARK_ORDER_DELIVERED / REOPEN_ORDER)', () => {
  const db = createTestDatabase();
  assert.equal(canAccessModule(db.usuarios.find((u) => u.perfil === ROLES.PRODUCAO), 'pedidos'), true);

  const r1 = applySyncOp(db, {
    opId: 'op_ped_1',
    type: 'SAVE_PRODUCTION',
    actorId: 'usr_mar',
    payload: { produtoId: 'prd_porta080', quantidade: 5, tipoDestino: 'PEDIDO', numeroPedido: '5001' }
  });
  assert.equal(r1.ok, true);

  let orders = computeOrdersSummary(db);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].numeroPedido, '5001');
  assert.equal(orders[0].orderStatus, 'PRODUZINDO');

  applySyncOp(db, {
    opId: 'op_ped_conf',
    type: 'CONFIRM_CONFERENCE',
    actorId: 'usr_conf',
    payload: { producaoId: r1.record.id, quantidadeConferida: 5 }
  });
  applySyncOp(db, {
    opId: 'op_ped_ent',
    type: 'MARK_ENTRY',
    actorId: 'usr_conf',
    payload: { producaoId: r1.record.id }
  });

  orders = computeOrdersSummary(db);
  assert.equal(orders[0].orderStatus, 'PRONTO');

  const deliv = applySyncOp(db, {
    opId: 'op_ped_deliv',
    type: 'MARK_ORDER_DELIVERED',
    actorId: 'usr_conf',
    payload: { numeroPedido: '5001', observacao: 'Caminhão placa XYZ' }
  });
  assert.equal(deliv.ok, true);

  orders = computeOrdersSummary(db);
  assert.equal(orders[0].orderStatus, 'ENTREGUE');

  const reopen = applySyncOp(db, {
    opId: 'op_ped_reopen',
    type: 'REOPEN_ORDER',
    actorId: 'usr_admin',
    payload: { numeroPedido: '5001' }
  });
  assert.equal(reopen.ok, true);
  orders = computeOrdersSummary(db);
  assert.equal(orders[0].orderStatus, 'PRONTO');
});

test('Saldo de Estoque, Saídas, Estorno e Alerta de Estoque Mínimo', () => {
  const db = createTestDatabase();

  const prdRes = applySyncOp(db, {
    opId: 'op_prd_min',
    type: 'SAVE_PRODUCT',
    actorId: 'usr_admin',
    payload: { id: 'prd_canaleta14', nome: 'Canaleta 14', setor: SECTORS.PRE_MOLDADOS, unidade: 'UN', codigo: 'PM001', estoqueMinimo: 100 }
  });
  assert.equal(prdRes.ok, true);
  assert.equal(prdRes.produto.estoqueMinimo, 100);

  db.entradas.push({ id: 'ent_stk_1', produtoId: 'prd_canaleta14', producaoId: 'reg_hoje_1', quantidade: 112 });

  let bal = computeStockBalances(db).find((b) => b.produto.id === 'prd_canaleta14');
  assert.equal(bal.saldo, 112);
  assert.equal(bal.abaixoMinimo, false);

  const exitRes = applySyncOp(db, {
    opId: 'op_stk_exit',
    type: 'REGISTER_STOCK_EXIT',
    actorId: 'usr_conf',
    payload: { produtoId: 'prd_canaleta14', quantidade: 30, destino: 'Cliente Obra A', numeroPedido: '777' }
  });
  assert.equal(exitRes.ok, true);

  bal = computeStockBalances(db).find((b) => b.produto.id === 'prd_canaleta14');
  assert.equal(bal.totalEntradas, 112);
  assert.equal(bal.totalSaidas, 30);
  assert.equal(bal.saldo, 82);
  assert.equal(bal.abaixoMinimo, true);

  const undoExit = applySyncOp(db, {
    opId: 'op_stk_undo',
    type: 'DELETE_STOCK_EXIT',
    actorId: 'usr_conf',
    payload: { saidaId: exitRes.saida.id }
  });
  assert.equal(undoExit.ok, true);
  bal = computeStockBalances(db).find((b) => b.produto.id === 'prd_canaleta14');
  assert.equal(bal.saldo, 112);
});

test('Etapas de quebra, Ranking de quebras, Metas diárias e Upload de foto para Supabase Storage', async () => {
  const db = createTestDatabase();

  const brk = applySyncOp(db, {
    opId: 'op_brk_stage',
    type: 'REGISTER_BREAKAGE',
    actorId: 'usr_pre',
    payload: { producaoId: 'reg_hoje_2', quantidade: 5, etapa: 'Desenforma', motivo: 'Trinca' }
  });
  assert.equal(brk.ok, true);
  assert.equal(brk.quebra.etapa, 'Desenforma');

  const ranking = computeBreakageRanking(db.producoes, db.quebras, db.produtos);
  assert.ok(ranking.productRanking.length >= 2);
  assert.equal(ranking.byStage[0].etapa, 'Desenforma');
  assert.equal(ranking.byStage[0].quantidade, 5);

  const cfgRes = applySyncOp(db, {
    opId: 'op_cfg_1',
    type: 'SAVE_SETTINGS',
    actorId: 'usr_admin',
    payload: { metaPreMoldados: 300, metaMarcenaria: 40 }
  });
  assert.equal(cfgRes.ok, true);
  assert.equal(db.config.metasDiarias.PRE_MOLDADOS, 300);
  assert.equal(db.config.metasDiarias.MARCENARIA, 40);

  const uploaded = await uploadPhotoToSupabaseStorage(
    'data:image/png;base64,iVBORw0KGgo=',
    'prod',
    async (url) => {
      assert.ok(url.includes('/storage/v1/object/product-photos/'));
      return { ok: true, status: 200 };
    },
    { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_key' }
  );
  assert.equal(uploaded.storage, 'supabase');
  assert.ok(uploaded.url.startsWith('https://demo.supabase.co/storage/v1/object/public/product-photos/'));
});

test('Fuso horário de Brasília (America/Sao_Paulo) evita virada de dia antecipada na Vercel UTC', () => {
  const lateNightUtc = new Date('2026-12-23T02:20:08.527Z'); // 22/12/2026 23:20 BRT
  assert.equal(getLocalDateStr(lateNightUtc), '2026-12-22');
  assert.equal(getLocalTimeStr(lateNightUtc), '23:20');
  assert.equal(addDays('2026-12-22', -6), '2026-12-16');
  const bounds = getMonthBounds(lateNightUtc, 0);
  assert.equal(bounds.start, '2026-12-01');
  assert.equal(bounds.end, '2026-12-31');
});

test('Vendedor: baixa de venda valida saldo (10 -> 5), bloqueia acima do disponível e controla permissões', () => {
  const db = createTestDatabase();
  const vendedor = { id: 'usr_vend', nome: 'Ana Vendedora', usuario: 'ana', perfil: ROLES.VENDEDOR, setor: 'AMBOS', ativo: true };
  db.usuarios.push(vendedor);

  assert.equal(getDefaultRouteForUser(vendedor), 'vendedor');
  assert.equal(canAccessModule(vendedor, 'vendedor'), true);
  assert.equal(canAccessModule(vendedor, 'termos'), true);
  assert.equal(canAccessModule(vendedor, 'estoque'), true);
  assert.equal(canAccessModule(vendedor, 'pedidos'), true);
  assert.equal(canAccessModule(vendedor, 'usuarios'), false);
  assert.equal(canAccessModule(vendedor, 'produtos'), false);
  assert.equal(canManageTerms(vendedor), true);
  assert.equal(canUndoStockExit(vendedor), false);

  db.produtos.push({ id: 'prd_viga', nome: 'Viga de Laje', setor: SECTORS.PRE_MOLDADOS, unidade: 'UN', codigo: 'PM900', ativo: true, foto: '' });
  db.entradas.push({ id: 'ent_viga', produtoId: 'prd_viga', quantidade: 10 });

  const failOver = applySyncOp(db, {
    opId: 'op_sell_over',
    type: 'REGISTER_STOCK_EXIT',
    actorId: vendedor.id,
    actorName: vendedor.nome,
    payload: { produtoId: 'prd_viga', quantidade: 12, origem: 'venda', validarSaldo: true }
  });
  assert.equal(failOver.ok, false);
  assert.match(failOver.error, /Saldo insuficiente/i);

  const okSell = applySyncOp(db, {
    opId: 'op_sell_5',
    type: 'REGISTER_STOCK_EXIT',
    actorId: vendedor.id,
    actorName: vendedor.nome,
    payload: { produtoId: 'prd_viga', quantidade: 5, destino: 'VENDA — MARIA', numeroPedido: '116655', origem: 'venda', validarSaldo: true }
  });
  assert.equal(okSell.ok, true);

  const bal = computeStockBalances(db).find((b) => b.produto.id === 'prd_viga');
  assert.equal(bal.saldo, 5);
  assert.equal(db.saidas[0].origem, 'venda');
});

test('Termo de Produção e múltiplos marceneiros: AGUARDANDO -> PRODUZINDO -> PRONTO', () => {
  const db = createTestDatabase();
  db.usuarios.push(
    { id: 'usr_mar_2', nome: 'João Marceneiro', usuario: 'joao', perfil: ROLES.PRODUCAO, setor: SECTORS.MARCENARIA, ativo: true },
    { id: 'usr_vend', nome: 'Ana Vendedora', usuario: 'ana', perfil: ROLES.VENDEDOR, setor: 'AMBOS', ativo: true }
  );

  const trmRes = applySyncOp(db, {
    opId: 'op_trm_1',
    type: 'SAVE_PRODUCTION_TERM',
    actorId: 'usr_vend',
    actorName: 'Ana Vendedora',
    payload: {
      cliente: 'MARIA',
      numeroPedido: '116655',
      prazo: '2026-12-20',
      itens: [
        {
          produtoId: 'prd_porta080',
          nomeProduto: 'PORTA MODELO H 80X2,10',
          setor: SECTORS.MARCENARIA,
          quantidade: 2,
          unidade: 'UN',
          servico: 'Instalação',
          marceneiroIds: ['usr_mar', 'usr_mar_2']
        }
      ]
    }
  });
  assert.equal(trmRes.ok, true);
  assert.deepEqual(trmRes.termo.itens[0].marceneiroIds, ['usr_mar', 'usr_mar_2']);

  let orders = computeSalesOrders(db, new Date('2026-12-22T15:00:00Z'));
  let maria = orders.find((o) => o.numeroPedido === '116655');
  assert.ok(maria);
  assert.equal(maria.orderStatus, 'AGUARDANDO');
  assert.equal(maria.atrasado, true);

  const pRes = applySyncOp(db, {
    opId: 'op_prod_maria',
    type: 'SAVE_PRODUCTION',
    actorId: 'usr_mar',
    payload: {
      produtoId: 'prd_porta080',
      quantidade: 2,
      tipoDestino: 'PEDIDO',
      numeroPedido: '116655',
      marceneiroIds: ['usr_mar', 'usr_mar_2']
    }
  });
  assert.equal(pRes.ok, true);
  assert.equal(formatMarceneiros(pRes.record), 'Produção Marcenaria, João Marceneiro');

  orders = computeSalesOrders(db, new Date('2026-12-22T15:00:00Z'));
  maria = orders.find((o) => o.numeroPedido === '116655');
  assert.equal(maria.orderStatus, 'PRODUZINDO');

  applySyncOp(db, {
    opId: 'op_conf_maria',
    type: 'CONFIRM_CONFERENCE',
    actorId: 'usr_conf',
    payload: { producaoId: pRes.record.id, quantidadeConferida: 2 }
  });
  applySyncOp(db, {
    opId: 'op_ent_maria',
    type: 'MARK_ENTRY',
    actorId: 'usr_conf',
    payload: { producaoId: pRes.record.id }
  });

  orders = computeSalesOrders(db, new Date('2026-12-22T15:00:00Z'));
  maria = orders.find((o) => o.numeroPedido === '116655');
  assert.equal(maria.orderStatus, 'PRONTO');
  assert.equal(maria.atrasado, false);
  assert.ok(db.notificacoes.some((n) => n.tipo === 'PEDIDO_PRONTO' && n.refId === '116655'));

  const cancelRes = applySyncOp(db, {
    opId: 'op_trm_cancel',
    type: 'CANCEL_PRODUCTION_TERM',
    actorId: 'usr_vend',
    payload: { termoId: trmRes.termo.id, motivo: 'Teste cancelamento' }
  });
  assert.equal(cancelRes.ok, true);
  assert.equal(db.termosProducao[0].status, 'CANCELADO');
});

test('Marceneiro atualiza status e seleciona marceneiros direto no item do Termo', () => {
  const db = createTestDatabase();
  db.usuarios.push(
    { id: 'usr_mar_2', nome: 'João Marceneiro', usuario: 'joao', perfil: ROLES.PRODUCAO, setor: SECTORS.MARCENARIA, ativo: true }
  );

  const trmRes = applySyncOp(db, {
    opId: 'op_trm_mar_1',
    type: 'SAVE_PRODUCTION_TERM',
    actorId: 'usr_admin',
    payload: {
      cliente: 'MARIA',
      numeroPedido: '116585',
      prazo: '2026-12-31',
      itens: [
        {
          produtoId: null,
          nomeProduto: 'PORTA TIMBORANA FRIZADA 0,80X2,10',
          setor: SECTORS.MARCENARIA,
          quantidade: 1,
          unidade: 'UN'
        }
      ]
    }
  });
  assert.equal(trmRes.ok, true);
  const itemId = trmRes.termo.itens[0].id;

  // Marceneiro seleciona quem fez + marca EM PRODUÇÃO
  const upd1 = applySyncOp(db, {
    opId: 'op_upd_ti_1',
    type: 'UPDATE_TERM_ITEM_PROGRESS',
    actorId: 'usr_mar',
    payload: {
      termoId: trmRes.termo.id,
      itemId,
      manualStatus: 'PRODUZINDO',
      marceneiroIds: ['usr_mar', 'usr_mar_2']
    }
  });
  assert.equal(upd1.ok, true);

  let ord = computeSalesOrders(db).find((o) => o.numeroPedido === '116585');
  assert.equal(ord.orderStatus, 'PRODUZINDO');
  assert.deepEqual(ord.marceneiros.sort(), ['João Marceneiro', 'Produção Marcenaria']);

  // Marceneiro marca PRONTO
  const upd2 = applySyncOp(db, {
    opId: 'op_upd_ti_2',
    type: 'UPDATE_TERM_ITEM_PROGRESS',
    actorId: 'usr_mar',
    payload: {
      termoId: trmRes.termo.id,
      itemId,
      manualStatus: 'PRONTO'
    }
  });
  assert.equal(upd2.ok, true);

  ord = computeSalesOrders(db).find((o) => o.numeroPedido === '116585');
  assert.equal(ord.orderStatus, 'PRONTO');
  assert.ok(db.notificacoes.some((n) => n.tipo === 'PEDIDO_PRONTO' && n.refId === '116585'));
});

test('Leitura de print de pedido (parseOrderScreenshotText) extrai apenas nome e quantidade (sem UN/PC/código) e suporta 20+ itens', () => {
  const sample = `
    Rensoftware Balcão - CTRL+F6
    Emissão vendedor — Ctrl+B
    ) o1162064) [04/09/2026 138 MARC
    Busca de produto Pesquisar a par
    Ctrl+E Ctrl+A Ctrl+D Ctrl+P
    Excluir item Alterar item
    PEDIDO 116585
    CLIENTE: MARIA
    2x PORTA MODELO H 80X2,10
    50 CANELETA 15X15X25 R$ 4,50
    ADUELA 14CM - 3 UN
    00123 PORTA LISA 80X2,10 UN 4
    14520 PORTA MACICA 90X2,10 PC 2,00 350,00 700,00
    PM005 - BLOCO 14X19X39 - UN - 120
    01 789001 JANELA 1,20X1,00 PÇ 5
    TOTAL R$ 520,00
  `;
  const items = parseOrderScreenshotText(sample);
  assert.equal(items.length, 7);
  assert.deepEqual(items[0], { nomeProduto: 'PORTA MODELO H 80X2,10', quantidade: 2 });
  assert.deepEqual(items[1], { nomeProduto: 'CANELETA 15X15X25', quantidade: 50 });
  assert.deepEqual(items[2], { nomeProduto: 'ADUELA 14CM', quantidade: 3 });
  assert.deepEqual(items[3], { nomeProduto: 'PORTA LISA 80X2,10', quantidade: 4 });
  assert.deepEqual(items[4], { nomeProduto: 'PORTA MACICA 90X2,10', quantidade: 2 });
  assert.deepEqual(items[5], { nomeProduto: 'BLOCO 14X19X39', quantidade: 120 });
  assert.deepEqual(items[6], { nomeProduto: 'JANELA 1,20X1,00', quantidade: 5 });

  // Teste com 25 itens (mais de 20 peças)
  const manyLines = Array.from({ length: 25 }, (_, i) => {
    const cod = String(1000 + i).padStart(5, '0');
    const unit = i % 2 === 0 ? 'UN' : 'PC';
    return `${cod} ITEM TESTE NUMERO ${i + 1} ${unit} ${i + 1}`;
  }).join('\n');
  const manyItems = parseOrderScreenshotText(manyLines);
  assert.equal(manyItems.length, 25);
  assert.deepEqual(manyItems[0], { nomeProduto: 'ITEM TESTE NUMERO 1', quantidade: 1 });
  assert.deepEqual(manyItems[24], { nomeProduto: 'ITEM TESTE NUMERO 25', quantidade: 25 });
});

test('Leitura de print ERP com 4 casas decimais preserva PECA no nome e corrige vírgula perdida pelo OCR', () => {
  const erpPrint = `
    PECA MACARANDUBA 5X16CM 4,0MT PC 2,0000
    RIPAO MACARANDUBA 4,5MT UN 28,0000
    RIPAO MACARANDUBA 5,5MT UN 46,0000
    RIPA MACARANDUBA 1,0MT 1X5 LINEAR UN 850,0000
    RIPAO MACARANDUBA 3,0MT UN 28,0000
    RIPAO MACARANDUBA 5,0MT UN 7,0000
    SERVICOS MARCENARIA UN 5,0000
    PECA MACARANDUBA 5X13CM 7,0MT PC 3,0000
    PECA MACARANDUBA 5X13CM 3,5MT PC 3,0000
    PECA MACARANDUBA 5X13CM 7,5MT PC 7,0000
    PECA MACARANDUBA 5X13CM 3,0MT PC 4000
    PECA MACARANDUBA 5X13CM 5,0MT PC 20000
    PECA MACARANDUBA 5X13CM 6,0MT PC 2 0000
    PECA MACARANDUBA 5X13CM 4,0MT PC 4.0000
    PECA MACARANDUBA 5X13CM 2,5MT PC 3'0000
  `;
  const items = parseOrderScreenshotText(erpPrint);
  assert.equal(items.length, 15);
  assert.deepEqual(items[0], { nomeProduto: 'PECA MACARANDUBA 5X16CM 4,0MT', quantidade: 2 });
  assert.deepEqual(items[1], { nomeProduto: 'RIPAO MACARANDUBA 4,5MT', quantidade: 28 });
  assert.deepEqual(items[3], { nomeProduto: 'RIPA MACARANDUBA 1,0MT 1X5 LINEAR', quantidade: 850 });
  assert.deepEqual(items[7], { nomeProduto: 'PECA MACARANDUBA 5X13CM 7,0MT', quantidade: 3 });
  assert.deepEqual(items[10], { nomeProduto: 'PECA MACARANDUBA 5X13CM 3,0MT', quantidade: 4 });
  assert.deepEqual(items[11], { nomeProduto: 'PECA MACARANDUBA 5X13CM 5,0MT', quantidade: 2 });
  assert.deepEqual(items[12], { nomeProduto: 'PECA MACARANDUBA 5X13CM 6,0MT', quantidade: 2 });
  assert.deepEqual(items[13], { nomeProduto: 'PECA MACARANDUBA 5X13CM 4,0MT', quantidade: 4 });
  assert.deepEqual(items[14], { nomeProduto: 'PECA MACARANDUBA 5X13CM 2,5MT', quantidade: 3 });
});

test('Cadastro de vários produtos em lote (parseBulkProductsText + SAVE_PRODUCTS_BULK)', () => {
  const db = createInitialDatabase();
  const text = `
    - PORTA MODELO H 80X2,10
    1. ADUELA 14CM
    ALISAR 7CM ; M
    porta modelo h 80x2,10
    CANELETA 15X15X25
  `;
  const parsed = parseBulkProductsText(text, 'UN');
  assert.equal(parsed.length, 4);
  assert.deepEqual(parsed[0], { nome: 'PORTA MODELO H 80X2,10', unidade: 'UN' });
  assert.deepEqual(parsed[1], { nome: 'ADUELA 14CM', unidade: 'UN' });
  assert.deepEqual(parsed[2], { nome: 'ALISAR 7CM', unidade: 'M' });
  assert.deepEqual(parsed[3], { nome: 'CANELETA 15X15X25', unidade: 'UN' });

  const r1 = applySyncOp(db, {
    opId: 'op_bulk_1',
    type: 'SAVE_PRODUCTS_BULK',
    actorId: 'usr_admin',
    actorName: 'Admin',
    payload: { setor: SECTORS.MARCENARIA, unidadePadrao: 'UN', itens: parsed }
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.createdCount, 4);
  assert.equal(db.produtos.length, 4);
  assert.equal(db.produtos[0].codigo, 'MC001');
  assert.equal(db.produtos[3].codigo, 'MC004');
  assert.equal(db.produtos[0].foto, '');

  // Reenviar inclui 1 existente e 1 novo -> só cadastra o novo
  const r2 = applySyncOp(db, {
    opId: 'op_bulk_2',
    type: 'SAVE_PRODUCTS_BULK',
    actorId: 'usr_admin',
    actorName: 'Admin',
    payload: {
      setor: SECTORS.MARCENARIA,
      unidadePadrao: 'UN',
      itens: [{ nome: 'ADUELA 14CM', unidade: 'UN' }, { nome: 'JANELA 1,20X1,00', unidade: 'UN' }]
    }
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.createdCount, 1);
  assert.equal(r2.skippedCount, 1);
  assert.equal(db.produtos.length, 5);
});

test('Auditoria de segurança: restaurar backup preserva senhas, DELETE_PRODUCT valida saídas/termos e permissões no servidor', () => {
  const existing = createInitialDatabase();
  authenticateUser(existing, 'admin', '123');
  const sanitizedBackup = sanitizeStateForClient(existing);
  assert.equal(sanitizedBackup.usuarios[0].senhaHash, undefined);

  mergeUserSecretsOnRestore(sanitizedBackup, existing);
  assert.equal(sanitizedBackup.usuarios[0].senhaHash, existing.usuarios[0].senhaHash);
  assert.equal(verifyPassword('123', sanitizedBackup.usuarios[0]), true);

  // DELETE_PRODUCT deve bloquear produto usado em saída ou termo
  existing.produtos.push(
    { id: 'prd_s1', nome: 'Viga', setor: SECTORS.PRE_MOLDADOS, unidade: 'UN', ativo: true },
    { id: 'prd_t1', nome: 'Porta Especial', setor: SECTORS.MARCENARIA, unidade: 'UN', ativo: true }
  );
  existing.saidas.push({ id: 'sai_1', produtoId: 'prd_s1', quantidade: 1 });
  existing.termosProducao.push({
    id: 'trm_1',
    status: 'ABERTO',
    itens: [{ id: 'it_1', produtoId: 'prd_t1', nomeProduto: 'Porta Especial', quantidade: 1 }]
  });

  const delSaida = applySyncOp(existing, {
    opId: 'op_del_s1',
    type: 'DELETE_PRODUCT',
    actorId: 'usr_admin',
    payload: { id: 'prd_s1' }
  });
  assert.equal(delSaida.ok, false);

  const delTermo = applySyncOp(existing, {
    opId: 'op_del_t1',
    type: 'DELETE_PRODUCT',
    actorId: 'usr_admin',
    payload: { id: 'prd_t1' }
  });
  assert.equal(delTermo.ok, false);

  // Permissões de servidor
  const vendedor = { id: 'usr_v', perfil: ROLES.VENDEDOR, ativo: true };
  assert.equal(canUserExecuteSyncOp(vendedor, 'DELETE_PRODUCT'), false);
  assert.equal(canUserExecuteSyncOp(vendedor, 'SAVE_USER'), false);
  assert.equal(canUserExecuteSyncOp(vendedor, 'REGISTER_STOCK_EXIT'), true);
  assert.equal(canUserExecuteSyncOp(vendedor, 'SAVE_PRODUCTION_TERM'), true);
  assert.equal(canUserExecuteSyncOp(vendedor, 'DELETE_STOCK_EXIT'), false);
  assert.equal(canUserExecuteSyncOp(vendedor, 'ARCHIVE_OLD_RECORDS'), false);
});

test('Banco de longo prazo: arquivamento remove antigos concluídos, mantém pendentes e preserva saldo exato', () => {
  const db = createInitialDatabase();
  db.produtos.push({
    id: 'prd_arch_1',
    nome: 'Canaleta Arch',
    setor: SECTORS.PRE_MOLDADOS,
    unidade: 'UN',
    estoqueMinimo: 10,
    ativo: true,
    foto: ''
  });

  // Produção antiga concluída (deve arquivar)
  db.producoes.push({
    id: 'prod_old_done',
    produtoId: 'prd_arch_1',
    setor: SECTORS.PRE_MOLDADOS,
    quantidade: 100,
    quantidadeQuebrada: 0,
    quantidadeAproveitavel: 100,
    data: '2025-01-10',
    hora: '08:00',
    status: PROD_STATUS.ENTRADA_REALIZADA
  });
  db.entradas.push({
    id: 'ent_old_1',
    produtoId: 'prd_arch_1',
    producaoId: 'prod_old_done',
    quantidade: 100,
    data: '2025-01-10',
    hora: '09:00'
  });
  db.saidas.push({
    id: 'sai_old_1',
    produtoId: 'prd_arch_1',
    quantidade: 30,
    data: '2025-02-01',
    hora: '10:00'
  });

  // Produção antiga PENDENTE (NÃO deve arquivar)
  db.producoes.push({
    id: 'prod_old_pend',
    produtoId: 'prd_arch_1',
    setor: SECTORS.PRE_MOLDADOS,
    quantidade: 20,
    quantidadeQuebrada: 0,
    quantidadeAproveitavel: 20,
    data: '2025-01-15',
    hora: '08:00',
    status: PROD_STATUS.PRODUZIDO
  });

  // Entrada recente (NÃO deve arquivar)
  db.entradas.push({
    id: 'ent_new_1',
    produtoId: 'prd_arch_1',
    producaoId: 'prod_new',
    quantidade: 15,
    data: '2026-12-20',
    hora: '10:00'
  });

  // Saldo antes = 100 - 30 + 15 = 85
  assert.equal(computeStockBalances(db)[0].saldo, 85);

  const cutoff = getArchiveCutoffDate(12, new Date('2026-12-25T15:00:00Z'));
  assert.equal(cutoff, '2025-12-25');

  const snap = extractArchivableSnapshot(db, cutoff);
  assert.equal(snap.producoes.length, 1);
  assert.equal(snap.entradas.length, 1);
  assert.equal(snap.saidas.length, 1);

  const res = applySyncOp(db, {
    opId: 'op_arch_1',
    type: 'ARCHIVE_OLD_RECORDS',
    actorId: 'usr_admin',
    actorName: 'Admin',
    payload: { cutoffDate: cutoff }
  });
  assert.equal(res.ok, true);
  assert.equal(res.archived.total, 3);

  // Pendente e recente continuam lá
  assert.equal(db.producoes.length, 1);
  assert.equal(db.producoes[0].id, 'prod_old_pend');
  assert.equal(db.entradas.length, 1);
  assert.equal(db.saidas.length, 0);

  // Saldo continua EXATAMENTE 85! (70 arquivado + 15 recente)
  const bal = computeStockBalances(db)[0];
  assert.equal(bal.saldoInicial, 70);
  assert.equal(bal.saldo, 85);

  const health = computeDatabaseHealth(db);
  assert.equal(health.status, 'OK');
});

test('Tag Móveis e Produtos Favoritos no Termo de Produção', () => {
  assert.ok(TERM_SERVICES.includes('Móveis'));

  const db = createTestDatabase();
  const vendedor = { id: 'usr_v1', nome: 'Vendedor', perfil: ROLES.VENDEDOR, ativo: true };
  assert.equal(canUserExecuteSyncOp(vendedor, 'SAVE_FAVORITE_PRODUCT'), true);
  assert.equal(canUserExecuteSyncOp(vendedor, 'REMOVE_FAVORITE_PRODUCT'), true);
  assert.equal(canUserExecuteSyncOp(vendedor, 'TOGGLE_PRODUCT_FAVORITE'), true);

  // Favoritar produto avulso em Móveis
  const rFav1 = applySyncOp(db, {
    opId: 'op_fav_1',
    type: 'SAVE_FAVORITE_PRODUCT',
    actorId: vendedor.id,
    actorName: vendedor.nome,
    payload: { nomeProduto: 'Guarda-Roupa 6 Portas', unidade: 'UN', setor: SECTORS.MARCENARIA }
  });
  assert.equal(rFav1.ok, true);

  // Marcar produto do catálogo como favorito (Móveis)
  const rToggle = applySyncOp(db, {
    opId: 'op_fav_2',
    type: 'TOGGLE_PRODUCT_FAVORITE',
    actorId: 'usr_admin',
    payload: { id: 'prd_mesa' }
  });
  assert.equal(rToggle.ok, true);
  assert.equal(db.produtos.find((p) => p.id === 'prd_mesa').favorito, true);

  let favs = getMoveisFavoriteProducts(db);
  assert.equal(favs.length, 2);
  assert.ok(favs.some((f) => f.nomeProduto === 'Guarda-Roupa 6 Portas'));
  assert.ok(favs.some((f) => f.nomeProduto === 'Mesa de Madeira' && f.produtoId === 'prd_mesa'));

  // Remover favorito
  const rRem = applySyncOp(db, {
    opId: 'op_fav_3',
    type: 'REMOVE_FAVORITE_PRODUCT',
    actorId: vendedor.id,
    payload: { produtoId: 'prd_mesa', nomeProduto: 'Mesa de Madeira' }
  });
  assert.equal(rRem.ok, true);
  assert.equal(db.produtos.find((p) => p.id === 'prd_mesa').favorito, false);

  favs = getMoveisFavoriteProducts(db);
  assert.equal(favs.length, 1);
  assert.equal(favs[0].nomeProduto, 'Guarda-Roupa 6 Portas');
});

test('Filtro com % (porcentagem) na pesquisa de produtos (ex: porta%80)', () => {
  const produtos = [
    { id: '1', nome: 'PORTA MODELO H 80X2,10', codigo: 'MC001', unidade: 'UN' },
    { id: '2', nome: 'PORTA TIMBORANA FRIZADA 0,80X2,10', codigo: 'MC002', unidade: 'UN' },
    { id: '3', nome: 'PORTA LISA 70X2,10', codigo: 'MC003', unidade: 'UN' },
    { id: '4', nome: 'JANELA MADEIRA 80X1,00', codigo: 'MC004', unidade: 'UN' },
    { id: '5', nome: 'CANALETA 14', codigo: 'PM001', unidade: 'UN' }
  ];

  // porta%80 -> encontra apenas portas com 80 (ignora porta 70 e janela 80)
  const r1 = filterProductsWithWildcard(produtos, 'porta%80');
  assert.equal(r1.length, 2);
  assert.deepEqual(r1.map((p) => p.id), ['1', '2']);

  // porta%h%2,10 -> vários % combinando ordem + vírgula/ponto
  const r2 = filterProductsWithWildcard(produtos, 'porta%h%2.10');
  assert.equal(r2.length, 1);
  assert.equal(r2[0].id, '1');

  // %80 -> encontra todos os produtos que contêm 80
  const r3 = filterProductsWithWildcard(produtos, '%80');
  assert.equal(r3.length, 3);

  // Sem %: busca normal por palavras
  const r4 = filterProductsWithWildcard(produtos, 'canaleta 14');
  assert.equal(r4.length, 1);
  assert.equal(r4[0].id, '5');
});

test('Administrador pode excluir qualquer Termo de Produção (ABERTO ou CANCELADO)', () => {
  const db = createInitialDatabase();
  const admin = db.usuarios.find((u) => u.perfil === ROLES.ADMIN);
  const vendedor = { id: 'usr_v_test', nome: 'Vendedor', perfil: ROLES.VENDEDOR, ativo: true };

  assert.equal(canDeleteTerm(admin), true);
  assert.equal(canDeleteTerm(vendedor), false);
  assert.equal(canUserExecuteSyncOp(admin, 'DELETE_PRODUCTION_TERM'), true);
  assert.equal(canUserExecuteSyncOp(vendedor, 'DELETE_PRODUCTION_TERM'), false);

  const t1 = applySyncOp(db, {
    opId: 'op_trm_d1',
    type: 'SAVE_PRODUCTION_TERM',
    actorId: admin.id,
    actorName: admin.nome,
    payload: {
      cliente: 'TESTE 1',
      numeroPedido: '11111',
      prazo: '2027-01-05',
      itens: [{ nomeProduto: 'PORTA TESTE', setor: SECTORS.MARCENARIA, quantidade: 1, unidade: 'UN' }]
    }
  });
  const t2 = applySyncOp(db, {
    opId: 'op_trm_d2',
    type: 'SAVE_PRODUCTION_TERM',
    actorId: admin.id,
    actorName: admin.nome,
    payload: {
      cliente: 'TESTE 2',
      numeroPedido: '22222',
      prazo: '2027-01-06',
      itens: [{ nomeProduto: 'ADUELA TESTE', setor: SECTORS.MARCENARIA, quantidade: 2, unidade: 'UN' }]
    }
  });
  assert.equal(db.termosProducao.length, 2);

  // Cancela o segundo termo antes de excluir
  applySyncOp(db, {
    opId: 'op_trm_dc2',
    type: 'CANCEL_PRODUCTION_TERM',
    actorId: admin.id,
    payload: { termoId: t2.termo.id }
  });
  assert.equal(t2.termo.status, 'CANCELADO');

  // Usuário vendedor não consegue excluir
  db.usuarios.push(vendedor);
  const denied = applySyncOp(db, {
    opId: 'op_trm_deny',
    type: 'DELETE_PRODUCTION_TERM',
    actorId: vendedor.id,
    actorName: vendedor.nome,
    payload: { termoId: t1.termo.id }
  });
  assert.equal(denied.ok, false);

  // Admin exclui termo ABERTO e termo CANCELADO
  const del1 = applySyncOp(db, {
    opId: 'op_trm_del1',
    type: 'DELETE_PRODUCTION_TERM',
    actorId: admin.id,
    actorName: admin.nome,
    payload: { termoId: t1.termo.id }
  });
  assert.equal(del1.ok, true);

  const del2 = applySyncOp(db, {
    opId: 'op_trm_del2',
    type: 'DELETE_PRODUCTION_TERM',
    actorId: admin.id,
    actorName: admin.nome,
    payload: { termoId: t2.termo.id }
  });
  assert.equal(del2.ok, true);
  assert.equal(db.termosProducao.length, 0);
  assert.equal(db.notificacoes.some((n) => n.refId === t1.termo.id || n.refId === t2.termo.id), false);
  assert.equal(db.historicoAlteracoes.filter((a) => a.acao === 'EXCLUIR_TERMO').length, 2);
});

test('UPDATE_TERM_ITEM_PROGRESS permite mover setor do item (ex: Pré-Moldados -> Marcenaria)', () => {
  const db = createInitialDatabase();
  const trm = applySyncOp(db, {
    opId: 'op_trm_sec_1',
    type: 'SAVE_PRODUCTION_TERM',
    actorId: 'usr_admin',
    payload: {
      cliente: 'DANILO ROZA',
      numeroPedido: '1168433',
      prazo: '2027-01-04',
      itens: [
        { nomeProduto: 'CANCELA COM 1,60X1,10', setor: SECTORS.MARCENARIA, quantidade: 1, unidade: 'UN' },
        { nomeProduto: 'CANCELA COM 1,60X2,0', setor: SECTORS.PRE_MOLDADOS, quantidade: 3, unidade: 'UN' }
      ]
    }
  });
  assert.equal(trm.ok, true);
  const item3 = trm.termo.itens[1];
  assert.equal(item3.setor, SECTORS.PRE_MOLDADOS);

  const mv = applySyncOp(db, {
    opId: 'op_trm_mv_1',
    type: 'UPDATE_TERM_ITEM_PROGRESS',
    actorId: 'usr_mar',
    payload: {
      termoId: trm.termo.id,
      itemId: item3.id,
      setor: SECTORS.MARCENARIA
    }
  });
  assert.equal(mv.ok, true);
  assert.equal(mv.item.setor, SECTORS.MARCENARIA);

  // Painel Admin (computeOrdersSummary) deve incluir pedidos vindos de Termos de Produção mesmo antes de lançar produção
  const allOrders = computeOrdersSummary(db);
  const danilo = allOrders.find((o) => o.numeroPedido === '1168433');
  assert.ok(danilo);
  assert.equal(danilo.cliente, 'DANILO ROZA');
  assert.equal(danilo.orderStatus, 'AGUARDANDO');
  assert.equal(danilo.itensProgresso.length, 2);
});

test('Administrador pode excluir qualquer Pedido definitivamente (DELETE_ORDER)', () => {
  const db = createTestDatabase();
  const admin = db.usuarios.find((u) => u.perfil === ROLES.ADMIN);
  const patrao = db.usuarios.find((u) => u.perfil === ROLES.PATRAO);
  const vendedor = { id: 'usr_v_ord', nome: 'Vendedor', perfil: ROLES.VENDEDOR, ativo: true };

  assert.equal(canDeleteOrder(admin), true);
  assert.equal(canDeleteOrder(patrao), false);
  assert.equal(canDeleteOrder(vendedor), false);
  assert.equal(canUserExecuteSyncOp(admin, 'DELETE_ORDER'), true);
  assert.equal(canUserExecuteSyncOp(patrao, 'DELETE_ORDER'), false);
  assert.equal(canUserExecuteSyncOp(vendedor, 'DELETE_ORDER'), false);

  applySyncOp(db, {
    opId: 'op_do_trm',
    type: 'SAVE_PRODUCTION_TERM',
    actorId: admin.id,
    payload: {
      cliente: 'TESTE EXCLUSAO',
      numeroPedido: '99999',
      prazo: '2027-01-10',
      itens: [{ produtoId: 'prd_porta080', nomeProduto: 'Porta', setor: SECTORS.MARCENARIA, quantidade: 2, unidade: 'UN' }]
    }
  });
  const p = applySyncOp(db, {
    opId: 'op_do_prd',
    type: 'SAVE_PRODUCTION',
    actorId: 'usr_mar',
    payload: { produtoId: 'prd_porta080', quantidade: 2, tipoDestino: 'PEDIDO', numeroPedido: '99999' }
  });
  applySyncOp(db, {
    opId: 'op_do_deliv',
    type: 'MARK_ORDER_DELIVERED',
    actorId: admin.id,
    payload: { numeroPedido: '99999' }
  });

  // Não-admin não pode excluir
  const denied = applySyncOp(db, {
    opId: 'op_do_deny',
    type: 'DELETE_ORDER',
    actorId: patrao.id,
    actorName: patrao.nome,
    payload: { numeroPedido: '99999' }
  });
  assert.equal(denied.ok, false);

  // Admin exclui pedido completo (termo + produção + status + notificações)
  const del = applySyncOp(db, {
    opId: 'op_do_ok',
    type: 'DELETE_ORDER',
    actorId: admin.id,
    actorName: admin.nome,
    payload: { numeroPedido: '99999' }
  });
  assert.equal(del.ok, true);
  assert.equal(del.deletedOrder, '99999');
  assert.deepEqual(del.deletedProducaoIds, [p.record.id]);
  assert.equal(db.termosProducao.some((t) => t.numeroPedido === '99999'), false);
  assert.equal(db.producoes.some((r) => r.numeroPedido === '99999'), false);
  assert.equal(db.pedidosStatus['99999'], undefined);
  assert.equal(computeOrdersSummary(db).some((o) => o.numeroPedido === '99999'), false);
  assert.ok(db.historicoAlteracoes.some((a) => a.acao === 'EXCLUIR_PEDIDO' && a.entidadeId === '99999'));
});

test('Lançamento em lote de itens do Termo (SAVE_PRODUCTION_BATCH)', () => {
  const db = createTestDatabase();
  db.usuarios.push({ id: 'usr_mar_b', nome: 'Carlos Marceneiro', usuario: 'carlosm', perfil: ROLES.PRODUCAO, setor: SECTORS.MARCENARIA, ativo: true });
  const marUser = db.usuarios.find((u) => u.id === 'usr_mar');
  assert.equal(canUserExecuteSyncOp(marUser, 'SAVE_PRODUCTION_BATCH'), true);

  const trm = applySyncOp(db, {
    opId: 'op_trm_batch',
    type: 'SAVE_PRODUCTION_TERM',
    actorId: 'usr_admin',
    payload: {
      cliente: 'DANILO ROZA',
      numeroPedido: '1168433',
      prazo: '2027-01-04',
      itens: [
        { produtoId: 'prd_porta080', nomeProduto: 'Porta 0,80 x 2,10', setor: SECTORS.MARCENARIA, quantidade: 2, unidade: 'UN' },
        { produtoId: null, nomeProduto: 'CANCELA COM 1,60X2,0', setor: SECTORS.MARCENARIA, quantidade: 3, unidade: 'UN' }
      ]
    }
  });
  assert.equal(trm.ok, true);

  const batchRes = applySyncOp(db, {
    opId: 'op_batch_1',
    type: 'SAVE_PRODUCTION_BATCH',
    actorId: marUser.id,
    actorName: marUser.nome,
    payload: {
      setor: SECTORS.MARCENARIA,
      origem: 'termo_lote',
      marceneiroIds: ['usr_mar_b'],
      itens: trm.termo.itens.map((it) => ({
        termoId: trm.termo.id,
        termoItemId: it.id,
        produtoId: it.produtoId,
        nomeProduto: it.nomeProduto,
        quantidade: it.quantidade,
        unidade: it.unidade,
        setor: SECTORS.MARCENARIA,
        tipoDestino: 'PEDIDO',
        numeroPedido: '1168433'
      }))
    }
  });

  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.createdCount, 2);
  const createdForPed = db.producoes.filter((r) => r.numeroPedido === '1168433');
  assert.equal(createdForPed.length, 2);
  assert.equal(createdForPed.some((r) => r.produtoId === 'prd_porta080' && r.quantidade === 2), true);
  assert.equal(createdForPed.some((r) => r.produtoNaoCadastrado === true && r.produtoTemp?.nome === 'CANCELA COM 1,60X2,0' && r.quantidade === 3), true);
  assert.ok(trm.termo.itens.every((it) => it.manualStatus === 'PRODUZINDO'));
  assert.ok(trm.termo.itens.every((it) => it.marceneirosNomes.includes('Carlos Marceneiro')));
});

test('Assinatura eletrônica do Termo: token, assinatura sem CPF/RG, edição invalida e HTML compartilhado', () => {
  const db = createTestDatabase();
  const fakePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const saved = applySyncOp(db, {
    opId: 'op_sig_trm_1',
    type: 'SAVE_PRODUCTION_TERM',
    actorId: 'usr_admin',
    actorName: 'Administrador',
    payload: {
      cliente: 'JOÃO DA SILVA',
      numeroPedido: '774411',
      prazo: '2027-02-10',
      telefone: '(31) 99999-1111',
      observacoes: 'Entregar na obra',
      itens: [
        { produtoId: 'prd_porta080', nomeProduto: 'Porta 0,80 x 2,10', setor: SECTORS.MARCENARIA, quantidade: 2, unidade: 'UN' }
      ]
    }
  });
  assert.equal(saved.ok, true);
  assert.ok(saved.termo.assinaturaToken && saved.termo.assinaturaToken.length >= 16);
  assert.equal(saved.termo.assinaturaCliente.status, 'PENDENTE');

  const pubBefore = buildPublicTermPayload(saved.termo);
  assert.equal(pubBefore.numeroPedido, '774411');
  assert.equal(pubBefore.assinaturaCliente.status, 'PENDENTE');
  assert.equal(pubBefore.assinaturaToken, undefined);

  // Não exige CPF ou RG: apenas token, nome completo e desenho da assinatura
  const signRes = applyPublicTermSignature(db, {
    token: saved.termo.assinaturaToken,
    nomeAssinante: 'João da Silva',
    imagemUrl: fakePng,
    ip: '203.0.113.10',
    userAgent: 'TestAgent/1.0'
  });
  assert.equal(signRes.ok, true);
  assert.equal(signRes.termo.assinaturaCliente.status, 'ASSINADO');
  assert.equal(signRes.termo.assinaturaCliente.nomeAssinante, 'João da Silva');
  assert.equal(signRes.termo.assinaturaCliente.hashDocumento, computeTermIntegrityHash(saved.termo));
  assert.ok(db.notificacoes.some((n) => n.tipo === 'TERMO_ASSINADO' && n.refId === saved.termo.id));

  // HTML do termo exibe a assinatura eletrônica do cliente (tabela padrão e lista para assinatura)
  const docHtml = renderTermDocumentHtml(saved.termo);
  assert.ok(docHtml.includes('João da Silva'));
  assert.ok(docHtml.includes(fakePng));
  assert.ok(docHtml.includes('<table'));

  const listHtml = renderTermDocumentHtml(saved.termo, { itemLayout: 'list' });
  assert.ok(listHtml.includes('pt-items-list'));
  assert.ok(listHtml.includes('Porta 0,80 x 2,10'));
  assert.equal(listHtml.includes('<table'), false);

  // Não permite assinar duas vezes o mesmo termo
  const dupRes = applyPublicTermSignature(db, {
    token: saved.termo.assinaturaToken,
    nomeAssinante: 'Outro Nome',
    imagemUrl: fakePng
  });
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.status, 409);

  // Editar itens do termo assinado invalida assinatura e gira o token
  const oldToken = saved.termo.assinaturaToken;
  const edited = applySyncOp(db, {
    opId: 'op_sig_trm_edit',
    type: 'SAVE_PRODUCTION_TERM',
    actorId: 'usr_admin',
    payload: {
      id: saved.termo.id,
      cliente: 'JOÃO DA SILVA',
      numeroPedido: '774411',
      prazo: '2027-02-10',
      telefone: '(31) 99999-1111',
      observacoes: 'Entregar na obra',
      itens: [
        { produtoId: 'prd_porta080', nomeProduto: 'Porta 0,80 x 2,10', setor: SECTORS.MARCENARIA, quantidade: 4, unidade: 'UN' }
      ]
    }
  });
  assert.equal(edited.ok, true);
  assert.equal(edited.termo.assinaturaCliente.status, 'PENDENTE');
  assert.notEqual(edited.termo.assinaturaToken, oldToken);

  // Reset de assinatura + termo legado sem token
  db.termosProducao.push({
    id: 'trm_legado',
    numeroPedido: '888111',
    cliente: 'CLIENTE LEGADO',
    prazo: '2027-03-01',
    status: 'ABERTO',
    itens: [{ id: 'it_l1', nomeProduto: 'Estaca 2M', setor: SECTORS.PRE_MOLDADOS, quantidade: 10, unidade: 'UN' }]
  });
  const ensured = applySyncOp(db, {
    opId: 'op_ensure_leg',
    type: 'ENSURE_TERM_SIGNATURE_TOKEN',
    actorId: 'usr_admin',
    payload: { termoId: 'trm_legado' }
  });
  assert.equal(ensured.ok, true);
  assert.ok(ensured.termo.assinaturaToken);

  // Cancelar termo bloqueia assinatura pública
  applySyncOp(db, {
    opId: 'op_cancel_leg',
    type: 'CANCEL_PRODUCTION_TERM',
    actorId: 'usr_admin',
    payload: { termoId: 'trm_legado' }
  });
  const canceledSign = applyPublicTermSignature(db, {
    token: ensured.termo.assinaturaToken,
    nomeAssinante: 'Cliente',
    imagemUrl: fakePng
  });
  assert.equal(canceledSign.ok, false);
  assert.equal(canceledSign.status, 400);
});

test('Endpoint público /api/termo-publico GET e POST sem autenticação', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-sign-api-'));
  const dbPath = path.join(tmpDir, 'db.json');
  const seedDb = createTestDatabase();
  const fakePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  applySyncOp(seedDb, {
    opId: 'op_srv_trm',
    type: 'SAVE_PRODUCTION_TERM',
    actorId: 'usr_admin',
    payload: {
      cliente: 'MARIA OLIVEIRA',
      numeroPedido: '332211',
      prazo: '2027-04-15',
      itens: [
        { produtoId: 'prd_porta080', nomeProduto: 'Porta 0,80 x 2,10', setor: SECTORS.MARCENARIA, quantidade: 1, unidade: 'UN' }
      ]
    }
  });
  const token = seedDb.termosProducao[0].assinaturaToken;
  fs.writeFileSync(dbPath, JSON.stringify(seedDb, null, 2), 'utf8');

  try {
    const server = createAppServer({ dbFilePath: dbPath, env: {} });

    const missingRes = await invokeServer(server, {
      method: 'GET',
      url: '/api/termo-publico?t=token_inexistente'
    });
    assert.equal(missingRes.status, 404);

    const getRes = await invokeServer(server, {
      method: 'GET',
      url: `/api/termo-publico?t=${encodeURIComponent(token)}`
    });
    assert.equal(getRes.status, 200);
    const getJson = JSON.parse(getRes.body);
    assert.equal(getJson.ok, true);
    assert.equal(getJson.termo.cliente, 'MARIA OLIVEIRA');
    assert.equal(getJson.termo.assinaturaCliente.status, 'PENDENTE');

    const postRes = await invokeServer(server, {
      method: 'POST',
      url: '/api/termo-publico',
      body: {
        token,
        nomeAssinante: 'Maria Oliveira',
        imagemDataUrl: fakePng
      }
    });
    assert.equal(postRes.status, 200);
    const postJson = JSON.parse(postRes.body);
    assert.equal(postJson.ok, true);
    assert.equal(postJson.termo.assinaturaCliente.status, 'ASSINADO');
    assert.equal(postJson.termo.assinaturaCliente.nomeAssinante, 'Maria Oliveira');

    // Confirma persistência no GET subsequente
    const getAfter = await invokeServer(server, {
      method: 'GET',
      url: `/api/termo-publico?t=${encodeURIComponent(token)}`
    });
    assert.equal(getAfter.status, 200);
    assert.equal(JSON.parse(getAfter.body).termo.assinaturaCliente.status, 'ASSINADO');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Paridade cliente/servidor do assinaturaToken via mutateAndQueue (SAVE, ENSURE e RESET)', async () => {
  const prevStorage = globalThis.localStorage;
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k)
  };

  try {
    const clientDb = createTestDatabase();
    const serverDb = JSON.parse(JSON.stringify(clientDb));
    const actor = clientDb.usuarios.find((u) => u.perfil === ROLES.ADMIN);

    const localSave = await mutateAndQueue(clientDb, 'SAVE_PRODUCTION_TERM', {
      cliente: 'CARLOS PEREIRA',
      numeroPedido: '998877',
      prazo: '2027-05-01',
      itens: [{ nomeProduto: 'Porta 0,80', setor: SECTORS.MARCENARIA, quantidade: 2, unidade: 'UN' }]
    }, actor);
    assert.equal(localSave.ok, true);
    const serverSave = applySyncOp(serverDb, localSave.op);
    assert.equal(serverSave.ok, true);
    assert.equal(localSave.termo.id, serverSave.termo.id);
    assert.equal(localSave.termo.assinaturaToken, serverSave.termo.assinaturaToken);

    const firstToken = serverSave.termo.assinaturaToken;
    const localReset = await mutateAndQueue(clientDb, 'RESET_TERM_SIGNATURE', {
      termoId: localSave.termo.id
    }, actor);
    assert.equal(localReset.ok, true);
    const serverReset = applySyncOp(serverDb, localReset.op);
    assert.equal(serverReset.ok, true);
    assert.equal(localReset.termo.assinaturaToken, serverReset.termo.assinaturaToken);
    assert.notEqual(localReset.termo.assinaturaToken, firstToken);

    // Termo legado sem token recebe exatamente o mesmo token no cliente e no servidor
    const legacy = {
      id: 'trm_sem_tok',
      numeroPedido: '4455',
      cliente: 'ANA',
      prazo: '2027-06-01',
      status: 'ABERTO',
      itens: [{ id: 'it1', nomeProduto: 'Estaca 2M', setor: SECTORS.PRE_MOLDADOS, quantidade: 5, unidade: 'UN' }]
    };
    clientDb.termosProducao.push(JSON.parse(JSON.stringify(legacy)));
    serverDb.termosProducao.push(JSON.parse(JSON.stringify(legacy)));

    const localEnsure = await mutateAndQueue(clientDb, 'ENSURE_TERM_SIGNATURE_TOKEN', {
      termoId: 'trm_sem_tok'
    }, actor);
    const serverEnsure = applySyncOp(serverDb, localEnsure.op);
    assert.equal(localEnsure.termo.assinaturaToken, serverEnsure.termo.assinaturaToken);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});
