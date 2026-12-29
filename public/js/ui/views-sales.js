import {
  escapeHtml,
  formatDateBR,
  formatNumber,
  getLocalDateStr,
  getLocalTimeStr,
  normalizeText,
  generateId
} from '../utils.js';
import {
  SECTORS,
  SECTOR_LABELS,
  SECTOR_SHORT,
  UNITS,
  TERM_SERVICES,
  computeStockBalances,
  computeSalesOrders,
  parseOrderScreenshotText,
  canAccessModule,
  canManageTerms,
  canDeleteTerm,
  canDeleteOrder,
  canUndoStockExit,
  getMarceneirosList,
  getMoveisFavoriteProducts,
  filterProductsWithWildcard,
  renderTermDocumentHtml
} from '../logic.js';
import {
  renderStatusPill,
  openModal,
  closeModal,
  showToast,
  confirmDangerousAction,
  compressImageFile,
  uploadOrKeepPhoto,
  productPhotoSrc
} from './components.js';

function prepareOcrImageSlices(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;

        // Mantém boa legibilidade mesmo em prints compridos (20+ itens) ou recortes estreitos
        let scale = 1;
        if (natW < 1500) {
          scale = Math.min(2.5, 1800 / Math.max(1, natW));
        } else if (natW > 2200) {
          scale = 2200 / natW;
        }
        const targetW = Math.round(natW * scale);
        const targetH = Math.round(natH * scale);

        const maxSliceH = 1100;
        const overlap = 150;
        const slices = [];

        const drawGrayscaleSlice = (srcY, sliceH) => {
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = sliceH;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, sliceH);
          ctx.drawImage(
            img,
            0, Math.round(srcY / scale), natW, Math.round(sliceH / scale),
            0, 0, targetW, sliceH
          );
          try {
            const imgData = ctx.getImageData(0, 0, targetW, sliceH);
            const d = imgData.data;
            for (let i = 0; i < d.length; i += 4) {
              // Escala de cinza com contraste suave para não apagar vírgulas finas (ex.: 4,0000)
              const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
              const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.12 + 128));
              d[i] = boosted;
              d[i + 1] = boosted;
              d[i + 2] = boosted;
            }
            ctx.putImageData(imgData, 0, 0);
          } catch {
            // Se o navegador restringir getImageData, usa imagem normal mesmo
          }
          return canvas.toDataURL('image/png');
        };

        if (targetH <= maxSliceH + 250) {
          slices.push(drawGrayscaleSlice(0, targetH));
        } else {
          let y = 0;
          while (y < targetH) {
            const h = Math.min(maxSliceH, targetH - y);
            slices.push(drawGrayscaleSlice(y, h));
            if (y + h >= targetH) break;
            y += maxSliceH - overlap;
          }
        }

        resolve(slices);
      };
      img.onerror = () => reject(new Error('Imagem inválida'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Erro ao ler imagem'));
    reader.readAsDataURL(file);
  });
}

function mergeOverlappingOcrLines(sliceTexts) {
  const merged = [];
  const recentWindow = [];

  for (const text of sliceTexts) {
    const lines = String(text || '').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const clean = lines[i].trim();
      if (!clean) continue;
      const key = normalizeText(clean);
      // Apenas nas primeiras linhas de fatias seguintes remove duplicatas causadas pela sobreposição
      if (i < 8 && merged.length > 0 && key.length >= 4 && recentWindow.includes(key)) {
        continue;
      }
      merged.push(clean);
      recentWindow.push(key);
      if (recentWindow.length > 12) recentWindow.shift();
    }
  }

  return merged.join('\n');
}

function openPrintCompareOverlay({ imageUrl, items, title = '👁️ Conferir Print × Termo', onApply }) {
  if (!imageUrl) {
    showToast('Nenhum print carregado para comparar.', 'warning');
    return;
  }

  document.getElementById('print-compare-overlay')?.remove();

  const workingItems = (items || []).map((it) => ({
    ...it,
    nomeProduto: String(it.nomeProduto || ''),
    quantidade: Number(it.quantidade) || 0,
    _checked: Boolean(it._checked)
  }));
  let zoomPct = 100;

  const overlay = document.createElement('div');
  overlay.id = 'print-compare-overlay';
  overlay.className = 'compare-backdrop';
  overlay.innerHTML = `
    <div class="compare-box" role="dialog" aria-modal="true" aria-label="Comparar print com termo">
      <div class="modal-header" style="margin-bottom:0;flex-shrink:0;">
        <h3 class="modal-title" style="font-size:1.05rem;">${escapeHtml(title)}</h3>
        <button type="button" class="btn btn-outline btn-sm" id="cmp-close-btn">✕</button>
      </div>

      <div class="compare-grid">
        <div class="compare-pane">
          <div class="compare-pane-head">
            <span>📸 Print Original</span>
            <div style="display:flex;align-items:center;gap:4px;">
              <button type="button" class="btn btn-outline btn-sm" id="cmp-zoom-out" title="Diminuir zoom" style="min-height:28px;padding:0 8px;">−</button>
              <span id="cmp-zoom-lbl" style="min-width:44px;text-align:center;font-size:0.78rem;">100%</span>
              <button type="button" class="btn btn-outline btn-sm" id="cmp-zoom-in" title="Aumentar zoom" style="min-height:28px;padding:0 8px;">+</button>
              <button type="button" class="btn btn-outline btn-sm" id="cmp-zoom-fit" title="Ajustar à tela" style="min-height:28px;padding:0 8px;font-size:0.74rem;">Ajustar</button>
            </div>
          </div>
          <div class="compare-img-stage">
            <img id="cmp-print-img" src="${escapeHtml(imageUrl)}" alt="Print do pedido" />
          </div>
        </div>

        <div class="compare-pane">
          <div class="compare-pane-head">
            <span id="cmp-items-lbl">📋 Itens do Termo (0)</span>
            <span id="cmp-checked-lbl" style="color:var(--green);font-size:0.78rem;">0 conferidos</span>
          </div>
          <div class="compare-items-scroll" id="cmp-items-list"></div>
          <div style="padding:8px;border-top:1px solid var(--border);background:var(--surface);">
            <button type="button" class="btn btn-outline btn-sm btn-block" id="cmp-add-row">+ Adicionar linha</button>
          </div>
        </div>
      </div>

      <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;flex-shrink:0;">
        <button type="button" class="btn btn-outline" id="cmp-cancel-btn">Fechar</button>
        <button type="button" class="btn btn-success" id="cmp-apply-btn" style="font-weight:800;">✅ Salvar Conferência</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const imgEl = overlay.querySelector('#cmp-print-img');
  const zoomLbl = overlay.querySelector('#cmp-zoom-lbl');
  const listEl = overlay.querySelector('#cmp-items-list');
  const itemsLbl = overlay.querySelector('#cmp-items-lbl');
  const checkedLbl = overlay.querySelector('#cmp-checked-lbl');

  const closeOverlay = () => {
    document.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') closeOverlay();
  };
  document.addEventListener('keydown', onKeyDown);

  const applyZoom = () => {
    if (!imgEl || !zoomLbl) return;
    zoomLbl.textContent = `${zoomPct}%`;
    if (zoomPct === 100) {
      imgEl.style.maxWidth = '100%';
      imgEl.style.width = 'auto';
    } else {
      imgEl.style.maxWidth = 'none';
      imgEl.style.width = `${zoomPct}%`;
    }
  };

  const updateCounters = () => {
    const total = workingItems.length;
    const checked = workingItems.filter((r) => r._checked).length;
    if (itemsLbl) itemsLbl.textContent = `📋 Itens do Termo (${total})`;
    if (checkedLbl) checkedLbl.textContent = `${checked}/${total} conferidos`;
  };

  const renderRows = () => {
    updateCounters();
    if (!listEl) return;
    if (workingItems.length === 0) {
      listEl.innerHTML = `<div class="empty-state" style="padding:14px;">Nenhum item na lista. Toque em "+ Adicionar linha".</div>`;
      return;
    }

    listEl.innerHTML = workingItems.map((row, idx) => `
      <div class="compare-row ${row._checked ? 'checked' : ''}" data-ridx="${idx}">
        <input type="checkbox" class="cmp-row-check" data-idx="${idx}" ${row._checked ? 'checked' : ''} title="Marcar como conferido" style="width:18px;height:18px;flex-shrink:0;cursor:pointer;accent-color:var(--green);" />
        <span class="text-muted" style="font-size:0.74rem;font-weight:800;min-width:18px;text-align:center;">${idx + 1}</span>
        <input type="text" class="input cmp-row-nome" data-idx="${idx}" value="${escapeHtml(row.nomeProduto)}" placeholder="Nome do produto" style="flex:1;min-height:36px;padding:4px 8px;font-size:0.86rem;" />
        <input type="number" min="0.01" step="any" class="input cmp-row-qty" data-idx="${idx}" value="${row.quantidade}" placeholder="Qtd" style="width:68px;min-height:36px;padding:4px 6px;text-align:center;font-weight:800;font-size:0.86rem;" />
        <button type="button" class="btn btn-danger btn-sm cmp-row-del" data-idx="${idx}" title="Remover item" style="min-height:36px;padding:0 8px;">🗑️</button>
      </div>
    `).join('');

    listEl.querySelectorAll('.cmp-row-check').forEach((chk) => {
      chk.addEventListener('change', () => {
        const idx = Number(chk.dataset.idx);
        workingItems[idx]._checked = chk.checked;
        chk.closest('.compare-row')?.classList.toggle('checked', chk.checked);
        updateCounters();
      });
    });

    listEl.querySelectorAll('.cmp-row-nome').forEach((inp) => {
      inp.addEventListener('input', () => {
        workingItems[Number(inp.dataset.idx)].nomeProduto = inp.value;
      });
    });

    listEl.querySelectorAll('.cmp-row-qty').forEach((inp) => {
      inp.addEventListener('input', () => {
        workingItems[Number(inp.dataset.idx)].quantidade = Number(inp.value) || 0;
      });
    });

    listEl.querySelectorAll('.cmp-row-del').forEach((btn) => {
      btn.addEventListener('click', () => {
        workingItems.splice(Number(btn.dataset.idx), 1);
        renderRows();
      });
    });
  };

  overlay.querySelector('#cmp-close-btn')?.addEventListener('click', closeOverlay);
  overlay.querySelector('#cmp-cancel-btn')?.addEventListener('click', closeOverlay);
  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) closeOverlay();
  });

  overlay.querySelector('#cmp-zoom-in')?.addEventListener('click', () => {
    zoomPct = Math.min(300, zoomPct + 25);
    applyZoom();
  });
  overlay.querySelector('#cmp-zoom-out')?.addEventListener('click', () => {
    zoomPct = Math.max(50, zoomPct - 25);
    applyZoom();
  });
  overlay.querySelector('#cmp-zoom-fit')?.addEventListener('click', () => {
    zoomPct = 100;
    applyZoom();
  });

  overlay.querySelector('#cmp-add-row')?.addEventListener('click', () => {
    workingItems.push({ nomeProduto: '', quantidade: 1, _checked: false });
    renderRows();
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  });

  overlay.querySelector('#cmp-apply-btn')?.addEventListener('click', () => {
    if (typeof onApply === 'function') {
      const cleaned = workingItems.map(({ _checked, ...rest }) => rest);
      onApply(cleaned);
    }
    closeOverlay();
  });

  renderRows();
}

function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Promise.resolve(ok);
  } catch {
    return Promise.resolve(false);
  }
}

export function buildOrderWhatsappText(order) {
  const statusLabel = order.orderStatus === 'PRONTO'
    ? 'PRONTO ✅'
    : order.orderStatus === 'PRODUZINDO'
      ? 'EM PRODUÇÃO 🟠'
      : 'AGUARDANDO PRODUÇÃO 🟡';

  const lines = [];
  lines.push(`*PEDIDO #${order.numeroPedido}*${order.cliente ? ` — ${order.cliente}` : ''}`);
  lines.push(`Status: *${statusLabel}*${order.atrasado ? ' (ATRASADO ⚠️)' : ''}`);
  if (order.prazo) lines.push(`Prazo: ${formatDateBR(order.prazo)}`);

  if (order.itensProgresso?.length > 0) {
    lines.push('');
    lines.push('*Itens:*');
    for (const it of order.itensProgresso) {
      const ico = it.itemStatus === 'PRONTO' ? '✅' : it.itemStatus === 'PRODUZINDO' ? '🟠' : '🟡';
      const srv = it.servico && it.servico !== 'Sem serviço' ? ` | Serviço: ${it.servico}` : '';
      const marc = it.marceneirosNomes?.length ? ` | Marceneiro(s): ${it.marceneirosNomes.join(', ')}` : '';
      lines.push(`${ico} ${it.nomeProduto} — ${formatNumber(it.qtdPronta)}/${formatNumber(it.quantidade)} ${it.unidade}${srv}${marc}`);
    }
  } else if (order.prodRecs?.length > 0) {
    lines.push('');
    lines.push(`Produzido: ${formatNumber(order.totalAproveitavel)} | Pronto: ${formatNumber(order.totalEntradas)}`);
    if (order.marceneiros?.length) {
      lines.push(`Marceneiro(s): ${order.marceneiros.join(', ')}`);
    }
  }

  return lines.join('\n');
}

function buildSingleTermCopyHtml(termo, copyNum, totalCopies) {
  return renderTermDocumentHtml(termo, { copyNum, totalCopies });
}

function buildTermSignatureUrl(termo) {
  if (!termo?.assinaturaToken) return '';
  const origin = typeof window !== 'undefined' && window.location ? window.location.origin : '';
  return `${origin}/assinar.html?t=${encodeURIComponent(termo.assinaturaToken)}`;
}

function buildTermWhatsappShareUrl(termo, signUrl) {
  let digits = String(termo?.telefone || '').replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }
  const msg = `Olá ${termo?.cliente || ''}, segue o Termo de Produção do Pedido #${termo?.numeroPedido || ''} para conferência e assinatura eletrônica:\n${signUrl}`;
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
}

