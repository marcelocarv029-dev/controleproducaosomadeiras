import { escapeHtml } from './utils.js';
import { renderTermDocumentHtml } from './logic.js';

const rootEl = document.getElementById('sign-app');
const params = new URLSearchParams(window.location.search);
const token = String(params.get('t') || '').trim();

function formatSignedAtBR(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function renderErrorState(title, message) {
  rootEl.innerHTML = `
    <div class="card public-sign-card" style="text-align:center;padding:28px 20px;border-color:#FECACA;background:#FEF2F2;">
      <div style="font-size:2rem;margin-bottom:8px;">⚠️</div>
      <div style="font-size:1.2rem;font-weight:900;color:#991B1B;">${escapeHtml(title)}</div>
      <p style="margin:8px 0 0;color:#7F1D1D;font-weight:600;">${escapeHtml(message)}</p>
    </div>
  `;
}

function initSignatureCanvas(canvas, onStrokeChange) {
  const ctx = canvas.getContext('2d');
  let drawing = false;
  let hasDrawn = false;
  let lastPt = null;

  function setupSize() {
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(rect.width || 600, 300);
    const h = Math.max(rect.height || 190, 150);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#0F172A';
  }

  setupSize();

  function getPoint(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    drawing = true;
    lastPt = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(lastPt.x, lastPt.y);
    ctx.lineTo(lastPt.x + 0.01, lastPt.y + 0.01);
    ctx.stroke();
    if (!hasDrawn) {
      hasDrawn = true;
      onStrokeChange?.(true);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    e.preventDefault();
    const pt = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(lastPt.x, lastPt.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPt = pt;
  });

  const stop = () => {
    drawing = false;
    lastPt = null;
  };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);

  return {
    clear() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      hasDrawn = false;
      onStrokeChange?.(false);
    },
    isEmpty() {
      return !hasDrawn;
    },
    toDataUrl() {
      // Exporta em tamanho compacto para armazenamento leve mantendo nitidez
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = 560;
      exportCanvas.height = 180;
      const ectx = exportCanvas.getContext('2d');
      ectx.drawImage(canvas, 0, 0, exportCanvas.width, exportCanvas.height);
      return exportCanvas.toDataURL('image/png');
    }
  };
}

