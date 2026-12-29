import {
  generateId,
  generateSecureToken,
  getLocalDateStr,
  getLocalTimeStr,
  formatDateBR,
  formatShortDateBR,
  formatNumber,
  escapeHtml,
  sha256Hex,
  addDays,
  getMonthBounds,
  normalizeText,
  replacePortugueseNumbers,
  hashPassword,
  verifyPassword,
  isStrongPasswordHash
} from './utils.js';

export const SECTORS = {
  PRE_MOLDADOS: 'PRE_MOLDADOS',
  MARCENARIA: 'MARCENARIA'
};

export const SECTOR_LABELS = {
  PRE_MOLDADOS: '🧱 PRÉ-MOLDADOS',
  MARCENARIA: '🪵 MARCENARIA'
};

export const SECTOR_SHORT = {
  PRE_MOLDADOS: 'Pré-Moldados',
  MARCENARIA: 'Marcenaria'
};

export const ROLES = {
  ADMIN: 'ADMIN',
  PRODUCAO: 'PRODUCAO',
  CONFERENCIA: 'CONFERENCIA',
  PATRAO: 'PATRAO',
  VENDEDOR: 'VENDEDOR'
};

export const ROLE_LABELS = {
  ADMIN: 'Administrador',
  PRODUCAO: 'Produção',
  CONFERENCIA: 'Conferência',
  PATRAO: 'Gestão / Patrão',
  VENDEDOR: 'Vendedor'
};

export const TERM_SERVICES = [
  'Sem serviço',
  'Móveis',
  'Instalação',
  'Verniz / Pintura',
  'Corte sob medida',
  'Montagem',
  'Frete / Entrega'
];

export const UNITS = ['UN', 'M', 'M²', 'KG', 'TON', 'JOGO', 'DÚZIA', 'PEÇA'];

export const BREAKAGE_STAGES = [
  'Desenforma',
  'Cura / Pátio',
  'Movimentação / Transporte',
  'Acabamento / Corte',
  'Outro'
];

export const DEMO_PROD_IDS = new Set([
  'reg_hoje_1', 'reg_hoje_2', 'reg_hoje_3', 'reg_hoje_4', 'reg_hoje_5',
  'reg_ontem_1', 'reg_ontem_2', 'reg_2dias_1'
]);
export const DEMO_QUEBRA_IDS = new Set(['qbr_1', 'qbr_2', 'qbr_3']);
export const DEMO_ENTRADA_IDS = new Set(['ent_1', 'ent_2', 'ent_3', 'ent_4', 'ent_5', 'ent_6']);
export const DEMO_NOTIF_IDS = new Set(['notif_1', 'notif_2']);
export const DEMO_PRODUCT_IDS = new Set([
  'prd_canaleta14', 'prd_canaleta19', 'prd_manilha30', 'prd_estaca2m', 'prd_bloco14',
  'prd_porta080', 'prd_janela', 'prd_aduela', 'prd_alisar', 'prd_mesa', 'prd_cadeira', 'prd_banco'
]);

export function purgeDemoData(state) {
  if (!state || typeof state !== 'object') return { state, changed: false };
  let changed = false;

  if (Array.isArray(state.producoes)) {
    const before = state.producoes.length;
    state.producoes = state.producoes.filter((r) => {
      if (!r || !r.id) return false;
      if (DEMO_PROD_IDS.has(r.id)) return false;
      if (typeof r.id === 'string' && (r.id.startsWith('reg_hoje') || r.id.startsWith('reg_ontem') || r.id.startsWith('reg_2dias'))) return false;
      return true;
    });
    if (state.producoes.length !== before) changed = true;
  }

  if (Array.isArray(state.quebras)) {
    const before = state.quebras.length;
    state.quebras = state.quebras.filter((q) => {
      if (!q || !q.id) return false;
      if (DEMO_QUEBRA_IDS.has(q.id)) return false;
      if (DEMO_PROD_IDS.has(q.producaoId)) return false;
      return true;
    });
    if (state.quebras.length !== before) changed = true;
  }

  if (Array.isArray(state.entradas)) {
    const before = state.entradas.length;
    state.entradas = state.entradas.filter((e) => {
      if (!e || !e.id) return false;
      if (DEMO_ENTRADA_IDS.has(e.id)) return false;
      if (DEMO_PROD_IDS.has(e.producaoId)) return false;
      return true;
    });
    if (state.entradas.length !== before) changed = true;
  }

  if (Array.isArray(state.notificacoes)) {
    const before = state.notificacoes.length;
    state.notificacoes = state.notificacoes.filter((n) => {
      if (!n || !n.id) return false;
      if (DEMO_NOTIF_IDS.has(n.id)) return false;
      if (DEMO_PROD_IDS.has(n.refId)) return false;
      return true;
    });
    if (state.notificacoes.length !== before) changed = true;
  }

  if (Array.isArray(state.produtos)) {
    const before = state.produtos.length;
    state.produtos = state.produtos.filter((p) => !p || !DEMO_PRODUCT_IDS.has(p.id));
    if (state.produtos.length !== before) changed = true;
  }

  if (Array.isArray(state.usuarios)) {
    for (const u of state.usuarios) {
      if (u && u.id === 'usr_pre') {
        if (String(u.nome).toLowerCase().includes('suino') || String(u.usuario).toLowerCase().includes('suino')) {
          u.nome = 'Produção Pré-Moldados';
          u.usuario = 'premoldados';
          changed = true;
        }
      }
      if (u && u.id === 'usr_conf') {
        if (u.nome === 'Carlos Conferente') {
          u.nome = 'Conferente';
          changed = true;
        }
      }
      if (u && u.id === 'usr_mar') {
        if (u.nome === 'Marcos (Marcenaria)') {
          u.nome = 'Produção Marcenaria';
          changed = true;
        }
      }
    }
    const beforeUsrs = state.usuarios.length;
    state.usuarios = state.usuarios.filter((u) => {
      if (!u) return false;
      if (u.id !== 'usr_pre' && (String(u.nome).toLowerCase() === 'suino' || String(u.usuario).toLowerCase() === 'suino')) {
        return false;
      }
      return true;
    });
    if (state.usuarios.length !== beforeUsrs) changed = true;
  }

  if (changed) {
    state.updatedAt = new Date().toISOString();
  }

  return { state, changed };
}

export const PROD_STATUS = {
  PRODUZIDO: 'PRODUZIDO',
  CONFERIDO: 'CONFERIDO',
  DIVERGENCIA: 'DIVERGENCIA',
  ENTRADA_REALIZADA: 'ENTRADA_REALIZADA'
};

export function getDefaultRouteForUser(user) {
  if (!user) return 'login';
  switch (user.perfil) {
    case ROLES.PATRAO:
      return 'painel';
    case ROLES.CONFERENCIA:
      return 'conferencia';
    case ROLES.VENDEDOR:
      return 'vendedor';
    case ROLES.PRODUCAO:
      return user.setor === SECTORS.MARCENARIA ? 'marcenaria' : 'premoldados';
    case ROLES.ADMIN:
    default:
      return 'inicio';
  }
}

export function getAllowedSectorsForUser(user) {
  if (!user) return [];
  if (user.perfil === ROLES.PRODUCAO && (user.setor === SECTORS.PRE_MOLDADOS || user.setor === SECTORS.MARCENARIA)) {
    return [user.setor];
  }
  return [SECTORS.PRE_MOLDADOS, SECTORS.MARCENARIA];
}

export function canAccessModule(user, mod) {
  if (!user) return false;
  const p = user.perfil;
  if (p === ROLES.ADMIN) return true;

  const allowedSectors = getAllowedSectorsForUser(user);
  switch (mod) {
    case 'inicio':
    case 'pesquisar':
    case 'historico':
      return true;
    case 'producao':
    case 'producao-rapida':
      return p === ROLES.PRODUCAO;
    case 'premoldados':
      return (p === ROLES.PRODUCAO && allowedSectors.includes(SECTORS.PRE_MOLDADOS)) || p === ROLES.PATRAO;
    case 'marcenaria':
      return (p === ROLES.PRODUCAO && allowedSectors.includes(SECTORS.MARCENARIA)) || p === ROLES.PATRAO;
    case 'quebras':
      return p === ROLES.PRODUCAO || p === ROLES.CONFERENCIA || p === ROLES.PATRAO;
    case 'pedidos':
      return p === ROLES.PRODUCAO || p === ROLES.CONFERENCIA || p === ROLES.PATRAO || p === ROLES.VENDEDOR;
    case 'vendedor':
      return p === ROLES.VENDEDOR || p === ROLES.PATRAO;
    case 'termos':
      return p === ROLES.VENDEDOR || p === ROLES.PATRAO || p === ROLES.PRODUCAO || p === ROLES.CONFERENCIA;
    case 'conferencia':
    case 'entradas':
    case 'estoque':
      return p === ROLES.CONFERENCIA || p === ROLES.PATRAO || p === ROLES.VENDEDOR;
    case 'painel':
    case 'relatorios':
      return p === ROLES.PATRAO;
    case 'produtos':
    case 'usuarios':
    case 'configuracoes':
    case 'corrigir':
      return false;
    default:
      return false;
  }
}

export function canEditEntry(user) {
  return user && (user.perfil === ROLES.ADMIN || user.perfil === ROLES.CONFERENCIA);
}

export function canCorrectProduction(user, rec) {
  if (!user || !rec) return false;
  if (user.perfil === ROLES.ADMIN || user.perfil === ROLES.PATRAO || user.perfil === ROLES.CONFERENCIA) {
    return true;
  }
  if (user.perfil === ROLES.PRODUCAO && rec.status !== PROD_STATUS.ENTRADA_REALIZADA) {
    if (user.setor === 'AMBOS' || user.setor === rec.setor) return true;
  }
  return false;
}

export function canUndoEntry(user) {
  return Boolean(user && (user.perfil === ROLES.ADMIN || user.perfil === ROLES.CONFERENCIA || user.perfil === ROLES.PATRAO));
}

export function canRegisterProduction(user) {
  return user && (user.perfil === ROLES.ADMIN || user.perfil === ROLES.PRODUCAO);
}

export function canRegisterBreakage(user) {
  return user && (user.perfil === ROLES.ADMIN || user.perfil === ROLES.PRODUCAO || user.perfil === ROLES.CONFERENCIA);
}

export function canManageTerms(user) {
  return Boolean(user && (user.perfil === ROLES.ADMIN || user.perfil === ROLES.PATRAO || user.perfil === ROLES.VENDEDOR));
}

export function canDeleteTerm(user) {
  return Boolean(user && user.perfil === ROLES.ADMIN);
}

export function canDeleteOrder(user) {
  return Boolean(user && user.perfil === ROLES.ADMIN);
}

export function canUndoStockExit(user) {
  return Boolean(user && (user.perfil === ROLES.ADMIN || user.perfil === ROLES.PATRAO || user.perfil === ROLES.CONFERENCIA));
}

export function getMarceneirosList(db) {
  return (db?.usuarios || []).filter(
    (u) => u && u.ativo !== false && u.perfil === ROLES.PRODUCAO && (u.setor === SECTORS.MARCENARIA || u.setor === 'AMBOS')
  );
}

export function resolveMarceneirosFields(db, rawIds = []) {
  const uniqueIds = Array.from(new Set((Array.isArray(rawIds) ? rawIds : []).filter(Boolean).map(String)));
  const userMap = new Map((db?.usuarios || []).map((u) => [u.id, u]));
  const marceneiroIds = [];
  const marceneirosNomes = [];
  for (const id of uniqueIds) {
    const u = userMap.get(id);
    if (u) {
      marceneiroIds.push(u.id);
      marceneirosNomes.push(u.nome);
    }
  }
  return { marceneiroIds, marceneirosNomes };
}

export function formatMarceneiros(rec, userMap = null) {
  if (!rec) return '';
  if (Array.isArray(rec.marceneirosNomes) && rec.marceneirosNomes.length > 0) {
    return rec.marceneirosNomes.join(', ');
  }
  if (Array.isArray(rec.marceneiroIds) && rec.marceneiroIds.length > 0 && userMap) {
    return rec.marceneiroIds.map((id) => userMap.get(id)?.nome).filter(Boolean).join(', ');
  }
  return '';
}

/**
 * Calcula quantidades e status visual padronizado de um registro de produção.
 */
export function computeProductionSummary(prod) {
  const produzida = Math.max(0, Number(prod.quantidade) || 0);
  const quebrada = Math.max(0, Math.min(produzida, Number(prod.quantidadeQuebrada) || 0));
  const aproveitavel = Math.max(0, produzida - quebrada);
  const conferida = prod.quantidadeConferida !== null && prod.quantidadeConferida !== undefined
    ? Number(prod.quantidadeConferida)
    : null;
  const diferenca = conferida !== null ? conferida - aproveitavel : 0;
  const entradaRealizada = prod.status === PROD_STATUS.ENTRADA_REALIZADA;
  const temDivergencia = prod.status === PROD_STATUS.DIVERGENCIA || (conferida !== null && diferenca !== 0);
  const foiConferido = conferida !== null || prod.status === PROD_STATUS.CONFERIDO || temDivergencia || entradaRealizada;

  let statusKey = 'AGUARDANDO';
  let statusBadge = '🟠 AGUARDANDO ENTRADA';
  let statusShort = '🟠 Entrada pendente';
  let statusTone = 'orange';

  if (entradaRealizada) {
    statusKey = 'ENTRADA_REALIZADA';
    statusBadge = '🟢 ENTRADA REALIZADA';
    statusShort = '🟢 Entrada realizada';
    statusTone = 'green';
  } else if (temDivergencia && prod.status === PROD_STATUS.DIVERGENCIA) {
    statusKey = 'DIVERGENCIA';
    statusBadge = '🔴 DIVERGÊNCIA';
    statusShort = '🔴 Divergência';
    statusTone = 'red';
  } else if (prod.status === PROD_STATUS.CONFERIDO) {
    statusKey = 'CONFERIDO';
    statusBadge = '🔵 CONFERIDO';
    statusShort = '🔵 Conferido';
    statusTone = 'blue';
  }

  return {
    produzida,
    quebrada,
    aproveitavel,
    conferida,
    diferenca,
    entradaRealizada,
    foiConferido,
    temDivergencia,
    temQuebra: quebrada > 0,
    quantidadeEfetivaEntrada: conferida !== null ? conferida : aproveitavel,
    statusKey,
    statusBadge,
    statusShort,
    statusTone
  };
}

export function computeDashboardKpis(producoes) {
  let produzidos = 0;
  let quebrados = 0;
  let aproveitaveis = 0;
  let conferidos = 0;
  let entradasRealizadas = 0;
  let pendentes = 0;
  let divergencias = 0;

  for (const p of producoes) {
    const s = computeProductionSummary(p);
    produzidos += s.produzida;
    quebrados += s.quebrada;
    aproveitaveis += s.aproveitavel;
    if (s.foiConferido) {
      conferidos += s.conferida !== null ? s.conferida : s.aproveitavel;
    }
    if (s.entradaRealizada) {
      entradasRealizadas += s.quantidadeEfetivaEntrada;
    } else {
      pendentes += s.quantidadeEfetivaEntrada;
    }
    if (s.temDivergencia) {
      divergencias += 1;
    }
  }

  return {
    produzidos,
    quebrados,
    aproveitaveis,
    conferidos,
    entradasRealizadas,
    pendentes,
    divergencias
  };
}

export function computeSectorTotals(producoes) {
  const pre = producoes.filter((p) => p.setor === SECTORS.PRE_MOLDADOS);
  const mar = producoes.filter((p) => p.setor === SECTORS.MARCENARIA);
  return {
    premoldados: computeDashboardKpis(pre),
    marcenaria: computeDashboardKpis(mar)
  };
}

export function computeDailyProduction(producoes) {
  const byDate = new Map();
  for (const p of producoes) {
    const dt = p.data || getLocalDateStr();
    if (!byDate.has(dt)) {
      byDate.set(dt, []);
    }
    byDate.get(dt).push(p);
  }

  return Array.from(byDate.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([data, items]) => {
      const kpis = computeDashboardKpis(items);
      return {
        data,
        dataCurta: formatShortDateBR(data),
        totalProduzido: kpis.produzidos,
        totalQuebrado: kpis.quebrados,
        totalAproveitavel: kpis.aproveitaveis,
        totalEntradas: kpis.entradasRealizadas,
        totalPendente: kpis.pendentes,
        items
      };
    });
}

export function sanitizeUserForClient(u) {
  if (!u) return null;
  const copy = { ...u };
  delete copy.senha;
  delete copy.senhaHash;
  return copy;
}

export function sanitizeStateForClient(state) {
  if (!state) return state;
  return {
    ...state,
    usuarios: Array.isArray(state.usuarios) ? state.usuarios.map(sanitizeUserForClient) : []
  };
}

export function authenticateUser(db, username, password) {
  const uname = String(username || '').trim().toLowerCase();
  const match = (db?.usuarios || []).find((u) => String(u.usuario || '').toLowerCase() === uname);
  if (!match) {
    return { ok: false, error: 'Usuário ou senha incorretos.' };
  }
  if (!verifyPassword(password, match)) {
    return { ok: false, error: 'Usuário ou senha incorretos.' };
  }
  if (match.ativo === false) {
    return { ok: false, error: 'Este usuário está inativo. Fale com o Administrador.' };
  }

  let upgraded = false;
  if (!isStrongPasswordHash(match.senhaHash)) {
    match.senhaHash = hashPassword(password);
    delete match.senha;
    upgraded = true;
  }

  return {
    ok: true,
    user: sanitizeUserForClient(match),
    upgraded
  };
}

/**
 * Ao restaurar um backup sanitizado (sem senhas), preserva senhaHash/senha existentes
 * para impedir que todos os usuários fiquem bloqueados sem acesso.
 */
export function mergeUserSecretsOnRestore(candidateState, existingState) {
  if (!candidateState || !Array.isArray(candidateState.usuarios)) return candidateState;
  const existingById = new Map((existingState?.usuarios || []).map((u) => [u.id, u]));
  const existingByLogin = new Map(
    (existingState?.usuarios || []).map((u) => [String(u.usuario || '').toLowerCase(), u])
  );

  candidateState.usuarios = candidateState.usuarios.map((u) => {
    if (!u) return u;
    if (u.senhaHash || u.senha !== undefined) return u;
    const prev = existingById.get(u.id) || existingByLogin.get(String(u.usuario || '').toLowerCase());
    if (!prev) return u;
    const restored = { ...u };
    if (prev.senhaHash) restored.senhaHash = prev.senhaHash;
    else if (prev.senha !== undefined) restored.senha = prev.senha;
    return restored;
  });

  return candidateState;
}