export function openPrintTermView(termo, onClose) {
  const existing = document.getElementById('print-term-sheet');
  if (existing) existing.remove();

  let copies = 1;

  const overlay = document.createElement('div');
  overlay.id = 'print-term-sheet';
  overlay.className = 'print-term-overlay';

  const renderCopies = () => {
    const pageEl = overlay.querySelector('#pt-page');
    if (!pageEl) return;
    pageEl.className = `print-term-page print-term-compact-${copies}`;
    const parts = [];
    for (let i = 1; i <= copies; i++) {
      parts.push(buildSingleTermCopyHtml(termo, i, copies));
      if (i < copies) {
        parts.push(`<div class="print-term-cutline"><span>✂</span></div>`);
      }
    }
    pageEl.innerHTML = parts.join('');
    overlay.querySelectorAll('.pt-copies-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.copies) === copies);
    });
  };

  const canShareSignature = termo?.status !== 'CANCELADO' && Boolean(termo?.assinaturaToken);
  const isSigned = termo?.assinaturaCliente?.status === 'ASSINADO';

  overlay.innerHTML = `
    <div class="print-term-actions no-print">
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-right:auto;">
        <span style="color:#fff;font-size:0.84rem;font-weight:800;">Vias:</span>
        <button type="button" class="chip pt-copies-btn active" data-copies="1" style="min-height:34px;padding:4px 12px;">1 via</button>
        <button type="button" class="chip pt-copies-btn" data-copies="2" style="min-height:34px;padding:4px 12px;">2 vias</button>
        <button type="button" class="chip pt-copies-btn" data-copies="3" style="min-height:34px;padding:4px 12px;">3 vias</button>
      </div>
      ${canShareSignature ? `
        <button type="button" class="btn btn-outline btn-sm" id="pt-wa-sign" style="background:#ECFDF5;color:#166534;border-color:#86EFAC;">
          📲 ${isSigned ? 'Reenviar WhatsApp' : 'Enviar p/ Assinar'}
        </button>
        <button type="button" class="btn btn-outline btn-sm" id="pt-copy-sign" style="background:#fff;">
          🔗 Copiar Link
        </button>
      ` : ''}
      <button type="button" class="btn btn-primary btn-sm" id="pt-do-print">🖨️ IMPRIMIR / PDF</button>
      <button type="button" class="btn btn-outline btn-sm" id="pt-close" style="background:#fff;">✕ Fechar</button>
    </div>
    <div id="pt-page" class="print-term-page print-term-compact-1"></div>
  `;

  document.body.appendChild(overlay);
  document.body.classList.add('printing-term-active');
  renderCopies();

  const cleanup = () => {
    overlay.remove();
    document.body.classList.remove('printing-term-active');
    if (onClose) onClose();
  };

  overlay.querySelectorAll('.pt-copies-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      copies = Number(btn.dataset.copies) || 1;
      renderCopies();
    });
  });
  overlay.querySelector('#pt-wa-sign')?.addEventListener('click', () => {
    const signUrl = buildTermSignatureUrl(termo);
    window.open(buildTermWhatsappShareUrl(termo, signUrl), '_blank', 'noopener,noreferrer');
  });
  overlay.querySelector('#pt-copy-sign')?.addEventListener('click', async () => {
    const signUrl = buildTermSignatureUrl(termo);
    const ok = await copyTextToClipboard(signUrl);
    showToast(ok ? '🔗 Link de assinatura copiado!' : 'Não foi possível copiar o link.', ok ? 'success' : 'warning');
  });
  overlay.querySelector('#pt-close')?.addEventListener('click', cleanup);
  overlay.querySelector('#pt-do-print')?.addEventListener('click', () => window.print());
}

let persistedSalesUi = {
  userId: null,
  activeTab: null,
  editingTerm: null,
  draft: null
};

