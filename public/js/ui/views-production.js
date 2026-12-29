import {
  escapeHtml,
  formatDateBR,
  formatNumber,
  getLocalDateStr,
  normalizeText
} from '../utils.js';
import {
  SECTORS,
  SECTOR_LABELS,
  UNITS,
  BREAKAGE_STAGES,
  computeProductionSummary,
  computeSalesOrders,
  filterByPeriod,
  getAllowedSectorsForUser,
  getMarceneirosList,
  formatMarceneiros,
  canRegisterProduction,
  canRegisterBreakage,
  canCorrectProduction,
  parseVoiceProduction,
  getRecordProduct,
  filterProductsWithWildcard
} from '../logic.js';
import { renderStatusPill, showToast, openModal, closeModal, compressImageFile, uploadOrKeepPhoto, productPhotoSrc, openCorrectionModal } from './components.js';
import { startVoiceCapture } from '../voice.js';
import { PRODUCT_PHOTOS } from '../seed.js';

export function openNewUnregisteredProductModal({ db = null, sector = SECTORS.MARCENARIA, onMutate, onSaved }) {
  let fotoData = '';
  let photoUploading = false;
  const marceneirosList = sector === SECTORS.MARCENARIA && db ? getMarceneirosList(db) : [];
  let selectedMarcIds = [];

  openModal({
    title: '📸 Novo Produto da Marcenaria',
    bodyHtml: `
      <div style="background:var(--amber-bg);color:var(--amber);padding:10px 12px;border-radius:10px;font-size:0.86rem;font-weight:700;margin-bottom:12px;">
        Item fora do catálogo? Tire uma foto e lance a produção. Na Conferência aparecerá o botão para cadastrar automaticamente.
      </div>
      <form id="unreg-prod-form">
        <div style="text-align:center;margin-bottom:12px;">
          <img id="up-preview" src="${productPhotoSrc(fotoData)}" alt="Foto do produto" style="width:170px;height:130px;object-fit:contain;margin:0 auto 8px;border-radius:12px;border:1px solid var(--border);background:var(--surface-alt);" />
          <label class="btn btn-primary btn-sm" style="display:inline-flex;cursor:pointer;">
            📷 TIRAR / ESCOLHER FOTO
            <input id="up-file" type="file" accept="image/*" capture="environment" style="display:none;" />
          </label>
        </div>

        <div class="field">
          <label for="up-nome">Nome do Produto Fabricado</label>
          <input id="up-nome" class="input" type="text" required placeholder="Ex: Armário Rústico 1,50m" autofocus />
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="up-unidade">Unidade</label>
            <select id="up-unidade" class="select">
              ${UNITS.map((u) => `<option value="${u}" ${u === 'UN' ? 'selected' : ''}>${u}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="up-qty">Quantidade</label>
            <input id="up-qty" type="number" min="1" step="any" inputmode="decimal" class="input input-qty" style="min-height:50px;font-size:1.35rem;" placeholder="0" required />
          </div>
        </div>

        <div class="field">
          <label>Destino da Produção</label>
          <div class="segmented-control" id="up-destino-seg">
            <button type="button" class="segmented-btn active" data-dest="ESTOQUE">📦 Para Estoque</button>
            <button type="button" class="segmented-btn" data-dest="PEDIDO">📋 Para Pedido</button>
          </div>
        </div>

        <div class="field" id="up-box-pedido" style="display:none;">
          <label for="up-numpedido">Número do Pedido</label>
          <input id="up-numpedido" class="input" type="text" placeholder="Ex: 1045" style="font-size:1.1rem;font-weight:700;" />
        </div>

        ${marceneirosList.length > 0 ? `
          <div class="field">
            <label>Marceneiro(s) que fizeram o serviço — pode marcar mais de um</label>
            <div class="chip-row" id="up-marc-chips" style="margin-bottom:0;">
              ${marceneirosList.map((m) => `
                <button type="button" class="chip" data-mid="${m.id}" style="min-height:36px;padding:6px 12px;font-size:0.84rem;">
                  🪚 ${escapeHtml(m.nome)}
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <button type="submit" class="btn btn-success btn-block btn-lg" style="margin-top:14px;">SALVAR PRODUÇÃO</button>
      </form>
    `,
    onMount: () => {
      const fileInp = document.getElementById('up-file');
      const prevImg = document.getElementById('up-preview');
      let selectedDest = 'ESTOQUE';
      const destBox = document.getElementById('up-box-pedido');
      const numPedInp = document.getElementById('up-numpedido');

      document.querySelectorAll('#up-destino-seg .segmented-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#up-destino-seg .segmented-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          selectedDest = btn.dataset.dest;
          if (selectedDest === 'PEDIDO') {
            destBox.style.display = 'block';
            numPedInp.focus();
          } else {
            destBox.style.display = 'none';
          }
        });
      });

      document.querySelectorAll('#up-marc-chips .chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mid = btn.dataset.mid;
          if (selectedMarcIds.includes(mid)) {
            selectedMarcIds = selectedMarcIds.filter((id) => id !== mid);
            btn.classList.remove('active');
            btn.textContent = btn.textContent.replace(/^✓\s*/, '');
          } else {
            selectedMarcIds.push(mid);
            btn.classList.add('active');
            if (!btn.textContent.trim().startsWith('✓')) {
              btn.textContent = `✓ ${btn.textContent.trim()}`;
            }
          }
        });
      });

      fileInp?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const submitBtn = document.querySelector('#unreg-prod-form button[type="submit"]');
        photoUploading = true;
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'ENVIANDO FOTO...';
        }
        try {
          const compressed = await compressImageFile(f, 640);
          prevImg.src = compressed;
          fotoData = await uploadOrKeepPhoto(compressed, 'unreg');
        } catch {
          showToast('Não foi possível processar a foto', 'error');
        } finally {
          photoUploading = false;
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'SALVAR PRODUÇÃO';
          }
        }
      });

      document.getElementById('unreg-prod-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (photoUploading) {
          showToast('Aguarde o envio da foto terminar...', 'warning');
          return;
        }
        const nome = document.getElementById('up-nome').value.trim();
        const unidade = document.getElementById('up-unidade').value;
        const quantidade = Number(document.getElementById('up-qty').value);
        if (!nome || !quantidade || quantidade <= 0) {
          showToast('Informe nome e quantidade válida', 'warning');
          return;
        }

        let numPedido = null;
        if (selectedDest === 'PEDIDO') {
          numPedido = numPedInp.value.trim();
          if (!numPedido) {
            showToast('Informe o número do pedido', 'warning');
            numPedInp.focus();
            return;
          }
        }

        const res = await onMutate('SAVE_UNREGISTERED_PRODUCTION', {
          nome,
          unidade,
          setor: sector,
          foto: fotoData,
          quantidade,
          tipoDestino: selectedDest,
          numeroPedido: numPedido,
          marceneiroIds: selectedMarcIds
        });

        if (res.ok) {
          closeModal();
          showToast('✅ Produção registrada');
          if (onSaved) onSaved(res);
        } else {
          showToast(res.error || 'Erro ao registrar produção', 'error');
        }
      });
    }
  });
}

export function startVoiceProductionFlow({ db, user, onMutate, navigate }) {
  const allowedSectors = getAllowedSectorsForUser(user);

  const handleTranscript = async (transcript) => {
    const parsed = parseVoiceProduction(transcript, db.produtos, allowedSectors);

    if (parsed.confidence === 'high' && parsed.product && parsed.quantity > 0) {
      const res = await onMutate('SAVE_PRODUCTION', {
        produtoId: parsed.product.id,
        quantidade: parsed.quantity,
        tipoDestino: parsed.tipoDestino || 'ESTOQUE',
        numeroPedido: parsed.numeroPedido || null,
        origem: 'voz'
      });
      if (res.ok) {
        const destTxt = parsed.tipoDestino === 'PEDIDO' ? ` (Pedido #${parsed.numeroPedido})` : '';
        showToast(`✅ Produção registrada: ${parsed.product.nome} — ${parsed.quantity} ${parsed.product.unidade}${destTxt}`);
      } else {
        showToast(res.error || 'Erro ao salvar', 'error');
      }
      return;
    }

    // Low confidence or ambiguous -> show compact correction modal
    const eligibleProducts = db.produtos.filter((p) => p.ativo !== false && allowedSectors.includes(p.setor));
    const selectedId = parsed.product?.id || eligibleProducts[0]?.id || '';
    const qtyVal = parsed.quantity && parsed.quantity > 0 ? parsed.quantity : '';
    let selectedDest = parsed.tipoDestino || 'ESTOQUE';

    openModal({
      title: '🎙️ Confirmar / Corrigir Registro',
      bodyHtml: `
        <div style="background:var(--surface-alt);border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:14px;">
          <div style="font-size:0.8rem;font-weight:700;color:var(--text-muted);">VOCÊ DISSE:</div>
          <div style="font-weight:800;margin-top:2px;">"${escapeHtml(transcript)}"</div>
          ${parsed.product && parsed.quantity ? `
            <div style="margin-top:8px;font-weight:700;color:var(--blue);">
              Entendi: ${escapeHtml(parsed.product.nome)} — ${parsed.quantity} ${escapeHtml(parsed.product.unidade)}
            </div>
          ` : ''}
        </div>
        <div class="field">
          <label for="vc-prod">Produto</label>
          <select id="vc-prod" class="select">
            ${eligibleProducts.map((p) => `
              <option value="${p.id}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(p.nome)} (${p.unidade})</option>
            `).join('')}
          </select>
        </div>
        <div class="field">
          <label for="vc-qty">Quantidade</label>
          <input id="vc-qty" type="number" min="1" step="any" class="input input-qty" value="${escapeHtml(qtyVal)}" placeholder="0" />
        </div>
        <div class="field">
          <label>Destino da Produção</label>
          <div class="segmented-control" id="vc-destino-seg">
            <button type="button" class="segmented-btn ${selectedDest === 'PEDIDO' ? '' : 'active'}" data-dest="ESTOQUE">📦 Para Estoque</button>
            <button type="button" class="segmented-btn ${selectedDest === 'PEDIDO' ? 'active' : ''}" data-dest="PEDIDO">📋 Para Pedido</button>
          </div>
        </div>
        <div class="field" id="vc-box-pedido" style="${selectedDest === 'PEDIDO' ? '' : 'display:none;'}">
          <label for="vc-numpedido">Número do Pedido</label>
          <input id="vc-numpedido" class="input" type="text" value="${escapeHtml(parsed.numeroPedido || '')}" placeholder="Ex: 1045" />
        </div>
        <div class="grid-2" style="margin-top:16px;">
          <button type="button" class="btn btn-outline" id="vc-retry">🎙️ Falar de Novo</button>
          <button type="button" class="btn btn-success" id="vc-save">SALVAR</button>
        </div>
      `,
      onMount: () => {
        const destBox = document.getElementById('vc-box-pedido');
        const numPedInp = document.getElementById('vc-numpedido');

        document.querySelectorAll('#vc-destino-seg .segmented-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            document.querySelectorAll('#vc-destino-seg .segmented-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            selectedDest = btn.dataset.dest;
            if (selectedDest === 'PEDIDO') {
              destBox.style.display = 'block';
              numPedInp?.focus();
            } else {
              destBox.style.display = 'none';
            }
          });
        });

        document.getElementById('vc-retry')?.addEventListener('click', () => {
          closeModal();
          startVoiceProductionFlow({ db, user, onMutate, navigate });
        });
        document.getElementById('vc-save')?.addEventListener('click', async () => {
          const prodId = document.getElementById('vc-prod').value;
          const qty = Number(document.getElementById('vc-qty').value);
          if (!prodId || !qty || qty <= 0) {
            showToast('Informe produto e quantidade válida', 'warning');
            return;
          }

          let numPedido = null;
          if (selectedDest === 'PEDIDO') {
            numPedido = numPedInp?.value.trim();
            if (!numPedido) {
              showToast('Informe o número do pedido', 'warning');
              numPedInp?.focus();
              return;
            }
          }

          const res = await onMutate('SAVE_PRODUCTION', {
            produtoId: prodId,
            quantidade: qty,
            tipoDestino: selectedDest,
            numeroPedido: numPedido,
            origem: 'voz'
          });
          if (res.ok) {
            closeModal();
            showToast('✅ Produção registrada');
          } else {
            showToast(res.error || 'Erro ao salvar', 'error');
          }
        });
      }
    });
  };

  openModal({
    title: '🎙️ Registrar Produção por Voz',
    bodyHtml: `
      <div style="text-align:center;padding:10px 0;">
        <div id="voice-mic-circle" class="voice-pulse" style="width:76px;height:76px;border-radius:999px;background:var(--blue);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:2rem;margin-bottom:12px;">🎙️</div>
        <div id="voice-status-msg" style="font-weight:800;font-size:1.05rem;">Ouvindo... Fale agora</div>
        <div style="font-size:0.86rem;color:var(--text-muted);margin-top:4px;">Ex: "Produzi 120 canaletas 14" ou "8 portas"</div>
      </div>
      <div id="voice-fallback-box" style="margin-top:14px;">
        <div class="field">
          <label for="voice-manual-text">Ou digite o comando de voz:</label>
          <div style="display:flex;gap:8px;">
            <input id="voice-manual-text" class="input" type="text" placeholder="Produzi 120 canaletas 14" />
            <button type="button" class="btn btn-primary" id="voice-manual-go">IR</button>
          </div>
        </div>
      </div>
    `,
    onMount: () => {
      const statusEl = document.getElementById('voice-status-msg');
      const circleEl = document.getElementById('voice-mic-circle');
      const manualInput = document.getElementById('voice-manual-text');

      const rec = startVoiceCapture({
        onStart: () => {
          if (statusEl) statusEl.textContent = 'Ouvindo... Fale o produto e quantidade';
        },
        onResult: (transcript) => {
          closeModal();
          handleTranscript(transcript);
        },
        onError: (errMsg) => {
          circleEl?.classList.remove('voice-pulse');
          if (statusEl) {
            statusEl.textContent = errMsg === 'FALLBACK'
              ? 'Microfone indisponível neste navegador. Digite abaixo:'
              : errMsg;
          }
          manualInput?.focus();
        }
      });

      document.getElementById('voice-manual-go')?.addEventListener('click', () => {
        const text = manualInput?.value.trim();
        if (!text) return;
        rec.stop();
        closeModal();
        handleTranscript(text);
      });

      manualInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const text = manualInput.value.trim();
          if (!text) return;
          rec.stop();
          closeModal();
          handleTranscript(text);
        }
      });
    }
  });
}