/**
 * Validação de permissões no servidor para operações de /api/sync.
 */
export function canUserExecuteSyncOp(user, opType) {
  if (!user || user.ativo === false) return false;
  const p = user.perfil;
  if (p === ROLES.ADMIN) return true;

  switch (opType) {
    case 'SAVE_USER':
    case 'DELETE_USER':
    case 'SAVE_PRODUCT':
    case 'SAVE_PRODUCTS_BULK':
    case 'TOGGLE_PRODUCT':
    case 'DELETE_PRODUCT':
    case 'SAVE_SETTINGS':
    case 'PURGE_DEMO_DATA':
    case 'ARCHIVE_OLD_RECORDS':
    case 'DELETE_PRODUCTION_TERM':
    case 'DELETE_ORDER':
      return false;

    case 'SAVE_PRODUCTION':
    case 'SAVE_PRODUCTION_BATCH':
    case 'SAVE_UNREGISTERED_PRODUCTION':
      return p === ROLES.PRODUCAO;

    case 'UPDATE_TERM_ITEM_PROGRESS':
      return p === ROLES.PRODUCAO || p === ROLES.VENDEDOR || p === ROLES.PATRAO;

    case 'DELETE_PRODUCTION':
      return p === ROLES.PRODUCAO || p === ROLES.PATRAO || p === ROLES.CONFERENCIA;

    case 'CORRECT_PRODUCTION':
      return p === ROLES.PRODUCAO || p === ROLES.PATRAO || p === ROLES.CONFERENCIA;

    case 'REGISTER_BREAKAGE':
      return p === ROLES.PRODUCAO || p === ROLES.CONFERENCIA;

    case 'CONFIRM_CONFERENCE':
    case 'MARK_ENTRY':
    case 'REGISTER_TEMP_PRODUCT':
      return p === ROLES.CONFERENCIA;

    case 'UNDO_ENTRY':
    case 'MARK_ORDER_DELIVERED':
    case 'REOPEN_ORDER':
    case 'DELETE_STOCK_EXIT':
      return p === ROLES.CONFERENCIA || p === ROLES.PATRAO;

    case 'REGISTER_STOCK_EXIT':
      return p === ROLES.CONFERENCIA || p === ROLES.PATRAO || p === ROLES.VENDEDOR;

    case 'SAVE_PRODUCTION_TERM':
    case 'CANCEL_PRODUCTION_TERM':
    case 'ENSURE_TERM_SIGNATURE_TOKEN':
    case 'RESET_TERM_SIGNATURE':
    case 'SAVE_CUSTOM_SERVICE_TAG':
    case 'REMOVE_CUSTOM_SERVICE_TAG':
    case 'SAVE_FAVORITE_PRODUCT':
    case 'REMOVE_FAVORITE_PRODUCT':
    case 'TOGGLE_PRODUCT_FAVORITE':
      return p === ROLES.VENDEDOR || p === ROLES.PATRAO;

    case 'MARK_NOTIFICATIONS_READ':
      return true;

    default:
      return false;
  }
}

export function computeStockBalances(db) {
  const entradasByProd = new Map();
  const saidasByProd = new Map();
  const saldosArquivados = db?.saldosIniciaisArquivados || {};

  for (const e of db?.entradas || []) {
    if (!e?.produtoId) continue;
    entradasByProd.set(e.produtoId, (entradasByProd.get(e.produtoId) || 0) + (Number(e.quantidade) || 0));
  }
  for (const s of db?.saidas || []) {
    if (!s?.produtoId) continue;
    saidasByProd.set(s.produtoId, (saidasByProd.get(s.produtoId) || 0) + (Number(s.quantidade) || 0));
  }

  return (db?.produtos || []).map((prod) => {
    const saldoInicial = Number(saldosArquivados[prod.id]) || 0;
    const totalEntradas = entradasByProd.get(prod.id) || 0;
    const totalSaidas = saidasByProd.get(prod.id) || 0;
    const saldo = saldoInicial + totalEntradas - totalSaidas;
    const estoqueMinimo = Math.max(0, Number(prod.estoqueMinimo) || 0);
    const abaixoMinimo = prod.ativo !== false && estoqueMinimo > 0 && saldo <= estoqueMinimo;
    return {
      produto: prod,
      saldoInicial,
      totalEntradas,
      totalSaidas,
      saldo,
      estoqueMinimo,
      abaixoMinimo
    };
  });
}