function renderTermPage(termo) {
  const sig = termo.assinaturaCliente || {};
  const isCanceled = termo.status === 'CANCELADO';
  const isSigned = sig.status === 'ASSINADO' && Boolean(sig.imagemUrl);

  rootEl.innerHTML = `
    ${isCanceled ? `
      <div class="card public-sign-card no-print" style="border-color:#FECACA;background:#FEF2F2;">
        <div style="font-weight:900;color:#991B1B;font-size:1.05rem;">❌ Termo de Produção Cancelado</div>
        <div style="color:#7F1D1D;font-weight:600;margin-top:4px;">Este termo foi cancelado pelo vendedor e não pode mais ser assinado.</div>
      </div>
    ` : isSigned ? `
      <div class="card public-sign-card no-print" style="border-color:#86EFAC;background:#F0FDF4;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div>
          <div style="font-weight:900;color:#166534;font-size:1.05rem;">✅ Termo Assinado Eletronicamente</div>
          <div style="color:#15803D;font-weight:700;font-size:0.9rem;margin-top:2px;">
            Assinado por <strong>${escapeHtml(sig.nomeAssinante)}</strong> em ${escapeHtml(formatSignedAtBR(sig.assinadoEm))}
          </div>
          ${sig.hashDocumento ? `
            <div style="color:#166534;font-size:0.78rem;margin-top:2px;">
              Código de integridade: <code>${escapeHtml(String(sig.hashDocumento).slice(0, 16).toUpperCase())}</code>
            </div>
          ` : ''}
        </div>
        <button type="button" id="btn-print-signed" class="btn btn-primary btn-sm">🖨️ Imprimir / Salvar PDF</button>
      </div>
    ` : `
      <div class="card public-sign-card no-print" style="border-color:#BFDBFE;background:#EFF6FF;">
        <div style="font-weight:900;color:#1E40AF;font-size:1rem;">✍️ Conferência e Assinatura Online</div>
        <div style="color:#1E3A8A;font-size:0.88rem;font-weight:600;margin-top:2px;">
          Confira abaixo todos os itens, quantidades e o prazo do seu Termo de Produção e assine ao final.
        </div>
      </div>
    `}

    <div class="print-term-page">
      ${renderTermDocumentHtml(termo, { publicMode: !isSigned && !isCanceled, itemLayout: 'list' })}
    </div>

    ${!isCanceled && !isSigned ? `
      <form id="sign-form" class="card public-sign-card stack no-print" style="gap:12px;">
        <div>
          <div style="font-size:1.05rem;font-weight:900;color:#0F172A;">Assinar este Termo de Produção</div>
          ${sig.invalidadaEm ? `
            <div style="margin-top:6px;padding:8px 10px;border-radius:8px;background:#FEF3C7;color:#92400E;font-size:0.84rem;font-weight:700;">
              ⚠️ Uma assinatura anterior foi redefinida${sig.motivoInvalidacao ? ` (${escapeHtml(sig.motivoInvalidacao)})` : ''}. Assine novamente esta versão atualizada.
            </div>
          ` : ''}
        </div>

        <label style="display:flex;flex-direction:column;gap:4px;">
          <span class="field-label">SEU NOME COMPLETO *</span>
          <input id="sig-nome" type="text" class="input" required maxlength="120" value="${escapeHtml(termo.cliente || '')}" placeholder="Digite seu nome completo" autocomplete="name" />
        </label>

        <div>
          <div class="row-between" style="margin-bottom:6px;">
            <span class="field-label" style="margin:0;">ASSINE NO QUADRO ABAIXO (DEDO OU MOUSE) *</span>
            <button type="button" id="btn-clear-sig" class="btn btn-outline btn-sm">🧹 Limpar</button>
          </div>
          <div class="sig-canvas-wrap">
            <div class="sig-canvas-guide"></div>
            <canvas id="sig-canvas" aria-label="Quadro para desenhar sua assinatura"></canvas>
          </div>
        </div>

        <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;font-size:0.9rem;font-weight:700;color:#1E293B;">
          <input id="sig-agree" type="checkbox" style="width:20px;height:20px;margin-top:2px;flex-shrink:0;" />
          <span>Li e concordo com todos os itens, medidas, observações e prazo descritos neste Termo de Produção.</span>
        </label>

        <div id="sig-feedback" style="display:none;padding:10px 12px;border-radius:8px;font-weight:700;font-size:0.9rem;"></div>

        <button type="submit" id="btn-submit-sig" class="btn btn-primary" style="min-height:48px;font-size:1rem;font-weight:900;">
          ✍️ CONFIRMAR E ASSINAR TERMO
        </button>
      </form>
    ` : ''}
  `;

  if (isSigned) {
    document.getElementById('btn-print-signed')?.addEventListener('click', () => window.print());
    return;
  }

  if (!isCanceled) {
    const canvas = document.getElementById('sig-canvas');
    const pad = initSignatureCanvas(canvas);
    const form = document.getElementById('sign-form');
    const feedback = document.getElementById('sig-feedback');
    const submitBtn = document.getElementById('btn-submit-sig');

    const showFeedback = (msg) => {
      feedback.style.display = 'block';
      feedback.style.background = '#FEF2F2';
      feedback.style.color = '#991B1B';
      feedback.textContent = msg;
    };

    document.getElementById('btn-clear-sig')?.addEventListener('click', () => {
      pad.clear();
      feedback.style.display = 'none';
    });

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      feedback.style.display = 'none';

      const nomeAssinante = document.getElementById('sig-nome')?.value.trim() || '';
      const agreed = Boolean(document.getElementById('sig-agree')?.checked);

      if (nomeAssinante.length < 2) {
        showFeedback('Informe seu nome completo antes de assinar.');
        document.getElementById('sig-nome')?.focus();
        return;
      }
      if (pad.isEmpty()) {
        showFeedback('Desenhe sua assinatura no quadro acima.');
        return;
      }
      if (!agreed) {
        showFeedback('Marque a confirmação de concordância com o Termo de Produção.');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = '⏳ Salvando assinatura...';

      try {
        const res = await fetch('/api/termo-publico', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token,
            nomeAssinante,
            imagemDataUrl: pad.toDataUrl()
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          showFeedback(data?.error || 'Não foi possível registrar a assinatura. Tente novamente.');
          submitBtn.disabled = false;
          submitBtn.textContent = '✍️ CONFIRMAR E ASSINAR TERMO';
          return;
        }
        renderTermPage(data.termo);
      } catch {
        showFeedback('Falha de conexão com a internet. Tente novamente.');
        submitBtn.disabled = false;
        submitBtn.textContent = '✍️ CONFIRMAR E ASSINAR TERMO';
      }
    });
  }
}

async function boot() {
  if (!token) {
    renderErrorState('Link inválido', 'Este endereço não possui um código de Termo de Produção válido.');
    return;
  }
  try {
    const res = await fetch(`/api/termo-publico?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
    const data = await res.json();
    if (!res.ok || !data.ok || !data.termo) {
      renderErrorState('Termo não encontrado', data?.error || 'Verifique com a loja se o link foi atualizado.');
      return;
    }
    renderTermPage(data.termo);
  } catch {
    renderErrorState('Sem conexão', 'Não foi possível carregar o Termo de Produção agora. Tente novamente.');
  }
}

boot();
