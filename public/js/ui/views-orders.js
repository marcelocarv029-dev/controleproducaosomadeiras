import { escapeHtml, formatDateBR, formatNumber, getLocalDateStr } from '../utils.js';
import {
  ROLES,
  SECTORS,
  SECTOR_LABELS,
  computeOrdersSummary,
  computeStockBalances,
  computeProductionSummary,
  getAllowedSectorsForUser,
  getRecordProduct,
  canDeleteOrder
} from '../logic.js';
import {
  renderStatusPill,
  openModal,
  closeModal,
  showToast,
  confirmDangerousAction,
  productPhotoSrc
} from './components.js';

export function renderOrdersView({ db, user, onMutate }) {
  let statusFilter = 'ALL'; // 'ALL' | 'PRODUZINDO' | 'PRONTO' | 'ENTREGUE'
  let searchText = '';

  const prodMap = new Map((db.produtos || []).map((p) => [p.id, p]));
  const userMap = new Map((db.usuarios || []).map((u) => [u.id, u]));
  const allowedSectors = user.perfil === ROLES.PRODUCAO ? getAllowedSectorsForUser(user) : null;
  const canDeliver = [ROLES.ADMIN, ROLES.PATRAO, ROLES.CONFERENCIA].includes(user.perfil);
  const canDelete = canDeleteOrder(user);

  return {
    html: `
      <div class="main-content">
        <div class="page-header">
          <div>
            <h1 class="page-title">📋 PEDIDOS</h1>
            <div class="page-date">Acompanhamento de fabricação e entrega por número do pedido</div>
          </div>
        </div>

        <div id="ord-kpis" class="kpi-grid" style="margin-bottom:14px;"></div>

        <div class="card" style="margin-bottom:12px;">
          <input id="ord-search" type="search" class="input" placeholder="Buscar por nº do pedido, cliente ou produto..." />
        </div>

        <div class="chip-row" id="ord-status-chips">
          <button type="button" class="chip active" data-st="ALL">Todos</button>
          <button type="button" class="chip" data-st="AGUARDANDO">🟡 Aguardando</button>
          <button type="button" class="chip" data-st="PRODUZINDO">🟠 Em Produção</button>
          <button type="button" class="chip" data-st="PRONTO">🔵 Prontos p/ Entrega</button>
          <button type="button" class="chip" data-st="ENTREGUE">🟢 Entregues</button>
        </div>

        <div id="ord-list" class="grid-cards"></div>
      </div>
    `,
    mount: () => {
      const kpisEl = document.getElementById('ord-kpis');
      const listEl = document.getElementById('ord-list');

      function renderOrders() {
        const allOrders = computeOrdersSummary(db, allowedSectors);
        const emProd = allOrders.filter((o) => o.orderStatus === 'PRODUZINDO' || o.orderStatus === 'AGUARDANDO').length;
        const prontos = allOrders.filter((o) => o.orderStatus === 'PRONTO').length;
        const entregues = allOrders.filter((o) => o.orderStatus === 'ENTREGUE').length;

        kpisEl.innerHTML = `
          <div class="kpi-card">
            <span class="kpi-label">Total de Pedidos</span>
            <span class="kpi-value">${allOrders.length}</span>
          </div>
          <div class="kpi-card kpi-orange">
            <span class="kpi-label">Aguard. / Produção</span>
            <span class="kpi-value">${emProd}</span>
          </div>
          <div class="kpi-card kpi-blue">
            <span class="kpi-label">Prontos p/ Entrega</span>
            <span class="kpi-value">${prontos}</span>
          </div>
          <div class="kpi-card kpi-green">
            <span class="kpi-label">Entregues</span>
            <span class="kpi-value">${entregues}</span>
          </div>
        `;

        const term = searchText.trim().toLowerCase();
        const filtered = allOrders.filter((o) => {
          if (statusFilter !== 'ALL' && o.orderStatus !== statusFilter) return false;
          if (term) {
            const matchNum = o.numeroPedido.toLowerCase().includes(term);
            const matchCli = (o.cliente || '').toLowerCase().includes(term);
            const matchTermItem = (o.itensProgresso || []).some((it) =>
              `${it.nomeProduto || ''} ${it.servico || ''}`.toLowerCase().includes(term)
            );
            const matchProd = o.items.some((r) => {
              const p = getRecordProduct(r, prodMap);
              return (p?.nome || '').toLowerCase().includes(term);
            });
            if (!matchNum && !matchCli && !matchTermItem && !matchProd) return false;
          }
          return true;
        });

        if (filtered.length === 0) {
          listEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Nenhum pedido encontrado com esses filtros.</div>`;
          return;
        }

        listEl.innerHTML = filtered.map((o) => {
          const pillTone = o.orderStatus === 'ENTREGUE'
            ? 'green'
            : o.orderStatus === 'PRONTO'
              ? 'blue'
              : o.orderStatus === 'AGUARDANDO'
                ? 'amber'
                : 'orange';
          const pillText = o.orderStatus === 'ENTREGUE'
            ? '🟢 ENTREGUE'
            : o.orderStatus === 'PRONTO'
              ? '🔵 PRONTO P/ ENTREGA'
              : o.orderStatus === 'AGUARDANDO'
                ? '🟡 AGUARDANDO PRODUÇÃO'
                : o.pendentesCount > 0
                  ? `🟠 PRODUZINDO (${o.pendentesCount} lote(s) pendente(s))`
                  : '🟠 EM PRODUÇÃO';

          const entUser = o.entregue?.entreguePorId ? (userMap.get(o.entregue.entreguePorId)?.nome || '') : '';

          return `
            <div class="board-card" style="${o.atrasado ? 'border-color:#FCA5A5;' : ''}">
              <div class="row-between" style="align-items:flex-start;gap:8px;">
                <div>
                  <div class="fw-800" style="font-size:1.2rem;color:var(--blue);">
                    📋 Pedido #${escapeHtml(o.numeroPedido)}${o.cliente ? ` — ${escapeHtml(o.cliente)}` : ''}
                  </div>
                  <div class="text-muted" style="font-size:0.8rem;font-weight:700;">
                    ${o.setores.map((s) => SECTOR_LABELS[s] || s).join(' • ')}
                    ${o.prazo ? ` • Prazo: <strong>${formatDateBR(o.prazo)}</strong>` : ''}
                  </div>
                </div>
                <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
                  ${renderStatusPill(pillTone, pillText)}
                  ${o.atrasado ? renderStatusPill('red', '🔴 ATRASADO') : ''}
                </div>
              </div>

              ${o.marceneiros?.length > 0 ? `
                <div style="font-size:0.82rem;font-weight:700;color:var(--text);">
                  🪚 Marceneiro(s): <strong>${escapeHtml(o.marceneiros.join(', '))}</strong>
                </div>
              ` : ''}

              ${o.totalProduzida > 0 || (o.itensProgresso || []).length === 0 ? `
                <div class="board-metrics">
                  <div class="metric-item">
                    <span class="metric-num">${formatNumber(o.totalProduzida)}</span>
                    <span class="metric-lbl">produzidas</span>
                  </div>
                  <div class="metric-item">
                    <span class="metric-num" style="color:${o.totalQuebrada > 0 ? 'var(--amber)' : 'inherit'};">${formatNumber(o.totalQuebrada)}</span>
                    <span class="metric-lbl">quebradas</span>
                  </div>
                  <div class="metric-item">
                    <span class="metric-num" style="color:var(--green);">${formatNumber(o.totalAproveitavel)}</span>
                    <span class="metric-lbl">aproveitáveis</span>
                  </div>
                </div>
              ` : ''}

              ${(o.itensProgresso || []).length > 0 ? `
                <div class="stack" style="gap:6px;margin-top:4px;">
                  ${o.itensProgresso.map((it) => `
                    <div style="padding:7px 9px;background:var(--surface-alt);border-radius:8px;font-size:0.84rem;font-weight:700;">
                      <div class="row-between" style="gap:8px;">
                        <span>${escapeHtml(it.nomeProduto)}</span>
                        <span style="white-space:nowrap;">
                          ${formatNumber(it.qtdPronta)} / ${formatNumber(it.quantidade)} ${escapeHtml(it.unidade || 'UN')}
                          ${it.itemStatus === 'PRONTO' ? '🔵' : it.itemStatus === 'PRODUZINDO' ? '🟠' : '🟡'}
                        </span>
                      </div>
                      ${it.servico && it.servico !== 'Sem serviço' ? `<div class="text-muted" style="font-size:0.76rem;margin-top:2px;">🔧 ${escapeHtml(it.servico)}</div>` : ''}
                      ${it.observacao ? `<div class="text-muted" style="font-size:0.76rem;">📝 ${escapeHtml(it.observacao)}</div>` : ''}
                    </div>
                  `).join('')}
                </div>
              ` : `
                <div class="stack" style="gap:6px;margin-top:4px;">
                  ${o.items.map((r) => {
                    const p = getRecordProduct(r, prodMap);
                    const s = computeProductionSummary(r);
                    return `
                      <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:var(--surface-alt);border-radius:8px;font-size:0.84rem;font-weight:700;gap:8px;">
                        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;">
                          ${escapeHtml(p?.nome || 'Produto')} • ${formatDateBR(r.data)}
                        </span>
                        <span style="white-space:nowrap;">
                          ${formatNumber(s.aproveitavel)} ${escapeHtml(p?.unidade || 'UN')}
                          <span style="margin-left:4px;">${s.entradaRealizada ? '🟢' : s.foiConferido ? '🔵' : '🟠'}</span>
                        </span>
                      </div>
                    `;
                  }).join('')}
                </div>
              `}

              ${o.orderStatus === 'ENTREGUE' && o.entregue ? `
                <div style="font-size:0.8rem;color:var(--green);font-weight:700;margin-top:4px;">
                  🚚 Entregue em ${formatDateBR(o.entregue.entregueData)} ${o.entregue.entregueHora || ''}
                  ${entUser ? `por ${escapeHtml(entUser)}` : ''}
                  ${o.entregue.observacao ? ` — "${escapeHtml(o.entregue.observacao)}"` : ''}
                </div>
              ` : ''}

              ${(canDeliver || canDelete) ? `
                <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
                  ${canDeliver ? (o.orderStatus !== 'ENTREGUE' ? `
                    <button type="button" class="btn btn-success btn-sm btn-deliver-order" data-num="${escapeHtml(o.numeroPedido)}" style="flex:1;">
                      🚚 Marcar como Entregue / Carregado
                    </button>
                  ` : `
                    <button type="button" class="btn btn-outline btn-sm btn-reopen-order" data-num="${escapeHtml(o.numeroPedido)}" style="flex:1;">
                      ↩️ Reabrir Pedido
                    </button>
                  `) : ''}
                  ${canDelete ? `
                    <button type="button" class="btn btn-danger btn-sm btn-del-order" data-num="${escapeHtml(o.numeroPedido)}" data-cli="${escapeHtml(o.cliente || '')}">
                      🗑️ Excluir
                    </button>
                  ` : ''}
                </div>
              ` : ''}
            </div>
          `;
        }).join('');

        listEl.querySelectorAll('.btn-deliver-order').forEach((btn) => {
          btn.addEventListener('click', () => {
            const num = btn.dataset.num;
            openModal({
              title: `🚚 Entregar Pedido #${num}`,
              bodyHtml: `
                <form id="ord-deliver-form">
                  <div class="field">
                    <label for="od-obs">Observação de Entrega / Motorista / Cliente (opcional)</label>
                    <input id="od-obs" type="text" class="input" placeholder="Ex: Carregado no caminhão placa ABC-1234" />
                  </div>
                  <button type="submit" class="btn btn-success btn-block btn-lg">CONFIRMAR ENTREGA DO PEDIDO</button>
                </form>
              `,
              onMount: () => {
                document.getElementById('ord-deliver-form')?.addEventListener('submit', async (e) => {
                  e.preventDefault();
                  const obs = document.getElementById('od-obs').value.trim();
                  const res = await onMutate('MARK_ORDER_DELIVERED', {
                    numeroPedido: num,
                    observacao: obs
                  });
                  if (res.ok) {
                    closeModal();
                    showToast(`🚚 Pedido #${num} marcado como entregue!`);
                  } else {
                    showToast(res.error || 'Erro ao atualizar pedido', 'error');
                  }
                });
              }
            });
          });
        });

        listEl.querySelectorAll('.btn-reopen-order').forEach((btn) => {
          btn.addEventListener('click', () => {
            const num = btn.dataset.num;
            confirmDangerousAction({
              title: `Reabrir Pedido #${num}`,
              message: `Deseja reabrir o pedido #${num} para voltar para pendente/produção?`,
              confirmLabel: 'Sim, Reabrir',
              onConfirm: async () => {
                const res = await onMutate('REOPEN_ORDER', { numeroPedido: num });
                if (res.ok) showToast(`↩️ Pedido #${num} reaberto.`);
                else showToast(res.error || 'Erro ao reabrir', 'error');
              }
            });
          });
        });

        listEl.querySelectorAll('.btn-del-order').forEach((btn) => {
          btn.addEventListener('click', () => {
            const num = btn.dataset.num;
            const cli = btn.dataset.cli;
            confirmDangerousAction({
              title: `Excluir Pedido #${num}`,
              message: `Deseja excluir definitivamente o Pedido #${num}${cli ? ` (${cli})` : ''}? Isso removerá termos de produção, lançamentos e pendências vinculados a este pedido.`,
              confirmLabel: 'Excluir Pedido',
              onConfirm: async () => {
                const res = await onMutate('DELETE_ORDER', {
                  numeroPedido: num,
                  motivo: 'Pedido excluído pelo Administrador'
                });
                if (res.ok) showToast(`🗑️ Pedido #${num} excluído definitivamente!`);
                else showToast(res.error || 'Erro ao excluir pedido', 'error');
              }
            });
          });
        });
      }

      document.getElementById('ord-search')?.addEventListener('input', (e) => {
        searchText = e.target.value;
        renderOrders();
      });

      document.querySelectorAll('#ord-status-chips .chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#ord-status-chips .chip').forEach((c) => c.classList.remove('active'));
          btn.classList.add('active');
          statusFilter = btn.dataset.st;
          renderOrders();
        });
      });

      renderOrders();
    }
  };
}