function renderSectorItemCard(rec, prod, userMap, canBreak, canCorrect = true) {
  const s = computeProductionSummary(rec);
  const resp = userMap.get(rec.usuarioId)?.nome || 'Operador';
  const marcLabel = formatMarceneiros(rec, userMap);
  return `
    <div class="board-card">
      <div style="display:flex;gap:12px;align-items:center;">
        <img src="${productPhotoSrc(prod?.foto)}" alt="${escapeHtml(prod?.nome || 'Produto')}" style="width:92px;height:92px;object-fit:contain;background:var(--surface-alt);border-radius:12px;border:1px solid var(--border);flex-shrink:0;padding:4px;" />
        <div style="flex:1;min-width:0;">
          <h3 class="board-card-title" style="font-size:1.08rem;">${escapeHtml(prod?.nome || 'Produto')}</h3>
          <div style="font-size:0.8rem;color:var(--text-muted);font-weight:700;margin-top:2px;">
            ${escapeHtml(rec.hora)} • ${escapeHtml(resp)}
          </div>
          ${marcLabel ? `<div style="font-size:0.8rem;color:var(--blue);font-weight:700;margin-top:2px;">🪚 Marceneiro(s): ${escapeHtml(marcLabel)}</div>` : ''}
          <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px;">
            ${renderStatusPill(s.statusTone, s.statusShort)}
            ${rec.tipoDestino === 'PEDIDO' ? renderStatusPill('blue', `📋 Pedido #${escapeHtml(rec.numeroPedido || '')}`) : renderStatusPill('gray', '📦 Estoque')}
            ${rec.produtoNaoCadastrado ? renderStatusPill('amber', '⚠️ Não cadastrado') : ''}
          </div>
        </div>
      </div>

      <div class="board-metrics">
        <div class="metric-item">
          <span class="metric-num">${formatNumber(s.produzida)}</span>
          <span class="metric-lbl">produzidas</span>
        </div>
        <div class="metric-item">
          <span class="metric-num" style="color:${s.quebrada > 0 ? 'var(--amber)' : 'inherit'};">${formatNumber(s.quebrada)}</span>
          <span class="metric-lbl">quebradas</span>
        </div>
        <div class="metric-item">
          <span class="metric-num" style="color:var(--green);">${formatNumber(s.aproveitavel)}</span>
          <span class="metric-lbl">aproveitáveis</span>
        </div>
      </div>

      <div style="display:flex;gap:8px;margin-top:8px;">
        ${canCorrect ? `
          <button type="button" class="btn btn-outline btn-sm btn-edit-prod-rec" data-prod-reg-id="${rec.id}" style="flex:1;">
            ✏️ Corrigir
          </button>
        ` : ''}
        ${canBreak && !s.entradaRealizada ? `
          <button type="button" class="btn btn-soft-amber btn-sm btn-break-item" data-prod-reg-id="${rec.id}" style="flex:1;">
            ⚠️ Quebra
          </button>
        ` : ''}
      </div>
    </div>
  `;
}

export function renderSectorProductionView({ db, user, sector, navigate, onMutate }) {
  const hoje = getLocalDateStr();
  const prodMap = new Map(db.produtos.map((p) => [p.id, p]));
  const userMap = new Map(db.usuarios.map((u) => [u.id, u]));

  const canProduce = canRegisterProduction(user);
  const canBreak = canRegisterBreakage(user);

  const todayItems = db.producoes
    .filter((r) => r.setor === sector && r.data === hoje)
    .sort((a, b) => b.hora.localeCompare(a.hora));

  const title = SECTOR_LABELS[sector] || 'PRODUÇÃO';
  const isMarcenaria = sector === SECTORS.MARCENARIA;

  return {
    html: `
      <div class="main-content">
        <div class="page-header">
          <div>
            <h1 class="page-title">${title}</h1>
            <div class="page-date">Produção de hoje • ${formatDateBR(hoje)}</div>
          </div>
        </div>

        ${canProduce ? `
          <div class="stack" style="margin-bottom:16px;">
            <button type="button" class="btn btn-primary btn-lg btn-block" id="btn-new-prod">
              + REGISTRAR PRODUÇÃO
            </button>
            ${isMarcenaria ? `
              <button type="button" class="btn btn-soft-amber btn-block" id="btn-new-unreg-prod">
                📸 + PRODUTO NOVO (TIRAR FOTO)
              </button>
              <button type="button" class="btn btn-success btn-block" id="btn-fast-prod">⚡ PRODUÇÃO RÁPIDA</button>
            ` : `
              <div class="grid-2">
                <button type="button" class="btn btn-success" id="btn-fast-prod">⚡ PRODUÇÃO RÁPIDA</button>
                <button type="button" class="btn btn-soft-blue" id="btn-voice-prod">🎙️ POR VOZ</button>
              </div>
            `}
          </div>
        ` : ''}

        ${canBreak && !isMarcenaria ? `
          <div class="grid-2" style="margin-bottom:16px;">
            <button type="button" class="btn btn-soft-amber" id="btn-reg-break">⚠️ REGISTRAR QUEBRA</button>
            <button type="button" class="btn btn-outline" id="btn-break-hist">📋 HIST. QUEBRAS</button>
          </div>
        ` : ''}

        ${(() => {
          const metaSetor = Number(db.config?.metasDiarias?.[sector]) || 0;
          if (metaSetor <= 0) return '';
          const totalHojeSetor = todayItems.reduce((acc, r) => acc + (Number(r.quantidade) || 0), 0);
          const pct = Math.min(100, Math.round((totalHojeSetor / metaSetor) * 100));
          const bateu = totalHojeSetor >= metaSetor;
          return `
            <div class="card" style="margin-bottom:14px;padding:12px 14px;">
              <div class="row-between" style="margin-bottom:6px;">
                <span class="fw-800" style="font-size:0.88rem;">🎯 META DIÁRIA DO SETOR</span>
                <span class="fw-800" style="color:${bateu ? 'var(--green)' : 'var(--blue)'};">
                  ${formatNumber(totalHojeSetor)} / ${formatNumber(metaSetor)} (${pct}%)${bateu ? ' ✅' : ''}
                </span>
              </div>
              <div style="height:10px;border-radius:999px;background:var(--surface-alt);overflow:hidden;border:1px solid var(--border);">
                <div style="height:100%;width:${pct}%;background:${bateu ? 'var(--green)' : 'var(--blue)'};transition:width 0.3s;"></div>
              </div>
            </div>
          `;
        })()}

        ${(() => {
          const pendingTerms = computeSalesOrders(db)
            .filter((o) => o.termo && o.orderStatus !== 'PRONTO' && o.itensProgresso.some((it) => it.setor === sector && it.itemStatus !== 'PRONTO'));
          if (pendingTerms.length === 0) return '';
          return `
            <div class="card" id="term-batch-card" style="margin-bottom:14px;border-color:#93C5FD;background:#F8FAFF;">
              <div class="row-between" style="margin-bottom:10px;gap:8px;flex-wrap:wrap;">
                <div class="fw-800" style="font-size:0.9rem;color:var(--blue);">
                  📝 TERMOS / PEDIDOS PARA PRODUZIR (${pendingTerms.length})
                </div>
                ${canProduce ? `
                  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                    <button type="button" class="btn btn-outline btn-sm" id="btn-term-select-all">☑️ Selecionar Todos</button>
                    <button type="button" class="btn btn-primary btn-sm" id="btn-term-launch-selected" disabled style="opacity:0.55;">
                      🚀 Lançar Selecionados (0)
                    </button>
                  </div>
                ` : ''}
              </div>
              <div class="stack" style="gap:8px;">
                ${pendingTerms.map((o) => {
                  const setorItens = o.itensProgresso.filter((it) => it.itemStatus !== 'PRONTO');
                  return `
                    <div style="background:var(--surface);border:1px solid ${o.atrasado ? '#FCA5A5' : 'var(--border)'};border-radius:10px;padding:10px;">
                      <div class="row-between" style="margin-bottom:8px;gap:6px;flex-wrap:wrap;">
                        <div class="fw-800" style="font-size:0.92rem;">
                          Pedido #${escapeHtml(o.numeroPedido)} — ${escapeHtml(o.cliente || '')}
                        </div>
                        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                          ${canProduce && setorItens.length > 1 ? `
                            <button type="button" class="btn btn-outline btn-sm btn-order-select-all" data-pedido="${escapeHtml(o.numeroPedido)}" style="min-height:28px;padding:2px 8px;font-size:0.74rem;">
                              ☑️ Todos (${setorItens.length})
                            </button>
                            <button type="button" class="btn btn-primary btn-sm btn-order-launch-all" data-pedido="${escapeHtml(o.numeroPedido)}" style="min-height:28px;padding:2px 10px;font-size:0.74rem;">
                              🚀 Lançar Todos
                            </button>
                          ` : ''}
                          <span class="status-pill ${o.atrasado ? 'status-red' : 'status-orange'}">
                            ${o.atrasado ? '🔴 ATRASADO • ' : ''}Prazo ${formatDateBR(o.prazo)}
                          </span>
                        </div>
                      </div>
                      <div class="stack" style="gap:8px;">
                        ${setorItens.map((it) => {
                          const stTone = it.itemStatus === 'PRONTO' ? 'blue' : it.itemStatus === 'PRODUZINDO' ? 'orange' : 'amber';
                          const stLabel = it.itemStatus === 'PRONTO' ? '🔵 PRONTO' : it.itemStatus === 'PRODUZINDO' ? '🟠 EM PRODUÇÃO' : '🟡 AGUARDANDO';
                          const otherSector = it.setor !== sector;
                          const otherLabel = it.setor === SECTORS.PRE_MOLDADOS ? '🧱 Pré-Moldados' : '🪵 Marcenaria';
                          const thisLabel = sector === SECTORS.PRE_MOLDADOS ? 'Pré-Moldados' : 'Marcenaria';
                          const launchQty = it.qtdRestante || it.quantidade || 1;
                          return `
                          <div class="term-batch-item-box" style="padding:8px;background:var(--surface-alt);border-radius:8px;font-size:0.84rem;font-weight:700;${otherSector ? 'border:1px dashed #F59E0B;' : ''}">
                            <div class="row-between" style="gap:8px;flex-wrap:wrap;align-items:flex-start;">
                              <div style="display:flex;gap:8px;align-items:flex-start;flex:1;min-width:180px;">
                                ${canProduce ? `
                                  <input type="checkbox" class="term-batch-chk"
                                    aria-label="Selecionar ${escapeHtml(it.nomeProduto)}"
                                    data-termo="${escapeHtml(o.termo.id)}"
                                    data-item="${escapeHtml(it.id)}"
                                    data-pedido="${escapeHtml(o.numeroPedido)}"
                                    data-cliente="${escapeHtml(o.cliente || '')}"
                                    data-prod="${escapeHtml(it.produtoId || '')}"
                                    data-nome="${escapeHtml(it.nomeProduto)}"
                                    data-qty="${launchQty}"
                                    data-un="${escapeHtml(it.unidade || 'UN')}"
                                    data-setor="${escapeHtml(it.setor || sector)}"
                                    data-foto="${escapeHtml(it.foto || '')}"
                                    data-mids="${escapeHtml((it.marceneiroIds || []).join(','))}"
                                    style="width:22px;height:22px;margin-top:2px;cursor:pointer;accent-color:var(--blue);flex-shrink:0;" />
                                ` : ''}
                                ${it.foto ? `<img src="${it.foto}" alt="" style="width:52px;height:52px;object-fit:cover;border-radius:8px;border:1px solid var(--border);flex-shrink:0;" />` : ''}
                                <div>
                                  <div>${escapeHtml(it.nomeProduto)} — <strong>${formatNumber(launchQty)} ${escapeHtml(it.unidade)}</strong> restante(s)</div>
                                  ${otherSector ? `<div style="font-size:0.75rem;color:var(--amber);margin-top:2px;">⚠️ Item cadastrado em: <strong>${otherLabel}</strong></div>` : ''}
                                  ${it.servico && it.servico !== 'Sem serviço' ? `<div class="text-muted" style="font-size:0.76rem;margin-top:2px;">🔧 ${escapeHtml(it.servico)}</div>` : ''}
                                  ${it.observacao ? `<div class="text-muted" style="font-size:0.76rem;">📝 ${escapeHtml(it.observacao)}</div>` : ''}
                                  ${it.marceneirosNomes?.length ? `<div style="font-size:0.78rem;color:var(--blue);margin-top:2px;">🪚 Marceneiro(s): <strong>${escapeHtml(it.marceneirosNomes.join(', '))}</strong></div>` : ''}
                                </div>
                              </div>
                              ${renderStatusPill(stTone, stLabel)}
                            </div>

                            ${isMarcenaria && canProduce ? `
                              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
                                ${otherSector ? `
                                  <button type="button" class="btn btn-outline btn-sm btn-move-term-sector"
                                    data-termo="${escapeHtml(o.termo.id)}"
                                    data-item="${escapeHtml(it.id)}"
                                    data-target-sector="${sector}"
                                    style="border-color:#F59E0B;color:var(--amber);">
                                    🔄 Mover p/ ${thisLabel}
                                  </button>
                                ` : ''}
                                <button type="button" class="btn ${it.itemStatus === 'PRODUZINDO' ? 'btn-warning' : 'btn-soft-amber'} btn-sm btn-term-status"
                                  data-termo="${escapeHtml(o.termo.id)}"
                                  data-item="${escapeHtml(it.id)}"
                                  data-status="PRODUZINDO">
                                  🟠 Em Produção
                                </button>
                                <button type="button" class="btn btn-success btn-sm btn-term-status"
                                  data-termo="${escapeHtml(o.termo.id)}"
                                  data-item="${escapeHtml(it.id)}"
                                  data-status="PRONTO">
                                  🔵 Pronto
                                </button>
                                <button type="button" class="btn btn-outline btn-sm btn-term-marc"
                                  data-termo="${escapeHtml(o.termo.id)}"
                                  data-item="${escapeHtml(it.id)}"
                                  data-nome="${escapeHtml(it.nomeProduto)}"
                                  data-mids="${escapeHtml((it.marceneiroIds || []).join(','))}">
                                  🪚 Marceneiro(s)
                                </button>
                                ${it.produtoId && !otherSector ? `
                                  <button type="button" class="btn btn-primary btn-sm btn-launch-term-item"
                                    data-prod="${escapeHtml(it.produtoId)}"
                                    data-pedido="${escapeHtml(o.numeroPedido)}"
                                    data-qty="${launchQty}"
                                    data-mids="${escapeHtml((it.marceneiroIds || []).join(','))}">
                                    Lançar
                                  </button>
                                ` : ''}
                              </div>
                            ` : (canProduce && (it.produtoId || otherSector) ? `
                              <div style="margin-top:8px;display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap;">
                                ${otherSector ? `
                                  <button type="button" class="btn btn-outline btn-sm btn-move-term-sector"
                                    data-termo="${escapeHtml(o.termo.id)}"
                                    data-item="${escapeHtml(it.id)}"
                                    data-target-sector="${sector}"
                                    style="border-color:#F59E0B;color:var(--amber);">
                                    🔄 Mover p/ ${thisLabel}
                                  </button>
                                ` : ''}
                                ${it.produtoId && !otherSector ? `
                                  <button type="button" class="btn btn-primary btn-sm btn-launch-term-item"
                                    data-prod="${escapeHtml(it.produtoId)}"
                                    data-pedido="${escapeHtml(o.numeroPedido)}"
                                    data-qty="${launchQty}"
                                    data-mids="${escapeHtml((it.marceneiroIds || []).join(','))}">
                                    Lançar
                                  </button>
                                ` : ''}
                              </div>
                            ` : '')}
                          </div>
                        `;
                        }).join('')}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        })()}

        <div class="section-title">Produzidos hoje (${todayItems.length})</div>

        ${todayItems.length === 0 ? `
          <div class="empty-state">
            Nenhuma produção registrada hoje neste setor.
          </div>
        ` : `
          <div class="grid-cards">
            ${todayItems.map((rec) => renderSectorItemCard(rec, getRecordProduct(rec, prodMap), userMap, canBreak && !isMarcenaria)).join('')}
          </div>
        `}
      </div>
    `,
    mount: () => {
      document.getElementById('btn-new-prod')?.addEventListener('click', () => navigate('registrar-producao', { sector }));
      document.getElementById('btn-new-unreg-prod')?.addEventListener('click', () => {
        openNewUnregisteredProductModal({ db, sector, onMutate });
      });
      const getCheckboxItemPayload = (chk) => ({
        termoId: chk.dataset.termo,
        termoItemId: chk.dataset.item,
        numeroPedido: chk.dataset.pedido,
        cliente: chk.dataset.cliente,
        produtoId: chk.dataset.prod || null,
        nomeProduto: chk.dataset.nome,
        quantidade: Number(chk.dataset.qty) || 1,
        unidade: chk.dataset.un || 'UN',
        setor: chk.dataset.setor || sector,
        foto: chk.dataset.foto || '',
        marceneiroIds: chk.dataset.mids ? chk.dataset.mids.split(',').filter(Boolean) : []
      });

      const syncBatchButtons = () => {
        const chks = Array.from(document.querySelectorAll('.term-batch-chk'));
        const checked = chks.filter((c) => c.checked);
        const launchBtn = document.getElementById('btn-term-launch-selected');
        const selAllBtn = document.getElementById('btn-term-select-all');
        if (launchBtn) {
          launchBtn.textContent = `🚀 Lançar Selecionados (${checked.length})`;
          launchBtn.disabled = checked.length === 0;
          launchBtn.style.opacity = checked.length === 0 ? '0.55' : '1';
        }
        if (selAllBtn && chks.length > 0) {
          const allChecked = checked.length === chks.length;
          selAllBtn.textContent = allChecked ? '☐ Desmarcar Todos' : '☑️ Selecionar Todos';
        }
      };

      const openBatchLaunchModal = (itemsList) => {
        if (!itemsList || itemsList.length === 0) {
          showToast('Selecione pelo menos um item para lançar.', 'warning');
          return;
        }
        const marcList = isMarcenaria ? getMarceneirosList(db) : [];
        let batchMarcIds = [];

        openModal({
          title: `🚀 Lançar ${itemsList.length} Item(ns) de Uma Vez`,
          bodyHtml: `
            <form id="term-batch-launch-form">
              <p class="text-muted" style="margin-top:0;font-size:0.84rem;font-weight:600;">
                Confira as quantidades e clique em confirmar para lançar todos os itens selecionados na produção:
              </p>

              <div class="stack" style="gap:8px;max-height:40vh;overflow-y:auto;margin-bottom:12px;">
                ${itemsList.map((it, idx) => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:var(--surface-alt);border:1px solid var(--border);border-radius:10px;">
                    <div style="flex:1;min-width:0;">
                      <div class="fw-800" style="font-size:0.9rem;">${escapeHtml(it.nomeProduto)}</div>
                      <div class="text-muted" style="font-size:0.76rem;font-weight:700;">
                        Pedido #${escapeHtml(it.numeroPedido)}${it.cliente ? ` — ${escapeHtml(it.cliente)}` : ''} • ${escapeHtml(it.unidade)}
                      </div>
                    </div>
                    <input type="number" min="0.01" step="any" class="input tbl-qty-inp" data-idx="${idx}" value="${it.quantidade}" style="width:82px;min-height:40px;text-align:center;font-weight:800;" required />
                  </div>
                `).join('')}
              </div>

              ${isMarcenaria && marcList.length > 0 ? `
                <div class="field" style="margin-bottom:14px;">
                  <label>Marceneiro(s) (opcional — aplica para todos os selecionados)</label>
                  <div class="chip-row" id="tbl-marc-chips">
                    ${marcList.map((m) => `
                      <button type="button" class="chip tbl-marc-chip" data-mid="${m.id}" style="min-height:36px;padding:6px 12px;font-size:0.82rem;">
                        🪚 ${escapeHtml(m.nome)}
                      </button>
                    `).join('')}
                  </div>
                </div>
              ` : ''}

              <button type="submit" class="btn btn-success btn-block btn-lg">
                💾 LANÇAR TODOS (${itemsList.length})
              </button>
            </form>
          `,
          onMount: () => {
            document.querySelectorAll('.tbl-marc-chip').forEach((chip) => {
              chip.addEventListener('click', () => {
                const mid = chip.dataset.mid;
                if (batchMarcIds.includes(mid)) {
                  batchMarcIds = batchMarcIds.filter((id) => id !== mid);
                  chip.classList.remove('active');
                  chip.textContent = chip.textContent.replace(/^✓\s*/, '');
                } else {
                  batchMarcIds.push(mid);
                  chip.classList.add('active');
                  if (!chip.textContent.trim().startsWith('✓')) {
                    chip.textContent = `✓ ${chip.textContent.trim()}`;
                  }
                }
              });
            });

            document.getElementById('term-batch-launch-form')?.addEventListener('submit', async (e) => {
              e.preventDefault();
              const qtyInputs = Array.from(document.querySelectorAll('.tbl-qty-inp'));
              const payloadItens = itemsList.map((it, idx) => {
                const qty = Number(qtyInputs[idx]?.value);
                return {
                  termoId: it.termoId,
                  termoItemId: it.termoItemId,
                  produtoId: it.produtoId || null,
                  nomeProduto: it.nomeProduto,
                  quantidade: qty,
                  unidade: it.unidade,
                  setor: sector,
                  foto: it.foto || '',
                  tipoDestino: 'PEDIDO',
                  numeroPedido: it.numeroPedido,
                  marceneiroIds: batchMarcIds.length > 0 ? batchMarcIds : it.marceneiroIds
                };
              }).filter((x) => Number.isFinite(x.quantidade) && x.quantidade > 0);

              if (payloadItens.length === 0) {
                showToast('Informe quantidades válidas.', 'warning');
                return;
              }

              const res = await onMutate('SAVE_PRODUCTION_BATCH', {
                setor: sector,
                origem: 'termo_lote',
                marceneiroIds: batchMarcIds,
                itens: payloadItens
              });

              if (res.ok) {
                closeModal();
                showToast(`✅ ${res.createdCount || payloadItens.length} item(ns) lançado(s) de uma vez!`);
              } else {
                showToast(res.error || 'Erro ao lançar em lote', 'error');
              }
            });
          }
        });
      };

      document.querySelectorAll('.term-batch-chk').forEach((chk) => {
        chk.addEventListener('change', syncBatchButtons);
      });

      document.getElementById('btn-term-select-all')?.addEventListener('click', () => {
        const chks = Array.from(document.querySelectorAll('.term-batch-chk'));
        if (chks.length === 0) return;
        const allChecked = chks.every((c) => c.checked);
        chks.forEach((c) => { c.checked = !allChecked; });
        syncBatchButtons();
      });

      document.getElementById('btn-term-launch-selected')?.addEventListener('click', () => {
        const selected = Array.from(document.querySelectorAll('.term-batch-chk:checked')).map(getCheckboxItemPayload);
        openBatchLaunchModal(selected);
      });

      document.querySelectorAll('.btn-order-select-all').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ped = btn.dataset.pedido;
          const chks = Array.from(document.querySelectorAll('.term-batch-chk')).filter((c) => c.dataset.pedido === ped);
          if (chks.length === 0) return;
          const allChecked = chks.every((c) => c.checked);
          chks.forEach((c) => { c.checked = !allChecked; });
          syncBatchButtons();
        });
      });

      document.querySelectorAll('.btn-order-launch-all').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ped = btn.dataset.pedido;
          const chks = Array.from(document.querySelectorAll('.term-batch-chk')).filter((c) => c.dataset.pedido === ped);
          chks.forEach((c) => { c.checked = true; });
          syncBatchButtons();
          openBatchLaunchModal(chks.map(getCheckboxItemPayload));
        });
      });

      document.querySelectorAll('.btn-move-term-sector').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const targetSector = btn.dataset.targetSector;
          const res = await onMutate('UPDATE_TERM_ITEM_PROGRESS', {
            termoId: btn.dataset.termo,
            itemId: btn.dataset.item,
            setor: targetSector
          });
          if (res.ok) {
            showToast(`🔄 Item movido para ${targetSector === SECTORS.MARCENARIA ? 'Marcenaria' : 'Pré-Moldados'}!`);
          } else {
            showToast(res.error || 'Erro ao mover setor', 'error');
          }
        });
      });

      document.querySelectorAll('.btn-term-status').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const nextStatus = btn.dataset.status;
          const res = await onMutate('UPDATE_TERM_ITEM_PROGRESS', {
            termoId: btn.dataset.termo,
            itemId: btn.dataset.item,
            manualStatus: nextStatus
          });
          if (res.ok) {
            showToast(nextStatus === 'PRONTO' ? '🔵 Item marcado como PRONTO!' : '🟠 Item marcado como EM PRODUÇÃO!');
          } else {
            showToast(res.error || 'Erro ao atualizar status', 'error');
          }
        });
      });

      document.querySelectorAll('.btn-term-marc').forEach((btn) => {
        btn.addEventListener('click', () => {
          const termoId = btn.dataset.termo;
          const itemId = btn.dataset.item;
          const nomeItem = btn.dataset.nome || 'Item';
          const marcList = getMarceneirosList(db);
          let selectedIds = btn.dataset.mids ? btn.dataset.mids.split(',').filter(Boolean) : [];

          if (marcList.length === 0) {
            showToast('Nenhum marceneiro cadastrado no sistema.', 'warning');
            return;
          }

          openModal({
            title: `🪚 Marceneiro(s): ${nomeItem}`,
            bodyHtml: `
              <p class="text-muted" style="margin-top:0;font-size:0.88rem;font-weight:600;">
                Selecione quem fez o serviço (pode marcar mais de um):
              </p>
              <div class="chip-row" id="tm-marc-chips" style="margin-bottom:16px;">
                ${marcList.map((m) => {
                  const active = selectedIds.includes(m.id);
                  return `
                    <button type="button" class="chip ${active ? 'active' : ''}" data-mid="${m.id}" style="min-height:40px;padding:8px 14px;">
                      ${active ? '✓ ' : ''}🪚 ${escapeHtml(m.nome)}
                    </button>
                  `;
                }).join('')}
              </div>
              <button type="button" class="btn btn-success btn-block btn-lg" id="tm-save-marc">
                💾 SALVAR MARCENEIRO(S)
              </button>
            `,
            onMount: () => {
              document.querySelectorAll('#tm-marc-chips .chip').forEach((chip) => {
                chip.addEventListener('click', () => {
                  const mid = chip.dataset.mid;
                  if (selectedIds.includes(mid)) {
                    selectedIds = selectedIds.filter((id) => id !== mid);
                    chip.classList.remove('active');
                    chip.textContent = chip.textContent.replace(/^✓\s*/, '');
                  } else {
                    selectedIds.push(mid);
                    chip.classList.add('active');
                    if (!chip.textContent.trim().startsWith('✓')) {
                      chip.textContent = `✓ ${chip.textContent.trim()}`;
                    }
                  }
                });
              });

              document.getElementById('tm-save-marc')?.addEventListener('click', async () => {
                const res = await onMutate('UPDATE_TERM_ITEM_PROGRESS', {
                  termoId,
                  itemId,
                  marceneiroIds: selectedIds
                });
                if (res.ok) {
                  closeModal();
                  showToast('✅ Marceneiro(s) atualizado(s)!');
                } else {
                  showToast(res.error || 'Erro ao salvar marceneiros', 'error');
                }
              });
            }
          });
        });
      });

      document.querySelectorAll('.btn-launch-term-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          navigate('registrar-producao', {
            sector,
            produtoId: btn.dataset.prod,
            tipoDestino: 'PEDIDO',
            numeroPedido: btn.dataset.pedido,
            quantidade: btn.dataset.qty,
            marceneiroIds: btn.dataset.mids ? btn.dataset.mids.split(',').filter(Boolean) : []
          });
        });
      });
      document.getElementById('btn-fast-prod')?.addEventListener('click', () => navigate('producao-rapida', { sector }));
      document.getElementById('btn-voice-prod')?.addEventListener('click', () => {
        startVoiceProductionFlow({ db, user, onMutate, navigate });
      });
      document.getElementById('btn-reg-break')?.addEventListener('click', () => navigate('registrar-quebra', { sector }));
      document.getElementById('btn-break-hist')?.addEventListener('click', () => navigate('quebras'));

      document.querySelectorAll('.btn-break-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          navigate('registrar-quebra', { sector, producaoId: btn.dataset.prodRegId });
        });
      });

      document.querySelectorAll('.btn-edit-prod-rec').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rec = db.producoes.find((r) => r.id === btn.dataset.prodRegId);
          if (rec) openCorrectionModal({ rec, db, user, onMutate });
        });
      });
    }
  };
}