export function renderSalesView({ db, user, params = {}, onMutate }) {
  if (persistedSalesUi.userId !== user?.id) {
    persistedSalesUi = { userId: user?.id || null, activeTab: null, editingTerm: null, draft: null };
  }
  let activeTab = params.tab || persistedSalesUi.activeTab || 'estoque'; // 'estoque' | 'pedidos' | 'termos' | 'novo-termo'
  if (params.tab) {
    persistedSalesUi.activeTab = params.tab;
  }
  let stockFilter = 'ALL';
  let stockSearch = '';
  let orderFilter = 'ALL';
  let orderSearch = '';
  let termSearch = '';
  let editingTerm = persistedSalesUi.editingTerm || null;
  let draftPreloadItem = params.preloadItem || null;

  const canAccessSalesPanel = canAccessModule(user, 'vendedor');
  const canManage = canManageTerms(user);
  const canDeleteAnyTerm = canDeleteTerm(user);
  const canDeleteAnyOrder = canDeleteOrder(user);
  const canUndoExit = canUndoStockExit(user);
  if (!canAccessSalesPanel) {
    activeTab = 'termos';
  }
  const prodMap = new Map((db.produtos || []).map((p) => [p.id, p]));
  const userMap = new Map((db.usuarios || []).map((u) => [u.id, u]));
  const marceneiros = getMarceneirosList(db);

  function createEmptyItem(preload = null) {
    if (preload) {
      return {
        id: generateId('it'),
        produtoId: preload.produtoId || null,
        nomeProduto: preload.nomeProduto || '',
        setor: preload.setor || SECTORS.MARCENARIA,
        quantidade: preload.quantidade || 1,
        unidade: preload.unidade || 'UN',
        servico: '',
        observacao: '',
        marceneiroIds: []
      };
    }
    return {
      id: generateId('it'),
      produtoId: null,
      nomeProduto: '',
      setor: SECTORS.MARCENARIA,
      quantidade: 1,
      unidade: 'UN',
      servico: '',
      observacao: '',
      marceneiroIds: []
    };
  }

  return {
    html: `
      <div class="main-content">
        <div class="page-header no-print">
          <div>
            <h1 class="page-title">${canAccessSalesPanel ? '💼 PAINEL DO VENDEDOR' : '📝 TERMOS DE PRODUÇÃO'}</h1>
            <div class="page-date">${canAccessSalesPanel
              ? 'Estoque disponível, baixa de vendas, pedidos até PRONTO e termos de produção'
              : 'Pedidos emitidos para fabricação e impressão'}</div>
          </div>
          ${canManage ? `
            <button type="button" class="btn btn-primary btn-sm" id="sales-new-term-top">+ NOVO TERMO</button>
          ` : ''}
        </div>

        ${canAccessSalesPanel ? `
          <div class="chip-row no-print" id="sales-tabs">
            <button type="button" class="chip ${activeTab === 'estoque' ? 'active' : ''}" data-tab="estoque">📦 Estoque &amp; Vendas</button>
            <button type="button" class="chip ${activeTab === 'pedidos' ? 'active' : ''}" data-tab="pedidos">📋 Status dos Pedidos</button>
            <button type="button" class="chip ${activeTab === 'termos' ? 'active' : ''}" data-tab="termos">📝 Termos de Produção</button>
            ${canManage ? `
              <button type="button" class="chip ${activeTab === 'novo-termo' ? 'active' : ''}" data-tab="novo-termo">➕ Novo Termo</button>
            ` : ''}
          </div>
        ` : ''}

        <div id="sales-body"></div>
      </div>
    `,
    mount: () => {
      const bodyEl = document.getElementById('sales-body');

      function setTab(nextTab) {
        activeTab = nextTab;
        persistedSalesUi.activeTab = nextTab;
        document.querySelectorAll('#sales-tabs .chip').forEach((c) => {
          c.classList.toggle('active', c.dataset.tab === nextTab);
        });
        renderBody();
      }

      document.querySelectorAll('#sales-tabs .chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.dataset.tab === 'novo-termo') {
            editingTerm = null;
            persistedSalesUi.editingTerm = null;
            persistedSalesUi.draft = null;
          }
          setTab(btn.dataset.tab);
        });
      });

      document.getElementById('sales-new-term-top')?.addEventListener('click', () => {
        editingTerm = null;
        persistedSalesUi.editingTerm = null;
        draftPreloadItem = null;
        persistedSalesUi.draft = null;
        setTab('novo-termo');
      });

      function openSellModal(balanceItem) {
        const prod = balanceItem.produto;
        const maxQty = Math.max(0, Number(balanceItem.saldo) || 0);
        if (maxQty <= 0) {
          showToast('Produto sem saldo disponível em estoque.', 'warning');
          return;
        }
        openModal({
          title: `💰 Marcar Vendido: ${prod.nome}`,
          bodyHtml: `
            <div style="background:var(--surface-alt);border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:14px;">
              <div class="row-between">
                <span class="fw-800">${escapeHtml(prod.nome)}</span>
                <span class="status-pill status-green">Disponível: ${formatNumber(maxQty)} ${escapeHtml(prod.unidade || 'UN')}</span>
              </div>
              <div class="text-muted" style="font-size:0.82rem;font-weight:700;margin-top:4px;">
                Ao confirmar, a quantidade será baixada automaticamente do estoque e enviada para o histórico.
              </div>
            </div>
            <form id="sell-stock-form">
              <div class="field">
                <label for="sell-qty">Quantidade Vendida (${escapeHtml(prod.unidade || 'UN')})</label>
                <input id="sell-qty" type="number" min="0.01" max="${maxQty}" step="any" inputmode="decimal" class="input input-qty" required placeholder="Ex: 5" autofocus />
                <div class="qty-presets" style="justify-content:flex-start;margin-top:6px;">
                  ${[1, 2, 5, 10].filter((n) => n <= maxQty).map((n) => `<button type="button" class="chip sell-preset" data-q="${n}">${n}</button>`).join('')}
                  <button type="button" class="chip sell-preset" data-q="${maxQty}">Tudo (${formatNumber(maxQty)})</button>
                </div>
              </div>
              <div class="grid-2">
                <div class="field">
                  <label for="sell-cliente">Cliente / Destino (opcional)</label>
                  <input id="sell-cliente" type="text" class="input" placeholder="Ex: MARIA" />
                </div>
                <div class="field">
                  <label for="sell-pedido">Nº Pedido (opcional)</label>
                  <input id="sell-pedido" type="text" class="input" placeholder="Ex: 116655" />
                </div>
              </div>
              <div class="field">
                <label for="sell-obs">Observação (opcional)</label>
                <input id="sell-obs" type="text" class="input" placeholder="Ex: Balcão / Retirada imediata" />
              </div>
              <button type="submit" class="btn btn-success btn-block btn-lg">💰 CONFIRMAR VENDA E DAR BAIXA</button>
            </form>
          `,
          onMount: () => {
            const qtyInp = document.getElementById('sell-qty');
            qtyInp?.focus();
            document.querySelectorAll('.sell-preset').forEach((b) => {
              b.addEventListener('click', () => {
                if (qtyInp) qtyInp.value = b.dataset.q;
              });
            });
            document.getElementById('sell-stock-form')?.addEventListener('submit', async (e) => {
              e.preventDefault();
              const qty = Number(qtyInp.value);
              if (!Number.isFinite(qty) || qty <= 0) {
                showToast('Informe uma quantidade válida.', 'warning');
                return;
              }
              if (qty > maxQty) {
                showToast(`Saldo insuficiente. Disponível: ${formatNumber(maxQty)} ${prod.unidade || 'UN'}.`, 'warning');
                return;
              }
              const cli = document.getElementById('sell-cliente').value.trim();
              const ped = document.getElementById('sell-pedido').value.trim();
              const obs = document.getElementById('sell-obs').value.trim();

              const res = await onMutate('REGISTER_STOCK_EXIT', {
                produtoId: prod.id,
                quantidade: qty,
                destino: cli ? `VENDA — ${cli}` : 'VENDA BALCÃO',
                numeroPedido: ped || null,
                motivo: obs || 'Marcado como vendido pelo vendedor',
                origem: 'venda',
                validarSaldo: true
              });

              if (res.ok) {
                closeModal();
                showToast(`✅ Vendido! ${formatNumber(qty)} ${prod.unidade || 'UN'} baixado(s) do estoque.`);
              } else {
                showToast(res.error || 'Erro ao dar baixa na venda', 'error');
              }
            });
          }
        });
      }

      function renderEstoqueTab() {
        const balances = computeStockBalances(db).filter((b) => b.produto.ativo !== false || b.saldo !== 0);
        const totalDisp = balances.filter((b) => b.saldo > 0).length;
        const totalSem = balances.filter((b) => b.saldo <= 0).length;
        const totalBaixo = balances.filter((b) => b.abaixoMinimo && b.saldo > 0).length;
        const totalUn = balances.reduce((acc, b) => acc + Math.max(0, b.saldo), 0);

        bodyEl.innerHTML = `
          <div class="kpi-grid" style="margin-bottom:14px;">
            <div class="kpi-card kpi-blue">
              <span class="kpi-label">Produtos Ativos</span>
              <span class="kpi-value">${balances.length}</span>
            </div>
            <div class="kpi-card kpi-green">
              <span class="kpi-label">Disponíveis</span>
              <span class="kpi-value">${totalDisp}</span>
            </div>
            <div class="kpi-card ${totalSem + totalBaixo > 0 ? 'kpi-orange' : 'kpi-green'}">
              <span class="kpi-label">Baixo / Zerado</span>
              <span class="kpi-value">${totalBaixo + totalSem}</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Saldo Total (un)</span>
              <span class="kpi-value">${formatNumber(totalUn)}</span>
            </div>
          </div>

          <div class="card" style="margin-bottom:12px;">
            <input id="sl-stk-search" type="search" class="input" placeholder="🔎 Buscar produto por nome ou código..." value="${escapeHtml(stockSearch)}" autocomplete="off" />
          </div>

          <div class="chip-row" id="sl-stk-chips">
            <button type="button" class="chip ${stockFilter === 'ALL' ? 'active' : ''}" data-f="ALL">Todos</button>
            <button type="button" class="chip ${stockFilter === 'DISPONIVEL' ? 'active' : ''}" data-f="DISPONIVEL">🟢 Disponíveis</button>
            <button type="button" class="chip ${stockFilter === 'ZERO_LOW' ? 'active' : ''}" data-f="ZERO_LOW">⚠️ Baixo / Zerado</button>
            <button type="button" class="chip ${stockFilter === SECTORS.PRE_MOLDADOS ? 'active' : ''}" data-f="${SECTORS.PRE_MOLDADOS}">🧱 Pré-Moldados</button>
            <button type="button" class="chip ${stockFilter === SECTORS.MARCENARIA ? 'active' : ''}" data-f="${SECTORS.MARCENARIA}">🪵 Marcenaria</button>
          </div>

          <div id="sl-stk-grid" class="grid-cards grid-cards-3" style="margin-bottom:22px;"></div>

          <div class="section-title">📜 Histórico de Vendas / Baixas</div>
          <div id="sl-sales-hist" class="stack"></div>
        `;

        const gridEl = document.getElementById('sl-stk-grid');
        const histEl = document.getElementById('sl-sales-hist');

        function drawGrid() {
          const rawQ = String(stockSearch || '').trim();
          const hasWildcard = rawQ.includes('%');
          const allowedMatchedIds = hasWildcard
            ? new Set(filterProductsWithWildcard(balances.map((b) => b.produto), rawQ, 500).map((p) => p.id))
            : null;
          const q = normalizeText(rawQ);
          const filtered = balances.filter((b) => {
            if (stockFilter === 'DISPONIVEL' && b.saldo <= 0) return false;
            if (stockFilter === 'ZERO_LOW' && !(b.saldo <= 0 || b.abaixoMinimo)) return false;
            if ((stockFilter === SECTORS.PRE_MOLDADOS || stockFilter === SECTORS.MARCENARIA) && b.produto.setor !== stockFilter) return false;
            if (allowedMatchedIds) return allowedMatchedIds.has(b.produto.id);
            if (q && !normalizeText(`${b.produto.nome} ${b.produto.codigo || ''} ${b.produto.descricao || ''}`).includes(q)) return false;
            return true;
          });

          if (filtered.length === 0) {
            gridEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Nenhum produto encontrado.</div>`;
            return;
          }

          gridEl.innerHTML = filtered.map((b) => {
            const p = b.produto;
            const statusPill = b.saldo <= 0
              ? renderStatusPill('red', '🔴 SEM ESTOQUE')
              : b.abaixoMinimo
                ? renderStatusPill('orange', `🟠 BAIXO (Mín: ${formatNumber(b.estoqueMinimo)})`)
                : renderStatusPill('green', '🟢 DISPONÍVEL');

            return `
              <div class="board-card" style="${b.saldo <= 0 ? 'border-color:#FCA5A5;' : ''}">
                <div style="display:flex;gap:12px;align-items:center;">
                  <img src="${productPhotoSrc(p.foto)}" alt="" style="width:74px;height:74px;object-fit:contain;border-radius:10px;border:1px solid var(--border);background:var(--surface-alt);flex-shrink:0;" />
                  <div style="flex:1;min-width:0;">
                    <div class="fw-800" style="font-size:1rem;">${escapeHtml(p.nome)}</div>
                    <div class="text-muted" style="font-size:0.78rem;font-weight:700;">
                      ${escapeHtml(SECTOR_SHORT[p.setor] || p.setor)}${p.codigo ? ` • ${escapeHtml(p.codigo)}` : ''} • ${escapeHtml(p.unidade || 'UN')}
                    </div>
                    <div style="margin-top:4px;">${statusPill}</div>
                  </div>
                </div>

                <div style="background:var(--surface-alt);border-radius:10px;padding:10px;display:flex;justify-content:space-between;align-items:center;">
                  <span class="text-muted" style="font-size:0.82rem;font-weight:700;">SALDO DISPONÍVEL</span>
                  <span style="font-size:1.45rem;font-weight:800;color:${b.saldo <= 0 ? 'var(--red)' : 'var(--blue)'};">
                    ${formatNumber(b.saldo)} <span style="font-size:0.85rem;">${escapeHtml(p.unidade || 'UN')}</span>
                  </span>
                </div>

                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  ${b.saldo > 0 ? `
                    <button type="button" class="btn btn-success btn-sm btn-sell-item" data-id="${p.id}" style="flex:1;">
                      💰 Marcar Vendido
                    </button>
                  ` : ''}
                  ${canManage ? `
                    <button type="button" class="btn btn-outline btn-sm btn-add-to-term" data-id="${p.id}" style="flex:1;">
                      📝 Termo de Prod.
                    </button>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('');

          gridEl.querySelectorAll('.btn-sell-item').forEach((btn) => {
            btn.addEventListener('click', () => {
              const found = balances.find((x) => x.produto.id === btn.dataset.id);
              if (found) openSellModal(found);
            });
          });

          gridEl.querySelectorAll('.btn-add-to-term').forEach((btn) => {
            btn.addEventListener('click', () => {
              const prod = prodMap.get(btn.dataset.id);
              if (!prod) return;
              editingTerm = null;
              persistedSalesUi.editingTerm = null;
              persistedSalesUi.draft = null;
              draftPreloadItem = {
                produtoId: prod.id,
                nomeProduto: prod.nome,
                setor: prod.setor,
                unidade: prod.unidade || 'UN',
                quantidade: 1
              };
              setTab('novo-termo');
            });
          });
        }

        function drawHistory() {
          const exits = (db.saidas || []).slice(0, 30);
          if (exits.length === 0) {
            histEl.innerHTML = `<div class="empty-state">Nenhuma venda / baixa registrada ainda.</div>`;
            return;
          }
          histEl.innerHTML = exits.map((s) => {
            const p = prodMap.get(s.produtoId);
            const u = s.usuarioNome || userMap.get(s.usuarioId)?.nome || 'Usuário';
            return `
              <div class="card row-between" style="padding:12px 14px;flex-wrap:wrap;gap:10px;">
                <div>
                  <div class="fw-800">
                    ${s.origem === 'venda' ? '💰 ' : '🚚 '}
                    ${escapeHtml(p?.nome || 'Produto')} —
                    <span style="color:var(--amber);">-${formatNumber(s.quantidade)} ${escapeHtml(p?.unidade || 'UN')}</span>
                  </div>
                  <div class="text-muted" style="font-size:0.82rem;font-weight:700;">
                    📅 ${formatDateBR(s.data)} ${escapeHtml(s.hora || '')} • ${escapeHtml(s.destino || '')}
                    ${s.numeroPedido ? ` • Pedido #${escapeHtml(s.numeroPedido)}` : ''} • Por: ${escapeHtml(u)}
                  </div>
                  ${s.motivo ? `<div style="font-size:0.8rem;color:var(--text-muted);">${escapeHtml(s.motivo)}</div>` : ''}
                </div>
                ${canUndoExit ? `
                  <button type="button" class="btn btn-outline btn-sm btn-undo-sale-exit" data-id="${s.id}" style="color:var(--red);border-color:#FCA5A5;">
                    ↩️ Estornar
                  </button>
                ` : ''}
              </div>
            `;
          }).join('');

          histEl.querySelectorAll('.btn-undo-sale-exit').forEach((btn) => {
            btn.addEventListener('click', () => {
              confirmDangerousAction({
                title: 'Estornar Baixa de Venda',
                message: 'Deseja estornar esta baixa e devolver a quantidade ao estoque disponível?',
                confirmLabel: 'Sim, Estornar',
                onConfirm: async () => {
                  const res = await onMutate('DELETE_STOCK_EXIT', { saidaId: btn.dataset.id });
                  if (res.ok) showToast('↩️ Baixa estornada e devolvida ao estoque!');
                  else showToast(res.error || 'Erro ao estornar', 'error');
                }
              });
            });
          });
        }

        document.getElementById('sl-stk-search')?.addEventListener('input', (e) => {
          stockSearch = e.target.value;
          drawGrid();
        });

        document.querySelectorAll('#sl-stk-chips .chip').forEach((btn) => {
          btn.addEventListener('click', () => {
            document.querySelectorAll('#sl-stk-chips .chip').forEach((c) => c.classList.remove('active'));
            btn.classList.add('active');
            stockFilter = btn.dataset.f;
            drawGrid();
          });
        });

        drawGrid();
        drawHistory();
      }

      function renderPedidosTab() {
        const allOrders = computeSalesOrders(db);
        const aguardando = allOrders.filter((o) => o.orderStatus === 'AGUARDANDO').length;
        const produzindo = allOrders.filter((o) => o.orderStatus === 'PRODUZINDO').length;
        const prontos = allOrders.filter((o) => o.orderStatus === 'PRONTO').length;
        const atrasados = allOrders.filter((o) => o.atrasado).length;

        bodyEl.innerHTML = `
          <div class="kpi-grid" style="margin-bottom:14px;">
            <div class="kpi-card">
              <span class="kpi-label">Aguardando</span>
              <span class="kpi-value">${aguardando}</span>
            </div>
            <div class="kpi-card kpi-orange">
              <span class="kpi-label">Produzindo</span>
              <span class="kpi-value">${produzindo}</span>
            </div>
            <div class="kpi-card kpi-blue">
              <span class="kpi-label">Prontos</span>
              <span class="kpi-value">${prontos}</span>
            </div>
            <div class="kpi-card ${atrasados > 0 ? 'kpi-red' : 'kpi-green'}">
              <span class="kpi-label">Atrasados</span>
              <span class="kpi-value">${atrasados}</span>
            </div>
          </div>

          <div class="card" style="margin-bottom:12px;">
            <input id="sl-ord-search" type="search" class="input" placeholder="🔎 Buscar por nº do pedido, cliente ou produto..." value="${escapeHtml(orderSearch)}" autocomplete="off" />
          </div>

          <div class="chip-row" id="sl-ord-chips">
            <button type="button" class="chip ${orderFilter === 'ALL' ? 'active' : ''}" data-st="ALL">Todos (${allOrders.length})</button>
            <button type="button" class="chip ${orderFilter === 'AGUARDANDO' ? 'active' : ''}" data-st="AGUARDANDO">🟡 Aguardando</button>
            <button type="button" class="chip ${orderFilter === 'PRODUZINDO' ? 'active' : ''}" data-st="PRODUZINDO">🟠 Produzindo</button>
            <button type="button" class="chip ${orderFilter === 'PRONTO' ? 'active' : ''}" data-st="PRONTO">🔵 Prontos</button>
            <button type="button" class="chip ${orderFilter === 'ATRASADO' ? 'active' : ''}" data-st="ATRASADO">🔴 Atrasados</button>
          </div>

          <div id="sl-ord-list" class="grid-cards"></div>
        `;

        const listEl = document.getElementById('sl-ord-list');

        function drawOrders() {
          const q = normalizeText(orderSearch);
          const filtered = allOrders.filter((o) => {
            if (orderFilter === 'ATRASADO' && !o.atrasado) return false;
            if (orderFilter !== 'ALL' && orderFilter !== 'ATRASADO' && o.orderStatus !== orderFilter) return false;
            if (q) {
              const itemsText = o.itensProgresso.map((it) => `${it.nomeProduto} ${it.servico || ''}`).join(' ');
              const prodsText = o.prodRecs.map((r) => prodMap.get(r.produtoId)?.nome || r.produtoTemp?.nome || '').join(' ');
              const hay = `${o.numeroPedido} ${o.cliente} ${itemsText} ${prodsText} ${o.marceneiros.join(' ')}`;
              if (!normalizeText(hay).includes(q)) return false;
            }
            return true;
          });

          if (filtered.length === 0) {
            listEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Nenhum pedido encontrado com esses filtros.</div>`;
            return;
          }

          listEl.innerHTML = filtered.map((o) => {
            const tone = o.orderStatus === 'PRONTO' ? 'blue' : o.orderStatus === 'PRODUZINDO' ? 'orange' : 'amber';
            const badge = o.orderStatus === 'PRONTO'
              ? '🔵 PRONTO'
              : o.orderStatus === 'PRODUZINDO'
                ? '🟠 PRODUZINDO'
                : '🟡 AGUARDANDO';

            return `
              <div class="board-card" style="${o.atrasado ? 'border-color:#FCA5A5;' : ''}">
                <div class="row-between" style="align-items:flex-start;gap:8px;">
                  <div>
                    <div class="fw-800" style="font-size:1.18rem;color:var(--blue);">
                      Pedido #${escapeHtml(o.numeroPedido)}${o.cliente ? ` — ${escapeHtml(o.cliente)}` : ''}
                    </div>
                    <div class="text-muted" style="font-size:0.8rem;font-weight:700;margin-top:2px;">
                      ${o.setores.map((s) => SECTOR_SHORT[s] || s).join(' • ')}
                      ${o.prazo ? ` • Prazo: <strong>${formatDateBR(o.prazo)}</strong>` : ''}
                    </div>
                  </div>
                  <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
                    ${renderStatusPill(tone, badge)}
                    ${o.atrasado ? renderStatusPill('red', '🔴 ATRASADO') : ''}
                  </div>
                </div>

                ${o.marceneiros.length > 0 ? `
                  <div style="font-size:0.82rem;font-weight:700;color:var(--text);">
                    🪚 Marceneiro(s): <strong>${escapeHtml(o.marceneiros.join(', '))}</strong>
                  </div>
                ` : ''}

                ${o.itensProgresso.length > 0 ? `
                  <div class="stack" style="gap:6px;">
                    ${o.itensProgresso.map((it) => `
                      <div style="padding:8px 10px;background:var(--surface-alt);border-radius:8px;font-size:0.85rem;font-weight:700;">
                        <div class="row-between">
                          <span>${escapeHtml(it.nomeProduto)}</span>
                          <span style="white-space:nowrap;">
                            ${formatNumber(it.qtdPronta)} / ${formatNumber(it.quantidade)} ${escapeHtml(it.unidade || 'UN')}
                            ${it.itemStatus === 'PRONTO' ? '🔵' : it.itemStatus === 'PRODUZINDO' ? '🟠' : '🟡'}
                          </span>
                        </div>
                        ${it.servico && it.servico !== 'Sem serviço' ? `<div class="text-muted" style="font-size:0.78rem;margin-top:2px;">🔧 Serviço: ${escapeHtml(it.servico)}</div>` : ''}
                        ${it.observacao ? `<div class="text-muted" style="font-size:0.78rem;">📝 ${escapeHtml(it.observacao)}</div>` : ''}
                        ${it.marceneirosNomes?.length ? `<div class="text-muted" style="font-size:0.78rem;">🪚 ${escapeHtml(it.marceneirosNomes.join(', '))}</div>` : ''}
                      </div>
                    `).join('')}
                  </div>
                ` : `
                  <div class="board-metrics">
                    <div class="metric-item"><span class="metric-num">${formatNumber(o.totalProduzida)}</span><span class="metric-lbl">produzidas</span></div>
                    <div class="metric-item"><span class="metric-num" style="color:${o.totalQuebrada > 0 ? 'var(--amber)' : 'inherit'};">${formatNumber(o.totalQuebrada)}</span><span class="metric-lbl">quebradas</span></div>
                    <div class="metric-item"><span class="metric-num" style="color:var(--green);">${formatNumber(o.totalEntradas)}</span><span class="metric-lbl">prontas</span></div>
                  </div>
                `}

                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
                  <button type="button" class="btn btn-outline btn-sm btn-copy-ord-wa" data-num="${escapeHtml(o.numeroPedido)}" style="flex:1;">
                    📲 Copiar p/ WhatsApp
                  </button>
                  ${o.termo ? `
                    <button type="button" class="btn btn-primary btn-sm btn-print-ord-term" data-num="${escapeHtml(o.numeroPedido)}" style="flex:1;">
                      🖨️ Ver / Imprimir Termo
                    </button>
                  ` : ''}
                  ${canDeleteAnyOrder ? `
                    <button type="button" class="btn btn-danger btn-sm btn-del-sales-ord" data-num="${escapeHtml(o.numeroPedido)}" data-cli="${escapeHtml(o.cliente || '')}">
                      🗑️ Excluir
                    </button>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('');

          listEl.querySelectorAll('.btn-copy-ord-wa').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const ord = allOrders.find((o) => o.numeroPedido === btn.dataset.num);
              if (!ord) return;
              const ok = await copyTextToClipboard(buildOrderWhatsappText(ord));
              showToast(ok ? '📲 Status copiado! Cole no WhatsApp.' : 'Não foi possível copiar.', ok ? 'success' : 'warning');
            });
          });

          listEl.querySelectorAll('.btn-print-ord-term').forEach((btn) => {
            btn.addEventListener('click', () => {
              const ord = allOrders.find((o) => o.numeroPedido === btn.dataset.num);
              if (ord?.termo) openPrintTermView(ord.termo);
            });
          });

          listEl.querySelectorAll('.btn-del-sales-ord').forEach((btn) => {
            btn.addEventListener('click', () => {
              const num = btn.dataset.num;
              const cli = btn.dataset.cli;
              confirmDangerousAction({
                title: `Excluir Pedido #${num}`,
                message: `Deseja excluir definitivamente o Pedido #${num}${cli ? ` (${cli})` : ''}? Isso removerá termos de produção e lançamentos vinculados a este pedido.`,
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

        document.getElementById('sl-ord-search')?.addEventListener('input', (e) => {
          orderSearch = e.target.value;
          drawOrders();
        });

        document.querySelectorAll('#sl-ord-chips .chip').forEach((btn) => {
          btn.addEventListener('click', () => {
            document.querySelectorAll('#sl-ord-chips .chip').forEach((c) => c.classList.remove('active'));
            btn.classList.add('active');
            orderFilter = btn.dataset.st;
            drawOrders();
          });
        });

        drawOrders();
      }

      function renderTermosListTab() {
        const allTerms = (db.termosProducao || []).slice();
        bodyEl.innerHTML = `
          <div class="card" style="margin-bottom:12px;">
            <input id="sl-trm-search" type="search" class="input" placeholder="🔎 Buscar termo por cliente, pedido ou produto..." value="${escapeHtml(termSearch)}" autocomplete="off" />
          </div>
          <div id="sl-trm-list" class="grid-cards"></div>
        `;

        const listEl = document.getElementById('sl-trm-list');

        function drawTerms() {
          const q = normalizeText(termSearch);
          const filtered = allTerms.filter((t) => {
            if (!q) return true;
            const itensTxt = (t.itens || []).map((i) => `${i.nomeProduto} ${i.servico || ''}`).join(' ');
            return normalizeText(`${t.numeroPedido} ${t.cliente} ${itensTxt}`).includes(q);
          });

          if (filtered.length === 0) {
            listEl.innerHTML = `
              <div class="empty-state" style="grid-column:1/-1;">
                Nenhum termo de produção cadastrado ainda.
                ${canManage ? '<br/>Toque em <strong>+ NOVO TERMO</strong> para criar o primeiro.' : ''}
              </div>
            `;
            return;
          }

          listEl.innerHTML = filtered.map((t) => {
            const canceled = t.status === 'CANCELADO';
            const sig = t.assinaturaCliente || {};
            const isSigned = sig.status === 'ASSINADO' && Boolean(sig.imagemUrl);
            const signedWhen = isSigned && sig.assinadoEm
              ? new Date(sig.assinadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
              : '';
            return `
              <div class="board-card" style="${canceled ? 'opacity:0.65;' : ''}">
                <div class="row-between" style="align-items:flex-start;gap:8px;">
                  <div>
                    <div class="fw-800" style="font-size:1.1rem;color:var(--blue);">
                      Pedido #${escapeHtml(t.numeroPedido)} — ${escapeHtml(t.cliente)}
                    </div>
                    <div class="text-muted" style="font-size:0.8rem;font-weight:700;">
                      Prazo: <strong>${formatDateBR(t.prazo)}</strong> • Por: ${escapeHtml(t.vendedorNome || 'Vendedor')}
                    </div>
                  </div>
                  <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
                    ${canceled ? renderStatusPill('red', 'CANCELADO') : renderStatusPill('blue', 'ABERTO')}
                    ${!canceled ? (
                      isSigned
                        ? renderStatusPill('green', '✍️ ASSINADO')
                        : renderStatusPill('yellow', '⏳ AGUARD. ASSINATURA')
                    ) : ''}
                  </div>
                </div>

                ${isSigned ? `
                  <div style="display:flex;align-items:center;gap:10px;padding:6px 10px;border-radius:8px;background:#F0FDF4;border:1px solid #BBF7D0;font-size:0.8rem;font-weight:700;color:#166534;">
                    <img src="${escapeHtml(sig.imagemUrl)}" alt="Assinatura" style="height:30px;max-width:90px;object-fit:contain;background:#fff;border:1px solid #DCFCE7;border-radius:4px;padding:2px;" />
                    <div>
                      <div>Assinado por: ${escapeHtml(sig.nomeAssinante || t.cliente)}</div>
                      ${signedWhen ? `<div style="font-size:0.75rem;color:#15803D;">Em ${escapeHtml(signedWhen)}</div>` : ''}
                    </div>
                  </div>
                ` : ''}

                <div class="stack" style="gap:5px;">
                  ${(t.itens || []).map((it) => `
                    <div style="padding:6px 8px;background:var(--surface-alt);border-radius:8px;font-size:0.84rem;font-weight:700;">
                      <div class="row-between">
                        <span>${escapeHtml(it.nomeProduto)} (${escapeHtml(SECTOR_SHORT[it.setor] || it.setor)})</span>
                        <span>${formatNumber(it.quantidade)} ${escapeHtml(it.unidade || 'UN')}</span>
                      </div>
                      ${it.servico && it.servico !== 'Sem serviço' ? `<div class="text-muted" style="font-size:0.78rem;">🔧 ${escapeHtml(it.servico)}</div>` : ''}
                      ${it.marceneirosNomes?.length ? `<div class="text-muted" style="font-size:0.78rem;">🪚 ${escapeHtml(it.marceneirosNomes.join(', '))}</div>` : ''}
                    </div>
                  `).join('')}
                </div>

                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
                  <button type="button" class="btn btn-primary btn-sm btn-print-trm" data-id="${t.id}" style="flex:1;">
                    🖨️ Imprimir / PDF
                  </button>
                  ${!canceled ? `
                    <button type="button" class="btn btn-outline btn-sm btn-wa-sign-trm" data-id="${t.id}" style="color:#166534;border-color:#86EFAC;background:#ECFDF5;">
                      📲 ${isSigned ? 'Reenviar' : 'Enviar p/ Assinar'}
                    </button>
                    <button type="button" class="btn btn-outline btn-sm btn-copy-sign-trm" data-id="${t.id}">
                      🔗 ${isSigned ? 'Link Assinado' : 'Copiar Link'}
                    </button>
                  ` : ''}
                  ${canManage && !canceled && isSigned ? `
                    <button type="button" class="btn btn-outline btn-sm btn-reset-sign-trm" data-id="${t.id}">🔄 Nova Assinatura</button>
                  ` : ''}
                  ${canManage && !canceled ? `
                    <button type="button" class="btn btn-outline btn-sm btn-edit-trm" data-id="${t.id}">✏️ Editar</button>
                    <button type="button" class="btn btn-outline btn-sm btn-cancel-trm" data-id="${t.id}" style="color:var(--red);border-color:#FCA5A5;">Cancelar</button>
                  ` : ''}
                  ${canDeleteAnyTerm ? `
                    <button type="button" class="btn btn-danger btn-sm btn-del-trm" data-id="${t.id}">🗑️ Excluir</button>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('');

          const ensureTermWithToken = async (termo) => {
            if (!termo) return null;
            const res = await onMutate('ENSURE_TERM_SIGNATURE_TOKEN', { termoId: termo.id }, { waitForSync: true });
            if (!res.ok || !res.termo) {
              showToast(res.error || 'Não foi possível gerar o link deste termo.', 'error');
              return null;
            }
            if (res.syncOk === false) {
              showToast('⚠️ Sem conexão com o servidor agora. O link funcionará quando sincronizar.', 'warning', 4500);
            }
            return res.termo;
          };

          listEl.querySelectorAll('.btn-print-trm').forEach((btn) => {
            btn.addEventListener('click', () => {
              const found = allTerms.find((t) => t.id === btn.dataset.id);
              if (found) openPrintTermView(found);
            });
          });

          listEl.querySelectorAll('.btn-wa-sign-trm').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const found = allTerms.find((t) => t.id === btn.dataset.id);
              const ensured = await ensureTermWithToken(found);
              if (!ensured) return;
              const signUrl = buildTermSignatureUrl(ensured);
              window.open(buildTermWhatsappShareUrl(ensured, signUrl), '_blank', 'noopener,noreferrer');
            });
          });

          listEl.querySelectorAll('.btn-copy-sign-trm').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const found = allTerms.find((t) => t.id === btn.dataset.id);
              const ensured = await ensureTermWithToken(found);
              if (!ensured) return;
              const signUrl = buildTermSignatureUrl(ensured);
              const ok = await copyTextToClipboard(signUrl);
              showToast(ok ? '🔗 Link de assinatura copiado!' : 'Não foi possível copiar o link.', ok ? 'success' : 'warning');
            });
          });

          listEl.querySelectorAll('.btn-reset-sign-trm').forEach((btn) => {
            btn.addEventListener('click', () => {
              const found = allTerms.find((t) => t.id === btn.dataset.id);
              confirmDangerousAction({
                title: 'Solicitar Nova Assinatura',
                message: `Deseja invalidar a assinatura atual do Pedido #${found?.numeroPedido || ''} (${found?.cliente || ''}) e gerar um novo link para assinar novamente?`,
                confirmLabel: 'Gerar Novo Link',
                onConfirm: async () => {
                  const res = await onMutate('RESET_TERM_SIGNATURE', { termoId: btn.dataset.id }, { waitForSync: true });
                  if (res.ok) showToast('🔄 Novo link de assinatura gerado!');
                  else showToast(res.error || 'Erro ao gerar novo link', 'error');
                }
              });
            });
          });

          listEl.querySelectorAll('.btn-edit-trm').forEach((btn) => {
            btn.addEventListener('click', () => {
              const found = allTerms.find((t) => t.id === btn.dataset.id);
              if (found) {
                editingTerm = found;
                persistedSalesUi.editingTerm = found;
                persistedSalesUi.draft = null;
                draftPreloadItem = null;
                setTab('novo-termo');
              }
            });
          });

          listEl.querySelectorAll('.btn-cancel-trm').forEach((btn) => {
            btn.addEventListener('click', () => {
              confirmDangerousAction({
                title: 'Cancelar Termo de Produção',
                message: 'Deseja cancelar este termo? Ele continuará visível no histórico de auditoria.',
                confirmLabel: 'Sim, Cancelar',
                onConfirm: async () => {
                  const res = await onMutate('CANCEL_PRODUCTION_TERM', { termoId: btn.dataset.id });
                  if (res.ok) showToast('Termo cancelado.');
                  else showToast(res.error || 'Erro ao cancelar', 'error');
                }
              });
            });
          });

          listEl.querySelectorAll('.btn-del-trm').forEach((btn) => {
            btn.addEventListener('click', () => {
              const found = allTerms.find((t) => t.id === btn.dataset.id);
              confirmDangerousAction({
                title: 'Excluir Termo Definitivamente',
                message: `Deseja excluir permanentemente o Termo do Pedido #${found?.numeroPedido || ''} (${found?.cliente || ''})? Esta ação removerá o termo da lista.`,
                confirmLabel: 'Excluir Definitivamente',
                onConfirm: async () => {
                  const res = await onMutate('DELETE_PRODUCTION_TERM', {
                    termoId: btn.dataset.id,
                    motivo: 'Excluído pelo Administrador'
                  });
                  if (res.ok) showToast('🗑️ Termo excluído definitivamente!');
                  else showToast(res.error || 'Erro ao excluir termo', 'error');
                }
              });
            });
          });
        }

        document.getElementById('sl-trm-search')?.addEventListener('input', (e) => {
          termSearch = e.target.value;
          drawTerms();
        });

        drawTerms();
      }

      function renderTermFormTab() {
        const activeProducts = (db.produtos || []).filter((p) => p.ativo !== false);
        const targetDraftKey = editingTerm?.id || 'new';

        if (!persistedSalesUi.draft || persistedSalesUi.draft.key !== targetDraftKey || draftPreloadItem) {
          persistedSalesUi.draft = {
            key: targetDraftKey,
            formCliente: editingTerm?.cliente || '',
            formPedido: editingTerm?.numeroPedido || '',
            formPrazo: editingTerm?.prazo || getLocalDateStr(),
            formTelefone: editingTerm?.telefone || '',
            formObs: editingTerm?.observacoes || '',
            draftItems: editingTerm
              ? (editingTerm.itens || []).map((it) => ({ ...it, marceneiroIds: [...(it.marceneiroIds || [])] }))
              : [],
            builder: createEmptyItem(draftPreloadItem),
            editingItemIdx: null,
            moveisOpen: false,
            printPreviewUrl: '',
            batchServiceText: '',
            selectedItemIds: []
          };
          draftPreloadItem = null;
        }

        const draft = persistedSalesUi.draft;

        const clearDraftPrintUrl = () => {
          if (draft.printPreviewUrl && draft.printPreviewUrl.startsWith('blob:')) {
            try { URL.revokeObjectURL(draft.printPreviewUrl); } catch {}
          }
          draft.printPreviewUrl = '';
        };

        const setDraftPrintFile = (file) => {
          if (!file) return '';
          clearDraftPrintUrl();
          try {
            draft.printPreviewUrl = URL.createObjectURL(file);
          } catch {
            draft.printPreviewUrl = '';
          }
          return draft.printPreviewUrl;
        };

        function drawForm(focusSelector = null) {
          const customTags = Array.isArray(db.config?.servicosPersonalizados) ? db.config.servicosPersonalizados : [];
          const allServiceTags = [
            ...TERM_SERVICES.map((label) => ({ label, isCustom: false })),
            ...customTags.map((label) => ({ label, isCustom: true }))
          ];
          const favMoveis = getMoveisFavoriteProducts(db);
          const curBuilder = draft.builder;
          const isCurFav = Boolean(
            String(curBuilder.nomeProduto || '').trim() &&
            favMoveis.some((f) => normalizeText(f.nomeProduto) === normalizeText(curBuilder.nomeProduto))
          );

          // Lista unificada para o popup de pesquisa (favoritos + produtos do catálogo, sem duplicar)
          const searchableProducts = [];
          const seenSearchKeys = new Set();
          for (const fav of favMoveis) {
            const k = normalizeText(fav.nomeProduto);
            if (!k || seenSearchKeys.has(k)) continue;
            seenSearchKeys.add(k);
            const catProd = fav.produtoId ? prodMap.get(fav.produtoId) : null;
            searchableProducts.push({
              id: fav.produtoId || null,
              nome: fav.nomeProduto,
              codigo: catProd?.codigo || '',
              unidade: fav.unidade || catProd?.unidade || 'UN',
              setor: fav.setor || catProd?.setor || SECTORS.MARCENARIA,
              foto: fav.foto || catProd?.foto || '',
              favorito: true
            });
          }
          for (const p of activeProducts) {
            const k = normalizeText(p.nome);
            if (!k || seenSearchKeys.has(k)) continue;
            seenSearchKeys.add(k);
            searchableProducts.push({
              id: p.id,
              nome: p.nome,
              codigo: p.codigo || '',
              unidade: p.unidade || 'UN',
              setor: p.setor || SECTORS.MARCENARIA,
              foto: p.foto || '',
              favorito: Boolean(p.favorito)
            });
          }

          bodyEl.innerHTML = `
            <form id="term-form" class="card" style="max-width:780px;margin:0 auto;">
              <h2 style="margin:0 0 12px;font-size:1.18rem;font-weight:800;">
                ${editingTerm ? `✏️ Editar Termo — Pedido #${escapeHtml(editingTerm.numeroPedido)}` : '📝 Novo Termo de Produção'}
              </h2>

              <div class="grid-2">
                <div class="field">
                  <label for="trm-cliente">Nome do Cliente *</label>
                  <input id="trm-cliente" type="text" class="input" required value="${escapeHtml(draft.formCliente)}" placeholder="Ex: MARIA" />
                </div>
                <div class="field">
                  <label for="trm-pedido">Nº do Pedido *</label>
                  <input id="trm-pedido" type="text" class="input" required value="${escapeHtml(draft.formPedido)}" placeholder="Ex: 116655" />
                </div>
              </div>

              <div class="grid-2">
                <div class="field">
                  <label for="trm-prazo">Prazo de Entrega *</label>
                  <input id="trm-prazo" type="date" class="input" required value="${escapeHtml(draft.formPrazo)}" />
                </div>
                <div class="field">
                  <label for="trm-tel">Telefone (opcional)</label>
                  <input id="trm-tel" type="text" class="input" value="${escapeHtml(draft.formTelefone)}" placeholder="Ex: (31) 99999-9999" />
                </div>
              </div>

              <div style="margin:6px 0 12px;">
                <div class="grid-2" style="gap:8px;">
                  <label class="btn btn-soft-blue btn-sm" style="cursor:pointer;">
                    📸 PRINT DO PEDIDO
                    <input id="trm-import-print" type="file" accept="image/*" style="display:none;" />
                  </label>
                  <button type="button" class="btn btn-outline btn-sm" id="trm-paste-btn">
                    📋 COLAR (CTRL+V)
                  </button>
                </div>
                ${draft.printPreviewUrl ? `
                  <button type="button" class="btn btn-soft-amber btn-sm btn-block" id="trm-compare-print-btn" style="margin-top:8px;">
                    👁️ Conferir Print × Termo
                  </button>
                ` : ''}
                <div class="text-muted" style="font-size:0.76rem;font-weight:600;text-align:center;margin-top:4px;">
                  Envie um print ou cole (Ctrl+V) texto/imagem — os itens vão direto para a lista abaixo.
                </div>
              </div>

              <!-- PAINEL ÚNICO: ADICIONAR PRODUTO À LISTA -->
              <div class="card" style="background:var(--surface-alt);padding:12px;margin-bottom:14px;border:1.5px solid var(--border);overflow:visible;">
                <div class="row-between" style="margin-bottom:10px;">
                  <span class="fw-800" style="font-size:0.98rem;color:var(--blue);">
                    ${draft.editingItemIdx !== null ? `✏️ Editando Item #${draft.editingItemIdx + 1} da Lista` : '➕ Adicionar Produto à Lista'}
                  </span>
                  ${draft.editingItemIdx !== null ? `
                    <button type="button" class="btn btn-outline btn-sm" id="trm-cancel-item-edit">Cancelar edição</button>
                  ` : ''}
                </div>

                <!-- CAMPO ÚNICO DE PESQUISA DE PRODUTO NO TOPO (COM POPUP E FILTRO %) -->
                <div class="field" id="trm-prod-search-wrap" style="margin-bottom:10px;position:relative;">
                  <label for="trm-bld-nome">🔎 Buscar / Nome do Produto <span style="font-weight:600;color:var(--text-muted);">(use <strong>%</strong> p/ filtrar, ex: <code>porta%80</code>)</span></label>
                  <div style="display:flex;gap:6px;align-items:stretch;">
                    <input id="trm-bld-nome" type="search" class="input" autocomplete="off" value="${escapeHtml(curBuilder.nomeProduto)}" placeholder="Digite para pesquisar ou nome do produto (ex: porta%80)..." style="flex:1;" />
                    <button type="button" class="btn ${isCurFav ? 'btn-soft-amber' : 'btn-outline'} btn-sm" id="trm-bld-fav-toggle" title="${isCurFav ? 'Remover dos Favoritos (Móveis)' : 'Salvar nos Favoritos (Móveis)'}" style="white-space:nowrap;">
                      ${isCurFav ? '⭐ Favorito' : '☆ Favoritar'}
                    </button>
                  </div>
                  <div id="trm-prod-popup" class="prod-search-popup" style="display:none;"></div>
                </div>

                <!-- TAGS & MÓVEIS FAVORITOS -->
                <div class="field" style="margin-bottom:10px;">
                  <label>Tags (toque em 🪑 Móveis para abrir Produtos Favoritos)</label>
                  <div class="chip-row" style="margin-bottom:6px;">
                    ${allServiceTags.map(({ label, isCustom }) => {
                      const isMoveis = label === 'Móveis';
                      const active = curBuilder.servico === label || (isMoveis && draft.moveisOpen);
                      return `
                        <span style="display:inline-flex;align-items:center;gap:2px;">
                          <button type="button" class="chip trm-srv-chip ${active ? 'active' : ''}" data-srv="${escapeHtml(label)}" style="min-height:32px;padding:4px 10px;font-size:0.8rem;">
                            ${isMoveis ? `🪑 Móveis (${favMoveis.length})` : escapeHtml(label)}
                          </button>
                          ${isCustom ? `<button type="button" class="btn btn-outline btn-sm trm-del-srv-tag" data-tag="${escapeHtml(label)}" title="Excluir tag" style="min-height:26px;padding:0 6px;font-size:0.72rem;border-radius:999px;color:var(--red);border-color:#FCA5A5;">×</button>` : ''}
                        </span>
                      `;
                    }).join('')}
                  </div>

                  ${(draft.moveisOpen || curBuilder.servico === 'Móveis') ? `
                    <div id="trm-moveis-box" style="background:#fff;border:1.5px solid #BFDBFE;border-radius:12px;padding:10px;margin:8px 0;">
                      <div class="row-between" style="margin-bottom:8px;gap:8px;flex-wrap:wrap;">
                        <span class="fw-800" style="font-size:0.86rem;color:var(--blue);">
                          🪑 Móveis — Produtos Favoritos (${favMoveis.length})
                        </span>
                        <button type="button" class="btn btn-outline btn-sm" id="trm-close-moveis" style="min-height:26px;padding:2px 8px;font-size:0.75rem;">Ocultar</button>
                      </div>

                      ${favMoveis.length === 0 ? `
                        <div class="text-muted" style="font-size:0.82rem;font-weight:600;padding:4px 0 8px;">
                          Nenhum produto favorito em Móveis ainda. Pesquise ou digite um produto acima e toque em <strong>☆ Favoritar</strong> (ou adicione rápido aqui):
                        </div>
                      ` : `
                        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
                          ${favMoveis.map((fav) => `
                            <div style="display:inline-flex;align-items:center;gap:4px;background:#EFF6FF;border:1px solid #93C5FD;border-radius:999px;padding:3px 6px 3px 10px;">
                              <button type="button" class="trm-fav-fill" data-fav-id="${escapeHtml(fav.id)}" title="Carregar no formulário para ajustar Qtd" style="background:none;border:none;font-weight:800;font-size:0.8rem;color:#1E3A8A;cursor:pointer;padding:2px 0;">
                                ⭐ ${escapeHtml(fav.nomeProduto)} <span style="opacity:0.7;font-weight:700;">(${escapeHtml(fav.unidade || 'UN')})</span>
                              </button>
                              <button type="button" class="btn btn-primary btn-sm trm-fav-quick-add" data-fav-id="${escapeHtml(fav.id)}" title="Adicionar 1 direto na lista" style="min-height:24px;padding:0 8px;font-size:0.74rem;border-radius:999px;">
                                +1
                              </button>
                              <button type="button" class="btn btn-outline btn-sm trm-fav-del" data-fav-id="${escapeHtml(fav.id)}" title="Remover dos favoritos" style="min-height:22px;padding:0 6px;font-size:0.72rem;border-radius:999px;color:var(--red);border-color:#FCA5A5;background:#fff;">
                                ×
                              </button>
                            </div>
                          `).join('')}
                        </div>
                      `}

                      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                        <input id="trm-quick-fav-name" type="text" class="input" placeholder="Novo favorito de Móveis (ex: Mesa 2m, Cadeira...)" style="flex:1;min-width:170px;min-height:36px;padding:6px 10px;font-size:0.84rem;" />
                        <button type="button" class="btn btn-soft-amber btn-sm" id="trm-quick-fav-save" style="min-height:36px;white-space:nowrap;">⭐ + Salvar Favorito</button>
                      </div>
                    </div>
                  ` : ''}

                  <div style="display:flex;gap:8px;align-items:stretch;">
                    <input type="text" id="trm-bld-srv" class="input" value="${escapeHtml(curBuilder.servico)}" placeholder="Tag / Serviço (ex: Móveis, Instalação + Verniz)" style="flex:1;" />
                    <button type="button" class="btn btn-soft-blue btn-sm" id="trm-add-srv-tag" style="white-space:nowrap;">+ Salvar tag</button>
                  </div>
                </div>

                <div class="grid-2">
                  <div class="field" style="margin-bottom:8px;">
                    <label for="trm-bld-qty">Qtd</label>
                    <input id="trm-bld-qty" type="number" min="0.01" step="any" class="input" value="${curBuilder.quantidade}" />
                  </div>
                  <div class="field" style="margin-bottom:8px;">
                    <label for="trm-bld-un">Unidade</label>
                    <select id="trm-bld-un" class="select">
                      ${UNITS.map((u) => `<option value="${u}" ${curBuilder.unidade === u ? 'selected' : ''}>${u}</option>`).join('')}
                    </select>
                  </div>
                </div>

                <div class="grid-2" style="align-items:end;margin-bottom:10px;">
                  <div class="field" style="margin-bottom:0;">
                    <label for="trm-bld-obs">Medida / Observação do item (opcional)</label>
                    <input id="trm-bld-obs" type="text" class="input" value="${escapeHtml(curBuilder.observacao)}" placeholder="Ex: Dobradiça esquerda, madeira maciça" />
                  </div>
                  <div class="field" style="margin-bottom:0;">
                    <label>Foto do Produto (opcional)</label>
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                      ${curBuilder.foto ? `<img src="${curBuilder.foto}" alt="" style="width:42px;height:42px;object-fit:cover;border-radius:8px;border:1px solid var(--border);background:#fff;" />` : ''}
                      <label class="btn btn-outline btn-sm" style="cursor:pointer;">
                        📷 ${curBuilder.foto ? 'Trocar foto' : 'Inserir foto'}
                        <input id="trm-bld-photo" type="file" accept="image/*" capture="environment" style="display:none;" />
                      </label>
                      ${curBuilder.foto ? `<button type="button" class="btn btn-outline btn-sm" id="trm-bld-rm-photo" style="color:var(--red);border-color:#FCA5A5;">×</button>` : ''}
                    </div>
                  </div>
                </div>

                <button type="button" class="btn btn-primary btn-block" id="trm-push-to-list" style="min-height:46px;font-weight:800;">
                  ${draft.editingItemIdx !== null ? `💾 ATUALIZAR ITEM #${draft.editingItemIdx + 1} NA LISTA` : '➕ ADICIONAR PRODUTO À LISTA'}
                </button>
              </div>

              <!-- LISTA DE PRODUTOS DO TERMO -->
              <div class="row-between" style="margin-top:4px;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
                <div class="section-title" style="margin:0;">
                  📋 Lista de Produtos do Termo (${draft.draftItems.length})
                </div>
                ${draft.printPreviewUrl ? `
                  <button type="button" class="btn btn-soft-blue btn-sm" id="trm-compare-list-btn" title="Abrir popup para comparar o print com os itens do termo">
                    👁️ Comparar Print
                  </button>
                ` : ''}
              </div>

              <!-- APLICAR SERVIÇO EM LOTE (TODOS OU ESPECÍFICOS) -->
              ${draft.draftItems.length > 0 ? (() => {
                if (!Array.isArray(draft.selectedItemIds)) draft.selectedItemIds = [];
                const validIds = new Set(draft.draftItems.map((it) => it.id).filter(Boolean));
                draft.selectedItemIds = draft.selectedItemIds.filter((id) => validIds.has(id));
                const selCount = draft.selectedItemIds.length;
                const batchTags = allServiceTags.filter((t) => t.label !== 'Sem serviço');
                return `
                  <div class="card" style="background:#EFF6FF;border:1.5px solid #BFDBFE;padding:10px 12px;margin-bottom:10px;">
                    <div class="row-between" style="margin-bottom:6px;gap:6px;flex-wrap:wrap;">
                      <span class="fw-800" style="font-size:0.86rem;color:var(--blue);">
                        🏷️ Aplicar Serviço nos Itens (Todos ou Específicos)
                      </span>
                      <div style="display:flex;gap:4px;">
                        <button type="button" class="btn btn-outline btn-sm" id="trm-sel-all" style="min-height:26px;padding:0 8px;font-size:0.74rem;background:#fff;">Marcar todos</button>
                        <button type="button" class="btn btn-outline btn-sm" id="trm-sel-none" style="min-height:26px;padding:0 8px;font-size:0.74rem;background:#fff;">Nenhum</button>
                      </div>
                    </div>
                    <div style="display:flex;gap:6px;align-items:stretch;margin-bottom:6px;flex-wrap:wrap;">
                      <input type="text" id="trm-batch-srv-inp" class="input" value="${escapeHtml(draft.batchServiceText || '')}" placeholder="Digite o serviço (ex: APARELHAMENTO 3 LADOS)" style="flex:1;min-width:190px;min-height:38px;padding:6px 10px;background:#fff;" />
                      <button type="button" class="btn btn-soft-blue btn-sm" id="trm-batch-save-tag" style="min-height:38px;white-space:nowrap;">+ Salvar tag</button>
                    </div>
                    ${batchTags.length > 0 ? `
                      <div class="chip-row" style="margin-bottom:8px;">
                        ${batchTags.map(({ label }) => `
                          <button type="button" class="chip trm-batch-tag-chip ${(draft.batchServiceText || '') === label ? 'active' : ''}" data-srv="${escapeHtml(label)}" style="min-height:28px;padding:2px 9px;font-size:0.75rem;">
                            ${escapeHtml(label)}
                          </button>
                        `).join('')}
                      </div>
                    ` : ''}
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="btn btn-primary btn-sm" id="trm-apply-srv-all" style="flex:1;min-width:150px;">
                        ⚡ Aplicar em TODOS (${draft.draftItems.length})
                      </button>
                      <button type="button" class="btn btn-success btn-sm" id="trm-apply-srv-sel" style="flex:1;min-width:170px;" ${selCount === 0 ? 'disabled' : ''}>
                        ✅ Aplicar nos Selecionados (${selCount})
                      </button>
                      <button type="button" class="btn btn-outline btn-sm" id="trm-clear-srv-sel" style="background:#fff;color:var(--red);border-color:#FCA5A5;">
                        Limpar serviço
                      </button>
                    </div>
                  </div>
                `;
              })() : ''}

              <div id="trm-items-list" class="stack" style="gap:8px;margin-bottom:14px;">
                ${draft.draftItems.length === 0 ? `
                  <div class="empty-state" style="padding:14px;">
                    Nenhum produto adicionado na lista ainda.<br/>
                    <span style="font-size:0.82rem;">Preencha acima (ou escolha em <strong>🪑 Móveis</strong>) e toque em <strong>➕ ADICIONAR PRODUTO À LISTA</strong>.</span>
                  </div>
                ` : draft.draftItems.map((it, idx) => {
                  const isChecked = Array.isArray(draft.selectedItemIds) && draft.selectedItemIds.includes(it.id);
                  return `
                  <div class="card" style="padding:10px 12px;border:1.5px solid ${draft.editingItemIdx === idx ? 'var(--blue)' : isChecked ? '#60A5FA' : 'var(--border)'};background:${draft.editingItemIdx === idx ? '#EFF6FF' : isChecked ? '#F0F9FF' : '#fff'};">
                    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                      <input type="checkbox" class="trm-item-check" data-id="${escapeHtml(it.id)}" ${isChecked ? 'checked' : ''} title="Selecionar este item para aplicar serviço" style="width:18px;height:18px;flex-shrink:0;cursor:pointer;accent-color:var(--blue);" />
                      <span class="fw-800" style="min-width:24px;height:24px;border-radius:999px;background:var(--surface-alt);display:inline-flex;align-items:center;justify-content:center;font-size:0.78rem;color:var(--text-muted);">${idx + 1}</span>
                      ${it.foto ? `<img src="${it.foto}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:8px;border:1px solid var(--border);flex-shrink:0;" />` : ''}
                      <div style="flex:1;min-width:160px;">
                        <div class="fw-800" style="font-size:0.95rem;">${escapeHtml(it.nomeProduto)}</div>
                        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:2px;">
                          <button type="button" class="status-pill ${it.setor === SECTORS.PRE_MOLDADOS ? 'status-orange' : 'status-gray'} trm-list-sector" data-idx="${idx}" title="Toque para alternar entre Marcenaria e Pré-Moldados" style="font-size:0.72rem;padding:2px 8px;border:none;cursor:pointer;">
                            ${it.setor === SECTORS.PRE_MOLDADOS ? '🧱 Pré-Moldados' : '🪵 Marcenaria'} ⇄
                          </button>
                          ${it.servico && it.servico !== 'Sem serviço' ? `<span class="status-pill status-blue" style="font-size:0.72rem;padding:2px 8px;">${it.servico === 'Móveis' ? '🪑 ' : '🏷️ '}${escapeHtml(it.servico)}</span>` : ''}
                          ${it.observacao ? `<span class="text-muted" style="font-size:0.78rem;font-weight:600;">📝 ${escapeHtml(it.observacao)}</span>` : ''}
                        </div>
                      </div>
                      <div style="display:flex;align-items:center;gap:4px;">
                        <button type="button" class="btn btn-outline btn-sm trm-list-dec" data-idx="${idx}" style="min-width:30px;padding:0 8px;font-weight:800;">−</button>
                        <span class="fw-800" style="min-width:56px;text-align:center;font-size:0.9rem;">${formatNumber(it.quantidade)} ${escapeHtml(it.unidade || 'UN')}</span>
                        <button type="button" class="btn btn-outline btn-sm trm-list-inc" data-idx="${idx}" style="min-width:30px;padding:0 8px;font-weight:800;">+</button>
                      </div>
                      <div style="display:flex;gap:4px;">
                        <button type="button" class="btn btn-outline btn-sm trm-list-edit" data-idx="${idx}" title="Editar detalhes do item">✏️</button>
                        <button type="button" class="btn btn-outline btn-sm trm-list-del" data-idx="${idx}" title="Remover da lista" style="color:var(--red);border-color:#FCA5A5;">🗑️</button>
                      </div>
                    </div>
                  </div>
                `; }).join('')}
              </div>

              <div class="field">
                <label for="trm-obs">Observações Gerais (opcional)</label>
                <textarea id="trm-obs" class="textarea" placeholder="Informações adicionais para a fábrica">${escapeHtml(draft.formObs)}</textarea>
              </div>

              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-outline" id="trm-cancel-form">Cancelar</button>
                <button type="submit" class="btn btn-success btn-lg" style="flex:1;">
                  💾 SALVAR TERMO DE PRODUÇÃO (${draft.draftItems.length})
                </button>
              </div>
            </form>
          `;

          const syncInputsToDraft = () => {
            draft.formCliente = document.getElementById('trm-cliente')?.value ?? draft.formCliente;
            draft.formPedido = document.getElementById('trm-pedido')?.value ?? draft.formPedido;
            draft.formPrazo = document.getElementById('trm-prazo')?.value ?? draft.formPrazo;
            draft.formTelefone = document.getElementById('trm-tel')?.value ?? draft.formTelefone;
            draft.formObs = document.getElementById('trm-obs')?.value ?? draft.formObs;
            const bNome = document.getElementById('trm-bld-nome');
            const bQty = document.getElementById('trm-bld-qty');
            const bUn = document.getElementById('trm-bld-un');
            const bSrv = document.getElementById('trm-bld-srv');
            const bObs = document.getElementById('trm-bld-obs');
            if (bNome) draft.builder.nomeProduto = bNome.value;
            if (bQty) draft.builder.quantidade = Number(bQty.value) || 0;
            if (bUn) draft.builder.unidade = bUn.value;
            if (bSrv) draft.builder.servico = bSrv.value;
            if (bObs) draft.builder.observacao = bObs.value;
            const batchSrv = document.getElementById('trm-batch-srv-inp');
            if (batchSrv) draft.batchServiceText = batchSrv.value;
          };

          const pushBuilderToList = () => {
            syncInputsToDraft();
            const nome = String(draft.builder.nomeProduto || '').trim();
            const qty = Number(draft.builder.quantidade);
            if (!nome) {
              showToast('Informe ou escolha o nome do produto antes de adicionar à lista.', 'warning');
              document.getElementById('trm-bld-nome')?.focus();
              return false;
            }
            if (!Number.isFinite(qty) || qty <= 0) {
              showToast('Informe uma quantidade maior que zero.', 'warning');
              document.getElementById('trm-bld-qty')?.focus();
              return false;
            }

            const itemObj = {
              ...draft.builder,
              id: draft.builder.id || generateId('it'),
              nomeProduto: nome,
              quantidade: qty,
              unidade: String(draft.builder.unidade || 'UN').trim(),
              servico: String(draft.builder.servico || '').trim(),
              observacao: String(draft.builder.observacao || '').trim()
            };

            if (draft.editingItemIdx !== null && draft.draftItems[draft.editingItemIdx]) {
              draft.draftItems[draft.editingItemIdx] = itemObj;
              draft.editingItemIdx = null;
              showToast('✅ Item atualizado na lista!');
            } else {
              draft.draftItems.push(itemObj);
              showToast(`➕ "${nome}" adicionado à lista!`);
            }
            draft.builder = createEmptyItem();
            drawForm('#trm-bld-nome');
            return true;
          };

          // Sync live typing
          document.getElementById('trm-cliente')?.addEventListener('input', (e) => { draft.formCliente = e.target.value; });
          document.getElementById('trm-pedido')?.addEventListener('input', (e) => { draft.formPedido = e.target.value; });
          document.getElementById('trm-prazo')?.addEventListener('change', (e) => { draft.formPrazo = e.target.value; });
          document.getElementById('trm-tel')?.addEventListener('input', (e) => { draft.formTelefone = e.target.value; });
          document.getElementById('trm-obs')?.addEventListener('input', (e) => { draft.formObs = e.target.value; });
          document.getElementById('trm-bld-qty')?.addEventListener('input', (e) => { draft.builder.quantidade = Number(e.target.value) || 0; });
          document.getElementById('trm-bld-un')?.addEventListener('change', (e) => { draft.builder.unidade = e.target.value; });
          document.getElementById('trm-bld-srv')?.addEventListener('input', (e) => { draft.builder.servico = e.target.value; });
          document.getElementById('trm-bld-obs')?.addEventListener('input', (e) => { draft.builder.observacao = e.target.value; });

          // Popup de pesquisa de produto com filtro "%" (ex: porta%80)
          const nomeInpEl = document.getElementById('trm-bld-nome');
          const popupEl = document.getElementById('trm-prod-popup');
          const searchWrapEl = document.getElementById('trm-prod-search-wrap');
          let popupMatches = [];
          let popupActiveIdx = -1;

          const closePopup = () => {
            if (popupEl) {
              popupEl.style.display = 'none';
              popupEl.innerHTML = '';
            }
            popupActiveIdx = -1;
          };

          const selectSearchedProduct = (item) => {
            if (!item) return;
            draft.builder.produtoId = item.id || null;
            draft.builder.nomeProduto = item.nome;
            draft.builder.setor = item.setor || SECTORS.MARCENARIA;
            draft.builder.unidade = item.unidade || 'UN';
            if (item.foto) draft.builder.foto = item.foto;
            if (item.favorito && !draft.builder.servico) draft.builder.servico = 'Móveis';
            closePopup();
            drawForm('#trm-bld-qty');
          };

          const renderPopup = (queryText, forceShow = false) => {
            if (!popupEl) return;
            const q = String(queryText || '').trim();
            if (!forceShow && !q) {
              closePopup();
              return;
            }
            popupMatches = filterProductsWithWildcard(searchableProducts, q, 25);
            if (popupMatches.length === 0) {
              if (!q) {
                closePopup();
                return;
              }
              popupEl.innerHTML = `
                <div style="padding:10px 12px;font-size:0.84rem;color:var(--text-muted);font-weight:700;">
                  Nenhum produto cadastrado encontrado para "<strong>${escapeHtml(q)}</strong>". Você pode digitar o nome normalmente e adicionar à lista.
                </div>
              `;
              popupEl.style.display = 'block';
              popupActiveIdx = -1;
              return;
            }

            if (popupActiveIdx >= popupMatches.length) popupActiveIdx = 0;

            popupEl.innerHTML = `
              <div style="padding:6px 10px;font-size:0.74rem;font-weight:800;color:var(--text-muted);background:var(--surface-alt);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
                <span>${popupMatches.length} produto(s) encontrado(s)</span>
                <span>Toque para selecionar</span>
              </div>
              ${popupMatches.map((item, idx) => `
                <button type="button" class="prod-popup-item ${idx === popupActiveIdx ? 'active' : ''}" data-pidx="${idx}">
                  ${item.foto
                    ? `<img src="${item.foto}" alt="" class="prod-popup-thumb" />`
                    : `<span class="prod-popup-thumb-empty">${item.favorito ? '⭐' : '📦'}</span>`}
                  <div style="flex:1;min-width:0;text-align:left;">
                    <div class="fw-800" style="font-size:0.9rem;color:var(--text);">
                      ${item.favorito ? '⭐ ' : ''}${escapeHtml(item.nome)}
                    </div>
                    <div style="font-size:0.75rem;color:var(--text-muted);font-weight:700;">
                      ${escapeHtml(SECTOR_SHORT[item.setor] || item.setor)}${item.codigo ? ` • ${escapeHtml(item.codigo)}` : ''} • ${escapeHtml(item.unidade || 'UN')}
                    </div>
                  </div>
                </button>
              `).join('')}
            `;
            popupEl.style.display = 'block';

            popupEl.querySelectorAll('.prod-popup-item').forEach((btn) => {
              const handlePick = (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                const picked = popupMatches[Number(btn.dataset.pidx)];
                selectSearchedProduct(picked);
              };
              btn.addEventListener('mousedown', handlePick);
              btn.addEventListener('click', handlePick);
            });
          };

          popupEl?.addEventListener('mousedown', (ev) => {
            if (ev.target === popupEl) ev.preventDefault();
          });

          nomeInpEl?.addEventListener('focus', () => {
            if (searchableProducts.length > 0) {
              renderPopup(nomeInpEl.value, true);
            }
          });

          nomeInpEl?.addEventListener('input', (e) => {
            draft.builder.nomeProduto = e.target.value;
            draft.builder.produtoId = null;
            popupActiveIdx = -1;
            renderPopup(e.target.value, true);
          });

          nomeInpEl?.addEventListener('keydown', (e) => {
            const isOpen = popupEl && popupEl.style.display !== 'none';
            if (e.key === 'ArrowDown' && isOpen && popupMatches.length > 0) {
              e.preventDefault();
              popupActiveIdx = (popupActiveIdx + 1) % popupMatches.length;
              renderPopup(nomeInpEl.value, true);
              return;
            }
            if (e.key === 'ArrowUp' && isOpen && popupMatches.length > 0) {
              e.preventDefault();
              popupActiveIdx = popupActiveIdx <= 0 ? popupMatches.length - 1 : popupActiveIdx - 1;
              renderPopup(nomeInpEl.value, true);
              return;
            }
            if (e.key === 'Escape' && isOpen) {
              e.preventDefault();
              closePopup();
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (isOpen && popupActiveIdx >= 0 && popupMatches[popupActiveIdx]) {
                selectSearchedProduct(popupMatches[popupActiveIdx]);
              } else {
                closePopup();
                pushBuilderToList();
              }
            }
          });

          nomeInpEl?.addEventListener('blur', () => {
            setTimeout(() => closePopup(), 220);
          });

          // Enter key nos demais campos do item adiciona direto na lista
          ['trm-bld-qty', 'trm-bld-srv', 'trm-bld-obs'].forEach((fid) => {
            document.getElementById(fid)?.addEventListener('keydown', (e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                pushBuilderToList();
              }
            });
          });

          document.getElementById('trm-bld-photo')?.addEventListener('change', async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            syncInputsToDraft();
            try {
              const compressed = await compressImageFile(f, 640);
              const uploaded = await uploadOrKeepPhoto(compressed, 'termo');
              draft.builder.foto = uploaded;
              drawForm();
            } catch {
              showToast('Não foi possível processar a foto.', 'error');
            }
          });

          document.getElementById('trm-bld-rm-photo')?.addEventListener('click', () => {
            syncInputsToDraft();
            draft.builder.foto = '';
            drawForm();
          });

          // Service tags & Móveis drawer
          bodyEl.querySelectorAll('.trm-srv-chip').forEach((btn) => {
            btn.addEventListener('click', () => {
              syncInputsToDraft();
              const srv = btn.dataset.srv;
              if (srv === 'Móveis') {
                if (draft.builder.servico === 'Móveis' && draft.moveisOpen) {
                  draft.moveisOpen = false;
                  draft.builder.servico = '';
                } else {
                  draft.builder.servico = 'Móveis';
                  draft.moveisOpen = true;
                }
              } else {
                draft.builder.servico = srv;
              }
              drawForm();
            });
          });

          document.getElementById('trm-close-moveis')?.addEventListener('click', () => {
            syncInputsToDraft();
            draft.moveisOpen = false;
            if (draft.builder.servico === 'Móveis') draft.builder.servico = '';
            drawForm();
          });

          // Móveis favorites actions
          bodyEl.querySelectorAll('.trm-fav-fill').forEach((btn) => {
            btn.addEventListener('click', () => {
              syncInputsToDraft();
              const fav = favMoveis.find((f) => f.id === btn.dataset.favId);
              if (!fav) return;
              draft.builder.produtoId = fav.produtoId || null;
              draft.builder.nomeProduto = fav.nomeProduto;
              draft.builder.unidade = fav.unidade || 'UN';
              draft.builder.setor = fav.setor || SECTORS.MARCENARIA;
              draft.builder.servico = 'Móveis';
              if (fav.foto) draft.builder.foto = fav.foto;
              drawForm('#trm-bld-qty');
            });
          });

          bodyEl.querySelectorAll('.trm-fav-quick-add').forEach((btn) => {
            btn.addEventListener('click', () => {
              syncInputsToDraft();
              const fav = favMoveis.find((f) => f.id === btn.dataset.favId);
              if (!fav) return;
              draft.draftItems.push({
                id: generateId('it'),
                produtoId: fav.produtoId || null,
                nomeProduto: fav.nomeProduto,
                setor: fav.setor || SECTORS.MARCENARIA,
                quantidade: 1,
                unidade: fav.unidade || 'UN',
                servico: 'Móveis',
                observacao: '',
                foto: fav.foto || '',
                marceneiroIds: []
              });
              showToast(`➕ ${fav.nomeProduto} adicionado à lista!`);
              drawForm();
            });
          });

          bodyEl.querySelectorAll('.trm-fav-del').forEach((btn) => {
            btn.addEventListener('click', async () => {
              syncInputsToDraft();
              const fav = favMoveis.find((f) => f.id === btn.dataset.favId);
              if (!fav) return;
              const res = await onMutate('REMOVE_FAVORITE_PRODUCT', {
                id: fav.fromCatalog ? null : fav.id,
                produtoId: fav.produtoId || null,
                nomeProduto: fav.nomeProduto
              });
              if (res.ok) showToast(`Removido dos favoritos: ${fav.nomeProduto}`);
            });
          });

          document.getElementById('trm-quick-fav-save')?.addEventListener('click', async () => {
            syncInputsToDraft();
            const qName = document.getElementById('trm-quick-fav-name')?.value.trim();
            const nomeToSave = qName || String(draft.builder.nomeProduto || '').trim();
            if (!nomeToSave) {
              showToast('Digite o nome do móvel para salvar nos favoritos.', 'warning');
              document.getElementById('trm-quick-fav-name')?.focus();
              return;
            }
            const res = await onMutate('SAVE_FAVORITE_PRODUCT', {
              produtoId: qName ? null : draft.builder.produtoId,
              nomeProduto: nomeToSave,
              unidade: qName ? 'UN' : (draft.builder.unidade || 'UN'),
              setor: qName ? SECTORS.MARCENARIA : (draft.builder.setor || SECTORS.MARCENARIA),
              foto: qName ? '' : (draft.builder.foto || '')
            });
            if (res.ok) {
              draft.moveisOpen = true;
              showToast(`⭐ "${nomeToSave}" salvo em Móveis (Favoritos)!`);
            } else {
              showToast(res.error || 'Erro ao favoritar', 'error');
            }
          });

          document.getElementById('trm-bld-fav-toggle')?.addEventListener('click', async () => {
            syncInputsToDraft();
            const nome = String(draft.builder.nomeProduto || '').trim();
            if (!nome) {
              showToast('Digite ou selecione o produto primeiro para favoritar.', 'warning');
              document.getElementById('trm-bld-nome')?.focus();
              return;
            }
            const existingFav = favMoveis.find((f) => normalizeText(f.nomeProduto) === normalizeText(nome));
            if (existingFav) {
              const res = await onMutate('REMOVE_FAVORITE_PRODUCT', {
                id: existingFav.fromCatalog ? null : existingFav.id,
                produtoId: existingFav.produtoId || null,
                nomeProduto: existingFav.nomeProduto
              });
              if (res.ok) showToast(`Removido dos favoritos: ${nome}`);
            } else {
              const res = await onMutate('SAVE_FAVORITE_PRODUCT', {
                produtoId: draft.builder.produtoId || null,
                nomeProduto: nome,
                unidade: draft.builder.unidade || 'UN',
                setor: draft.builder.setor || SECTORS.MARCENARIA,
                foto: draft.builder.foto || ''
              });
              if (res.ok) {
                draft.moveisOpen = true;
                showToast(`⭐ "${nome}" salvo nos favoritos de Móveis!`);
              }
            }
          });

          document.getElementById('trm-add-srv-tag')?.addEventListener('click', async () => {
            syncInputsToDraft();
            const val = String(draft.builder.servico || '').trim();
            if (!val) {
              showToast('Digite o nome da tag/serviço antes de salvar.', 'warning');
              return;
            }
            const res = await onMutate('SAVE_CUSTOM_SERVICE_TAG', { tag: val });
            if (res.ok) {
              showToast(`🏷️ Tag "${val}" salva!`);
            } else {
              showToast(res.error || 'Erro ao salvar tag', 'error');
            }
          });

          bodyEl.querySelectorAll('.trm-del-srv-tag').forEach((btn) => {
            btn.addEventListener('click', async () => {
              syncInputsToDraft();
              const tag = btn.dataset.tag;
              const res = await onMutate('REMOVE_CUSTOM_SERVICE_TAG', { tag });
              if (res.ok) showToast(`Tag "${tag}" removida.`);
            });
          });

          document.getElementById('trm-push-to-list')?.addEventListener('click', pushBuilderToList);

          document.getElementById('trm-cancel-item-edit')?.addEventListener('click', () => {
            syncInputsToDraft();
            draft.editingItemIdx = null;
            draft.builder = createEmptyItem();
            drawForm();
          });

          // Aplicar serviço em lote (Todos ou Selecionados)
          const batchSrvInp = document.getElementById('trm-batch-srv-inp');
          batchSrvInp?.addEventListener('input', (e) => {
            draft.batchServiceText = e.target.value;
          });

          bodyEl.querySelectorAll('.trm-batch-tag-chip').forEach((btn) => {
            btn.addEventListener('click', () => {
              syncInputsToDraft();
              draft.batchServiceText = btn.dataset.srv || '';
              if (batchSrvInp) batchSrvInp.value = draft.batchServiceText;
              bodyEl.querySelectorAll('.trm-batch-tag-chip').forEach((c) => {
                c.classList.toggle('active', c.dataset.srv === draft.batchServiceText);
              });
            });
          });

          document.getElementById('trm-batch-save-tag')?.addEventListener('click', async () => {
            syncInputsToDraft();
            const val = String(draft.batchServiceText || '').trim();
            if (!val) {
              showToast('Digite o nome do serviço antes de salvar como tag.', 'warning');
              batchSrvInp?.focus();
              return;
            }
            const res = await onMutate('SAVE_CUSTOM_SERVICE_TAG', { tag: val });
            if (res.ok) showToast(`🏷️ Tag "${val}" salva!`);
            else showToast(res.error || 'Erro ao salvar tag', 'error');
          });

          document.getElementById('trm-sel-all')?.addEventListener('click', () => {
            syncInputsToDraft();
            draft.selectedItemIds = draft.draftItems.map((it) => it.id);
            drawForm();
          });

          document.getElementById('trm-sel-none')?.addEventListener('click', () => {
            syncInputsToDraft();
            draft.selectedItemIds = [];
            drawForm();
          });

          bodyEl.querySelectorAll('.trm-item-check').forEach((chk) => {
            chk.addEventListener('change', () => {
              const id = chk.dataset.id;
              if (!Array.isArray(draft.selectedItemIds)) draft.selectedItemIds = [];
              if (chk.checked) {
                if (!draft.selectedItemIds.includes(id)) draft.selectedItemIds.push(id);
              } else {
                draft.selectedItemIds = draft.selectedItemIds.filter((x) => x !== id);
              }
              const selBtn = document.getElementById('trm-apply-srv-sel');
              if (selBtn) {
                selBtn.disabled = draft.selectedItemIds.length === 0;
                selBtn.textContent = `✅ Aplicar nos Selecionados (${draft.selectedItemIds.length})`;
              }
              const card = chk.closest('.card');
              if (card && !card.style.background.includes('EFF6FF')) {
                card.style.background = chk.checked ? '#F0F9FF' : '#fff';
                card.style.borderColor = chk.checked ? '#60A5FA' : 'var(--border)';
              }
            });
          });

          document.getElementById('trm-apply-srv-all')?.addEventListener('click', () => {
            syncInputsToDraft();
            const srv = String(draft.batchServiceText || '').trim();
            if (!srv) {
              showToast('Digite ou toque em uma tag de serviço primeiro.', 'warning');
              batchSrvInp?.focus();
              return;
            }
            draft.draftItems.forEach((it) => { it.servico = srv; });
            showToast(`⚡ Serviço "${srv}" aplicado em todos os ${draft.draftItems.length} itens!`);
            drawForm();
          });

          document.getElementById('trm-apply-srv-sel')?.addEventListener('click', () => {
            syncInputsToDraft();
            const srv = String(draft.batchServiceText || '').trim();
            if (!srv) {
              showToast('Digite ou toque em uma tag de serviço primeiro.', 'warning');
              batchSrvInp?.focus();
              return;
            }
            const selSet = new Set(draft.selectedItemIds || []);
            if (selSet.size === 0) {
              showToast('Marque pelo menos um item na lista abaixo.', 'warning');
              return;
            }
            let count = 0;
            draft.draftItems.forEach((it) => {
              if (selSet.has(it.id)) {
                it.servico = srv;
                count += 1;
              }
            });
            showToast(`✅ Serviço "${srv}" aplicado em ${count} item(ns) selecionado(s)!`);
            drawForm();
          });

          document.getElementById('trm-clear-srv-sel')?.addEventListener('click', () => {
            syncInputsToDraft();
            const selSet = new Set(draft.selectedItemIds || []);
            const targets = selSet.size > 0
              ? draft.draftItems.filter((it) => selSet.has(it.id))
              : draft.draftItems;
            targets.forEach((it) => { it.servico = ''; });
            showToast(selSet.size > 0
              ? `Serviço removido de ${targets.length} item(ns) selecionado(s).`
              : 'Serviço removido de todos os itens.');
            drawForm();
          });

          // List item actions (Setor / - / + / Edit / Delete)
          bodyEl.querySelectorAll('.trm-list-sector').forEach((btn) => {
            btn.addEventListener('click', () => {
              syncInputsToDraft();
              const idx = Number(btn.dataset.idx);
              const it = draft.draftItems[idx];
              if (!it) return;
              it.setor = it.setor === SECTORS.PRE_MOLDADOS ? SECTORS.MARCENARIA : SECTORS.PRE_MOLDADOS;
              drawForm();
            });
          });

          bodyEl.querySelectorAll('.trm-list-dec').forEach((btn) => {
            btn.addEventListener('click', () => {
              syncInputsToDraft();
              const idx = Number(btn.dataset.idx);
              const it = draft.draftItems[idx];
              if (!it) return;
              if (it.quantidade > 1) {
                it.quantidade = Number((it.quantidade - 1).toFixed(2));
                drawForm();
              }
            });
          });

          bodyEl.querySelectorAll('.trm-list-inc').forEach((btn) => {
            btn.addEventListener('click', () => {
              syncInputsToDraft();
              const idx = Number(btn.dataset.idx);
              const it = draft.draftItems[idx];
              if (!it) return;
              it.quantidade = Number(((Number(it.quantidade) || 0) + 1).toFixed(2));
              drawForm();
            });
          });

          bodyEl.querySelectorAll('.trm-list-edit').forEach((btn) => {
            btn.addEventListener('click', () => {
              syncInputsToDraft();
              const idx = Number(btn.dataset.idx);
              const it = draft.draftItems[idx];
              if (!it) return;
              draft.editingItemIdx = idx;
              draft.builder = { ...it, marceneiroIds: [...(it.marceneiroIds || [])] };
              drawForm('#trm-bld-nome');
            });
          });

          bodyEl.querySelectorAll('.trm-list-del').forEach((btn) => {
            btn.addEventListener('click', () => {
              syncInputsToDraft();
              const idx = Number(btn.dataset.idx);
              draft.draftItems.splice(idx, 1);
              if (draft.editingItemIdx === idx) {
                draft.editingItemIdx = null;
                draft.builder = createEmptyItem();
              } else if (draft.editingItemIdx !== null && draft.editingItemIdx > idx) {
                draft.editingItemIdx -= 1;
              }
              drawForm();
            });
          });

          const openDraftCompareOverlay = () => {
            syncInputsToDraft();
            openPrintCompareOverlay({
              imageUrl: draft.printPreviewUrl,
              items: draft.draftItems,
              title: '👁️ Conferir Print × Termo',
              onApply: (updatedRows) => {
                draft.draftItems = updatedRows
                  .map((r) => ({
                    ...(r.id ? r : createEmptyItem(r)),
                    nomeProduto: String(r.nomeProduto || '').trim(),
                    quantidade: Number(r.quantidade) || 0
                  }))
                  .filter((r) => r.nomeProduto && r.quantidade > 0);
                drawForm();
                showToast('✅ Conferência salva na lista do termo!');
              }
            });
          };

          document.getElementById('trm-compare-print-btn')?.addEventListener('click', openDraftCompareOverlay);
          document.getElementById('trm-compare-list-btn')?.addEventListener('click', openDraftCompareOverlay);

          const openImportReviewModal = ({ imageFile = null, initialText = '' }) => {
            syncInputsToDraft();
            let parsedRows = [];
            let rawText = initialText || '';
            const previewUrl = imageFile ? setDraftPrintFile(imageFile) : '';

            openModal({
              title: imageFile ? '📸 Lendo Print do Pedido' : '📋 Colar Itens do Pedido',
              bodyHtml: `
                <div id="ocr-loading" style="display:${imageFile ? 'block' : 'none'};text-align:center;padding:18px 8px;">
                  <div style="font-size:2rem;margin-bottom:8px;">🔎</div>
                  <div class="fw-800" id="ocr-status">Carregando leitor de texto...</div>
                  <div style="height:8px;border-radius:999px;background:var(--surface-alt);overflow:hidden;margin-top:12px;border:1px solid var(--border);">
                    <div id="ocr-bar" style="height:100%;width:12%;background:var(--blue);transition:width 0.2s;"></div>
                  </div>
                </div>
                <div id="ocr-review" style="display:${imageFile ? 'none' : 'block'};">
                  ${!imageFile ? `
                    <div class="field" style="margin-bottom:10px;">
                      <label for="ocr-paste-area">Cole aqui os itens do pedido (Ctrl+V)</label>
                      <textarea id="ocr-paste-area" class="textarea" style="min-height:84px;font-size:0.86rem;" placeholder="Ex:&#10;2x PORTA MODELO H 80X2,10&#10;50 CANELETA 15X15X25">${escapeHtml(rawText)}</textarea>
                    </div>
                  ` : ''}
                  <div class="row-between" style="gap:8px;margin-bottom:8px;flex-wrap:wrap;align-items:center;">
                    <p class="text-muted" style="margin:0;font-size:0.84rem;font-weight:600;flex:1;min-width:180px;">
                      <strong id="ocr-count-lbl">0 itens encontrados</strong> (apenas <strong>nome</strong> e <strong>quantidade</strong>). Edite ou delete antes de adicionar:
                    </p>
                    ${previewUrl ? `
                      <button type="button" class="btn btn-soft-blue btn-sm" id="ocr-compare-btn" title="Abrir popup para comparar o print com os itens lidos" style="white-space:nowrap;">
                        👁️ Comparar Print
                      </button>
                    ` : ''}
                  </div>
                  <div id="ocr-items-list" class="stack" style="gap:8px;margin-bottom:10px;max-height:42vh;overflow-y:auto;"></div>
                  <button type="button" class="btn btn-outline btn-sm btn-block" id="ocr-add-row" style="margin-bottom:10px;">+ Adicionar linha</button>
                  ${imageFile ? `
                    <details style="margin-bottom:12px;">
                      <summary class="text-muted" style="cursor:pointer;font-size:0.8rem;font-weight:700;">Ver / editar texto lido</summary>
                      <textarea id="ocr-raw-text" class="textarea" style="margin-top:6px;min-height:80px;font-size:0.82rem;"></textarea>
                      <button type="button" class="btn btn-outline btn-sm" id="ocr-reparse" style="margin-top:6px;">Reprocessar texto</button>
                    </details>
                  ` : ''}
                  <button type="button" class="btn btn-success btn-block btn-lg" id="ocr-confirm">
                    ✅ ADICIONAR ITENS À LISTA
                  </button>
                </div>
              `,
              onMount: async () => {
                const statusEl = document.getElementById('ocr-status');
                const barEl = document.getElementById('ocr-bar');
                const loadEl = document.getElementById('ocr-loading');
                const revEl = document.getElementById('ocr-review');
                const listEl = document.getElementById('ocr-items-list');
                const rawEl = document.getElementById('ocr-raw-text');
                const pasteArea = document.getElementById('ocr-paste-area');

                const renderParsedRows = () => {
                  const countEl = document.getElementById('ocr-count-lbl');
                  if (countEl) {
                    countEl.textContent = `${parsedRows.length} ${parsedRows.length === 1 ? 'item encontrado' : 'itens encontrados'}`;
                  }
                  if (!listEl) return;
                  if (parsedRows.length === 0) {
                    listEl.innerHTML = `<div class="empty-state" style="padding:12px;">Nenhum item com quantidade detectado. Cole o texto ou adicione manualmente abaixo.</div>`;
                    return;
                  }
                  listEl.innerHTML = parsedRows.map((row, idx) => `
                    <div style="display:flex;gap:6px;align-items:center;background:var(--surface-alt);padding:8px;border-radius:10px;border:1px solid var(--border);">
                      <input type="text" class="input ocr-row-nome" data-idx="${idx}" value="${escapeHtml(row.nomeProduto)}" placeholder="Nome do produto" style="flex:1;min-height:38px;padding:6px 10px;" />
                      <input type="number" min="0.01" step="any" class="input ocr-row-qty" data-idx="${idx}" value="${row.quantidade}" placeholder="Qtd" style="width:76px;min-height:38px;padding:6px 8px;text-align:center;font-weight:800;" />
                      <button type="button" class="btn btn-danger btn-sm ocr-row-del" data-idx="${idx}" title="Deletar item" style="min-height:38px;padding:0 10px;">🗑️</button>
                    </div>
                  `).join('');

                  listEl.querySelectorAll('.ocr-row-nome').forEach((inp) => {
                    inp.addEventListener('input', () => {
                      parsedRows[Number(inp.dataset.idx)].nomeProduto = inp.value;
                    });
                  });
                  listEl.querySelectorAll('.ocr-row-qty').forEach((inp) => {
                    inp.addEventListener('input', () => {
                      parsedRows[Number(inp.dataset.idx)].quantidade = Number(inp.value) || 0;
                    });
                  });
                  listEl.querySelectorAll('.ocr-row-del').forEach((btn) => {
                    btn.addEventListener('click', () => {
                      parsedRows.splice(Number(btn.dataset.idx), 1);
                      renderParsedRows();
                    });
                  });
                };

                if (imageFile) {
                  let worker = null;
                  try {
                    if (statusEl) statusEl.textContent = 'Preparando imagem em alta nitidez...';
                    if (barEl) barEl.style.width = '12%';
                    const slices = await prepareOcrImageSlices(imageFile);

                    if (statusEl) statusEl.textContent = 'Carregando leitor OCR...';
                    if (barEl) barEl.style.width = '20%';

                    const TesseractMod = await import('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js');
                    const createWorker = TesseractMod.createWorker || TesseractMod.default?.createWorker;
                    let activeSliceIdx = 0;
                    worker = await createWorker('por', 1, {
                      logger: (m) => {
                        if (m?.progress != null && barEl) {
                          const base = 20 + (activeSliceIdx / slices.length) * 78;
                          const sliceShare = (m.progress / slices.length) * 78;
                          barEl.style.width = `${Math.min(98, Math.round(base + sliceShare))}%`;
                        }
                      }
                    });
                    if (worker.setParameters) {
                      await worker.setParameters({ tessedit_pageseg_mode: '6' });
                    }

                    const sliceTexts = [];
                    for (let i = 0; i < slices.length; i++) {
                      activeSliceIdx = i;
                      if (statusEl) {
                        statusEl.textContent = slices.length > 1
                          ? `Lendo parte ${i + 1} de ${slices.length}...`
                          : 'Lendo texto dos itens...';
                      }
                      const ocrRes = await worker.recognize(slices[i]);
                      sliceTexts.push(ocrRes?.data?.text || '');
                    }

                    rawText = slices.length > 1 ? mergeOverlappingOcrLines(sliceTexts) : (sliceTexts[0] || '');
                  } catch {
                    rawText = '';
                    showToast('Não foi possível ler o print automaticamente. Cole o texto ou adicione manualmente.', 'warning', 4000);
                  } finally {
                    if (worker) {
                      try { await worker.terminate(); } catch {}
                    }
                  }
                  if (rawEl) rawEl.value = rawText;
                  if (loadEl) loadEl.style.display = 'none';
                  if (revEl) revEl.style.display = 'block';
                }

                parsedRows = parseOrderScreenshotText(rawText);
                renderParsedRows();

                pasteArea?.addEventListener('input', () => {
                  parsedRows = parseOrderScreenshotText(pasteArea.value);
                  renderParsedRows();
                });

                if (pasteArea) {
                  pasteArea.focus();
                }

                document.getElementById('ocr-compare-btn')?.addEventListener('click', () => {
                  openPrintCompareOverlay({
                    imageUrl: previewUrl,
                    items: parsedRows,
                    title: '👁️ Conferir Print × Itens Lidos',
                    onApply: (updatedRows) => {
                      parsedRows = updatedRows.map((r) => ({
                        nomeProduto: String(r.nomeProduto || ''),
                        quantidade: Number(r.quantidade) || 0
                      }));
                      renderParsedRows();
                      showToast('✅ Conferência atualizada!');
                    }
                  });
                });

                document.getElementById('ocr-add-row')?.addEventListener('click', () => {
                  parsedRows.push({ nomeProduto: '', quantidade: 1 });
                  renderParsedRows();
                });

                document.getElementById('ocr-reparse')?.addEventListener('click', () => {
                  parsedRows = parseOrderScreenshotText(rawEl?.value || '');
                  renderParsedRows();
                });

                document.getElementById('ocr-confirm')?.addEventListener('click', () => {
                  const valid = parsedRows
                    .map((r) => ({ nomeProduto: String(r.nomeProduto || '').trim(), quantidade: Number(r.quantidade) }))
                    .filter((r) => r.nomeProduto && Number.isFinite(r.quantidade) && r.quantidade > 0);
                  if (valid.length === 0) {
                    showToast('Adicione pelo menos um item válido.', 'warning');
                    return;
                  }
                  const newItems = valid.map((r) => createEmptyItem({
                    nomeProduto: r.nomeProduto,
                    quantidade: r.quantidade,
                    setor: SECTORS.MARCENARIA,
                    unidade: 'UN'
                  }));
                  draft.draftItems = [...draft.draftItems, ...newItems];
                  closeModal();
                  drawForm();
                  showToast(`✅ ${newItems.length} item(ns) adicionado(s) à lista!`);
                });
              }
            });
          };

          document.getElementById('trm-import-print')?.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) openImportReviewModal({ imageFile: file });
          });

          document.getElementById('trm-paste-btn')?.addEventListener('click', async () => {
            try {
              if (navigator.clipboard?.read) {
                const clipItems = await navigator.clipboard.read();
                for (const ci of clipItems) {
                  const imgType = ci.types.find((t) => t.startsWith('image/'));
                  if (imgType) {
                    const blob = await ci.getType(imgType);
                    const file = new File([blob], 'print.png', { type: imgType });
                    openImportReviewModal({ imageFile: file });
                    return;
                  }
                }
              }
              if (navigator.clipboard?.readText) {
                const txt = await navigator.clipboard.readText();
                if (txt && txt.trim()) {
                  openImportReviewModal({ initialText: txt });
                  return;
                }
              }
            } catch {
              // navegador pediu permissão ou não suporta read(): abre modal p/ Ctrl+V manual
            }
            openImportReviewModal({ initialText: '' });
          });

          const termFormEl = document.getElementById('term-form');
          termFormEl?.addEventListener('paste', (e) => {
            const targetTag = e.target?.tagName;
            const clip = e.clipboardData;
            if (!clip) return;
            const imgItem = Array.from(clip.items || []).find((i) => i.type && i.type.startsWith('image/'));
            if (imgItem) {
              e.preventDefault();
              const file = imgItem.getAsFile();
              if (file) openImportReviewModal({ imageFile: file });
              return;
            }
            if (targetTag !== 'INPUT' && targetTag !== 'TEXTAREA') {
              const txt = clip.getData('text/plain');
              if (txt && txt.trim()) {
                e.preventDefault();
                openImportReviewModal({ initialText: txt });
              }
            }
          });

          document.getElementById('trm-cancel-form')?.addEventListener('click', () => {
            clearDraftPrintUrl();
            editingTerm = null;
            persistedSalesUi.editingTerm = null;
            persistedSalesUi.draft = null;
            setTab('termos');
          });

          document.getElementById('term-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            syncInputsToDraft();

            // Se o usuário digitou um item no formulário e esqueceu de clicar em "+ Adicionar à lista", inclui automaticamente
            const pendingNome = String(draft.builder.nomeProduto || '').trim();
            if (pendingNome) {
              const pendingQty = Number(draft.builder.quantidade);
              if (!Number.isFinite(pendingQty) || pendingQty <= 0) {
                showToast('Informe uma quantidade válida para o produto digitado.', 'warning');
                document.getElementById('trm-bld-qty')?.focus();
                return;
              }
              const pendingObj = {
                ...draft.builder,
                id: draft.builder.id || generateId('it'),
                nomeProduto: pendingNome,
                quantidade: pendingQty,
                unidade: String(draft.builder.unidade || 'UN').trim(),
                servico: String(draft.builder.servico || '').trim(),
                observacao: String(draft.builder.observacao || '').trim()
              };
              if (draft.editingItemIdx !== null && draft.draftItems[draft.editingItemIdx]) {
                draft.draftItems[draft.editingItemIdx] = pendingObj;
              } else {
                draft.draftItems.push(pendingObj);
              }
              draft.builder = createEmptyItem();
              draft.editingItemIdx = null;
            }

            if (draft.draftItems.length === 0) {
              showToast('Adicione pelo menos um produto à lista antes de salvar.', 'warning');
              document.getElementById('trm-bld-nome')?.focus();
              return;
            }

            const res = await onMutate('SAVE_PRODUCTION_TERM', {
              id: editingTerm?.id,
              cliente: draft.formCliente.trim(),
              numeroPedido: draft.formPedido.trim(),
              prazo: draft.formPrazo,
              telefone: draft.formTelefone.trim(),
              observacoes: draft.formObs.trim(),
              itens: draft.draftItems
            }, { waitForSync: true });

            if (res.ok) {
              clearDraftPrintUrl();
              editingTerm = null;
              persistedSalesUi.editingTerm = null;
              persistedSalesUi.draft = null;
              persistedSalesUi.activeTab = 'termos';
              showToast('✅ Termo de Produção salvo e enviado para a fábrica!');
              activeTab = 'termos';
              openPrintTermView(res.termo);
            } else {
              showToast(res.error || 'Erro ao salvar termo', 'error');
            }
          });

          if (focusSelector) {
            document.querySelector(focusSelector)?.focus();
          }
        }

        drawForm();
      }

      function renderBody() {
        if (activeTab === 'estoque') renderEstoqueTab();
        else if (activeTab === 'pedidos') renderPedidosTab();
        else if (activeTab === 'termos') renderTermosListTab();
        else if (activeTab === 'novo-termo') renderTermFormTab();
        else renderEstoqueTab();
      }

      renderBody();
    }
  };
}