export function renderStockView({ db, user, onMutate }) {
  let filterMode = 'ALL'; // 'ALL' | 'LOW' | SECTORS.PRE_MOLDADOS | SECTORS.MARCENARIA
  let searchText = '';
  const prodMap = new Map((db.produtos || []).map((p) => [p.id, p]));
  const userMap = new Map((db.usuarios || []).map((u) => [u.id, u]));
  const canExit = [ROLES.ADMIN, ROLES.PATRAO, ROLES.CONFERENCIA].includes(user.perfil);
  const currentMonthPrefix = getLocalDateStr().slice(0, 7);

  return {
    html: `
      <div class="main-content">
        <div class="page-header">
          <div>
            <h1 class="page-title">📦 SALDO DE ESTOQUE &amp; SAÍDAS</h1>
            <div class="page-date">Entradas acumuladas, baixas/carregamentos e estoque mínimo</div>
          </div>
          ${canExit ? `<button type="button" class="btn btn-primary btn-sm" id="stk-new-exit-btn">➖ REGISTRAR SAÍDA</button>` : ''}
        </div>

        <div id="stk-kpis" class="kpi-grid" style="margin-bottom:14px;"></div>

        <div class="card" style="margin-bottom:12px;">
          <input id="stk-search" type="search" class="input" placeholder="Buscar produto no estoque..." />
        </div>

        <div class="chip-row" id="stk-filter-chips">
          <button type="button" class="chip active" data-flt="ALL">Todos</button>
          <button type="button" class="chip" data-flt="LOW">⚠️ Abaixo do Mínimo</button>
          <button type="button" class="chip" data-flt="${SECTORS.PRE_MOLDADOS}">🧱 Pré-Moldados</button>
          <button type="button" class="chip" data-flt="${SECTORS.MARCENARIA}">🪵 Marcenaria</button>
        </div>

        <div id="stk-grid" class="grid-cards grid-cards-3" style="margin-bottom:22px;"></div>

        <div class="section-title">🚚 Últimas Saídas / Carregamentos</div>
        <div id="stk-exits-list" class="stack"></div>
      </div>
    `,
    mount: () => {
      const kpisEl = document.getElementById('stk-kpis');
      const gridEl = document.getElementById('stk-grid');
      const exitsEl = document.getElementById('stk-exits-list');

      function openExitModal(preselectedProductId = '') {
        const activeProducts = (db.produtos || []).filter((p) => p.ativo !== false);
        openModal({
          title: '➖ Registrar Saída / Carregamento',
          bodyHtml: `
            <form id="stk-exit-form">
              <div class="field">
                <label for="sx-prod">Produto</label>
                <select id="sx-prod" class="select" required>
                  <option value="">Selecione um produto...</option>
                  ${activeProducts.map((p) => `
                    <option value="${p.id}" ${p.id === preselectedProductId ? 'selected' : ''}>
                      ${escapeHtml(p.nome)} (${SECTOR_LABELS[p.setor] || p.setor})
                    </option>
                  `).join('')}
                </select>
              </div>
              <div class="field">
                <label for="sx-qty">Quantidade de Saída</label>
                <input id="sx-qty" type="number" min="1" step="any" inputmode="decimal" class="input input-qty" required placeholder="0" />
              </div>
              <div class="grid-2">
                <div class="field">
                  <label for="sx-destino">Destino / Cliente</label>
                  <input id="sx-destino" type="text" class="input" value="Venda / Carregamento" placeholder="Ex: Cliente João / Obra Centro" />
                </div>
                <div class="field">
                  <label for="sx-pedido">Nº Pedido (opcional)</label>
                  <input id="sx-pedido" type="text" class="input" placeholder="Ex: 1045" />
                </div>
              </div>
              <div class="field">
                <label for="sx-motivo">Observação (opcional)</label>
                <input id="sx-motivo" type="text" class="input" placeholder="Ex: Nota fiscal ou placa do caminhão" />
              </div>
              <button type="submit" class="btn btn-warning btn-block btn-lg">CONFIRMAR SAÍDA DO ESTOQUE</button>
            </form>
          `,
          onMount: () => {
            document.getElementById('stk-exit-form')?.addEventListener('submit', async (e) => {
              e.preventDefault();
              const produtoId = document.getElementById('sx-prod').value;
              const quantidade = Number(document.getElementById('sx-qty').value);
              if (!produtoId || !quantidade || quantidade <= 0) {
                showToast('Informe produto e quantidade válida', 'warning');
                return;
              }
              const res = await onMutate('REGISTER_STOCK_EXIT', {
                produtoId,
                quantidade,
                destino: document.getElementById('sx-destino').value.trim(),
                numeroPedido: document.getElementById('sx-pedido').value.trim(),
                motivo: document.getElementById('sx-motivo').value.trim()
              });
              if (res.ok) {
                closeModal();
                showToast('✅ Saída registrada e saldo atualizado!');
              } else {
                showToast(res.error || 'Erro ao registrar saída', 'error');
              }
            });
          }
        });
      }

      function renderStock() {
        const balances = computeStockBalances(db).filter((b) => b.produto.ativo !== false || b.saldo !== 0);
        const lowCount = balances.filter((b) => b.abaixoMinimo).length;
        const totalSaldo = balances.reduce((acc, b) => acc + Math.max(0, b.saldo), 0);
        const saidasMes = (db.saidas || [])
          .filter((s) => (s.data || '').startsWith(currentMonthPrefix))
          .reduce((acc, s) => acc + (Number(s.quantidade) || 0), 0);

        kpisEl.innerHTML = `
          <div class="kpi-card">
            <span class="kpi-label">Produtos Cadastrados</span>
            <span class="kpi-value">${balances.length}</span>
          </div>
          <div class="kpi-card ${lowCount > 0 ? 'kpi-red' : 'kpi-green'}">
            <span class="kpi-label">Abaixo do Mínimo</span>
            <span class="kpi-value">${lowCount}</span>
          </div>
          <div class="kpi-card kpi-blue">
            <span class="kpi-label">Saldo Total (un)</span>
            <span class="kpi-value">${formatNumber(totalSaldo)}</span>
          </div>
          <div class="kpi-card kpi-orange">
            <span class="kpi-label">Saídas no Mês</span>
            <span class="kpi-value">${formatNumber(saidasMes)}</span>
          </div>
        `;

        const term = searchText.trim().toLowerCase();
        const filtered = balances.filter((b) => {
          if (filterMode === 'LOW' && !b.abaixoMinimo) return false;
          if ((filterMode === SECTORS.PRE_MOLDADOS || filterMode === SECTORS.MARCENARIA) && b.produto.setor !== filterMode) return false;
          if (term && !`${b.produto.nome} ${b.produto.codigo || ''}`.toLowerCase().includes(term)) return false;
          return true;
        });

        if (filtered.length === 0) {
          gridEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Nenhum produto encontrado com esses filtros.</div>`;
        } else {
          gridEl.innerHTML = filtered.map((b) => {
            const p = b.produto;
            const badge = b.abaixoMinimo
              ? renderStatusPill('red', `⚠️ ABAIXO DO MÍNIMO (Mín: ${formatNumber(b.estoqueMinimo)})`)
              : b.estoqueMinimo > 0
                ? renderStatusPill('green', `🟢 OK (Mín: ${formatNumber(b.estoqueMinimo)})`)
                : renderStatusPill('gray', 'Sem mínimo definido');

            return `
              <div class="board-card" style="${b.abaixoMinimo ? 'border-color:#FCA5A5;' : ''}">
                <div style="display:flex;gap:12px;align-items:center;">
                  <img src="${productPhotoSrc(p.foto)}" alt="" style="width:74px;height:74px;object-fit:contain;border-radius:10px;border:1px solid var(--border);background:var(--surface-alt);flex-shrink:0;" />
                  <div style="flex:1;min-width:0;">
                    <div class="fw-800" style="font-size:1.02rem;">${escapeHtml(p.nome)}</div>
                    <div class="text-muted" style="font-size:0.78rem;font-weight:700;">${SECTOR_LABELS[p.setor]} • ${escapeHtml(p.unidade || 'UN')}</div>
                    <div style="margin-top:4px;">${badge}</div>
                  </div>
                </div>

                <div class="board-metrics">
                  <div class="metric-item">
                    <span class="metric-num" style="color:var(--green);">${formatNumber(b.totalEntradas)}</span>
                    <span class="metric-lbl">entradas</span>
                  </div>
                  <div class="metric-item">
                    <span class="metric-num" style="color:var(--amber);">${formatNumber(b.totalSaidas)}</span>
                    <span class="metric-lbl">saídas</span>
                  </div>
                  <div class="metric-item">
                    <span class="metric-num" style="color:${b.saldo <= 0 ? 'var(--red)' : 'var(--blue)'};">${formatNumber(b.saldo)}</span>
                    <span class="metric-lbl">saldo atual</span>
                  </div>
                </div>

                ${canExit ? `
                  <button type="button" class="btn btn-outline btn-sm btn-exit-prod" data-id="${p.id}">
                    ➖ Registrar Saída
                  </button>
                ` : ''}
              </div>
            `;
          }).join('');

          gridEl.querySelectorAll('.btn-exit-prod').forEach((btn) => {
            btn.addEventListener('click', () => openExitModal(btn.dataset.id));
          });
        }

        const recentExits = (db.saidas || []).slice(0, 20);
        if (recentExits.length === 0) {
          exitsEl.innerHTML = `<div class="empty-state">Nenhuma saída / carregamento registrado ainda.</div>`;
        } else {
          exitsEl.innerHTML = recentExits.map((s) => {
            const p = prodMap.get(s.produtoId);
            const u = userMap.get(s.usuarioId)?.nome || 'Usuário';
            return `
              <div class="card row-between" style="padding:12px 14px;flex-wrap:wrap;gap:10px;">
                <div>
                  <div class="fw-800">${escapeHtml(p?.nome || 'Produto')} — <span style="color:var(--amber);">-${formatNumber(s.quantidade)} ${escapeHtml(p?.unidade || 'UN')}</span></div>
                  <div class="text-muted" style="font-size:0.82rem;font-weight:700;">
                    📅 ${formatDateBR(s.data)} ${s.hora} • ${escapeHtml(s.destino || '')}
                    ${s.numeroPedido ? ` • Pedido #${escapeHtml(s.numeroPedido)}` : ''} • Por: ${escapeHtml(u)}
                  </div>
                  ${s.motivo ? `<div style="font-size:0.8rem;color:var(--text-muted);">${escapeHtml(s.motivo)}</div>` : ''}
                </div>
                ${canExit ? `<button type="button" class="btn btn-outline btn-sm btn-del-exit" data-id="${s.id}" style="color:var(--red);border-color:#FCA5A5;">↩️ Estornar</button>` : ''}
              </div>
            `;
          }).join('');

          exitsEl.querySelectorAll('.btn-del-exit').forEach((btn) => {
            btn.addEventListener('click', () => {
              confirmDangerousAction({
                title: 'Estornar Saída',
                message: 'Deseja estornar esta saída e devolver a quantidade ao saldo do estoque?',
                confirmLabel: 'Sim, Estornar',
                onConfirm: async () => {
                  const res = await onMutate('DELETE_STOCK_EXIT', { saidaId: btn.dataset.id });
                  if (res.ok) showToast('↩️ Saída estornada!');
                  else showToast(res.error || 'Erro ao estornar', 'error');
                }
              });
            });
          });
        }
      }

      document.getElementById('stk-new-exit-btn')?.addEventListener('click', () => openExitModal());
      document.getElementById('stk-search')?.addEventListener('input', (e) => {
        searchText = e.target.value;
        renderStock();
      });
      document.querySelectorAll('#stk-filter-chips .chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#stk-filter-chips .chip').forEach((c) => c.classList.remove('active'));
          btn.classList.add('active');
          filterMode = btn.dataset.flt;
          renderStock();
        });
      });

      renderStock();
    }
  };
}