export function renderTodayProductionHubView({ db, user, navigate, onMutate }) {
  const hoje = getLocalDateStr();
  const allowedSectors = getAllowedSectorsForUser(user);
  const prodMap = new Map(db.produtos.map((p) => [p.id, p]));
  const userMap = new Map(db.usuarios.map((u) => [u.id, u]));

  const todayItems = db.producoes
    .filter((r) => r.data === hoje && allowedSectors.includes(r.setor))
    .sort((a, b) => b.hora.localeCompare(a.hora));

  const canProduce = canRegisterProduction(user);
  const canBreak = canRegisterBreakage(user);

  return {
    html: `
      <div class="main-content">
        <div class="page-header">
          <div>
            <h1 class="page-title">PRODUÇÃO DE HOJE</h1>
            <div class="page-date">📅 ${formatDateBR(hoje)}</div>
          </div>
        </div>

        ${canProduce ? `
          <div class="stack" style="margin-bottom:16px;">
            <button type="button" class="btn btn-primary btn-lg btn-block" id="hub-new-prod">
              + REGISTRAR PRODUÇÃO
            </button>
            <div class="grid-2">
              <button type="button" class="btn btn-success" id="hub-fast-prod">⚡ PRODUÇÃO RÁPIDA</button>
              <button type="button" class="btn btn-soft-blue" id="hub-voice-prod">🎙️ REGISTRAR POR VOZ</button>
            </div>
          </div>
        ` : ''}

        <div class="section-title">Registros de Hoje (${todayItems.length})</div>
        ${todayItems.length === 0 ? `
          <div class="empty-state">Nenhuma produção registrada hoje.</div>
        ` : `
          <div class="grid-cards">
            ${todayItems.map((rec) => renderSectorItemCard(rec, getRecordProduct(rec, prodMap), userMap, canBreak && !isMarcenaria)).join('')}
          </div>
        `}
      </div>
    `,
    mount: () => {
      document.getElementById('hub-new-prod')?.addEventListener('click', () => navigate('registrar-producao'));
      document.getElementById('hub-fast-prod')?.addEventListener('click', () => navigate('producao-rapida'));
      document.getElementById('hub-voice-prod')?.addEventListener('click', () => {
        startVoiceProductionFlow({ db, user, onMutate, navigate });
      });
      document.querySelectorAll('.btn-break-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          navigate('registrar-quebra', { producaoId: btn.dataset.prodRegId });
        });
      });
      document.querySelectorAll('.btn-edit-prod-rec').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rec = db.producoes.find((r) => r.id === btn.dataset.prodRegId);
          if (rec) openCorrectionModal({ rec, db, user, onMutate });
        });
      });
    }
  };
}