export function getArchiveCutoffDate(monthsAgo = 12, refDate = new Date()) {
  const base = getLocalDateStr(refDate);
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 - Number(monthsAgo || 12), d, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function extractArchivableSnapshot(db, cutoffDate) {
  const cutoff = String(cutoffDate || '').trim();
  const empty = {
    cutoffDate: cutoff,
    producoes: [],
    entradas: [],
    saidas: [],
    quebras: [],
    conferencias: [],
    divergencias: [],
    termosProducao: [],
    total: 0
  };
  if (!cutoff || !db) return empty;

  const producoes = (db.producoes || []).filter(
    (r) => r && r.data && r.data < cutoff && r.status === PROD_STATUS.ENTRADA_REALIZADA
  );
  const archivedProdIds = new Set(producoes.map((r) => r.id));

  const entradas = (db.entradas || []).filter(
    (e) => e && (archivedProdIds.has(e.producaoId) || (e.data && e.data < cutoff))
  );
  const saidas = (db.saidas || []).filter((s) => s && s.data && s.data < cutoff);
  const quebras = (db.quebras || []).filter(
    (q) => q && (archivedProdIds.has(q.producaoId) || (q.data && q.data < cutoff))
  );
  const conferencias = (db.conferencias || []).filter(
    (c) => c && (archivedProdIds.has(c.producaoId) || (c.data && c.data < cutoff))
  );
  const divergencias = (db.divergencias || []).filter(
    (d) => d && (archivedProdIds.has(d.producaoId) || (d.data && d.data < cutoff))
  );

  const readyOrderNums = new Set(
    computeSalesOrders(db)
      .filter((o) => o.orderStatus === 'PRONTO')
      .map((o) => o.numeroPedido)
  );
  const termosProducao = (db.termosProducao || []).filter(
    (t) => t && t.data && t.data < cutoff && (t.status === 'CANCELADO' || readyOrderNums.has(String(t.numeroPedido || '').trim()))
  );

  const total =
    producoes.length +
    entradas.length +
    saidas.length +
    quebras.length +
    conferencias.length +
    divergencias.length +
    termosProducao.length;

  return {
    cutoffDate: cutoff,
    producoes,
    entradas,
    saidas,
    quebras,
    conferencias,
    divergencias,
    termosProducao,
    total
  };
}

export function computeDatabaseHealth(db) {
  const payloadBytes = estimateDbPayloadBytes(db);
  const payloadKb = Math.round(payloadBytes / 1024);
  const inlinePhotosCount = [
    ...(db?.produtos || []).map((p) => p?.foto),
    ...(db?.termosProducao || []).flatMap((t) => (t?.itens || []).map((it) => it?.foto))
  ].filter((f) => typeof f === 'string' && f.startsWith('data:image/')).length;

  let status = 'OK';
  let label = '🟢 Base saudável e rápida';
  let tone = 'green';
  if (payloadBytes >= 3 * 1024 * 1024) {
    status = 'CRITICAL';
    label = '🔴 Recomendado arquivar registros antigos';
    tone = 'red';
  } else if (payloadBytes >= 1 * 1024 * 1024) {
    status = 'WARN';
    label = '🟠 Base crescendo — considere arquivar em breve';
    tone = 'orange';
  }

  return {
    payloadBytes,
    payloadKb,
    inlinePhotosCount,
    counts: {
      produtos: (db?.produtos || []).length,
      producoes: (db?.producoes || []).length,
      entradas: (db?.entradas || []).length,
      saidas: (db?.saidas || []).length,
      quebras: (db?.quebras || []).length,
      termos: (db?.termosProducao || []).length
    },
    status,
    label,
    tone
  };
}

export function computeOrdersSummary(db, allowedSectors = null) {
  const pedidosStatus = db?.pedidosStatus || {};
  const salesOrders = computeSalesOrders(db);

  const orders = [];
  for (const ord of salesOrders) {
    if (allowedSectors && allowedSectors.length > 0) {
      const hasSectorMatch =
        ord.setores.some((s) => allowedSectors.includes(s)) ||
        ord.itensProgresso.some((it) => allowedSectors.includes(it.setor)) ||
        ord.prodRecs.some((r) => allowedSectors.includes(r.setor));
      if (!hasSectorMatch) continue;
    }

    const filteredItems = allowedSectors && allowedSectors.length > 0
      ? ord.prodRecs.filter((r) => allowedSectors.includes(r.setor))
      : ord.prodRecs;

    const stMeta = pedidosStatus[ord.numeroPedido] || null;
    const isEntregue = stMeta?.status === 'ENTREGUE';
    const orderStatus = isEntregue ? 'ENTREGUE' : ord.orderStatus;

    orders.push({
      ...ord,
      items: filteredItems,
      atrasado: orderStatus === 'ENTREGUE' ? false : ord.atrasado,
      entregue: stMeta,
      orderStatus
    });
  }

  return orders.sort((a, b) => {
    if (a.orderStatus === 'ENTREGUE' && b.orderStatus !== 'ENTREGUE') return 1;
    if (b.orderStatus === 'ENTREGUE' && a.orderStatus !== 'ENTREGUE') return -1;
    if (a.atrasado !== b.atrasado) return a.atrasado ? -1 : 1;
    return String(b.lastActivity || '').localeCompare(String(a.lastActivity || ''));
  });
}

export function computeSalesOrders(db, refDate = new Date()) {
  const today = getLocalDateStr(refDate);
  const prodMap = new Map((db?.produtos || []).map((p) => [p.id, p]));
  const userMap = new Map((db?.usuarios || []).map((u) => [u.id, u]));

  // Agrupa produções por numeroPedido
  const prodsByOrder = new Map();
  for (const rec of db?.producoes || []) {
    if (rec.tipoDestino !== 'PEDIDO') continue;
    const num = String(rec.numeroPedido || '').trim();
    if (!num) continue;
    if (!prodsByOrder.has(num)) prodsByOrder.set(num, []);
    prodsByOrder.get(num).push(rec);
  }

  // Indexa termos ativos por numeroPedido (mantém o mais recente se houver duplicata)
  const termosByOrder = new Map();
  for (const t of db?.termosProducao || []) {
    if (!t || t.status === 'CANCELADO') continue;
    const num = String(t.numeroPedido || '').trim();
    if (!num) continue;
    if (!termosByOrder.has(num)) {
      termosByOrder.set(num, t);
    }
  }

  const allOrderNums = new Set([
    ...termosByOrder.keys(),
    ...prodsByOrder.keys()
  ]);

  const result = [];
  for (const numeroPedido of allOrderNums) {
    const termo = termosByOrder.get(numeroPedido) || null;
    const prodRecs = prodsByOrder.get(numeroPedido) || [];

    const setoresSet = new Set();
    let totalProduzida = 0;
    let totalQuebrada = 0;
    let totalAproveitavel = 0;
    let totalEntradas = 0;
    let pendentesCount = 0;
    const marceneirosSet = new Set();
    let lastActivity = termo?.atualizadoEm || termo?.criadoEm || '';

    for (const r of prodRecs) {
      const s = computeProductionSummary(r);
      totalProduzida += s.produzida;
      totalQuebrada += s.quebrada;
      totalAproveitavel += s.aproveitavel;
      if (s.entradaRealizada) {
        totalEntradas += s.quantidadeEfetivaEntrada;
      } else {
        pendentesCount += 1;
      }
      setoresSet.add(r.setor);
      const dt = `${r.data || ''} ${r.hora || ''}`;
      if (dt > lastActivity) lastActivity = dt;
      const mLabel = formatMarceneiros(r, userMap);
      if (mLabel) {
        mLabel.split(',').forEach((n) => {
          const clean = n.trim();
          if (clean) marceneirosSet.add(clean);
        });
      }
    }

    const itensProgresso = [];
    let allTermItemsReady = true;

    if (termo && Array.isArray(termo.itens) && termo.itens.length > 0) {
      for (const it of termo.itens) {
        setoresSet.add(it.setor);
        const itNorm = normalizeText(it.nomeProduto || '');
        const matchingRecs = prodRecs.filter((r) => {
          if (it.produtoId && r.produtoId && r.produtoId === it.produtoId) return true;
          const rProd = getRecordProduct(r, prodMap);
          return itNorm && normalizeText(rProd?.nome || '') === itNorm;
        });

        let qtdProd = 0;
        let qtdPronta = 0;
        const itemMarceneiros = new Set(Array.isArray(it.marceneirosNomes) ? it.marceneirosNomes : []);

        for (const mr of matchingRecs) {
          const s = computeProductionSummary(mr);
          qtdProd += s.aproveitavel;
          if (s.entradaRealizada) {
            qtdPronta += s.quantidadeEfetivaEntrada;
          }
          const mLabel = formatMarceneiros(mr, userMap);
          if (mLabel) {
            mLabel.split(',').forEach((n) => {
              const clean = n.trim();
              if (clean) itemMarceneiros.add(clean);
            });
          }
        }

        const pedida = Number(it.quantidade) || 0;
        const prontoByEntry = pedida > 0 && qtdPronta >= pedida;
        const pronto = prontoByEntry || it.manualStatus === 'PRONTO';
        if (!pronto) allTermItemsReady = false;

        let itemStatus = 'AGUARDANDO';
        if (pronto) itemStatus = 'PRONTO';
        else if (it.manualStatus === 'PRODUZINDO' || matchingRecs.length > 0 || qtdProd > 0) itemStatus = 'PRODUZINDO';

        const itemMarcArr = Array.from(itemMarceneiros);
        itemMarcArr.forEach((n) => marceneirosSet.add(n));

        itensProgresso.push({
          ...it,
          qtdProduzida: qtdProd,
          qtdPronta: pronto && qtdPronta < pedida ? pedida : qtdPronta,
          qtdRestante: pronto ? 0 : Math.max(0, pedida - qtdPronta),
          itemStatus,
          marceneirosNomes: itemMarcArr
        });
      }
    } else {
      allTermItemsReady = false;
    }

    // Status apenas até PRONTO (conforme solicitado para o painel do vendedor)
    let orderStatus = 'AGUARDANDO';
    if (termo) {
      if (termo.itens?.length > 0 && allTermItemsReady) {
        orderStatus = 'PRONTO';
      } else if (itensProgresso.some((it) => it.itemStatus === 'PRODUZINDO' || it.itemStatus === 'PRONTO') || prodRecs.length > 0) {
        orderStatus = 'PRODUZINDO';
      } else {
        orderStatus = 'AGUARDANDO';
      }
    } else {
      if (prodRecs.length > 0 && pendentesCount === 0) {
        orderStatus = 'PRONTO';
      } else if (prodRecs.length > 0) {
        orderStatus = 'PRODUZINDO';
      }
    }

    const prazo = termo?.prazo || '';
    const atrasado = Boolean(prazo && prazo < today && orderStatus !== 'PRONTO');

    result.push({
      numeroPedido,
      termo,
      cliente: termo?.cliente || '',
      prazo,
      atrasado,
      setores: Array.from(setoresSet),
      itensProgresso,
      prodRecs: prodRecs.slice().sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`)),
      totalProduzida,
      totalQuebrada,
      totalAproveitavel,
      totalEntradas,
      pendentesCount,
      marceneiros: Array.from(marceneirosSet),
      orderStatus,
      lastActivity
    });
  }

  return result.sort((a, b) => {
    // Primeiro atrasados, depois em aberto por prazo, depois por atividade recente
    if (a.atrasado !== b.atrasado) return a.atrasado ? -1 : 1;
    if (a.orderStatus === 'PRONTO' && b.orderStatus !== 'PRONTO') return 1;
    if (b.orderStatus === 'PRONTO' && a.orderStatus !== 'PRONTO') return -1;
    if (a.prazo && b.prazo && a.prazo !== b.prazo) return a.prazo.localeCompare(b.prazo);
    return String(b.lastActivity || '').localeCompare(String(a.lastActivity || ''));
  });
}

/**
 * Remove códigos de produto (numéricos/prefixados) e unidades (UN, PC, PÇ, UND, UNID, etc.)
 * deixando apenas o nome limpo do produto.
 */
function cleanProductNameFromOcr(rawName) {
  let nome = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!nome) return '';

  // Remove prefixos explícitos de código/item/sku/ref
  nome = nome.replace(/^(?:c[óo]d(?:igo)?|ref(?:er[êe]ncia)?|sku|item|seq)\.?\s*[:.\-#]?\s*[A-Za-z0-9\-_.]+\s*[-–:]?\s*/i, '');

  // Remove códigos numéricos ou alfanuméricos no início (ex.: "00123 ", "01 12345 ", "PM001 ", "MC-012 - ")
  // Sem comer dimensões como "80X2,10" ou "15X15"
  for (let i = 0; i < 3; i++) {
    const prev = nome;
    // Código prefixado tipo PM001, MC-012, PD1234
    nome = nome.replace(/^[A-Za-z]{1,4}[-_.]?\d{2,}\s*[-–:.]?\s+/, '');
    // Código puramente numérico seguido de espaço ou separador (ex.: "00123 PORTA", "14520 - PORTA", "01. PORTA")
    nome = nome.replace(/^\d{1,14}(?:\s*[-–.)/:]\s*|\s+)(?=[A-Za-zÀ-ÿ0-9])/, '');
    if (nome === prev) break;
  }

  // Remove códigos de barras / códigos entre parênteses no final
  nome = nome.replace(/\s*\(\s*(?:c[óo]d\.?\s*)?[A-Za-z0-9\-_.]{2,}\s*\)\s*$/i, (match) => {
    return /\d/.test(match) && !/[xX]/.test(match) ? '' : match;
  });

  // Remove códigos numéricos longos (EAN/SKU >= 4 dígitos) soltos no final antes da unidade/qtd
  nome = nome.replace(/\s+\d{5,}\s*$/, '');

  // Remove unidades explícitas isoladas (UN, PC, PÇ, UND, UNID, PCS, PÇS, UNIT)
  // Não remove "PEÇA"/"PECA" (pode fazer parte do nome do produto, ex.: "PECA MACARANDUBA 5X13CM")
  // nem "M" isolado para não estragar nomes como "MODELO H" ou medidas
  const safeUnitTokenRe = /\b(?:unid\.?|und\.?|un\.?|unit\.?|p[çc]s?\.?|pcs?\.?)\b/gi;
  nome = nome.replace(safeUnitTokenRe, ' ');

  // Remove pontuação/separadores sobrando no início ou fim
  nome = nome
    .replace(/\s*[-–:|/]+\s*$/g, '')
    .replace(/^\s*[-–:|/.,;()]+\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return nome;
}

/**
 * Remove colunas de preço/subtotal do final da linha preservando a quantidade.
 */
function stripTrailingPriceColumns(rawLine) {
  let line = String(rawLine || '')
    .replace(/R\$\s*\d{1,3}(?:\.\d{3})*(?:,\d{2})?/gi, '')
    .trim();

  // Caso típico de tabela ERP: "... 3,00 150,00 450,00" (qtd + unitário + subtotal)
  // Mantém apenas o primeiro número (quantidade) e remove os preços finais
  const moneyToken = '\\d{1,3}(?:\\.\\d{3})*,\\d{2}';
  const threeMoneyRe = new RegExp(`(${moneyToken})\\s+${moneyToken}\\s+${moneyToken}\\s*$`);
  if (threeMoneyRe.test(line)) {
    line = line.replace(threeMoneyRe, '$1').trim();
  } else {
    // Caso "... 50 4,50 225,00" ou "... UN 2 150,00 300,00" (qtd antes + 2 preços)
    const twoMoneyAfterOtherRe = new RegExp(`\\s+${moneyToken}\\s+${moneyToken}\\s*$`);
    if (twoMoneyAfterOtherRe.test(line)) {
      const candidate = line.replace(twoMoneyAfterOtherRe, '').trim();
      if (/\d/.test(candidate)) {
        line = candidate;
      }
    } else {
      // Caso "50 CANELETA 15X15X25 4,50" (1 preço no final, mas há qtd no início ou unidade antes)
      const oneMoneyRe = new RegExp(`\\s+${moneyToken}\\s*$`);
      if (oneMoneyRe.test(line)) {
        const before = line.replace(oneMoneyRe, '').trim();
        const hasUnitAtEndOfBefore = /\b(?:unid\.?|und\.?|un\.?|p[çc]s?|pe[çc]as?|pcs?\.?)\s*$/i.test(before);
        const startsWithQty = /^\d+(?:[.,]\d+)?\s*(?:x|un|und|unid|p[çc]s?|pcs?\.?|[-–:])?\s+[A-Za-zÀ-ÿ]/i.test(before);
        const hasInlineQtyBeforePrice = /\s+\d+(?:[.,]\d+)?\s*(?:unid\.?|und\.?|un\.?|p[çc]s?|pe[çc]as?|pcs?\.?)?\s*$/i.test(before);
        const isOnlyNumberAfterUnit = /\b(?:unid\.?|und\.?|un\.?|p[çc]s?|pe[çc]as?|pcs?\.?)\s*[-–:]?\s*$/i.test(before);
        if (!isOnlyNumberAfterUnit && (startsWithQty || hasUnitAtEndOfBefore || hasInlineQtyBeforePrice)) {
          line = before;
        }
      }
    }
  }

  return line.trim();
}

/**
 * Converte token numérico lido via OCR para quantidade numérica, corrigindo
 * vírgulas perdidas ou trocadas em prints ERP com 4 casas decimais (ex.: "4,0000", "40000", "4000", "4 0000", "4'0000").
 */
function parseOcrQuantityToken(rawToken, { hasFourDecimals = false } = {}) {
  const token = String(rawToken || '').trim();
  if (!token) return NaN;

  // Ex.: "4 0000", "4,0000", "4.0000", "4'0000", "4;0000", "4:0000"
  const explicitFour = token.match(/^(\d+)[.,;:'’`\s](\d{4})$/);
  if (explicitFour) {
    return Number(`${explicitFour[1]}.${explicitFour[2]}`);
  }

  // Ex.: "4 000", "4,000", "4'000", "4.000" (quando o print usa 4 casas decimais ou vírgula/apóstrofo)
  const explicitThree = token.match(/^(\d+)([.,;:'’`\s])(\d{3})$/);
  if (explicitThree && (hasFourDecimals || explicitThree[2] !== '.')) {
    return Number(`${explicitThree[1]}.${explicitThree[3]}`);
  }

  // Ex.: "4,50", "4.50", "2'5", "3;00"
  const genericDec = token.match(/^(\d+)[.,;:'’`](\d{1,2})$/);
  if (genericDec) {
    return Number(`${genericDec[1]}.${genericDec[2]}`);
  }

  // Se o print é de tabela ERP com 4 casas decimais e o OCR apagou a vírgula:
  // "40000" -> 4, "280000" -> 28, "8500000" -> 850, "4000" -> 4
  if (hasFourDecimals && /^\d+$/.test(token)) {
    const dropFour = token.match(/^([1-9]\d*)0{4}$/);
    if (dropFour) return Number(dropFour[1]);
    const dropThree = token.match(/^([1-9]\d{0,2})0{3}$/);
    if (dropThree) return Number(dropThree[1]);
  }

  return Number(token.replace(',', '.'));
}

/**
 * Extrai pares simples { nomeProduto, quantidade } de texto OCR de print de pedido ou texto colado.
 * Remove códigos de produto, unidades (UN/PC/etc.), preços e ruídos de interface (Rensoftware Balcão, Ctrl+, etc.).
 */
export function parseOrderScreenshotText(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/[\t|•·▪►]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 3);

  const noiseStartRe = /^(pedido|cliente|data|hora|emissao|prazo|telefone|fone|cpf|cnpj|endereco|bairro|cidade|subtotal|total|desconto|frete|pagamento|obs|observa|assinatura|vendedor|pagina|orcamento|valor|preco|unit|item|descricao|qtd|quant|busca de produto|pesquisar|excluir item|alterar item|incluir|gravar|salvar|cancelar|fechar|imprimir|confirmar|finalizar|rensoftware|balcao|consulta|caixa|troco|condicao|forma de pag|status|situacao)\b/i;
  const noiseAnywhereRe = /(rensoftware|balcao|ctrl\s*\+|ctr\s*\+|alt\s*\+|busca de produto|pesquisar a par|excluir item|alterar item|emissao vendedor|==|\d{2}\/\d{2}\/\d{4})/i;
  const unitWordPattern = '(?:unid\\.?|und\\.?|un\\.?|unit\\.?|p[çc]s?\\.?|pcs?\\.?|pe[çc]as?|m2|m²|kg|ton|jogos?|jg|d[úu]zias?|dz|cx|rl|br|lt|pct)';
  const qtyPattern = '(\\d+(?:[.,;:\'’`]\\d{1,4}|\\s+0{3,4})?)';

  const preprocessedLines = lines.map((l) => stripTrailingPriceColumns(l)).filter((l) => l && l.length >= 3);

  // Detecta se o print usa formatação ERP com 4 casas decimais (ex.: "2,0000", "28,0000")
  const fourDecimalCount = preprocessedLines.filter((l) => /\b\d+[.,;:'’`\s]\d{4}\s*$/.test(l)).length;
  const hasFourDecimals = fourDecimalCount >= 1;

  const items = [];

  for (const line of preprocessedLines) {
    const norm = normalizeText(line);
    if (noiseStartRe.test(norm) || noiseAnywhereRe.test(norm)) continue;
    if (!/[a-zA-ZÀ-ÿ]{3,}/.test(line)) continue;

    let qty = null;
    let rawName = '';

    // Caso 1: "... UN 2" / "... PC 3,0000" (unidade seguida da quantidade no final — comum em tabelas ERP)
    let m = line.match(new RegExp(`^(.+?)\\s+${unitWordPattern}\\s*[-–:]?\\s*${qtyPattern}$`, 'i'));
    if (m) {
      const candidateName = m[1].trim();
      const candidateQty = parseOcrQuantityToken(m[2], { hasFourDecimals });
      if (Number.isFinite(candidateQty) && candidateQty > 0 && candidateQty < 100000 && /[a-zA-ZÀ-ÿ]{2,}/.test(candidateName)) {
        qty = candidateQty;
        rawName = candidateName;
      }
    }

    // Caso 2: "... 2 UN" / "... 3 PC" / "... - 3 PÇ" (quantidade seguida da unidade no final)
    if (qty === null) {
      m = line.match(new RegExp(`^(.+?)\\s+(?:[-–:]\\s*)?${qtyPattern}\\s*${unitWordPattern}$`, 'i'));
      if (m) {
        const candidateName = m[1].trim();
        const candidateQty = parseOcrQuantityToken(m[2], { hasFourDecimals });
        if (Number.isFinite(candidateQty) && candidateQty > 0 && candidateQty < 100000 && /[a-zA-ZÀ-ÿ]{2,}/.test(candidateName)) {
          qty = candidateQty;
          rawName = candidateName;
        }
      }
    }

    // Caso 3: "2x PORTA ..." / "2 UN PORTA ..." / "3 PC - ADUELA ..." (qtd explícita com unidade/x no início)
    if (qty === null) {
      m = line.match(new RegExp(`^${qtyPattern}\\s*(?:x|${unitWordPattern})\\s*[-–:]?\\s+(.+)$`, 'i'));
      if (m) {
        const candidateQty = parseOcrQuantityToken(m[1], { hasFourDecimals });
        const candidateName = m[2].trim();
        if (Number.isFinite(candidateQty) && candidateQty > 0 && candidateQty < 100000 && /[a-zA-ZÀ-ÿ]{2,}/.test(candidateName)) {
          qty = candidateQty;
          rawName = candidateName;
        }
      }
    }

    // Caso 4: "00123 PORTA MODELO H 80X2,10 2" / "PORTA MODELO H 80X2,10 - 2" (qtd numérica no final)
    if (qty === null) {
      m = line.match(new RegExp(`^(.+?)\\s+(?:[-–:]\\s*)?${qtyPattern}\\s*x?$`, 'i'));
      if (m) {
        const candidateName = m[1].trim();
        const candidateQty = parseOcrQuantityToken(m[2], { hasFourDecimals });
        if (Number.isFinite(candidateQty) && candidateQty > 0 && candidateQty < 100000 && /[a-zA-ZÀ-ÿ]{2,}/.test(candidateName)) {
          qty = candidateQty;
          rawName = candidateName;
        }
      }
    }

    // Caso 5: "50 CANELETA 15X15X25" (qtd numérica no início sem parecer código zerado tipo 00451)
    if (qty === null) {
      m = line.match(new RegExp(`^${qtyPattern}\\s*[-–:]?\\s+(.+)$`));
      if (m) {
        const qtyToken = m[1];
        const looksLikeProductCode = /^0\d+$/.test(qtyToken) && qtyToken.length >= 3;
        const candidateQty = parseOcrQuantityToken(qtyToken, { hasFourDecimals });
        const candidateName = m[2].trim();
        if (!looksLikeProductCode && Number.isFinite(candidateQty) && candidateQty > 0 && candidateQty < 10000 && /[a-zA-ZÀ-ÿ]{2,}/.test(candidateName)) {
          qty = candidateQty;
          rawName = candidateName;
        }
      }
    }

    // Só aceita linhas que tenham uma quantidade explícita (evita pegar menus/botões do sistema)
    if (qty === null) continue;

    const nome = cleanProductNameFromOcr(rawName);
    if (nome.length >= 2 && qty > 0) {
      items.push({ nomeProduto: nome, quantidade: qty });
    }
  }

  return items;
}

/**
 * Converte texto colado do bloco de notas (1 produto por linha) em lista de produtos para cadastro em lote.
 * Suporta opcionalmente "NOME ; UN" ou "NOME | UN" (ex.: "PORTA 80X2,10 ; UN").
 */
export function parseBulkProductsText(rawText, defaultUnit = 'UN') {
  const unitSet = new Set(UNITS.map((u) => normalizeText(u)));
  const seen = new Set();
  const items = [];

  for (const rawLine of String(rawText || '').split(/\r?\n/)) {
    let line = rawLine
      .replace(/^[\s\-•*·▪►]+/, '')
      .replace(/^\d+\s*[.)]\s+/, '')
      .trim();
    if (!line) continue;

    let nome = line;
    let unidade = defaultUnit || 'UN';

    if (/[;|]/.test(line)) {
      const parts = line.split(/[;|]/).map((x) => x.trim()).filter(Boolean);
      if (parts.length >= 2) {
        const lastNorm = normalizeText(parts[parts.length - 1]);
        if (unitSet.has(lastNorm)) {
          const matchedUnit = UNITS.find((u) => normalizeText(u) === lastNorm);
          if (matchedUnit) unidade = matchedUnit;
          nome = parts.slice(0, -1).join(' ').trim();
        } else {
          nome = parts.join(' ').trim();
        }
      }
    }

    if (!nome) continue;
    const key = normalizeText(nome);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push({ nome, unidade });
  }

  return items;
}

export function computeBreakageRanking(producoes = [], quebras = [], produtos = []) {
  const prodMap = new Map((produtos || []).map((p) => [p.id, p]));
  const byProd = new Map();

  for (const r of producoes || []) {
    const prod = getRecordProduct(r, prodMap);
    const key = prod?.id || r.produtoId || 'desconhecido';
    const nome = prod?.nome || 'Produto';
    const setor = r.setor;
    const s = computeProductionSummary(r);

    if (!byProd.has(key)) {
      byProd.set(key, { key, nome, setor, produzidos: 0, quebrados: 0 });
    }
    const entry = byProd.get(key);
    entry.produzidos += s.produzida;
    entry.quebrados += s.quebrada;
  }

  const productRanking = Array.from(byProd.values())
    .filter((x) => x.quebrados > 0)
    .map((x) => ({
      ...x,
      percentual: x.produzidos > 0 ? (x.quebrados / x.produzidos) * 100 : 0
    }))
    .sort((a, b) => b.quebrados - a.quebrados || b.percentual - a.percentual);

  const stageMap = new Map();
  for (const q of quebras || []) {
    const etapa = q.etapa || 'Outro';
    stageMap.set(etapa, (stageMap.get(etapa) || 0) + (Number(q.quantidade) || 0));
  }
  const byStage = Array.from(stageMap.entries())
    .map(([etapa, quantidade]) => ({ etapa, quantidade }))
    .sort((a, b) => b.quantidade - a.quantidade);

  return { productRanking, byStage };
}

export function estimateDbPayloadBytes(db) {
  try {
    return new Blob([JSON.stringify(db || {})]).size;
  } catch {
    return JSON.stringify(db || {}).length;
  }
}

export function getMoveisFavoriteProducts(db) {
  const list = [];
  const seen = new Set();

  const customFavs = Array.isArray(db?.config?.produtosFavoritosMoveis) ? db.config.produtosFavoritosMoveis : [];
  for (const fav of customFavs) {
    if (!fav || !fav.nomeProduto) continue;
    const key = normalizeText(fav.nomeProduto);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push({
      id: fav.id || generateId('fav'),
      produtoId: fav.produtoId || null,
      nomeProduto: fav.nomeProduto,
      unidade: fav.unidade || 'UN',
      setor: fav.setor || SECTORS.MARCENARIA,
      tag: fav.tag || 'Móveis',
      foto: fav.foto || '',
      fromCatalog: false
    });
  }

  for (const prod of db?.produtos || []) {
    if (!prod || prod.ativo === false || !prod.favorito) continue;
    const key = normalizeText(prod.nome);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push({
      id: `fav_cat_${prod.id}`,
      produtoId: prod.id,
      nomeProduto: prod.nome,
      unidade: prod.unidade || 'UN',
      setor: prod.setor || SECTORS.MARCENARIA,
      tag: 'Móveis',
      foto: prod.foto || '',
      fromCatalog: true
    });
  }

  return list;
}

function normalizeWildcardStr(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/,/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Filtra produtos com suporte ao caractere curinga `%` (ex: `porta%80` -> `porta` ... `80`).
 * Sem `%`, exige que todas as palavras digitadas apareçam no nome ou código.
 */
export function filterProductsWithWildcard(items, query, limit = 25) {
  const list = Array.isArray(items) ? items : [];
  const raw = String(query || '').trim();
  if (!raw) {
    return list.slice(0, limit);
  }

  const hasPercent = raw.includes('%');
  const normRaw = normalizeWildcardStr(raw);

  const matchesItem = (item) => {
    const name = item?.nome || item?.nomeProduto || '';
    const code = item?.codigo || '';
    const target = normalizeWildcardStr(`${name} ${code}`);
    if (!target) return false;

    if (hasPercent) {
      const parts = raw
        .split('%')
        .map((part) => normalizeWildcardStr(part))
        .filter(Boolean);
      if (parts.length === 0) return true;
      let cursor = 0;
      for (const part of parts) {
        const idx = target.indexOf(part, cursor);
        if (idx === -1) return false;
        cursor = idx + part.length;
      }
      return true;
    }

    const tokens = normRaw.split(' ').filter(Boolean);
    return tokens.every((tok) => target.includes(tok));
  };

  return list.filter(matchesItem).slice(0, limit);
}

export function filterByPeriod(items, period, customStart = '', customEnd = '', refDate = new Date()) {
  const today = getLocalDateStr(refDate);
  let start = today;
  let end = today;

  switch (period) {
    case 'hoje':
      start = today;
      end = today;
      break;
    case 'ontem': {
      const y = addDays(today, -1);
      start = y;
      end = y;
      break;
    }
    case '7dias':
      start = addDays(today, -6);
      end = today;
      break;
    case 'mes': {
      const bounds = getMonthBounds(refDate, 0);
      start = bounds.start;
      end = bounds.end;
      break;
    }
    case 'mes_anterior': {
      const bounds = getMonthBounds(refDate, -1);
      start = bounds.start;
      end = bounds.end;
      break;
    }
    case 'personalizado':
      start = customStart || '1970-01-01';
      end = customEnd || '2999-12-31';
      break;
    case 'todos':
    default:
      return items;
  }

  return items.filter((item) => {
    const d = item.data || '';
    return d >= start && d <= end;
  });
}

/**
 * Agrupa produções do mesmo produto dentro de uma lista (ex.: para Painel do Patrão),
 * mantendo também acesso individual caso queira detalhar.
 * Aqui preservamos cada registro ou agrupamos por produto+status? O prompt exemplifica cada produto no dia:
 * se um produto teve múltiplos lotes no dia, agregamos por produto ou exibimos os lotes?
 * Se houver apenas 1 lote, é idêntico; se houver vários, agregamos por produto + mostramos entradas/pendentes claramente!
 */
export function getRecordProduct(rec, prodMap) {
  if (rec?.produtoId && prodMap.has(rec.produtoId)) {
    return { ...prodMap.get(rec.produtoId), naoCadastrado: false };
  }
  if (rec?.produtoTemp) {
    return {
      id: null,
      nome: rec.produtoTemp.nome || 'Produto Novo',
      setor: rec.setor || rec.produtoTemp.setor || SECTORS.MARCENARIA,
      unidade: rec.produtoTemp.unidade || 'UN',
      codigo: 'NOVO',
      foto: rec.produtoTemp.foto || '',
      naoCadastrado: Boolean(rec.produtoNaoCadastrado)
    };
  }
  return {
    id: rec?.produtoId || null,
    nome: 'Produto',
    setor: rec?.setor || SECTORS.PRE_MOLDADOS,
    unidade: 'UN',
    codigo: '',
    foto: '',
    naoCadastrado: Boolean(rec?.produtoNaoCadastrado)
  };
}

export function generateNextProductCode(produtos, setor) {
  const prefix = setor === SECTORS.MARCENARIA ? 'MC' : 'PM';
  let maxNum = 0;
  for (const p of produtos || []) {
    const code = String(p.codigo || '').toUpperCase();
    if (code.startsWith(prefix)) {
      const n = parseInt(code.slice(prefix.length), 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(3, '0')}`;
}

export function aggregateProductsForBoard(producoes) {
  const map = new Map();
  for (const p of producoes) {
    const key = p.produtoId || `temp:${p.setor}:${normalizeText(p.produtoTemp?.nome || p.id)}`;
    const s = computeProductionSummary(p);
    if (!map.has(key)) {
      map.set(key, {
        produtoId: p.produtoId,
        produtoTemp: p.produtoTemp || null,
        produtoNaoCadastrado: Boolean(p.produtoNaoCadastrado),
        setor: p.setor,
        produzida: 0,
        quebrada: 0,
        aproveitavel: 0,
        conferidaTotal: 0,
        hasConferida: false,
        todasEntradas: true,
        algumaEntrada: false,
        temDivergencia: false,
        todosConferidos: true,
        registros: []
      });
    }
    const g = map.get(key);
    if (p.produtoNaoCadastrado) g.produtoNaoCadastrado = true;
    g.produzida += s.produzida;
    g.quebrada += s.quebrada;
    g.aproveitavel += s.aproveitavel;
    if (s.conferida !== null) {
      g.conferidaTotal += s.conferida;
      g.hasConferida = true;
    }
    if (!s.entradaRealizada) g.todasEntradas = false;
    if (s.entradaRealizada) g.algumaEntrada = true;
    if (s.temDivergencia) g.temDivergencia = true;
    if (!s.foiConferido) g.todosConferidos = false;
    g.registros.push(p);
  }

  return Array.from(map.values()).map((g) => {
    let statusBadge = '🟠 AGUARDANDO ENTRADA';
    let statusTone = 'orange';
    if (g.todasEntradas) {
      statusBadge = '🟢 ENTRADA REALIZADA';
      statusTone = 'green';
    } else if (g.temDivergencia) {
      statusBadge = '🔴 DIVERGÊNCIA';
      statusTone = 'red';
    } else if (g.todosConferidos) {
      statusBadge = '🔵 CONFERIDO';
      statusTone = 'blue';
    } else if (g.algumaEntrada) {
      statusBadge = '🟠 AGUARDANDO ENTRADA';
      statusTone = 'orange';
    }
    return {
      ...g,
      statusBadge,
      statusTone
    };
  });
}

function singularizeWord(w) {
  if (w.length <= 3) return w;
  if (w.endsWith('oes')) return w.slice(0, -3) + 'ao';
  if (w.endsWith('aes')) return w.slice(0, -3) + 'ao';
  if (w.endsWith('is') && w.length > 4) return w.slice(0, -2) + 'l';
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

function tokenizeForMatch(str) {
  return normalizeText(str)
    .split(' ')
    .filter(Boolean)
    .map(singularizeWord);
}

/**
 * Interpreta comando de voz para registro de produção.
 * Ex.: "Produzi 120 canaletas 14" -> { product: Canaleta 14, quantity: 120, confidence: 'high' }
 */
export function parseVoiceProduction(rawTranscript, produtos, allowedSectors = null) {
  const rawText = String(rawTranscript || '').trim();
  if (!rawText) {
    return { product: null, quantity: null, confidence: 'none', rawText, candidates: [] };
  }

  const activeProducts = (produtos || []).filter((p) => {
    if (p.ativo === false) return false;
    if (allowedSectors && allowedSectors.length > 0) {
      return allowedSectors.includes(p.setor);
    }
    return true;
  });

  const normalized = replacePortugueseNumbers(normalizeText(rawText));
  const stopWords = new Set([
    'produzi', 'produzimos', 'produzido', 'produzidas', 'produzidos',
    'fiz', 'fizemos', 'registrar', 'registre', 'salva', 'salvar',
    'unidade', 'unidades', 'peca', 'pecas', 'de', 'da', 'do', 'das', 'dos', 'com', 'hoje'
  ]);

  const rawTokens = normalized.split(' ').filter((t) => t && !stopWords.has(t));

  // Find candidate numbers in text (integers or decimals like 120, 25, 8)
  const numberPositions = [];
  rawTokens.forEach((tok, idx) => {
    const cleanNum = tok.replace(',', '.');
    if (/^\d+(\.\d+)?$/.test(cleanNum)) {
      numberPositions.push({ idx, value: Number(cleanNum), token: tok });
    }
  });

  // Score each product trying each candidate number as quantity (removing that occurrence from product tokens)
  const scored = [];
  for (const prod of activeProducts) {
    const prodTokens = tokenizeForMatch(`${prod.nome} ${prod.codigo || ''}`);
    const prodNameTokens = tokenizeForMatch(prod.nome);

    const tryQuantities = numberPositions.length > 0 ? numberPositions : [{ idx: -1, value: null, token: null }];

    let bestForProduct = null;
    for (const numCand of tryQuantities) {
      const remainingTokens = rawTokens
        .filter((_, idx) => idx !== numCand.idx)
        .map(singularizeWord);

      if (remainingTokens.length === 0) continue;

      let matchedProdTokens = 0;
      let exactOrderScore = 0;
      let unmatchedUserTokens = 0;

      for (const ut of remainingTokens) {
        if (prodTokens.includes(ut)) {
          matchedProdTokens += 1;
        } else {
          // Partial prefix match for words >= 4 chars
          const partial = prodTokens.some((pt) => pt.length >= 4 && ut.length >= 4 && (pt.startsWith(ut) || ut.startsWith(pt)));
          if (partial) {
            matchedProdTokens += 0.7;
          } else {
            unmatchedUserTokens += 1;
          }
        }
      }

      // Bonus if all product name tokens matched
      const coverage = matchedProdTokens / Math.max(1, prodNameTokens.length);
      // Prefer quantity at the start of the phrase (e.g., "120 canaletas 14" -> 120 is qty, 14 is model)
      const positionBonus = numCand.idx === 0 ? 0.35 : numCand.idx === 1 ? 0.2 : 0;
      // Penalize if the chosen quantity matches a numeric specification inside the product name while another number exists
      const isModelNumber = prodNameTokens.includes(String(numCand.value)) && numberPositions.length > 1;
      const modelPenalty = isModelNumber ? -0.8 : 0;

      const score = matchedProdTokens * 2 + coverage * 2 - unmatchedUserTokens * 0.4 + positionBonus + modelPenalty + exactOrderScore;

      if (!bestForProduct || score > bestForProduct.score) {
        bestForProduct = {
          product: prod,
          quantity: numCand.value,
          score,
          matchedProdTokens,
          coverage
        };
      }
    }

    if (bestForProduct && bestForProduct.matchedProdTokens >= 0.7) {
      scored.push(bestForProduct);
    }
  }

  scored.sort((a, b) => b.score - a.score);

  let parsedPedido = null;
  const matchPedido = rawText.match(/\bpedidos?\s*(?:numero|n[ºo])?\s*(\d+)\b/i);
  if (matchPedido) {
    parsedPedido = matchPedido[1];
  }

  if (scored.length === 0) {
    return {
      product: null,
      quantity: numberPositions[0]?.value ?? null,
      tipoDestino: parsedPedido ? 'PEDIDO' : 'ESTOQUE',
      numeroPedido: parsedPedido,
      confidence: 'none',
      rawText,
      candidates: []
    };
  }

  const best = scored[0];
  const second = scored[1];
  const clearLead = !second || (best.score - second.score >= 1.0);
  const validQty = best.quantity !== null && best.quantity > 0;

  let confidence = 'low';
  if (validQty && best.matchedProdTokens >= 1 && best.coverage >= 0.5 && clearLead) {
    confidence = 'high';
  }

  return {
    product: best.product,
    quantity: best.quantity,
    tipoDestino: parsedPedido ? 'PEDIDO' : 'ESTOQUE',
    numeroPedido: parsedPedido,
    confidence,
    rawText,
    candidates: scored.slice(0, 4).map((c) => c.product)
  };
}

/**
 * Interpreta intenção da busca global / por voz.
 */
export function interpretSearchQuery(rawQuery) {
  const norm = normalizeText(rawQuery);
  const intent = {
    onlyToday: false,
    onlyBroken: false,
    onlyPending: false,
    onlyEntered: false,
    onlyDivergence: false,
    sector: null,
    keywords: []
  };

  if (!norm) return intent;

  if (/\bhoje\b|\bdia\b/.test(norm)) {
    intent.onlyToday = true;
  }
  if (/\bquebrad[oa]s?\b|\bquebras?\b/.test(norm)) {
    intent.onlyBroken = true;
  }
  if (/\bpendentes?\b|\bnao entrou\b|\baguardando\b|\bsem entrada\b|\bfalta entrar\b/.test(norm)) {
    intent.onlyPending = true;
  } else if (/\bentrou\b|\bentradas realizadas\b|\bja deu entrada\b/.test(norm)) {
    intent.onlyEntered = true;
  }
  if (/\bdivergenc/.test(norm)) {
    intent.onlyDivergence = true;
  }
  if (/\bpre\s*moldad|\bpremoldad/.test(norm)) {
    intent.sector = SECTORS.PRE_MOLDADOS;
  } else if (/\bmarcenaria\b/.test(norm)) {
    intent.sector = SECTORS.MARCENARIA;
  }

  const ignore = new Set([
    'quero', 'ver', 'as', 'os', 'o', 'a', 'de', 'da', 'do', 'das', 'dos',
    'em', 'no', 'na', 'que', 'ainda', 'nao', 'entrou', 'esta', 'estao',
    'producao', 'producoes', 'produzido', 'produzida', 'produzidos', 'produzidas',
    'produtos', 'produto', 'hoje', 'quebrados', 'quebradas', 'quebrado', 'quebrada',
    'quebra', 'quebras', 'pendente', 'pendentes', 'aguardando', 'entrada', 'entradas',
    'marcenaria', 'pre', 'moldados', 'moldado', 'premoldados', 'com', 'sem', 'realizadas',
    'divergencia', 'divergencias', 'mostrar', 'mostre', 'buscar', 'pesquisar', 'dia'
  ]);

  intent.keywords = norm
    .split(' ')
    .filter((w) => w && !ignore.has(w))
    .map(singularizeWord);

  return intent;
}

export function executeGlobalSearch(db, rawQuery, user = null) {
  const intent = interpretSearchQuery(rawQuery);
  const today = getLocalDateStr();
  const allowedSectors = getAllowedSectorsForUser(user);
  const prodMap = new Map((db.produtos || []).map((p) => [p.id, p]));
  const userMap = new Map((db.usuarios || []).map((u) => [u.id, u]));

  const matchesKeywords = (text) => {
    if (intent.keywords.length === 0) return true;
    const tokens = tokenizeForMatch(text);
    const fullNorm = normalizeText(text);
    return intent.keywords.every((kw) =>
      tokens.some((t) => t === kw || t.startsWith(kw) || kw.startsWith(t)) || fullNorm.includes(kw)
    );
  };

  // Filter products
  const produtos = (db.produtos || []).filter((p) => {
    if (!allowedSectors.includes(p.setor)) return false;
    if (intent.sector && p.setor !== intent.sector) return false;
    if (intent.onlyToday || intent.onlyBroken || intent.onlyPending || intent.onlyEntered || intent.onlyDivergence) {
      if (intent.keywords.length === 0) return false;
    }
    return matchesKeywords(`${p.nome} ${p.codigo || ''} ${p.descricao || ''} ${SECTOR_SHORT[p.setor]}`);
  });

  // Filter productions (covers produções, quebras, conferências, entradas)
  const producoes = (db.producoes || []).filter((rec) => {
    if (!allowedSectors.includes(rec.setor)) return false;
    if (intent.sector && rec.setor !== intent.sector) return false;
    if (intent.onlyToday && rec.data !== today) return false;
    const s = computeProductionSummary(rec);
    if (intent.onlyBroken && s.quebrada <= 0) return false;
    if (intent.onlyPending && s.entradaRealizada) return false;
    if (intent.onlyEntered && !s.entradaRealizada) return false;
    if (intent.onlyDivergence && !s.temDivergencia) return false;

    const prod = getRecordProduct(rec, prodMap);
    const resp = userMap.get(rec.usuarioId);
    const destinoStr = rec.tipoDestino === 'PEDIDO' ? `pedido ${rec.numeroPedido || ''}` : 'estoque';
    const marcStr = formatMarceneiros(rec, userMap);
    const searchable = `${prod?.nome || ''} ${prod?.codigo || ''} ${SECTOR_SHORT[rec.setor]} ${resp?.nome || ''} ${s.statusBadge} ${rec.produtoNaoCadastrado ? 'nao cadastrado' : ''} ${destinoStr} ${marcStr}`;
    return matchesKeywords(searchable);
  }).sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`));

  const quebras = (db.quebras || []).filter((q) => {
    const prod = prodMap.get(q.produtoId);
    if (prod && !allowedSectors.includes(prod.setor)) return false;
    if (intent.sector && prod?.setor !== intent.sector) return false;
    if (intent.onlyToday && q.data !== today) return false;
    if (intent.onlyPending || intent.onlyEntered) return false;
    return matchesKeywords(`${prod?.nome || ''} ${q.motivo || ''}`);
  }).sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`));

  const entradas = (db.entradas || []).filter((e) => {
    const prod = prodMap.get(e.produtoId);
    if (prod && !allowedSectors.includes(prod.setor)) return false;
    if (intent.sector && prod?.setor !== intent.sector) return false;
    if (intent.onlyToday && e.data !== today) return false;
    if (intent.onlyPending || intent.onlyBroken) return false;
    return matchesKeywords(`${prod?.nome || ''} ${prod?.codigo || ''}`);
  }).sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`));

  return { intent, produtos, producoes, quebras, entradas };
}

function addNotification(db, tipo, titulo, mensagem, refId = null) {
  db.notificacoes = db.notificacoes || [];
  db.notificacoes.unshift({
    id: generateId('notif'),
    tipo,
    titulo,
    mensagem,
    refId,
    lida: false,
    criadaEm: new Date().toISOString()
  });
  // Keep latest 50 notifications to avoid bloat
  if (db.notificacoes.length > 50) {
    db.notificacoes = db.notificacoes.slice(0, 50);
  }
}

function addAuditLog(db, entidade, entidadeId, acao, usuarioId, usuarioNome, valorAnterior, novoValor, motivo = '') {
  db.historicoAlteracoes = db.historicoAlteracoes || [];
  db.historicoAlteracoes.unshift({
    id: generateId('aud'),
    entidade,
    entidadeId,
    acao,
    usuarioId,
    usuarioNome,
    valorAnterior,
    novoValor,
    motivo,
    dataHora: new Date().toISOString()
  });
  if (db.historicoAlteracoes.length > 500) {
    db.historicoAlteracoes = db.historicoAlteracoes.slice(0, 500);
  }
}

/**
 * Aplica uma operação mutável no estado do banco de dados de forma idempotente (por opId).
 * Usado tanto localmente (IndexedDB) quanto no servidor (/api/sync).
 */
export function applySyncOp(db, op) {
  if (!op || !op.opId || !op.type) {
    return { ok: false, error: 'Operação inválida' };
  }

  db.processedOpIds = db.processedOpIds || [];
  if (db.processedOpIds.includes(op.opId)) {
    return { ok: true, duplicate: true };
  }

  const p = op.payload || {};
  const prodMap = new Map((db.produtos || []).map((item) => [item.id, item]));
  const actorId = op.actorId || p.usuarioId || 'usr_admin';
  const actorUser = (db.usuarios || []).find((u) => u.id === actorId);
  const actorName = op.actorName || actorUser?.nome || 'Sistema';

  let result = { ok: true };

  switch (op.type) {
    case 'SAVE_PRODUCTION': {
      const produto = prodMap.get(p.produtoId);
      if (!produto) return { ok: false, error: 'Produto não encontrado' };
      const qty = Number(p.quantidade);
      if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: 'Quantidade inválida' };

      const tipoDestino = p.tipoDestino === 'PEDIDO' ? 'PEDIDO' : 'ESTOQUE';
      const numeroPedido = tipoDestino === 'PEDIDO' ? String(p.numeroPedido || '').trim() : null;
      if (tipoDestino === 'PEDIDO' && !numeroPedido) {
        return { ok: false, error: 'Informe o número do pedido.' };
      }

      const marcFields = resolveMarceneirosFields(db, p.marceneiroIds);
      const record = {
        id: p.id || generateId('prod_reg'),
        produtoId: produto.id,
        setor: produto.setor,
        quantidade: qty,
        quantidadeQuebrada: 0,
        quantidadeAproveitavel: qty,
        quantidadeConferida: null,
        tipoDestino,
        numeroPedido,
        marceneiroIds: marcFields.marceneiroIds,
        marceneirosNomes: marcFields.marceneirosNomes,
        data: p.data || getLocalDateStr(),
        hora: p.hora || getLocalTimeStr(),
        usuarioId: actorId,
        criadoPorId: actorId,
        status: PROD_STATUS.PRODUZIDO,
        origem: p.origem || 'manual',
        criadoEm: op.createdAt || new Date().toISOString()
      };
      db.producoes.unshift(record);
      addAuditLog(db, 'producao', record.id, 'CRIAR', actorId, actorName, null, {
        produto: produto.nome,
        quantidade: qty,
        tipoDestino,
        numeroPedido
      });
      const destinoTxt = tipoDestino === 'PEDIDO' ? ` (Pedido #${numeroPedido})` : ' (Estoque)';
      addNotification(
        db,
        'NOVA_PRODUCAO',
        '🔔 Nova produção registrada',
        `${produto.nome}: ${qty} ${produto.unidade} (${SECTOR_SHORT[produto.setor]})${destinoTxt}`,
        record.id
      );
      addNotification(
        db,
        'AGUARDANDO_CONFERENCIA',
        '🔔 Produção aguardando conferência',
        `${produto.nome} — ${qty} ${produto.unidade}${destinoTxt}`,
        record.id
      );
      result.record = record;
      break;
    }

    case 'SAVE_PRODUCTION_BATCH': {
      const rawItems = Array.isArray(p.itens) ? p.itens : [];
      if (rawItems.length === 0) {
        return { ok: false, error: 'Selecione pelo menos um item para lançar.' };
      }

      const created = [];
      const dt = p.data || getLocalDateStr();
      const hr = p.hora || getLocalTimeStr();
      const nowIso = op.createdAt || new Date().toISOString();

      for (const item of rawItems) {
        const qty = Number(item?.quantidade);
        if (!Number.isFinite(qty) || qty <= 0) continue;

        const tipoDestino = item.tipoDestino === 'ESTOQUE' ? 'ESTOQUE' : 'PEDIDO';
        const numeroPedido = tipoDestino === 'PEDIDO'
          ? String(item.numeroPedido || p.numeroPedido || '').trim()
          : null;
        if (tipoDestino === 'PEDIDO' && !numeroPedido) {
          return { ok: false, error: 'Informe o número do pedido.' };
        }

        const produto = item.produtoId ? prodMap.get(item.produtoId) : null;
        const itemMarcIds = Array.isArray(item.marceneiroIds) && item.marceneiroIds.length > 0
          ? item.marceneiroIds
          : p.marceneiroIds;
        const marcFields = resolveMarceneirosFields(db, itemMarcIds);

        let record;
        if (produto) {
          const setorItem = (item.setor === SECTORS.PRE_MOLDADOS || item.setor === SECTORS.MARCENARIA)
            ? item.setor
            : produto.setor;
          record = {
            id: item.id || generateId('prod_reg'),
            produtoId: produto.id,
            setor: setorItem,
            quantidade: qty,
            quantidadeQuebrada: 0,
            quantidadeAproveitavel: qty,
            quantidadeConferida: null,
            tipoDestino,
            numeroPedido,
            marceneiroIds: marcFields.marceneiroIds,
            marceneirosNomes: marcFields.marceneirosNomes,
            data: dt,
            hora: hr,
            usuarioId: actorId,
            criadoPorId: actorId,
            status: PROD_STATUS.PRODUZIDO,
            origem: p.origem || 'termo_lote',
            criadoEm: nowIso
          };
          db.producoes.unshift(record);
          addAuditLog(db, 'producao', record.id, 'CRIAR', actorId, actorName, null, {
            produto: produto.nome,
            quantidade: qty,
            tipoDestino,
            numeroPedido,
            loteTermo: true
          });
        } else {
          const nome = String(item.nome || item.nomeProduto || '').trim();
          if (!nome) continue;
          const setorItem = (item.setor === SECTORS.PRE_MOLDADOS || item.setor === SECTORS.MARCENARIA)
            ? item.setor
            : (p.setor || SECTORS.MARCENARIA);
          const unidadeItem = String(item.unidade || 'UN').trim();
          record = {
            id: item.id || generateId('prod_reg'),
            produtoId: null,
            produtoNaoCadastrado: true,
            produtoTemp: {
              nome,
              setor: setorItem,
              unidade: unidadeItem,
              foto: String(item.foto || '').trim()
            },
            setor: setorItem,
            quantidade: qty,
            quantidadeQuebrada: 0,
            quantidadeAproveitavel: qty,
            quantidadeConferida: null,
            tipoDestino,
            numeroPedido,
            marceneiroIds: marcFields.marceneiroIds,
            marceneirosNomes: marcFields.marceneirosNomes,
            data: dt,
            hora: hr,
            usuarioId: actorId,
            criadoPorId: actorId,
            status: PROD_STATUS.PRODUZIDO,
            origem: p.origem || 'termo_lote',
            criadoEm: nowIso
          };
          db.producoes.unshift(record);
          addAuditLog(db, 'producao', record.id, 'CRIAR_NAO_CADASTRADO', actorId, actorName, null, {
            produto: nome,
            quantidade: qty,
            tipoDestino,
            numeroPedido,
            produtoNaoCadastrado: true,
            loteTermo: true
          });
        }

        if (item.termoId && item.termoItemId && Array.isArray(db.termosProducao)) {
          const termo = db.termosProducao.find((t) => t.id === item.termoId);
          const tItem = termo?.itens?.find((ti) => ti.id === item.termoItemId);
          if (tItem) {
            if (!tItem.manualStatus || tItem.manualStatus === 'AGUARDANDO') {
              tItem.manualStatus = 'PRODUZINDO';
            }
            if (marcFields.marceneiroIds.length > 0 && (!tItem.marceneiroIds || tItem.marceneiroIds.length === 0)) {
              tItem.marceneiroIds = marcFields.marceneiroIds;
              tItem.marceneirosNomes = marcFields.marceneirosNomes;
            }
          }
        }

        created.push(record);
      }

      if (created.length === 0) {
        return { ok: false, error: 'Nenhum item válido para lançar.' };
      }

      addNotification(
        db,
        'NOVA_PRODUCAO',
        '🔔 Lançamento em lote registrado',
        `${created.length} item(ns) lançado(s) para produção (${SECTOR_SHORT[created[0].setor] || ''})`,
        created[0].id
      );

      result.records = created;
      result.createdCount = created.length;
      break;
    }

    case 'SAVE_UNREGISTERED_PRODUCTION': {
      const nome = String(p.nome || '').trim();
      if (!nome) return { ok: false, error: 'Informe o nome do produto' };
      const qty = Number(p.quantidade);
      if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: 'Quantidade inválida' };
      const setor = p.setor || SECTORS.MARCENARIA;
      const unidade = p.unidade || 'UN';
      const foto = p.foto || '';

      const tipoDestino = p.tipoDestino === 'PEDIDO' ? 'PEDIDO' : 'ESTOQUE';
      const numeroPedido = tipoDestino === 'PEDIDO' ? String(p.numeroPedido || '').trim() : null;
      if (tipoDestino === 'PEDIDO' && !numeroPedido) {
        return { ok: false, error: 'Informe o número do pedido.' };
      }

      const marcFieldsUnreg = resolveMarceneirosFields(db, p.marceneiroIds);
      const record = {
        id: p.id || generateId('prod_reg'),
        produtoId: null,
        produtoNaoCadastrado: true,
        produtoTemp: {
          nome,
          setor,
          unidade,
          foto
        },
        setor,
        quantidade: qty,
        quantidadeQuebrada: 0,
        quantidadeAproveitavel: qty,
        quantidadeConferida: null,
        tipoDestino,
        numeroPedido,
        marceneiroIds: marcFieldsUnreg.marceneiroIds,
        marceneirosNomes: marcFieldsUnreg.marceneirosNomes,
        data: p.data || getLocalDateStr(),
        hora: p.hora || getLocalTimeStr(),
        usuarioId: actorId,
        criadoPorId: actorId,
        status: PROD_STATUS.PRODUZIDO,
        origem: p.origem || 'novo_produto_setor',
        criadoEm: op.createdAt || new Date().toISOString()
      };
      db.producoes.unshift(record);
      addAuditLog(db, 'producao', record.id, 'CRIAR_NAO_CADASTRADO', actorId, actorName, null, {
        produto: nome,
        quantidade: qty,
        tipoDestino,
        numeroPedido,
        produtoNaoCadastrado: true
      });
      const destinoTxt = tipoDestino === 'PEDIDO' ? ` (Pedido #${numeroPedido})` : ' (Estoque)';
      addNotification(
        db,
        'PRODUTO_NAO_CADASTRADO',
        '⚠️ Produto novo aguardando cadastro',
        `${nome}: ${qty} ${unidade} (${SECTOR_SHORT[setor]})${destinoTxt} — cadastrar na Conferência`,
        record.id
      );
      result.record = record;
      break;
    }

    case 'SAVE_PRODUCTION_BATCH': {
      const rawItems = Array.isArray(p.itens) ? p.itens : [];
      if (rawItems.length === 0) {
        return { ok: false, error: 'Selecione pelo menos um item para lançar.' };
      }

      const created = [];
      const dt = p.data || getLocalDateStr();
      const hr = p.hora || getLocalTimeStr();
      const nowIso = op.createdAt || new Date().toISOString();

      for (const item of rawItems) {
        const qty = Number(item?.quantidade);
        if (!Number.isFinite(qty) || qty <= 0) continue;

        const tipoDestino = item.tipoDestino === 'ESTOQUE' ? 'ESTOQUE' : 'PEDIDO';
        const numeroPedido = tipoDestino === 'PEDIDO'
          ? String(item.numeroPedido || p.numeroPedido || '').trim()
          : null;
        if (tipoDestino === 'PEDIDO' && !numeroPedido) {
          return { ok: false, error: 'Informe o número do pedido.' };
        }

        const produto = item.produtoId ? prodMap.get(item.produtoId) : null;
        const itemMarcIds = Array.isArray(item.marceneiroIds) && item.marceneiroIds.length > 0
          ? item.marceneiroIds
          : p.marceneiroIds;
        const marcFields = resolveMarceneirosFields(db, itemMarcIds);

        let record;
        if (produto) {
          const setorItem = (item.setor === SECTORS.PRE_MOLDADOS || item.setor === SECTORS.MARCENARIA)
            ? item.setor
            : produto.setor;
          record = {
            id: item.id || generateId('prod_reg'),
            produtoId: produto.id,
            setor: setorItem,
            quantidade: qty,
            quantidadeQuebrada: 0,
            quantidadeAproveitavel: qty,
            quantidadeConferida: null,
            tipoDestino,
            numeroPedido,
            marceneiroIds: marcFields.marceneiroIds,
            marceneirosNomes: marcFields.marceneirosNomes,
            data: dt,
            hora: hr,
            usuarioId: actorId,
            criadoPorId: actorId,
            status: PROD_STATUS.PRODUZIDO,
            origem: p.origem || 'termo_lote',
            criadoEm: nowIso
          };
          db.producoes.unshift(record);
          addAuditLog(db, 'producao', record.id, 'CRIAR', actorId, actorName, null, {
            produto: produto.nome,
            quantidade: qty,
            tipoDestino,
            numeroPedido,
            loteTermo: true
          });
        } else {
          const nome = String(item.nome || item.nomeProduto || '').trim();
          if (!nome) continue;
          const setorItem = (item.setor === SECTORS.PRE_MOLDADOS || item.setor === SECTORS.MARCENARIA)
            ? item.setor
            : (p.setor || SECTORS.MARCENARIA);
          const unidadeItem = String(item.unidade || 'UN').trim();
          record = {
            id: item.id || generateId('prod_reg'),
            produtoId: null,
            produtoNaoCadastrado: true,
            produtoTemp: {
              nome,
              setor: setorItem,
              unidade: unidadeItem,
              foto: String(item.foto || '').trim()
            },
            setor: setorItem,
            quantidade: qty,
            quantidadeQuebrada: 0,
            quantidadeAproveitavel: qty,
            quantidadeConferida: null,
            tipoDestino,
            numeroPedido,
            marceneiroIds: marcFields.marceneiroIds,
            marceneirosNomes: marcFields.marceneirosNomes,
            data: dt,
            hora: hr,
            usuarioId: actorId,
            criadoPorId: actorId,
            status: PROD_STATUS.PRODUZIDO,
            origem: p.origem || 'termo_lote',
            criadoEm: nowIso
          };
          db.producoes.unshift(record);
          addAuditLog(db, 'producao', record.id, 'CRIAR_NAO_CADASTRADO', actorId, actorName, null, {
            produto: nome,
            quantidade: qty,
            tipoDestino,
            numeroPedido,
            produtoNaoCadastrado: true,
            loteTermo: true
          });
        }

        if (item.termoId && item.termoItemId && Array.isArray(db.termosProducao)) {
          const termo = db.termosProducao.find((t) => t.id === item.termoId);
          const tItem = termo?.itens?.find((ti) => ti.id === item.termoItemId);
          if (tItem) {
            if (!tItem.manualStatus || tItem.manualStatus === 'AGUARDANDO') {
              tItem.manualStatus = 'PRODUZINDO';
            }
            if (marcFields.marceneiroIds.length > 0 && (!tItem.marceneiroIds || tItem.marceneiroIds.length === 0)) {
              tItem.marceneiroIds = marcFields.marceneiroIds;
              tItem.marceneirosNomes = marcFields.marceneirosNomes;
            }
          }
        }

        created.push(record);
      }

      if (created.length === 0) {
        return { ok: false, error: 'Nenhum item válido para lançar.' };
      }

      addNotification(
        db,
        'NOVA_PRODUCAO',
        '🔔 Lançamento em lote registrado',
        `${created.length} item(ns) lançado(s) para produção (${SECTOR_SHORT[created[0].setor] || ''})`,
        created[0].id
      );

      result.records = created;
      result.createdCount = created.length;
      break;
    }

    case 'REGISTER_TEMP_PRODUCT': {
      const rec = db.producoes.find((r) => r.id === p.producaoId);
      if (!rec) return { ok: false, error: 'Produção não encontrada' };
      if (!rec.produtoNaoCadastrado || !rec.produtoTemp) {
        return { ok: false, error: 'Este registro já possui produto cadastrado' };
      }

      const tempNomeNorm = normalizeText(rec.produtoTemp.nome);
      const setor = rec.setor || rec.produtoTemp.setor || SECTORS.MARCENARIA;

      // Se já existir um produto com mesmo nome e setor, vincula; senão cria automaticamente
      let produto = (db.produtos || []).find(
        (item) => item.setor === setor && normalizeText(item.nome) === tempNomeNorm
      );

      if (!produto) {
        produto = {
          id: p.produtoId || generateId('prd'),
          nome: rec.produtoTemp.nome,
          setor,
          unidade: rec.produtoTemp.unidade || 'UN',
          codigo: generateNextProductCode(db.produtos, setor),
          descricao: `Cadastrado automaticamente via Conferência (${SECTOR_SHORT[setor]})`,
          foto: rec.produtoTemp.foto || '',
          ativo: true,
          criadoEm: new Date().toISOString()
        };
        db.produtos.push(produto);
        addAuditLog(db, 'produto', produto.id, 'CADASTRO_AUTOMATICO', actorId, actorName, null, {
          nome: produto.nome,
          codigo: produto.codigo,
          setor: produto.setor
        });
      }

      // Vincula o registro atual e outros lotes pendentes com o mesmo nome temporário no mesmo setor
      for (const item of db.producoes || []) {
        if (
          item.id === rec.id ||
          (item.produtoNaoCadastrado && item.setor === setor && normalizeText(item.produtoTemp?.nome) === tempNomeNorm)
        ) {
          item.produtoId = produto.id;
          item.produtoNaoCadastrado = false;
          if (item.produtoTemp?.foto) {
            delete item.produtoTemp.foto;
          }
        }
      }

      result.produto = produto;
      result.record = rec;
      break;
    }

    case 'REGISTER_BREAKAGE': {
      const rec = db.producoes.find((r) => r.id === p.producaoId);
      if (!rec) return { ok: false, error: 'Produção não encontrada' };
      const prod = getRecordProduct(rec, prodMap);
      const qAdd = Number(p.quantidade);
      if (!Number.isFinite(qAdd) || qAdd < 0) return { ok: false, error: 'Quantidade de quebra inválida' };

      const prevQ = Number(rec.quantidadeQuebrada) || 0;
      const newTotalQ = p.substituir ? qAdd : prevQ + qAdd;
      if (newTotalQ > rec.quantidade) {
        return { ok: false, error: 'Quebra não pode ser maior que a produção' };
      }

      const anterior = { quantidadeQuebrada: prevQ, quantidadeAproveitavel: rec.quantidadeAproveitavel };
      rec.quantidadeQuebrada = newTotalQ;
      rec.quantidadeAproveitavel = Math.max(0, rec.quantidade - newTotalQ);

      // Se já havia sido conferido antes e agora mudou aproveitável, recalcula divergência se aplicável
      if (rec.quantidadeConferida !== null && rec.status !== PROD_STATUS.ENTRADA_REALIZADA) {
        rec.status = rec.quantidadeConferida === rec.quantidadeAproveitavel
          ? PROD_STATUS.CONFERIDO
          : PROD_STATUS.DIVERGENCIA;
      }

      const quebraReg = {
        id: p.id || generateId('qbr'),
        producaoId: rec.id,
        produtoId: rec.produtoId,
        quantidadeProduzida: rec.quantidade,
        quantidade: qAdd,
        quantidadeAproveitavel: rec.quantidadeAproveitavel,
        etapa: p.etapa || 'Outro',
        motivo: p.motivo || 'Quebra operacional / manuseio',
        usuarioId: actorId,
        data: p.data || getLocalDateStr(),
        hora: p.hora || getLocalTimeStr()
      };
      db.quebras.unshift(quebraReg);

      addAuditLog(db, 'quebra', rec.id, 'REGISTRAR_QUEBRA', actorId, actorName, anterior, {
        quantidadeQuebrada: rec.quantidadeQuebrada,
        quantidadeAproveitavel: rec.quantidadeAproveitavel
      }, quebraReg.motivo);

      if (qAdd > 0) {
        addNotification(
          db,
          'QUEBRA',
          '🔔 Produção com quebra registrada',
          `${prod?.nome || 'Produto'}: ${qAdd} quebrada(s) — Aproveitáveis: ${rec.quantidadeAproveitavel}`,
          rec.id
        );
      }
      result.record = rec;
      result.quebra = quebraReg;
      break;
    }

    case 'CONFIRM_CONFERENCE': {
      const rec = db.producoes.find((r) => r.id === p.producaoId);
      if (!rec) return { ok: false, error: 'Produção não encontrada' };
      const prod = getRecordProduct(rec, prodMap);
      const qConf = Number(p.quantidadeConferida);
      if (!Number.isFinite(qConf) || qConf < 0) return { ok: false, error: 'Quantidade conferida inválida' };

      const summaryBefore = computeProductionSummary(rec);
      const esperado = summaryBefore.aproveitavel;
      const diferenca = qConf - esperado;

      const anterior = {
        quantidadeConferida: rec.quantidadeConferida,
        status: rec.status
      };

      rec.quantidadeConferida = qConf;
      rec.conferidoPorId = actorId;
      rec.conferidoData = p.data || getLocalDateStr();
      rec.conferidoHora = p.hora || getLocalTimeStr();
      rec.status = diferenca === 0 ? PROD_STATUS.CONFERIDO : PROD_STATUS.DIVERGENCIA;

      const confReg = {
        id: p.id || generateId('conf'),
        producaoId: rec.id,
        produtoId: rec.produtoId,
        esperado,
        conferido: qConf,
        diferenca,
        usuarioId: actorId,
        data: rec.conferidoData,
        hora: rec.conferidoHora
      };
      db.conferencias.unshift(confReg);

      if (diferenca !== 0) {
        const divReg = {
          id: generateId('div'),
          producaoId: rec.id,
          produtoId: rec.produtoId,
          producaoOriginal: rec.quantidade,
          quebras: rec.quantidadeQuebrada || 0,
          esperado,
          conferido: qConf,
          diferenca,
          usuarioId: actorId,
          data: rec.conferidoData,
          hora: rec.conferidoHora
        };
        db.divergencias.unshift(divReg);
        addNotification(
          db,
          'DIVERGENCIA',
          '🔔 Divergência encontrada',
          `${prod?.nome || 'Produto'}: esperado ${esperado}, conferido ${qConf} (${diferenca > 0 ? '+' : ''}${diferenca})`,
          rec.id
        );
      } else {
        addNotification(
          db,
          'ENTRADA_PENDENTE',
          '🔔 Produto com entrada pendente',
          `${prod?.nome || 'Produto'}: ${qConf} ${prod?.unidade || 'UN'} conferidos, pronto para entrada`,
          rec.id
        );
      }

      addAuditLog(db, 'conferencia', rec.id, 'CONFERIR', actorId, actorName, anterior, {
        quantidadeConferida: qConf,
        status: rec.status
      });
      result.record = rec;
      break;
    }

    case 'MARK_ENTRY': {
      const rec = db.producoes.find((r) => r.id === p.producaoId);
      if (!rec) return { ok: false, error: 'Produção não encontrada' };
      const prod = getRecordProduct(rec, prodMap);
      const s = computeProductionSummary(rec);
      const qtdEntrada = s.quantidadeEfetivaEntrada;

      const anterior = { status: rec.status };
      rec.status = PROD_STATUS.ENTRADA_REALIZADA;
      rec.entradaData = p.data || getLocalDateStr();
      rec.entradaHora = p.hora || getLocalTimeStr();
      rec.entradaUsuarioId = actorId;

      const entradaReg = {
        id: p.id || generateId('ent'),
        produtoId: rec.produtoId,
        producaoId: rec.id,
        quantidade: qtdEntrada,
        usuarioId: actorId,
        data: rec.entradaData,
        hora: rec.entradaHora
      };
      db.entradas.unshift(entradaReg);

      addAuditLog(db, 'entrada', rec.id, 'ENTRADA_REALIZADA', actorId, actorName, anterior, {
        status: rec.status,
        quantidade: qtdEntrada
      });

      if (rec.tipoDestino === 'PEDIDO' && rec.numeroPedido) {
        const orderInfo = computeSalesOrders(db).find((o) => o.numeroPedido === String(rec.numeroPedido).trim());
        if (orderInfo && orderInfo.orderStatus === 'PRONTO') {
          const cliTxt = orderInfo.cliente ? ` — ${orderInfo.cliente}` : '';
          addNotification(
            db,
            'PEDIDO_PRONTO',
            '🟢 Pedido PRONTO!',
            `Pedido #${orderInfo.numeroPedido}${cliTxt} foi concluído e está pronto.`,
            orderInfo.numeroPedido
          );
        }
      }

      result.record = rec;
      result.entrada = entradaReg;
      break;
    }

    case 'CORRECT_PRODUCTION': {
      const rec = db.producoes.find((r) => r.id === p.producaoId);
      if (!rec) return { ok: false, error: 'Registro não encontrado' };
      const rawQtd = p.quantidade !== undefined ? p.quantidade : (p.novaQuantidade !== undefined ? p.novaQuantidade : rec.quantidade);
      const rawQuebra = p.quantidadeQuebrada !== undefined ? p.quantidadeQuebrada : (p.novaQuebra !== undefined ? p.novaQuebra : (rec.quantidadeQuebrada || 0));
      const novaQtd = Number(rawQtd);
      const novaQuebra = Number(rawQuebra);
      if (!Number.isFinite(novaQtd) || novaQtd <= 0) return { ok: false, error: 'Quantidade inválida' };
      if (!Number.isFinite(novaQuebra) || novaQuebra < 0 || novaQuebra > novaQtd) {
        return { ok: false, error: 'Quebra inválida' };
      }

      const anterior = {
        quantidade: rec.quantidade,
        quantidadeQuebrada: rec.quantidadeQuebrada,
        quantidadeAproveitavel: rec.quantidadeAproveitavel,
        quantidadeConferida: rec.quantidadeConferida,
        tipoDestino: rec.tipoDestino,
        numeroPedido: rec.numeroPedido,
        status: rec.status
      };

      rec.quantidade = novaQtd;
      rec.quantidadeQuebrada = novaQuebra;
      rec.quantidadeAproveitavel = novaQtd - novaQuebra;
      if (p.tipoDestino !== undefined) {
        rec.tipoDestino = p.tipoDestino === 'PEDIDO' ? 'PEDIDO' : 'ESTOQUE';
        rec.numeroPedido = rec.tipoDestino === 'PEDIDO' ? String(p.numeroPedido || '').trim() : null;
      }
      if (p.marceneiroIds !== undefined) {
        const marcCorr = resolveMarceneirosFields(db, p.marceneiroIds);
        rec.marceneiroIds = marcCorr.marceneiroIds;
        rec.marceneirosNomes = marcCorr.marceneirosNomes;
      }
      if (p.quantidadeConferida !== undefined && p.quantidadeConferida !== null && p.quantidadeConferida !== '') {
        rec.quantidadeConferida = Number(p.quantidadeConferida);
      }
      if (rec.status !== PROD_STATUS.ENTRADA_REALIZADA && rec.quantidadeConferida !== null) {
        rec.status = rec.quantidadeConferida === rec.quantidadeAproveitavel
          ? PROD_STATUS.CONFERIDO
          : PROD_STATUS.DIVERGENCIA;
      }
      if (rec.status === PROD_STATUS.ENTRADA_REALIZADA) {
        const ent = (db.entradas || []).find((e) => e.producaoId === rec.id);
        if (ent) {
          ent.quantidade = rec.quantidadeAproveitavel;
        }
      }
      rec.alteradoPorId = actorId;
      rec.alteradoEm = new Date().toISOString();

      addAuditLog(db, 'producao', rec.id, 'CORRIGIR', actorId, actorName, anterior, {
        quantidade: rec.quantidade,
        quantidadeQuebrada: rec.quantidadeQuebrada,
        quantidadeAproveitavel: rec.quantidadeAproveitavel,
        quantidadeConferida: rec.quantidadeConferida,
        status: rec.status
      }, p.motivo || 'Correção de produção');
      result.record = rec;
      break;
    }

    case 'UNDO_ENTRY': {
      const rec = db.producoes.find((r) => r.id === p.producaoId);
      if (!rec) return { ok: false, error: 'Produção não encontrada' };
      if (rec.status !== PROD_STATUS.ENTRADA_REALIZADA) {
        return { ok: false, error: 'Este lote não possui entrada realizada para desfazer.' };
      }

      const anterior = {
        status: rec.status,
        entradaData: rec.entradaData,
        entradaHora: rec.entradaHora,
        entradaUsuarioId: rec.entradaUsuarioId
      };

      const entIdx = (db.entradas || []).findIndex((e) => e.producaoId === rec.id);
      let removedEntrada = null;
      if (entIdx !== -1) {
        removedEntrada = db.entradas.splice(entIdx, 1)[0];
      }

      delete rec.entradaData;
      delete rec.entradaHora;
      delete rec.entradaUsuarioId;

      if (rec.quantidadeConferida !== null && rec.quantidadeConferida !== undefined) {
        rec.status = Number(rec.quantidadeConferida) === Number(rec.quantidadeAproveitavel)
          ? PROD_STATUS.CONFERIDO
          : PROD_STATUS.DIVERGENCIA;
      } else {
        rec.status = PROD_STATUS.PRODUZIDO;
      }

      rec.alteradoPorId = actorId;
      rec.alteradoEm = new Date().toISOString();

      addAuditLog(db, 'entrada', rec.id, 'DESFAZER_ENTRADA', actorId, actorName, anterior, {
        status: rec.status
      }, p.motivo || 'Entrada desfeita pelo usuário (estorno)');
      result.record = rec;
      result.removedEntrada = removedEntrada;
      break;
    }

    case 'DELETE_PRODUCTION': {
      const rec = db.producoes.find((r) => r.id === p.producaoId);
      if (!rec) return { ok: false, error: 'Produção não encontrada' };
      if (rec.status === PROD_STATUS.ENTRADA_REALIZADA) {
        return { ok: false, error: 'Não é possível excluir um lote com entrada já realizada. Desfaça a entrada primeiro.' };
      }

      const idx = db.producoes.findIndex((r) => r.id === p.producaoId);
      const removed = db.producoes.splice(idx, 1)[0];
      db.quebras = (db.quebras || []).filter((q) => q.producaoId !== p.producaoId);

      addAuditLog(db, 'producao', p.producaoId, 'EXCLUIR', actorId, actorName, {
        produtoId: removed.produtoId,
        quantidade: removed.quantidade
      }, null, p.motivo || 'Produção excluída por engano');
      result.deletedId = p.producaoId;
      break;
    }

    case 'SAVE_PRODUCT': {
      const existing = p.id ? db.produtos.find((x) => x.id === p.id) : null;
      const estoqueMin = Math.max(0, Number(p.estoqueMinimo) || 0);
      if (existing) {
        const anterior = {
          nome: existing.nome,
          setor: existing.setor,
          unidade: existing.unidade,
          codigo: existing.codigo,
          estoqueMinimo: existing.estoqueMinimo || 0,
          ativo: existing.ativo
        };
        existing.nome = p.nome;
        existing.setor = p.setor;
        existing.unidade = p.unidade;
        existing.codigo = p.codigo;
        existing.descricao = p.descricao || '';
        existing.estoqueMinimo = estoqueMin;
        if (p.favorito !== undefined) existing.favorito = Boolean(p.favorito);
        existing.ativo = p.ativo !== undefined ? Boolean(p.ativo) : existing.ativo;
        if (p.foto) existing.foto = p.foto;
        addAuditLog(db, 'produto', existing.id, 'EDITAR', actorId, actorName, anterior, {
          nome: existing.nome,
          setor: existing.setor,
          unidade: existing.unidade,
          codigo: existing.codigo,
          estoqueMinimo: existing.estoqueMinimo,
          ativo: existing.ativo
        });
        result.produto = existing;
      } else {
        const novo = {
          id: p.id || generateId('prd'),
          nome: p.nome,
          setor: p.setor,
          unidade: p.unidade || 'UN',
          codigo: p.codigo || '',
          descricao: p.descricao || '',
          estoqueMinimo: estoqueMin,
          favorito: Boolean(p.favorito),
          foto: p.foto || '',
          ativo: p.ativo !== undefined ? Boolean(p.ativo) : true,
          criadoEm: new Date().toISOString()
        };
        db.produtos.push(novo);
        addAuditLog(db, 'produto', novo.id, 'CRIAR', actorId, actorName, null, { nome: novo.nome, codigo: novo.codigo });
        result.produto = novo;
      }
      break;
    }

    case 'SAVE_PRODUCTS_BULK': {
      const setor = p.setor === SECTORS.PRE_MOLDADOS ? SECTORS.PRE_MOLDADOS : SECTORS.MARCENARIA;
      const unidadePadrao = UNITS.includes(p.unidadePadrao) ? p.unidadePadrao : 'UN';
      const estoqueMin = Math.max(0, Number(p.estoqueMinimo) || 0);
      const rawItens = Array.isArray(p.itens) ? p.itens : [];
      if (rawItens.length === 0) {
        return { ok: false, error: 'Cole pelo menos um produto (um por linha).' };
      }

      const existingKeys = new Set(
        (db.produtos || [])
          .filter((x) => x.setor === setor)
          .map((x) => normalizeText(x.nome))
      );

      const created = [];
      let skippedCount = 0;

      for (const it of rawItens) {
        const nome = String(it?.nome || '').trim();
        if (!nome) continue;
        const norm = normalizeText(nome);
        if (!norm || existingKeys.has(norm)) {
          skippedCount += 1;
          continue;
        }
        const unidade = UNITS.includes(it?.unidade) ? it.unidade : unidadePadrao;
        const novo = {
          id: it?.id || generateId('prd'),
          nome,
          setor,
          unidade,
          codigo: generateNextProductCode(db.produtos, setor),
          descricao: '',
          estoqueMinimo: estoqueMin,
          foto: '',
          ativo: true,
          criadoEm: new Date().toISOString()
        };
        db.produtos.push(novo);
        existingKeys.add(norm);
        created.push(novo);
      }

      if (created.length === 0) {
        return { ok: false, error: 'Todos os produtos informados já estão cadastrados neste setor.' };
      }

      addAuditLog(db, 'produto', `lote_${created.length}`, 'CRIAR_LOTE', actorId, actorName, null, {
        setor,
        criados: created.length,
        ignoradosDuplicados: skippedCount
      });
      result.produtos = created;
      result.createdCount = created.length;
      result.skippedCount = skippedCount;
      break;
    }

    case 'TOGGLE_PRODUCT': {
      const existing = db.produtos.find((x) => x.id === p.id);
      if (!existing) return { ok: false, error: 'Produto não encontrado' };
      const anterior = existing.ativo;
      existing.ativo = !existing.ativo;
      addAuditLog(db, 'produto', existing.id, 'ALTERAR_STATUS', actorId, actorName, { ativo: anterior }, { ativo: existing.ativo });
      result.produto = existing;
      break;
    }

    case 'DELETE_PRODUCT': {
      const usedInProd = (db.producoes || []).some((r) => r.produtoId === p.id);
      const usedInExits = (db.saidas || []).some((s) => s.produtoId === p.id);
      const usedInTerms = (db.termosProducao || []).some((t) =>
        t && t.status !== 'CANCELADO' && Array.isArray(t.itens) && t.itens.some((it) => it.produtoId === p.id)
      );
      if (usedInProd || usedInExits || usedInTerms) {
        return { ok: false, error: 'Produto já utilizado em produções, saídas ou termos. Inative-o em vez de excluir.' };
      }
      const idx = db.produtos.findIndex((x) => x.id === p.id);
      if (idx === -1) return { ok: false, error: 'Produto não encontrado' };
      const removed = db.produtos.splice(idx, 1)[0];
      addAuditLog(db, 'produto', p.id, 'EXCLUIR', actorId, actorName, { nome: removed.nome }, null);
      break;
    }

    case 'SAVE_USER': {
      const existing = p.id ? db.usuarios.find((x) => x.id === p.id) : null;
      const duplicateLogin = db.usuarios.some((u) => u.usuario.toLowerCase() === String(p.usuario).trim().toLowerCase() && u.id !== p.id);
      if (duplicateLogin) {
        return { ok: false, error: 'Nome de usuário já está em uso.' };
      }
      if (existing) {
        const anterior = { nome: existing.nome, usuario: existing.usuario, perfil: existing.perfil, setor: existing.setor, ativo: existing.ativo };
        existing.nome = p.nome;
        existing.usuario = String(p.usuario).trim();
        if (p.senha) {
          const isHashed = String(p.senha).startsWith('sha256$') || String(p.senha).startsWith('sha256v2$');
          existing.senhaHash = isHashed ? p.senha : hashPassword(p.senha);
          delete existing.senha;
        }
        existing.perfil = p.perfil;
        existing.setor = p.setor || 'AMBOS';
        existing.ativo = p.ativo !== undefined ? Boolean(p.ativo) : existing.ativo;
        addAuditLog(db, 'usuario', existing.id, 'EDITAR', actorId, actorName, anterior, {
          nome: existing.nome, usuario: existing.usuario, perfil: existing.perfil, ativo: existing.ativo
        });
        result.usuario = existing;
      } else {
        const rawPass = p.senha || '1234';
        const isHashed = String(rawPass).startsWith('sha256$') || String(rawPass).startsWith('sha256v2$');
        const novo = {
          id: p.id || generateId('usr'),
          nome: p.nome,
          usuario: String(p.usuario).trim(),
          senhaHash: isHashed ? rawPass : hashPassword(rawPass),
          perfil: p.perfil,
          setor: p.setor || 'AMBOS',
          ativo: p.ativo !== undefined ? Boolean(p.ativo) : true,
          criadoEm: new Date().toISOString()
        };
        db.usuarios.push(novo);
        addAuditLog(db, 'usuario', novo.id, 'CRIAR', actorId, actorName, null, { nome: novo.nome, usuario: novo.usuario, perfil: novo.perfil });
        result.usuario = novo;
      }
      break;
    }

    case 'DELETE_USER': {
      const used = (db.producoes || []).some((r) => r.usuarioId === p.id || r.criadoPorId === p.id) ||
        (db.entradas || []).some((e) => e.usuarioId === p.id) ||
        (db.quebras || []).some((q) => q.usuarioId === p.id);
      if (used) {
        return { ok: false, error: 'Usuário possui registros no histórico. Inative-o em vez de excluir.' };
      }
      const idx = db.usuarios.findIndex((x) => x.id === p.id);
      if (idx === -1) return { ok: false, error: 'Usuário não encontrado' };
      const removed = db.usuarios.splice(idx, 1)[0];
      addAuditLog(db, 'usuario', p.id, 'EXCLUIR', actorId, actorName, { usuario: removed.usuario }, null);
      break;
    }

    case 'MARK_NOTIFICATIONS_READ': {
      for (const n of db.notificacoes || []) {
        n.lida = true;
      }
      break;
    }

    case 'PURGE_DEMO_DATA': {
      purgeDemoData(db);
      addAuditLog(db, 'sistema', 'demo', 'PURGE_DEMO', actorId, actorName, null, { limpo: true });
      break;
    }

    case 'ARCHIVE_OLD_RECORDS': {
      const cutoffDate = String(p.cutoffDate || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoffDate)) {
        return { ok: false, error: 'Data de corte inválida para arquivamento.' };
      }

      const snap = extractArchivableSnapshot(db, cutoffDate);
      if (snap.total === 0) {
        return { ok: false, error: 'Nenhum registro concluído anterior a esta data para arquivar.' };
      }

      // Preserva exatamente o saldo líquido das entradas/saídas arquivadas
      db.saldosIniciaisArquivados = db.saldosIniciaisArquivados || {};
      for (const e of snap.entradas) {
        if (!e?.produtoId) continue;
        db.saldosIniciaisArquivados[e.produtoId] =
          (Number(db.saldosIniciaisArquivados[e.produtoId]) || 0) + (Number(e.quantidade) || 0);
      }
      for (const s of snap.saidas) {
        if (!s?.produtoId) continue;
        db.saldosIniciaisArquivados[s.produtoId] =
          (Number(db.saldosIniciaisArquivados[s.produtoId]) || 0) - (Number(s.quantidade) || 0);
      }

      const rmProd = new Set(snap.producoes.map((x) => x.id));
      const rmEnt = new Set(snap.entradas.map((x) => x.id));
      const rmSai = new Set(snap.saidas.map((x) => x.id));
      const rmQbr = new Set(snap.quebras.map((x) => x.id));
      const rmConf = new Set(snap.conferencias.map((x) => x.id));
      const rmDiv = new Set(snap.divergencias.map((x) => x.id));
      const rmTrm = new Set(snap.termosProducao.map((x) => x.id));

      db.producoes = (db.producoes || []).filter((x) => !rmProd.has(x.id));
      db.entradas = (db.entradas || []).filter((x) => !rmEnt.has(x.id));
      db.saidas = (db.saidas || []).filter((x) => !rmSai.has(x.id));
      db.quebras = (db.quebras || []).filter((x) => !rmQbr.has(x.id));
      db.conferencias = (db.conferencias || []).filter((x) => !rmConf.has(x.id));
      db.divergencias = (db.divergencias || []).filter((x) => !rmDiv.has(x.id));
      db.termosProducao = (db.termosProducao || []).filter((x) => !rmTrm.has(x.id));

      db.ultimoArquivamento = {
        cutoffDate,
        totalArquivados: snap.total,
        em: new Date().toISOString(),
        por: actorName
      };

      addAuditLog(db, 'sistema', 'arquivo', 'ARQUIVAR_ANTIGOS', actorId, actorName, null, {
        cutoffDate,
        producoes: snap.producoes.length,
        entradas: snap.entradas.length,
        saidas: snap.saidas.length,
        quebras: snap.quebras.length,
        termos: snap.termosProducao.length
      });

      result.archived = {
        cutoffDate,
        total: snap.total,
        producoes: snap.producoes.length,
        entradas: snap.entradas.length,
        saidas: snap.saidas.length,
        quebras: snap.quebras.length,
        termos: snap.termosProducao.length
      };
      break;
    }

    case 'MARK_ORDER_DELIVERED': {
      const num = String(p.numeroPedido || '').trim();
      if (!num) return { ok: false, error: 'Informe o número do pedido.' };
      db.pedidosStatus = db.pedidosStatus || {};
      const dt = p.data || getLocalDateStr();
      const hr = p.hora || getLocalTimeStr();
      db.pedidosStatus[num] = {
        status: 'ENTREGUE',
        entregueData: dt,
        entregueHora: hr,
        entreguePorId: actorId,
        observacao: String(p.observacao || '').trim(),
        entregueEm: new Date().toISOString()
      };
      addAuditLog(db, 'pedido', num, 'PEDIDO_ENTREGUE', actorId, actorName, null, db.pedidosStatus[num]);
      result.pedido = { numeroPedido: num, ...db.pedidosStatus[num] };
      break;
    }

    case 'REOPEN_ORDER': {
      const num = String(p.numeroPedido || '').trim();
      if (!num) return { ok: false, error: 'Informe o número do pedido.' };
      db.pedidosStatus = db.pedidosStatus || {};
      const prev = db.pedidosStatus[num] || null;
      delete db.pedidosStatus[num];
      addAuditLog(db, 'pedido', num, 'REABRIR_PEDIDO', actorId, actorName, prev, null, p.motivo || 'Pedido reaberto');
      break;
    }

    case 'DELETE_ORDER': {
      if (actorUser && actorUser.perfil !== ROLES.ADMIN) {
        return { ok: false, error: 'Apenas o Administrador pode excluir pedidos definitivamente.' };
      }
      const num = String(p.numeroPedido || '').trim();
      if (!num) return { ok: false, error: 'Informe o número do pedido.' };

      const termosRemovidos = (db.termosProducao || []).filter(
        (t) => String(t?.numeroPedido || '').trim() === num
      );
      const termoIds = new Set(termosRemovidos.map((t) => t.id));

      const prodsRemovidas = (db.producoes || []).filter(
        (r) => r?.tipoDestino === 'PEDIDO' && String(r.numeroPedido || '').trim() === num
      );
      const prodIds = new Set(prodsRemovidas.map((r) => r.id));

      const hasStatus = Boolean(db.pedidosStatus && db.pedidosStatus[num]);
      if (termosRemovidos.length === 0 && prodsRemovidas.length === 0 && !hasStatus) {
        return { ok: false, error: 'Pedido não encontrado.' };
      }

      db.termosProducao = (db.termosProducao || []).filter((t) => !termoIds.has(t.id));
      db.producoes = (db.producoes || []).filter((r) => !prodIds.has(r.id));
      db.quebras = (db.quebras || []).filter((q) => !prodIds.has(q.producaoId));
      db.entradas = (db.entradas || []).filter((e) => !prodIds.has(e.producaoId));
      db.conferencias = (db.conferencias || []).filter((c) => !prodIds.has(c.producaoId));
      db.divergencias = (db.divergencias || []).filter((d) => !prodIds.has(d.producaoId));

      if (db.pedidosStatus && db.pedidosStatus[num]) {
        delete db.pedidosStatus[num];
      }

      db.notificacoes = (db.notificacoes || []).filter(
        (n) => n.refId !== num && !termoIds.has(n.refId) && !prodIds.has(n.refId)
      );

      addAuditLog(db, 'pedido', num, 'EXCLUIR_PEDIDO', actorId, actorName, {
        numeroPedido: num,
        termosRemovidos: termosRemovidos.length,
        producoesRemovidas: prodsRemovidas.length
      }, null, p.motivo || 'Pedido excluído definitivamente pelo Administrador');

      result.deletedOrder = num;
      result.deletedProducaoIds = Array.from(prodIds);
      break;
    }

    case 'REGISTER_STOCK_EXIT': {
      const produto = prodMap.get(p.produtoId);
      if (!produto) return { ok: false, error: 'Produto não encontrado' };
      const qty = Number(p.quantidade);
      if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: 'Quantidade de saída inválida' };

      if (p.validarSaldo) {
        const bal = computeStockBalances(db).find((b) => b.produto.id === produto.id);
        const disponivel = bal ? bal.saldo : 0;
        if (qty > disponivel) {
          return {
            ok: false,
            error: `Saldo insuficiente. Disponível: ${disponivel} ${produto.unidade || 'UN'}.`
          };
        }
      }

      db.saidas = db.saidas || [];
      const saidaReg = {
        id: p.id || generateId('sai'),
        produtoId: produto.id,
        quantidade: qty,
        destino: String(p.destino || 'VENDA / CARREGAMENTO').trim(),
        numeroPedido: p.numeroPedido ? String(p.numeroPedido).trim() : null,
        motivo: String(p.motivo || '').trim(),
        origem: p.origem || 'estoque',
        usuarioId: actorId,
        usuarioNome: actorName,
        data: p.data || getLocalDateStr(),
        hora: p.hora || getLocalTimeStr(),
        criadoEm: new Date().toISOString()
      };
      db.saidas.unshift(saidaReg);
      addAuditLog(db, 'saida', saidaReg.id, p.origem === 'venda' ? 'VENDA_ESTOQUE' : 'SAIDA_ESTOQUE', actorId, actorName, null, {
        produtoId: produto.id,
        produtoNome: produto.nome,
        quantidade: qty,
        destino: saidaReg.destino,
        numeroPedido: saidaReg.numeroPedido
      });
      result.saida = saidaReg;
      break;
    }

    case 'SAVE_PRODUCTION_TERM': {
      const cliente = String(p.cliente || '').trim();
      const numeroPedido = String(p.numeroPedido || '').trim();
      const prazo = String(p.prazo || '').trim();
      if (!cliente) return { ok: false, error: 'Informe o nome do cliente.' };
      if (!numeroPedido) return { ok: false, error: 'Informe o número do pedido.' };
      if (!prazo) return { ok: false, error: 'Informe o prazo de entrega.' };

      const rawItens = Array.isArray(p.itens) ? p.itens : [];
      const itens = rawItens
        .map((it) => {
          const nomeProduto = String(it?.nomeProduto || '').trim();
          const qty = Number(it?.quantidade);
          const marc = resolveMarceneirosFields(db, it?.marceneiroIds);
          if (!nomeProduto || !Number.isFinite(qty) || qty <= 0) return null;
          return {
            id: it.id || generateId('it'),
            produtoId: it.produtoId || null,
            nomeProduto,
            setor: it.setor === SECTORS.PRE_MOLDADOS ? SECTORS.PRE_MOLDADOS : SECTORS.MARCENARIA,
            quantidade: qty,
            unidade: String(it.unidade || 'UN').trim(),
            servico: String(it.servico || '').trim(),
            observacao: String(it.observacao || '').trim(),
            foto: String(it.foto || '').trim(),
            marceneiroIds: marc.marceneiroIds,
            marceneirosNomes: marc.marceneirosNomes
          };
        })
        .filter(Boolean);

      if (itens.length === 0) {
        return { ok: false, error: 'Adicione pelo menos um produto válido ao Termo de Produção.' };
      }

      db.termosProducao = db.termosProducao || [];
      const existing = p.id ? db.termosProducao.find((t) => t.id === p.id) : null;
      const nowIso = new Date().toISOString();

      if (existing) {
        const anterior = {
          cliente: existing.cliente,
          numeroPedido: existing.numeroPedido,
          prazo: existing.prazo,
          itensCount: (existing.itens || []).length
        };
        const obsClean = String(p.observacoes || '').trim();
        const itemSignatureSnapshot = (arr) => JSON.stringify((arr || []).map((x) => ({
          nomeProduto: x.nomeProduto,
          setor: x.setor,
          quantidade: Number(x.quantidade) || 0,
          unidade: x.unidade || 'UN',
          servico: x.servico || '',
          observacao: x.observacao || ''
        })));
        const changedContract = (
          existing.cliente !== cliente ||
          existing.numeroPedido !== numeroPedido ||
          existing.prazo !== prazo ||
          String(existing.observacoes || '') !== obsClean ||
          itemSignatureSnapshot(existing.itens) !== itemSignatureSnapshot(itens)
        );
        existing.cliente = cliente;
        existing.numeroPedido = numeroPedido;
        existing.prazo = prazo;
        existing.telefone = String(p.telefone || '').trim();
        existing.observacoes = obsClean;
        existing.itens = itens;
        existing.atualizadoEm = nowIso;
        existing.atualizadoPorId = actorId;
        existing.assinaturaToken = existing.assinaturaToken || p.assinaturaToken || generateTermSignatureToken();
        if (changedContract && existing.assinaturaCliente?.status === 'ASSINADO') {
          existing.assinaturaCliente = {
            status: 'PENDENTE',
            invalidadaEm: nowIso,
            motivoInvalidacao: 'Termo alterado após assinatura'
          };
          existing.assinaturaToken = p.assinaturaToken || generateTermSignatureToken();
        } else if (!existing.assinaturaCliente) {
          existing.assinaturaCliente = { status: 'PENDENTE' };
        }
        addAuditLog(db, 'termo', existing.id, 'EDITAR_TERMO', actorId, actorName, anterior, {
          cliente,
          numeroPedido,
          prazo,
          itensCount: itens.length
        });
        result.termo = existing;
      } else {
        const novoTermo = {
          id: p.id || generateId('trm'),
          numeroPedido,
          cliente,
          prazo,
          telefone: String(p.telefone || '').trim(),
          observacoes: String(p.observacoes || '').trim(),
          status: 'ABERTO',
          assinaturaToken: p.assinaturaToken || generateTermSignatureToken(),
          assinaturaCliente: { status: 'PENDENTE' },
          itens,
          vendedorId: actorId,
          vendedorNome: actorName,
          data: p.data || getLocalDateStr(),
          hora: p.hora || getLocalTimeStr(),
          criadoEm: nowIso,
          atualizadoEm: nowIso
        };
        db.termosProducao.unshift(novoTermo);
        addAuditLog(db, 'termo', novoTermo.id, 'CRIAR_TERMO', actorId, actorName, null, {
          cliente,
          numeroPedido,
          prazo,
          itensCount: itens.length
        });
        addNotification(
          db,
          'NOVO_TERMO',
          '📝 Novo Termo de Produção',
          `Pedido #${numeroPedido} — ${cliente} (${itens.length} item(ns)) • Prazo: ${prazo.split('-').reverse().join('/')}`,
          novoTermo.id
        );
        result.termo = novoTermo;
      }
      break;
    }

    case 'ENSURE_TERM_SIGNATURE_TOKEN': {
      db.termosProducao = db.termosProducao || [];
      const termo = db.termosProducao.find((t) => t.id === p.termoId);
      if (!termo) return { ok: false, error: 'Termo de produção não encontrado.' };
      if (!termo.assinaturaToken) {
        termo.assinaturaToken = p.assinaturaToken || generateTermSignatureToken();
      }
      if (!termo.assinaturaCliente) {
        termo.assinaturaCliente = { status: 'PENDENTE' };
      }
      termo.atualizadoEm = new Date().toISOString();
      result.termo = termo;
      break;
    }

    case 'RESET_TERM_SIGNATURE': {
      db.termosProducao = db.termosProducao || [];
      const termo = db.termosProducao.find((t) => t.id === p.termoId);
      if (!termo) return { ok: false, error: 'Termo de produção não encontrado.' };
      if (termo.status === 'CANCELADO') {
        return { ok: false, error: 'Termo cancelado não pode receber nova solicitação de assinatura.' };
      }
      const nowIso = new Date().toISOString();
      const motivo = String(p.motivo || 'Solicitada nova assinatura').trim();
      termo.assinaturaCliente = {
        status: 'PENDENTE',
        invalidadaEm: nowIso,
        motivoInvalidacao: motivo
      };
      termo.assinaturaToken = p.assinaturaToken || generateTermSignatureToken();
      termo.atualizadoEm = nowIso;
      addAuditLog(db, 'termo', termo.id, 'REDEFINIR_ASSINATURA', actorId, actorName, null, { motivo });
      result.termo = termo;
      break;
    }

    case 'CANCEL_PRODUCTION_TERM': {
      db.termosProducao = db.termosProducao || [];
      const termo = db.termosProducao.find((t) => t.id === p.termoId);
      if (!termo) return { ok: false, error: 'Termo de produção não encontrado.' };
      const prev = { status: termo.status };
      termo.status = 'CANCELADO';
      termo.canceladoEm = new Date().toISOString();
      termo.canceladoPorId = actorId;
      termo.motivoCancelamento = String(p.motivo || 'Cancelado pelo vendedor').trim();
      addAuditLog(db, 'termo', termo.id, 'CANCELAR_TERMO', actorId, actorName, prev, { status: 'CANCELADO' }, termo.motivoCancelamento);
      result.termo = termo;
      break;
    }

    case 'DELETE_PRODUCTION_TERM': {
      if (actorUser && actorUser.perfil !== ROLES.ADMIN) {
        return { ok: false, error: 'Apenas o Administrador pode excluir termos definitivamente.' };
      }
      db.termosProducao = db.termosProducao || [];
      const idx = db.termosProducao.findIndex((t) => t.id === p.termoId);
      if (idx === -1) return { ok: false, error: 'Termo de produção não encontrado.' };
      const removed = db.termosProducao.splice(idx, 1)[0];
      db.notificacoes = (db.notificacoes || []).filter((n) => n.refId !== removed.id);
      addAuditLog(db, 'termo', removed.id, 'EXCLUIR_TERMO', actorId, actorName, {
        cliente: removed.cliente,
        numeroPedido: removed.numeroPedido,
        status: removed.status,
        itensCount: (removed.itens || []).length
      }, null, p.motivo || 'Termo excluído definitivamente pelo Administrador');
      result.deletedId = removed.id;
      break;
    }

    case 'UPDATE_TERM_ITEM_PROGRESS': {
      db.termosProducao = db.termosProducao || [];
      const termo = db.termosProducao.find((t) => t.id === p.termoId);
      if (!termo) return { ok: false, error: 'Termo de produção não encontrado.' };
      const item = (termo.itens || []).find((it) => it.id === p.itemId);
      if (!item) return { ok: false, error: 'Item do termo não encontrado.' };

      const prev = {
        manualStatus: item.manualStatus || 'AGUARDANDO',
        setor: item.setor || SECTORS.MARCENARIA,
        marceneiroIds: item.marceneiroIds || [],
        marceneirosNomes: item.marceneirosNomes || []
      };

      if (p.manualStatus && ['AGUARDANDO', 'PRODUZINDO', 'PRONTO'].includes(p.manualStatus)) {
        item.manualStatus = p.manualStatus;
      }

      if (p.setor === SECTORS.MARCENARIA || p.setor === SECTORS.PRE_MOLDADOS) {
        item.setor = p.setor;
      }

      if (p.marceneiroIds !== undefined) {
        const marc = resolveMarceneirosFields(db, p.marceneiroIds);
        item.marceneiroIds = marc.marceneiroIds;
        item.marceneirosNomes = marc.marceneirosNomes;
      }

      termo.atualizadoEm = new Date().toISOString();
      termo.atualizadoPorId = actorId;

      addAuditLog(db, 'termo_item', item.id, 'ATUALIZAR_TERMO_ITEM', actorId, actorName, prev, {
        manualStatus: item.manualStatus || 'AGUARDANDO',
        setor: item.setor,
        marceneirosNomes: item.marceneirosNomes || []
      });

      if (p.manualStatus === 'PRONTO') {
        const orderInfo = computeSalesOrders(db).find((o) => o.numeroPedido === String(termo.numeroPedido).trim());
        if (orderInfo && orderInfo.orderStatus === 'PRONTO') {
          addNotification(
            db,
            'PEDIDO_PRONTO',
            '🟢 Pedido PRONTO!',
            `Pedido #${orderInfo.numeroPedido}${orderInfo.cliente ? ` — ${orderInfo.cliente}` : ''} foi marcado como PRONTO.`,
            orderInfo.numeroPedido
          );
        }
      }

      result.termo = termo;
      result.item = item;
      break;
    }

    case 'DELETE_STOCK_EXIT': {
      db.saidas = db.saidas || [];
      const idx = db.saidas.findIndex((s) => s.id === p.saidaId);
      if (idx === -1) return { ok: false, error: 'Saída não encontrada' };
      const removed = db.saidas.splice(idx, 1)[0];
      addAuditLog(db, 'saida', removed.id, 'ESTORNAR_SAIDA', actorId, actorName, removed, null, p.motivo || 'Saída estornada');
      result.deletedId = removed.id;
      break;
    }

    case 'SAVE_SETTINGS': {
      db.config = db.config || { metasDiarias: { PRE_MOLDADOS: 0, MARCENARIA: 0 } };
      const prev = JSON.parse(JSON.stringify(db.config));
      db.config.metasDiarias = {
        PRE_MOLDADOS: Math.max(0, Number(p.metaPreMoldados) || 0),
        MARCENARIA: Math.max(0, Number(p.metaMarcenaria) || 0)
      };
      addAuditLog(db, 'config', 'metas', 'SALVAR_CONFIG', actorId, actorName, prev, db.config);
      result.config = db.config;
      break;
    }

    case 'SAVE_CUSTOM_SERVICE_TAG': {
      const label = String(p.tag || '').trim();
      if (!label) return { ok: false, error: 'Informe o nome da tag de serviço.' };
      db.config = db.config || { metasDiarias: { PRE_MOLDADOS: 0, MARCENARIA: 0 } };
      db.config.servicosPersonalizados = Array.isArray(db.config.servicosPersonalizados)
        ? db.config.servicosPersonalizados
        : [];
      const exists = db.config.servicosPersonalizados.some(
        (t) => normalizeText(t) === normalizeText(label)
      ) || TERM_SERVICES.some((t) => normalizeText(t) === normalizeText(label));
      if (!exists) {
        db.config.servicosPersonalizados.push(label);
      }
      result.servicosPersonalizados = db.config.servicosPersonalizados;
      break;
    }

    case 'REMOVE_CUSTOM_SERVICE_TAG': {
      const label = String(p.tag || '').trim();
      db.config = db.config || { metasDiarias: { PRE_MOLDADOS: 0, MARCENARIA: 0 } };
      db.config.servicosPersonalizados = (Array.isArray(db.config.servicosPersonalizados)
        ? db.config.servicosPersonalizados
        : []).filter((t) => t !== label);
      result.servicosPersonalizados = db.config.servicosPersonalizados;
      break;
    }

    case 'SAVE_FAVORITE_PRODUCT': {
      const nomeProduto = String(p.nomeProduto || p.nome || '').trim();
      if (!nomeProduto) return { ok: false, error: 'Informe o nome do produto para favoritar.' };
      db.config = db.config || { metasDiarias: { PRE_MOLDADOS: 0, MARCENARIA: 0 } };
      db.config.produtosFavoritosMoveis = Array.isArray(db.config.produtosFavoritosMoveis)
        ? db.config.produtosFavoritosMoveis
        : [];
      const normName = normalizeText(nomeProduto);
      const existingFav = db.config.produtosFavoritosMoveis.find(
        (f) => (p.produtoId && f.produtoId === p.produtoId) || normalizeText(f.nomeProduto) === normName
      );
      if (existingFav) {
        existingFav.nomeProduto = nomeProduto;
        existingFav.unidade = String(p.unidade || existingFav.unidade || 'UN').trim();
        existingFav.setor = p.setor === SECTORS.PRE_MOLDADOS ? SECTORS.PRE_MOLDADOS : SECTORS.MARCENARIA;
        existingFav.tag = String(p.tag || existingFav.tag || 'Móveis').trim();
        if (p.produtoId) existingFav.produtoId = p.produtoId;
        if (p.foto !== undefined) existingFav.foto = String(p.foto || '').trim();
        result.favorito = existingFav;
      } else {
        const novoFav = {
          id: p.id || generateId('fav'),
          produtoId: p.produtoId || null,
          nomeProduto,
          unidade: String(p.unidade || 'UN').trim(),
          setor: p.setor === SECTORS.PRE_MOLDADOS ? SECTORS.PRE_MOLDADOS : SECTORS.MARCENARIA,
          tag: String(p.tag || 'Móveis').trim(),
          foto: String(p.foto || '').trim()
        };
        db.config.produtosFavoritosMoveis.push(novoFav);
        result.favorito = novoFav;
      }
      if (p.produtoId) {
        const catProd = (db.produtos || []).find((x) => x.id === p.produtoId);
        if (catProd) catProd.favorito = true;
      }
      result.produtosFavoritosMoveis = db.config.produtosFavoritosMoveis;
      break;
    }

    case 'REMOVE_FAVORITE_PRODUCT': {
      db.config = db.config || { metasDiarias: { PRE_MOLDADOS: 0, MARCENARIA: 0 } };
      db.config.produtosFavoritosMoveis = Array.isArray(db.config.produtosFavoritosMoveis)
        ? db.config.produtosFavoritosMoveis
        : [];
      const normName = p.nomeProduto ? normalizeText(p.nomeProduto) : '';
      db.config.produtosFavoritosMoveis = db.config.produtosFavoritosMoveis.filter((f) => {
        if (p.id && f.id === p.id) return false;
        if (p.produtoId && f.produtoId === p.produtoId) return false;
        if (normName && normalizeText(f.nomeProduto) === normName) return false;
        return true;
      });
      if (p.produtoId) {
        const catProd = (db.produtos || []).find((x) => x.id === p.produtoId);
        if (catProd) catProd.favorito = false;
      }
      result.produtosFavoritosMoveis = db.config.produtosFavoritosMoveis;
      break;
    }

    case 'TOGGLE_PRODUCT_FAVORITE': {
      const existing = (db.produtos || []).find((x) => x.id === p.id);
      if (!existing) return { ok: false, error: 'Produto não encontrado' };
      existing.favorito = !existing.favorito;
      db.config = db.config || { metasDiarias: { PRE_MOLDADOS: 0, MARCENARIA: 0 } };
      db.config.produtosFavoritosMoveis = Array.isArray(db.config.produtosFavoritosMoveis)
        ? db.config.produtosFavoritosMoveis
        : [];
      if (existing.favorito) {
        const already = db.config.produtosFavoritosMoveis.some(
          (f) => f.produtoId === existing.id || normalizeText(f.nomeProduto) === normalizeText(existing.nome)
        );
        if (!already) {
          db.config.produtosFavoritosMoveis.push({
            id: generateId('fav'),
            produtoId: existing.id,
            nomeProduto: existing.nome,
            unidade: existing.unidade || 'UN',
            setor: existing.setor || SECTORS.MARCENARIA,
            tag: 'Móveis',
            foto: existing.foto || ''
          });
        }
      } else {
        db.config.produtosFavoritosMoveis = db.config.produtosFavoritosMoveis.filter(
          (f) => f.produtoId !== existing.id && normalizeText(f.nomeProduto) !== normalizeText(existing.nome)
        );
      }
      result.produto = existing;
      break;
    }

    default:
      return { ok: false, error: `Operação desconhecida: ${op.type}` };
  }

  db.processedOpIds.push(op.opId);
  if (db.processedOpIds.length > 500) {
    db.processedOpIds = db.processedOpIds.slice(-500);
  }
  db.updatedAt = new Date().toISOString();

  return result;
}

export function generateTermSignatureToken() {
  return generateSecureToken(32);
}

export function computeTermIntegrityHash(termo) {
  if (!termo) return '';
  const canonical = {
    id: String(termo.id || ''),
    numeroPedido: String(termo.numeroPedido || '').trim(),
    cliente: String(termo.cliente || '').trim(),
    prazo: String(termo.prazo || '').trim(),
    observacoes: String(termo.observacoes || '').trim(),
    itens: (termo.itens || []).map((it) => ({
      id: String(it.id || ''),
      nomeProduto: String(it.nomeProduto || '').trim(),
      setor: String(it.setor || ''),
      quantidade: Number(it.quantidade) || 0,
      unidade: String(it.unidade || 'UN').trim(),
      servico: String(it.servico || '').trim(),
      observacao: String(it.observacao || '').trim()
    }))
  };
  return sha256Hex(JSON.stringify(canonical));
}

function formatSignatureTimestampBR(isoStr) {
  if (!isoStr) return '';
  try {
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return String(isoStr);
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(dt);
  } catch {
    return String(isoStr);
  }
}

export function buildPublicTermPayload(termo) {
  if (!termo) return null;
  const sig = termo.assinaturaCliente || {};
  return {
    id: termo.id,
    numeroPedido: termo.numeroPedido,
    cliente: termo.cliente,
    prazo: termo.prazo,
    telefone: termo.telefone || '',
    observacoes: termo.observacoes || '',
    status: termo.status || 'ABERTO',
    vendedorNome: termo.vendedorNome || 'Vendedor',
    data: termo.data || '',
    hora: termo.hora || '',
    itens: (termo.itens || []).map((it) => ({
      id: it.id,
      nomeProduto: it.nomeProduto,
      setor: it.setor,
      quantidade: it.quantidade,
      unidade: it.unidade || 'UN',
      servico: it.servico || '',
      observacao: it.observacao || '',
      foto: it.foto || '',
      marceneirosNomes: Array.isArray(it.marceneirosNomes) ? it.marceneirosNomes : []
    })),
    assinaturaCliente: {
      status: sig.status === 'ASSINADO' ? 'ASSINADO' : 'PENDENTE',
      nomeAssinante: sig.nomeAssinante || '',
      imagemUrl: sig.imagemUrl || '',
      assinadoEm: sig.assinadoEm || '',
      hashDocumento: sig.hashDocumento || '',
      invalidadaEm: sig.invalidadaEm || '',
      motivoInvalidacao: sig.motivoInvalidacao || ''
    }
  };
}

export function applyPublicTermSignature(db, payload = {}) {
  const token = String(payload.token || '').trim();
  if (!token) {
    return { ok: false, status: 400, error: 'Token do termo não informado.' };
  }
  const termo = (db?.termosProducao || []).find((t) => t.assinaturaToken === token);
  if (!termo) {
    return { ok: false, status: 404, error: 'Termo de produção não encontrado ou link inválido.' };
  }
  if (termo.status === 'CANCELADO') {
    return { ok: false, status: 400, error: 'Este Termo de Produção foi cancelado e não pode mais ser assinado.' };
  }
  if (termo.assinaturaCliente?.status === 'ASSINADO') {
    return { ok: false, status: 409, error: 'Este termo já foi assinado anteriormente.' };
  }

  const nomeAssinante = String(payload.nomeAssinante || '').trim();
  if (nomeAssinante.length < 2) {
    return { ok: false, status: 400, error: 'Informe seu nome completo para assinar.' };
  }

  const imagemUrl = String(payload.imagemUrl || '').trim();
  const validImg = imagemUrl.startsWith('data:image/') || imagemUrl.startsWith('https://') || imagemUrl.startsWith('http://');
  if (!validImg || imagemUrl.length < 30) {
    return { ok: false, status: 400, error: 'Desenhe sua assinatura no quadro antes de confirmar.' };
  }

  const assinadoEm = new Date().toISOString();
  const hashDocumento = computeTermIntegrityHash(termo);

  termo.assinaturaCliente = {
    status: 'ASSINADO',
    nomeAssinante,
    imagemUrl,
    assinadoEm,
    hashDocumento,
    ip: String(payload.ip || '').slice(0, 64),
    userAgent: String(payload.userAgent || '').slice(0, 180)
  };
  termo.atualizadoEm = assinadoEm;

  addAuditLog(
    db,
    'termo',
    termo.id,
    'ASSINATURA_ELETRONICA',
    'cliente_publico',
    nomeAssinante,
    { status: 'PENDENTE' },
    { status: 'ASSINADO', hashDocumento }
  );

  addNotification(
    db,
    'TERMO_ASSINADO',
    '✍️ Termo Assinado pelo Cliente',
    `Pedido #${termo.numeroPedido} — ${termo.cliente} assinado por ${nomeAssinante}`,
    termo.id
  );

  db.updatedAt = assinadoEm;
  return { ok: true, termo };
}

export function renderTermDocumentHtml(
  termo,
  { copyNum = 1, totalCopies = 1, publicMode = false, itemLayout = 'table' } = {}
) {
  const sig = termo?.assinaturaCliente || {};
  const isSigned = sig.status === 'ASSINADO' && Boolean(sig.imagemUrl);
  const signedDateStr = isSigned ? formatSignatureTimestampBR(sig.assinadoEm) : '';
  const shortHash = sig.hashDocumento ? String(sig.hashDocumento).slice(0, 12).toUpperCase() : '';
  const itens = termo?.itens || [];

  const itensHtml = itemLayout === 'list'
    ? `
      <div class="pt-items-list">
        <div class="pt-items-list-header">ITENS DO PEDIDO (${itens.length})</div>
        ${itens.map((it, i) => {
          const hasDetails = Boolean(
            it.foto ||
            (it.servico && it.servico !== 'Sem serviço') ||
            it.observacao ||
            it.marceneirosNomes?.length
          );
          return `
            <div class="pt-list-item">
              <div class="pt-list-item-top">
                <div class="pt-list-item-title">
                  <span class="pt-list-idx">${i + 1}.</span>
                  <span>${escapeHtml(it.nomeProduto)}</span>
                </div>
                <div class="pt-list-qty">${formatNumber(it.quantidade)} ${escapeHtml(it.unidade || 'UN')}</div>
              </div>
              ${hasDetails ? `
                <div class="pt-list-item-sub">
                  ${it.foto ? `<img src="${escapeHtml(it.foto)}" alt="" class="pt-item-photo" />` : ''}
                  <div class="pt-list-item-details">
                    ${it.servico && it.servico !== 'Sem serviço' ? `<div><strong>Serviço:</strong> ${escapeHtml(it.servico)}</div>` : ''}
                    ${it.observacao ? `<div><strong>Observação:</strong> ${escapeHtml(it.observacao)}</div>` : ''}
                    ${it.marceneirosNomes?.length ? `<div><strong>Marceneiro(s):</strong> ${escapeHtml(it.marceneirosNomes.join(', '))}</div>` : ''}
                  </div>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `
    : `
      <table class="table-print pt-table">
        <thead>
          <tr style="background:#F1F5F9;">
            <th style="width:28px;text-align:left;">#</th>
            <th style="text-align:left;">Produto</th>
            <th style="width:90px;text-align:right;">Qtd</th>
            <th style="text-align:left;">Serviço / Observação</th>
          </tr>
        </thead>
        <tbody>
          ${itens.map((it, i) => `
            <tr>
              <td style="font-weight:700;">${i + 1}</td>
              <td style="font-weight:800;">
                <div style="display:flex;align-items:center;gap:8px;">
                  ${it.foto ? `<img src="${escapeHtml(it.foto)}" alt="" class="pt-item-photo" />` : ''}
                  <div>
                    <div>${escapeHtml(it.nomeProduto)}</div>
                    ${it.marceneirosNomes?.length ? `<div style="font-size:0.8em;font-weight:700;color:#475569;">Marceneiro(s): ${escapeHtml(it.marceneirosNomes.join(', '))}</div>` : ''}
                  </div>
                </div>
              </td>
              <td style="text-align:right;font-weight:800;white-space:nowrap;">${formatNumber(it.quantidade)} ${escapeHtml(it.unidade || 'UN')}</td>
              <td>
                ${it.servico && it.servico !== 'Sem serviço' ? `<strong>${escapeHtml(it.servico)}</strong>` : '<span style="color:#64748B;">—</span>'}
                ${it.observacao ? `<div style="font-size:0.84em;color:#334155;">${escapeHtml(it.observacao)}</div>` : ''}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;

  return `
    <div class="print-term-copy">
      <div class="pt-header">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
          <div>
            <div class="pt-brand">SOMADEIRAS — PRÉ-MOLDADOS &amp; MARCENARIA</div>
            <div class="pt-title">
              TERMO DE PRODUÇÃO • PEDIDO #${escapeHtml(termo.numeroPedido)}
              ${totalCopies > 1 ? `<span class="pt-via">(${copyNum}ª VIA)</span>` : ''}
            </div>
          </div>
          <div class="pt-meta">
            <div>Emissão: ${formatDateBR(termo.data || getLocalDateStr())} ${escapeHtml(termo.hora || getLocalTimeStr())}</div>
            <div>Vendedor: ${escapeHtml(termo.vendedorNome || 'Vendedor')}</div>
          </div>
        </div>
      </div>

      <div class="pt-info-grid">
        <div>
          <div class="pt-lbl">Cliente</div>
          <div class="pt-val">${escapeHtml(termo.cliente)}</div>
        </div>
        <div>
          <div class="pt-lbl">Nº Pedido</div>
          <div class="pt-val" style="color:#1D4ED8;">#${escapeHtml(termo.numeroPedido)}</div>
        </div>
        <div>
          <div class="pt-lbl">Prazo de Entrega</div>
          <div class="pt-val">${formatDateBR(termo.prazo)}</div>
        </div>
        ${termo.telefone ? `
          <div>
            <div class="pt-lbl">Telefone</div>
            <div class="pt-val" style="font-size:0.9em;">${escapeHtml(termo.telefone)}</div>
          </div>
        ` : ''}
      </div>

      ${itensHtml}

      ${termo.observacoes ? `
        <div class="pt-obs">
          <div class="pt-lbl">Observações Gerais</div>
          <div style="font-weight:600;margin-top:2px;">${escapeHtml(termo.observacoes)}</div>
        </div>
      ` : ''}

      <div class="print-signatures pt-sigs">
        <div class="print-signature-box"><div>Vendedor(a)</div></div>
        <div class="print-signature-box"><div>Produção</div></div>
        <div class="print-signature-box"><div>Conferência / Retirada</div></div>
        <div class="print-signature-box pt-client-sig-box">
          ${isSigned ? `
            <img src="${escapeHtml(sig.imagemUrl)}" alt="Assinatura eletrônica do cliente" class="pt-client-sig-img" />
          ` : publicMode ? `
            <span class="pt-client-sig-pending">Assinatura eletrônica pendente abaixo</span>
          ` : ''}
          <div>
            Cliente${isSigned ? `: ${escapeHtml(sig.nomeAssinante)}` : ''}
            ${isSigned ? `<span class="pt-client-sig-meta">Assinado online em ${escapeHtml(signedDateStr)} • Cód: ${escapeHtml(shortHash)}</span>` : ''}
          </div>
        </div>
      </div>
    </div>
  `;
}