export function renderRegisterProductionView({ db, user, params = {}, navigate, onMutate }) {
  const allowedSectors = getAllowedSectorsForUser(user);
  let selectedSector = params.sector && allowedSectors.includes(params.sector) ? params.sector : (allowedSectors.length === 1 ? allowedSectors[0] : 'ALL');
  let selectedProductId = params.produtoId || null;
  let searchTerm = '';

  const activeProducts = db.produtos.filter((p) => p.ativo !== false && allowedSectors.includes(p.setor));

  const getFilteredProducts = () => {
    const bySector = selectedSector === 'ALL' ? activeProducts : activeProducts.filter((p) => p.setor === selectedSector);
    const rawQ = String(searchTerm || '').trim();
    if (!rawQ) return bySector;
    if (rawQ.includes('%')) {
      return filterProductsWithWildcard(bySector, rawQ, 200);
    }
    const q = normalizeText(rawQ);
    if (!q) return bySector;
    return bySector.filter((p) => normalizeText(`${p.nome} ${p.codigo || ''} ${p.descricao || ''}`).includes(q));
  };

  return {
    html: `
      <div class="main-content">
        <div class="page-header">
          <div>
            <h1 class="page-title">+ REGISTRAR PRODUÇÃO</h1>
            <div class="page-date">📅 Hoje • ${formatDateBR(getLocalDateStr())}</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="reg-back-btn">Voltar</button>
        </div>

        <div id="reg-step-container"></div>
      </div>
    `,
    mount: () => {
      const container = document.getElementById('reg-step-container');
      document.getElementById('reg-back-btn')?.addEventListener('click', () => {
        if (selectedProductId) {
          selectedProductId = null;
          renderStep();
        } else {
          navigate(params.sector === SECTORS.PRE_MOLDADOS ? 'premoldados' : params.sector === SECTORS.MARCENARIA ? 'marcenaria' : 'producao');
        }
      });

      function renderStep() {
        if (!selectedProductId) {
          const renderGridHtml = () => {
            const list = getFilteredProducts();
            if (activeProducts.filter((p) => selectedSector === 'ALL' || p.setor === selectedSector).length === 0) {
              return `
                <div class="empty-state">
                  Nenhum produto cadastrado neste setor ainda.<br/>
                  Entre como Administrador em <strong>🏷️ PRODUTOS</strong> para cadastrar.
                </div>
              `;
            }
            if (list.length === 0) {
              return `
                <div class="empty-state">
                  Nenhum produto encontrado para "<strong>${escapeHtml(searchTerm.trim())}</strong>".
                </div>
              `;
            }
            return `
              <div class="grid-cards grid-cards-3">
                ${list.map((p) => `
                  <button type="button" class="product-select-card" data-pick-prod="${p.id}">
                    <img src="${productPhotoSrc(p.foto)}" alt="${escapeHtml(p.nome)}" class="product-photo-md" />
                    <div class="product-select-name">${escapeHtml(p.nome)}</div>
                    <div class="product-select-meta">${escapeHtml(p.codigo || '')} • ${escapeHtml(p.unidade)}</div>
                  </button>
                `).join('')}
              </div>
            `;
          };

          const bindPickButtons = () => {
            container.querySelectorAll('[data-pick-prod]').forEach((btn) => {
              btn.addEventListener('click', () => {
                selectedProductId = btn.dataset.pickProd;
                renderStep();
              });
            });
          };

          container.innerHTML = `
            ${allowedSectors.length > 1 ? `
              <div class="chip-row">
                <button type="button" class="chip ${selectedSector === 'ALL' ? 'active' : ''}" data-sec="ALL">Todos</button>
                <button type="button" class="chip ${selectedSector === SECTORS.PRE_MOLDADOS ? 'active' : ''}" data-sec="${SECTORS.PRE_MOLDADOS}">🧱 Pré-Moldados</button>
                <button type="button" class="chip ${selectedSector === SECTORS.MARCENARIA ? 'active' : ''}" data-sec="${SECTORS.MARCENARIA}">🪵 Marcenaria</button>
              </div>
            ` : ''}

            <div class="field" style="margin-bottom:12px;">
              <input id="reg-prod-search" type="search" class="input" placeholder="🔎 Pesquisar produto por nome ou código..." value="${escapeHtml(searchTerm)}" autocomplete="off" />
            </div>

            ${(selectedSector === SECTORS.MARCENARIA || selectedSector === 'ALL') && allowedSectors.includes(SECTORS.MARCENARIA) ? `
              <button type="button" class="btn btn-soft-amber btn-block" id="reg-unreg-mar-btn" style="margin-bottom:12px;">
                📸 + PRODUTO NOVO DA MARCENARIA (TIRAR FOTO)
              </button>
            ` : ''}

            <div id="reg-prod-grid-wrap">
              ${renderGridHtml()}
            </div>
          `;

          const searchInp = document.getElementById('reg-prod-search');
          const gridWrap = document.getElementById('reg-prod-grid-wrap');
          searchInp?.addEventListener('input', (e) => {
            searchTerm = e.target.value;
            if (gridWrap) {
              gridWrap.innerHTML = renderGridHtml();
              bindPickButtons();
            }
          });

          document.getElementById('reg-unreg-mar-btn')?.addEventListener('click', () => {
            openNewUnregisteredProductModal({
              db,
              sector: SECTORS.MARCENARIA,
              onMutate,
              onSaved: () => navigate('marcenaria')
            });
          });

          container.querySelectorAll('[data-sec]').forEach((btn) => {
            btn.addEventListener('click', () => {
              selectedSector = btn.dataset.sec;
              renderStep();
            });
          });
          bindPickButtons();
          return;
        }

        const prod = activeProducts.find((p) => p.id === selectedProductId);
        if (!prod) {
          selectedProductId = null;
          renderStep();
          return;
        }
        const initialDest = params.tipoDestino === 'PEDIDO' ? 'PEDIDO' : 'ESTOQUE';
        const initialPedido = params.numeroPedido || '';
        const initialQty = params.quantidade || '';
        const marceneirosList = prod.setor === SECTORS.MARCENARIA ? getMarceneirosList(db) : [];
        let selectedMarcIds = Array.isArray(params.marceneiroIds) ? [...params.marceneiroIds] : [];
        if (selectedMarcIds.length === 0 && marceneirosList.some((m) => m.id === user.id)) {
          selectedMarcIds = [user.id];
        }

        container.innerHTML = `
          <div class="card" style="max-width:480px;margin:0 auto;">
            <img src="${productPhotoSrc(prod.foto)}" alt="${escapeHtml(prod.nome)}" class="product-photo-lg" />
            <h2 style="margin:12px 0 4px;font-size:1.3rem;font-weight:800;text-align:center;">${escapeHtml(prod.nome)}</h2>
            <div style="text-align:center;color:var(--text-muted);font-weight:700;margin-bottom:14px;">
              ${SECTOR_LABELS[prod.setor]} • Unidade: ${escapeHtml(prod.unidade)}
            </div>

            <form id="save-prod-form">
              <div class="field">
                <label for="qty-input">QUANTIDADE (${escapeHtml(prod.unidade)})</label>
                <input id="qty-input" type="number" min="0.01" step="any" inputmode="decimal" class="input input-qty" placeholder="0" value="${escapeHtml(initialQty)}" required autofocus />
              </div>

              <div class="qty-presets">
                <button type="button" class="chip preset-add" data-add="1">+1</button>
                <button type="button" class="chip preset-add" data-add="5">+5</button>
                <button type="button" class="chip preset-add" data-add="10">+10</button>
                <button type="button" class="chip preset-add" data-add="50">+50</button>
                <button type="button" class="chip preset-add" data-add="100">+100</button>
              </div>

              <div class="field" style="margin-top:14px;">
                <label>Destino da Produção</label>
                <div class="segmented-control" id="reg-destino-seg">
                  <button type="button" class="segmented-btn ${initialDest === 'ESTOQUE' ? 'active' : ''}" data-dest="ESTOQUE">📦 Para Estoque</button>
                  <button type="button" class="segmented-btn ${initialDest === 'PEDIDO' ? 'active' : ''}" data-dest="PEDIDO">📋 Para Pedido</button>
                </div>
              </div>

              <div class="field" id="reg-box-pedido" style="${initialDest === 'PEDIDO' ? '' : 'display:none;'}">
                <label for="reg-numpedido">Número do Pedido</label>
                <input id="reg-numpedido" class="input" type="text" value="${escapeHtml(initialPedido)}" placeholder="Ex: 1045" style="font-size:1.15rem;font-weight:700;" />
              </div>

              ${marceneirosList.length > 0 ? `
                <div class="field">
                  <label>Marceneiro(s) que fizeram o serviço — pode selecionar mais de um</label>
                  <div class="chip-row" id="reg-marc-chips" style="margin-bottom:0;">
                    ${marceneirosList.map((m) => {
                      const active = selectedMarcIds.includes(m.id);
                      return `
                        <button type="button" class="chip ${active ? 'active' : ''}" data-mid="${m.id}" style="min-height:38px;padding:6px 12px;font-size:0.86rem;">
                          ${active ? '✓ ' : ''}🪚 ${escapeHtml(m.nome)}
                        </button>
                      `;
                    }).join('')}
                  </div>
                </div>
              ` : ''}

              <button type="submit" class="btn btn-success btn-block btn-lg" style="margin-top:16px;">SALVAR PRODUÇÃO</button>
            </form>

            <button type="button" class="btn btn-outline btn-block" id="btn-change-prod" style="margin-top:10px;">
              Trocar Produto
            </button>
          </div>
        `;

        const qtyInp = document.getElementById('qty-input');
        qtyInp?.focus();

        let selectedDest = initialDest;
        const destBox = document.getElementById('reg-box-pedido');
        const numPedInp = document.getElementById('reg-numpedido');

        container.querySelectorAll('#reg-marc-chips .chip').forEach((btn) => {
          btn.addEventListener('click', () => {
            const mid = btn.dataset.mid;
            if (selectedMarcIds.includes(mid)) {
              selectedMarcIds = selectedMarcIds.filter((id) => id !== mid);
              btn.classList.remove('active');
              btn.textContent = btn.textContent.replace(/^✓\s*/, '');
            } else {
              selectedMarcIds.push(mid);
              btn.classList.add('active');
              if (!btn.textContent.trim().startsWith('✓')) {
                btn.textContent = `✓ ${btn.textContent.trim()}`;
              }
            }
          });
        });

        container.querySelectorAll('#reg-destino-seg .segmented-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            container.querySelectorAll('#reg-destino-seg .segmented-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            selectedDest = btn.dataset.dest;
            if (selectedDest === 'PEDIDO') {
              destBox.style.display = 'block';
              numPedInp?.focus();
            } else {
              destBox.style.display = 'none';
            }
          });
        });

        container.querySelectorAll('.preset-add').forEach((btn) => {
          btn.addEventListener('click', () => {
            const cur = Number(qtyInp.value) || 0;
            qtyInp.value = cur + Number(btn.dataset.add);
          });
        });

        document.getElementById('btn-change-prod')?.addEventListener('click', () => {
          selectedProductId = null;
          renderStep();
        });

        document.getElementById('save-prod-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const qty = Number(qtyInp.value);
          if (!qty || qty <= 0) {
            showToast('Informe uma quantidade maior que zero', 'warning');
            return;
          }

          let numPedido = null;
          if (selectedDest === 'PEDIDO') {
            numPedido = numPedInp?.value.trim();
            if (!numPedido) {
              showToast('Informe o número do pedido', 'warning');
              numPedInp?.focus();
              return;
            }
          }

          const res = await onMutate('SAVE_PRODUCTION', {
            produtoId: prod.id,
            quantidade: qty,
            tipoDestino: selectedDest,
            numeroPedido: numPedido,
            marceneiroIds: selectedMarcIds,
            origem: 'manual'
          });
          if (res.ok) {
            showToast('✅ Produção registrada');
            navigate(prod.setor === SECTORS.PRE_MOLDADOS ? 'premoldados' : 'marcenaria');
          } else {
            showToast(res.error || 'Erro ao registrar produção', 'error');
          }
        });
      }

      renderStep();
    }
  };
}

export function renderFastProductionView({ db, user, params = {}, navigate, onMutate }) {
  const allowedSectors = getAllowedSectorsForUser(user);
  const products = db.produtos.filter((p) => {
    if (p.ativo === false || !allowedSectors.includes(p.setor)) return false;
    if (params.sector && allowedSectors.includes(params.sector)) return p.setor === params.sector;
    return true;
  });

  const sessionSaved = [];

  return {
    html: `
      <div class="main-content main-narrow">
        <div class="page-header">
          <div>
            <h1 class="page-title">⚡ PRODUÇÃO RÁPIDA</h1>
            <div class="page-date">Salva e continua na mesma tela</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="fast-back">Sair</button>
        </div>

        <div class="card">
          <form id="fast-prod-form">
            <div class="field" style="margin-bottom:8px;">
              <label for="fast-prod-search">Pesquisar produto</label>
              <input id="fast-prod-search" type="search" class="input" placeholder="🔎 Digite o nome ou código do produto..." autocomplete="off" />
            </div>

            <div class="field">
              <label for="fast-prod-select">Produto</label>
              <select id="fast-prod-select" class="select" required>
                <option value="">[ selecionar produto ]</option>
                ${products.map((p) => `
                  <option value="${p.id}">${escapeHtml(p.nome)} (${escapeHtml(p.unidade)})</option>
                `).join('')}
              </select>
            </div>

            <div id="fast-prod-preview" style="display:none;margin-bottom:12px;"></div>

            <div class="field">
              <label for="fast-qty">Quantidade</label>
              <input id="fast-qty" type="number" min="0.01" step="any" inputmode="decimal" class="input input-qty" placeholder="0" required />
            </div>

            <div class="field">
              <label>Destino da Produção</label>
              <div class="segmented-control" id="fast-destino-seg">
                <button type="button" class="segmented-btn active" data-dest="ESTOQUE">📦 Estoque</button>
                <button type="button" class="segmented-btn" data-dest="PEDIDO">📋 Pedido</button>
              </div>
            </div>

            <div class="field" id="fast-box-pedido" style="display:none;">
              <label for="fast-numpedido">Número do Pedido</label>
              <input id="fast-numpedido" class="input" type="text" placeholder="Ex: 1045" style="font-weight:700;" />
            </div>

            <button type="submit" class="btn btn-success btn-block btn-lg" style="margin-top:14px;">SALVAR</button>
          </form>
        </div>

        <div class="section-title">Lançados nesta sessão</div>
        <div id="fast-session-list" class="stack">
          <div class="empty-state">Pronto para registrar vários produtos seguidos.</div>
        </div>
      </div>
    `,
    mount: () => {
      const searchInp = document.getElementById('fast-prod-search');
      const sel = document.getElementById('fast-prod-select');
      const qtyInp = document.getElementById('fast-qty');
      const preview = document.getElementById('fast-prod-preview');
      const listEl = document.getElementById('fast-session-list');
      let selectedDest = 'ESTOQUE';
      const destBox = document.getElementById('fast-box-pedido');
      const numPedInp = document.getElementById('fast-numpedido');

      const updateFastPreview = (prod) => {
        if (prod) {
          preview.style.display = 'flex';
          preview.style.alignItems = 'center';
          preview.style.gap = '10px';
          preview.innerHTML = `
            <img src="${productPhotoSrc(prod.foto)}" alt="" style="width:60px;height:60px;object-fit:contain;border-radius:10px;border:1px solid var(--border);background:var(--surface-alt);" />
            <div>
              <div class="fw-800">${escapeHtml(prod.nome)}</div>
              <div class="text-muted" style="font-size:0.85rem;font-weight:700;">${SECTOR_LABELS[prod.setor]} • ${escapeHtml(prod.unidade)}</div>
            </div>
          `;
        } else {
          preview.style.display = 'none';
        }
      };

      const renderFastOptions = (term = '') => {
        const q = normalizeText(term);
        const filtered = q
          ? products.filter((p) => normalizeText(`${p.nome} ${p.codigo || ''} ${p.descricao || ''}`).includes(q))
          : products;
        const currentVal = sel.value;
        const optionsHtml = filtered.length === 0
          ? `<option value="">[ nenhum produto encontrado ]</option>`
          : `<option value="">[ selecionar produto${q ? ` (${filtered.length})` : ''} ]</option>` +
            filtered.map((p) => `<option value="${p.id}">${escapeHtml(p.nome)} (${escapeHtml(p.unidade)})</option>`).join('');
        sel.innerHTML = optionsHtml;

        if (q && filtered.length === 1) {
          sel.value = filtered[0].id;
          updateFastPreview(filtered[0]);
        } else if (filtered.some((p) => p.id === currentVal)) {
          sel.value = currentVal;
          updateFastPreview(filtered.find((p) => p.id === currentVal));
        } else {
          sel.value = '';
          updateFastPreview(null);
        }
      };

      searchInp?.addEventListener('input', (e) => {
        renderFastOptions(e.target.value);
      });

      document.querySelectorAll('#fast-destino-seg .segmented-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#fast-destino-seg .segmented-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          selectedDest = btn.dataset.dest;
          if (selectedDest === 'PEDIDO') {
            destBox.style.display = 'block';
            numPedInp?.focus();
          } else {
            destBox.style.display = 'none';
          }
        });
      });

      document.getElementById('fast-back')?.addEventListener('click', () => {
        navigate(params.sector === SECTORS.PRE_MOLDADOS ? 'premoldados' : params.sector === SECTORS.MARCENARIA ? 'marcenaria' : 'inicio');
      });

      sel?.addEventListener('change', () => {
        const prod = products.find((p) => p.id === sel.value);
        updateFastPreview(prod);
        if (prod) qtyInp.focus();
      });

      document.getElementById('fast-prod-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const prod = products.find((p) => p.id === sel.value);
        const qty = Number(qtyInp.value);
        if (!prod || !qty || qty <= 0) {
          showToast('Selecione o produto e informe a quantidade', 'warning');
          return;
        }

        let numPedido = null;
        if (selectedDest === 'PEDIDO') {
          numPedido = numPedInp?.value.trim();
          if (!numPedido) {
            showToast('Informe o número do pedido', 'warning');
            numPedInp?.focus();
            return;
          }
        }

        const res = await onMutate('SAVE_PRODUCTION', {
          produtoId: prod.id,
          quantidade: qty,
          tipoDestino: selectedDest,
          numeroPedido: numPedido,
          origem: 'rapida'
        });

        if (res.ok) {
          showToast(`✅ ${prod.nome} — ${qty} salvo!`);
          sessionSaved.unshift({
            nome: prod.nome,
            qty,
            unidade: prod.unidade,
            hora: res.record.hora,
            tipoDestino: selectedDest,
            numeroPedido: numPedido
          });
          listEl.innerHTML = sessionSaved.map((item) => `
            <div class="card row-between" style="padding:12px 14px;">
              <div>
                <div class="fw-800">${escapeHtml(item.nome)}</div>
                <div class="text-muted" style="font-size:0.8rem;display:flex;gap:6px;align-items:center;margin-top:2px;">
                  <span>${item.hora}</span>
                  <span>•</span>
                  <span>${item.tipoDestino === 'PEDIDO' ? `📋 Pedido #${escapeHtml(item.numeroPedido)}` : '📦 Estoque'}</span>
                </div>
              </div>
              <span class="status-pill status-green">+${formatNumber(item.qty)} ${escapeHtml(item.unidade)}</span>
            </div>
          `).join('');

          // Reset inputs and remain on same screen!
          if (searchInp) searchInp.value = '';
          renderFastOptions('');
          sel.value = '';
          qtyInp.value = '';
          preview.style.display = 'none';
          if (searchInp) searchInp.focus();
          else sel.focus();
        } else {
          showToast(res.error || 'Erro ao salvar', 'error');
        }
      });
    }
  };
}

export function renderRegisterBreakageView({ db, user, params = {}, navigate, onMutate }) {
  const hoje = getLocalDateStr();
  const prodMap = new Map(db.produtos.map((p) => [p.id, p]));
  const allowedSectors = getAllowedSectorsForUser(user);

  const candidates = db.producoes
    .filter((r) => allowedSectors.includes(r.setor) && r.status !== 'ENTRADA_REALIZADA')
    .sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`));

  const fallbackAll = candidates.length > 0 ? candidates : db.producoes
    .filter((r) => allowedSectors.includes(r.setor))
    .sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`))
    .slice(0, 20);

  let selectedId = params.producaoId || fallbackAll[0]?.id || '';

  return {
    html: `
      <div class="main-content main-narrow">
        <div class="page-header">
          <div>
            <h1 class="page-title">⚠️ REGISTRAR QUEBRA</h1>
            <div class="page-date">Cálculo automático de aproveitáveis</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="brk-back">Voltar</button>
        </div>

        ${fallbackAll.length === 0 ? `
          <div class="empty-state">Nenhuma produção registrada para lançar quebra.</div>
        ` : `
          <div class="card">
            <form id="break-form">
              <div class="field">
                <label for="brk-rec">Lote / Produto Produzido</label>
                <select id="brk-rec" class="select" required>
                  ${fallbackAll.map((r) => {
                    const p = getRecordProduct(r, prodMap);
                    return `<option value="${r.id}" ${r.id === selectedId ? 'selected' : ''}>
                      ${escapeHtml(p?.nome || 'Produto')} — ${r.quantidade} ${p?.unidade || 'UN'} (${r.data === hoje ? 'Hoje' : formatDateBR(r.data)} ${r.hora})
                    </option>`;
                  }).join('')}
                </select>
              </div>

              <div id="brk-preview" style="margin-bottom:14px;"></div>

              <div class="field">
                <label for="brk-qty">Quantidade Quebrada (a adicionar)</label>
                <input id="brk-qty" type="number" min="1" step="any" inputmode="decimal" class="input input-qty" placeholder="0" required autofocus />
              </div>

              <div id="brk-calc-box" style="background:var(--surface-alt);border:1.5px solid var(--border);border-radius:12px;padding:12px;margin-bottom:14px;text-align:center;">
                <div style="font-size:0.82rem;font-weight:700;color:var(--text-muted);">APROVEITÁVEIS ESTIMADOS</div>
                <div id="brk-aprov-val" style="font-size:1.8rem;font-weight:800;color:var(--green);">--</div>
              </div>

              <div class="field">
                <label for="brk-etapa">Etapa onde ocorreu a quebra</label>
                <select id="brk-etapa" class="select">
                  ${BREAKAGE_STAGES.map((st) => `<option value="${escapeHtml(st)}">${escapeHtml(st)}</option>`).join('')}
                </select>
              </div>

              <div class="field">
                <label for="brk-motivo">Motivo / Observação (opcional)</label>
                <input id="brk-motivo" type="text" class="input" placeholder="Ex: Trinca no manuseio" />
              </div>

              <button type="submit" class="btn btn-warning btn-block btn-lg">SALVAR QUEBRA</button>
            </form>
          </div>
        `}
      </div>
    `,
    mount: () => {
      document.getElementById('brk-back')?.addEventListener('click', () => {
        navigate(params.sector === SECTORS.MARCENARIA ? 'marcenaria' : 'premoldados');
      });

      const recSel = document.getElementById('brk-rec');
      const qtyInp = document.getElementById('brk-qty');
      const prevEl = document.getElementById('brk-preview');
      const aprovEl = document.getElementById('brk-aprov-val');

      function updateCalc() {
        const rec = fallbackAll.find((r) => r.id === recSel?.value);
        if (!rec) return;
        const prod = getRecordProduct(rec, prodMap);
        const curQuebra = Number(rec.quantidadeQuebrada) || 0;
        const addQ = Math.max(0, Number(qtyInp?.value) || 0);
        const totalQ = curQuebra + addQ;
        const aprov = Math.max(0, rec.quantidade - totalQ);

        if (prevEl) {
          prevEl.innerHTML = `
            <div style="display:flex;align-items:center;gap:12px;">
              <img src="${productPhotoSrc(prod?.foto)}" alt="" style="width:76px;height:76px;object-fit:contain;border-radius:10px;border:1px solid var(--border);background:var(--surface-alt);" />
              <div>
                <div class="fw-800">${escapeHtml(prod?.nome || '')}</div>
                <div style="font-size:0.9rem;font-weight:700;">Produzidas: ${rec.quantidade} • Quebras atuais: ${curQuebra}</div>
              </div>
            </div>
          `;
        }
        if (aprovEl) {
          if (totalQ > rec.quantidade) {
            aprovEl.style.color = 'var(--red)';
            aprovEl.textContent = 'Excede produção!';
          } else {
            aprovEl.style.color = 'var(--green)';
            aprovEl.textContent = `${aprov} ${prod?.unidade || 'UN'}`;
          }
        }
      }

      recSel?.addEventListener('change', updateCalc);
      qtyInp?.addEventListener('input', updateCalc);
      updateCalc();

      document.getElementById('break-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const rec = fallbackAll.find((r) => r.id === recSel.value);
        const qAdd = Number(qtyInp.value);
        if (!rec || !qAdd || qAdd <= 0) {
          showToast('Informe a quantidade quebrada', 'warning');
          return;
        }
        const res = await onMutate('REGISTER_BREAKAGE', {
          producaoId: rec.id,
          quantidade: qAdd,
          etapa: document.getElementById('brk-etapa')?.value || 'Outro',
          motivo: document.getElementById('brk-motivo').value.trim() || 'Quebra operacional'
        });
        if (res.ok) {
          showToast(`✅ Quebra registrada! Aproveitáveis: ${res.record.quantidadeAproveitavel}`);
          navigate(rec.setor === SECTORS.MARCENARIA ? 'marcenaria' : 'premoldados');
        } else {
          showToast(res.error || 'Erro ao registrar quebra', 'error');
        }
      });
    }
  };
}

export function renderBreakageHistoryView({ db, user, navigate }) {
  let period = 'mes';
  let customStart = '';
  let customEnd = '';

  const prodMap = new Map(db.produtos.map((p) => [p.id, p]));
  const userMap = new Map(db.usuarios.map((u) => [u.id, u]));
  const allowedSectors = getAllowedSectorsForUser(user);

  return {
    html: `
      <div class="main-content">
        <div class="page-header">
          <div>
            <h1 class="page-title">⚠️ HISTÓRICO DE QUEBRAS</h1>
            <div class="page-date">Controle de perdas e aproveitamento</div>
          </div>
          ${canRegisterBreakage(user) ? `<button type="button" class="btn btn-soft-amber btn-sm" id="qbr-new-btn">+ Nova Quebra</button>` : ''}
        </div>

        <div class="chip-row" id="qbr-period-chips">
          <button type="button" class="chip" data-per="hoje">Hoje</button>
          <button type="button" class="chip" data-per="7dias">7 dias</button>
          <button type="button" class="chip active" data-per="mes">Este mês</button>
          <button type="button" class="chip" data-per="personalizado">Personalizado</button>
        </div>

        <div id="qbr-custom-range" style="display:none;margin-bottom:12px;" class="card">
          <div class="grid-2">
            <div class="field" style="margin-bottom:0;">
              <label>De</label>
              <input type="date" id="qbr-start" class="input" />
            </div>
            <div class="field" style="margin-bottom:0;">
              <label>Até</label>
              <input type="date" id="qbr-end" class="input" />
            </div>
          </div>
        </div>

        <div id="qbr-list" class="grid-cards"></div>
      </div>
    `,
    mount: () => {
      document.getElementById('qbr-new-btn')?.addEventListener('click', () => navigate('registrar-quebra'));

      const listEl = document.getElementById('qbr-list');
      const customBox = document.getElementById('qbr-custom-range');

      function renderList() {
        const allAllowed = db.quebras.filter((q) => {
          const p = prodMap.get(q.produtoId);
          return !p || allowedSectors.includes(p.setor);
        });
        const filtered = filterByPeriod(allAllowed, period, customStart, customEnd)
          .sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`));

        if (filtered.length === 0) {
          listEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Nenhuma quebra registrada no período selecionado.</div>`;
          return;
        }

        listEl.innerHTML = filtered.map((q) => {
          const prod = prodMap.get(q.produtoId);
          const resp = userMap.get(q.usuarioId)?.nome || 'Operador';
          return `
            <div class="board-card">
              <div style="display:flex;gap:12px;align-items:center;">
                <img src="${productPhotoSrc(prod?.foto)}" alt="" style="width:84px;height:84px;object-fit:contain;border-radius:10px;border:1px solid var(--border);background:var(--surface-alt);flex-shrink:0;" />
                <div style="flex:1;min-width:0;">
                  <div class="fw-800" style="font-size:1.05rem;">${escapeHtml(prod?.nome || 'Produto')}</div>
                  <div class="text-muted" style="font-size:0.82rem;font-weight:700;">
                    📅 ${formatDateBR(q.data)} ${q.hora} • ${escapeHtml(resp)}
                  </div>
                  <div style="font-size:0.84rem;color:var(--amber);font-weight:700;margin-top:4px;">
                    ⚠️ ${q.etapa ? `[${escapeHtml(q.etapa)}] ` : ''}${escapeHtml(q.motivo || 'Quebra')}
                  </div>
                </div>
              </div>
              <div class="board-metrics">
                <div class="metric-item">
                  <span class="metric-num">${formatNumber(q.quantidadeProduzida)}</span>
                  <span class="metric-lbl">produzida</span>
                </div>
                <div class="metric-item">
                  <span class="metric-num" style="color:var(--red);">${formatNumber(q.quantidade)}</span>
                  <span class="metric-lbl">quebrada</span>
                </div>
                <div class="metric-item">
                  <span class="metric-num" style="color:var(--green);">${formatNumber(q.quantidadeAproveitavel)}</span>
                  <span class="metric-lbl">aproveitável</span>
                </div>
              </div>
            </div>
          `;
        }).join('');
      }

      document.querySelectorAll('#qbr-period-chips .chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#qbr-period-chips .chip').forEach((c) => c.classList.remove('active'));
          btn.classList.add('active');
          period = btn.dataset.per;
          customBox.style.display = period === 'personalizado' ? 'block' : 'none';
          renderList();
        });
      });

      document.getElementById('qbr-start')?.addEventListener('change', (e) => {
        customStart = e.target.value;
        renderList();
      });
      document.getElementById('qbr-end')?.addEventListener('change', (e) => {
        customEnd = e.target.value;
        renderList();
      });

      renderList();
    }
  };
}
