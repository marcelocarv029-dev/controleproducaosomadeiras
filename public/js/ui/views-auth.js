import { escapeHtml, getLocalDateStr, formatDateBR } from '../utils.js';
import { ROLES, ROLE_LABELS, SECTORS, canAccessModule } from '../logic.js';

export function renderLoginView({ onLogin, errorMsg = '' }) {
  return {
    html: `
      <div class="login-wrap">
        <div class="login-card">
          <div class="login-brand">
            <div class="login-logo-box">
              <img src="/icons/icon.svg" alt="Controle de Produção" style="width:100%;height:100%;" />
            </div>
            <h1 class="login-title">CONTROLE DE PRODUÇÃO</h1>
            <p class="login-sub">Pré-Moldados &amp; Marcenaria</p>
          </div>

          <form id="login-form" autocomplete="on">
            <div class="field">
              <label for="login-user">Usuário</label>
              <input id="login-user" class="input" type="text" placeholder="Digite seu usuário" required autocomplete="username" />
            </div>
            <div class="field">
              <label for="login-pass">Senha</label>
              <input id="login-pass" class="input" type="password" placeholder="Digite sua senha" required autocomplete="current-password" />
            </div>
            <div style="margin: 10px 0 16px; display: flex; align-items: center; gap: 8px;">
              <input type="checkbox" id="login-remember" checked style="width: 18px; height: 18px; cursor: pointer; accent-color: var(--blue);" />
              <label for="login-remember" style="margin: 0; font-size: 0.9rem; font-weight: 700; color: var(--text); cursor: pointer; user-select: none;">
                Manter conectado
              </label>
            </div>
            ${errorMsg ? `<div class="div-alert" style="margin-bottom:12px;">${escapeHtml(errorMsg)}</div>` : ''}
            <button type="submit" class="btn btn-dark btn-block btn-lg">ENTRAR</button>
          </form>
        </div>
      </div>
    `,
    mount: () => {
      const form = document.getElementById('login-form');
      const userInp = document.getElementById('login-user');
      const passInp = document.getElementById('login-pass');
      const remInp = document.getElementById('login-remember');

      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = form.querySelector('button[type="submit"]');
        if (btn) {
          btn.disabled = true;
          btn.textContent = 'ENTRANDO...';
        }
        try {
          await onLogin(userInp.value.trim(), passInp.value, remInp ? remInp.checked : true);
        } finally {
          if (btn && document.body.contains(btn)) {
            btn.disabled = false;
            btn.textContent = 'ENTRAR';
          }
        }
      });
    }
  };
}

export function renderHomeView({ user, navigate, onStartVoiceSearch }) {
  const hoje = formatDateBR(getLocalDateStr());
  const tiles = [];

  if (user.perfil === ROLES.ADMIN) {
    tiles.push({ route: 'premoldados', icon: '🧱', label: 'PRÉ-MOLDADOS', cls: '' });
    tiles.push({ route: 'marcenaria', icon: '🪵', label: 'MARCENARIA', cls: '' });
    tiles.push({ route: 'conferencia', icon: '📋', label: 'CONFERÊNCIA', cls: 'accent-blue' });
    tiles.push({ route: 'painel', icon: '👔', label: 'PAINEL', cls: 'accent-green' });
    tiles.push({ route: 'vendedor', icon: '💼', label: 'VENDEDORES', cls: 'accent-blue' });
    tiles.push({ route: 'pedidos', icon: '🧾', label: 'PEDIDOS', cls: '' });
    tiles.push({ route: 'estoque', icon: '📦', label: 'ESTOQUE & SAÍDAS', cls: 'accent-green' });
    tiles.push({ route: 'entradas', icon: '📥', label: 'ENTRADAS', cls: '' });
    tiles.push({ route: 'relatorios', icon: '📊', label: 'RELATÓRIOS', cls: '' });
    tiles.push({ route: 'produtos', icon: '🏷️', label: 'PRODUTOS', cls: '' });
    tiles.push({ route: 'usuarios', icon: '👥', label: 'USUÁRIOS', cls: 'accent-blue' });
    tiles.push({ route: 'configuracoes', icon: '⚙️', label: 'CONFIGURAÇÕES', cls: '' });
  } else if (user.perfil === ROLES.PRODUCAO) {
    const isMarcenariaOnly = user.setor === SECTORS.MARCENARIA;
    if (canAccessModule(user, 'premoldados')) {
      tiles.push({ route: 'premoldados', icon: '🧱', label: 'PRÉ-MOLDADOS', cls: 'accent-blue' });
    }
    if (canAccessModule(user, 'marcenaria')) {
      tiles.push({ route: 'marcenaria', icon: '🪵', label: 'MARCENARIA', cls: 'accent-orange' });
    }
    tiles.push({ route: 'producao-rapida', icon: '⚡', label: 'PRODUÇÃO RÁPIDA', cls: 'accent-green' });
    tiles.push({ route: 'termos', icon: '📝', label: 'TERMOS DE PROD.', cls: 'accent-orange' });
    tiles.push({ route: 'pedidos', icon: '🧾', label: 'PEDIDOS', cls: '' });
    if (!isMarcenariaOnly) {
      tiles.push({ action: 'voice-search', icon: '🎙️', label: 'PESQUISAR POR VOZ', cls: '' });
      tiles.push({ route: 'quebras', icon: '⚠️', label: 'QUEBRAS', cls: '' });
    } else {
      tiles.push({ route: 'pesquisar', icon: '🔎', label: 'PESQUISAR', cls: '' });
    }
    tiles.push({ route: 'historico', icon: '📋', label: 'HISTÓRICO', cls: '' });
  } else if (user.perfil === ROLES.CONFERENCIA) {
    tiles.push({ route: 'conferencia', icon: '📋', label: 'CONFERÊNCIA', cls: 'accent-blue' });
    tiles.push({ route: 'estoque', icon: '📦', label: 'ESTOQUE & SAÍDAS', cls: 'accent-green' });
    tiles.push({ route: 'termos', icon: '📝', label: 'TERMOS DE PROD.', cls: 'accent-orange' });
    tiles.push({ route: 'pedidos', icon: '🧾', label: 'PEDIDOS', cls: '' });
    tiles.push({ route: 'entradas', icon: '📥', label: 'ENTRADAS', cls: '' });
    tiles.push({ route: 'quebras', icon: '⚠️', label: 'QUEBRAS', cls: 'accent-orange' });
    tiles.push({ route: 'pesquisar', icon: '🔎', label: 'PESQUISAR', cls: '' });
    tiles.push({ route: 'historico', icon: '📑', label: 'HISTÓRICO', cls: '' });
  } else if (user.perfil === ROLES.VENDEDOR) {
    tiles.push({ route: 'vendedor', icon: '💼', label: 'ESTOQUE & VENDAS', cls: 'accent-green' });
    tiles.push({ route: 'pedidos', icon: '🧾', label: 'STATUS PEDIDOS', cls: 'accent-blue' });
    tiles.push({ route: 'termos', icon: '📝', label: 'TERMOS DE PROD.', cls: 'accent-orange' });
    tiles.push({ route: 'pesquisar', icon: '🔎', label: 'PESQUISAR', cls: '' });
  } else if (user.perfil === ROLES.PATRAO) {
    tiles.push({ route: 'painel', icon: '👔', label: 'PAINEL DO PATRÃO', cls: 'accent-green' });
    tiles.push({ route: 'vendedor', icon: '💼', label: 'VENDEDORES', cls: 'accent-blue' });
    tiles.push({ route: 'pedidos', icon: '🧾', label: 'PEDIDOS', cls: 'accent-blue' });
    tiles.push({ route: 'estoque', icon: '📦', label: 'ESTOQUE & SAÍDAS', cls: '' });
    tiles.push({ route: 'premoldados', icon: '🧱', label: 'PRÉ-MOLDADOS', cls: '' });
    tiles.push({ route: 'marcenaria', icon: '🪵', label: 'MARCENARIA', cls: '' });
    tiles.push({ route: 'entradas', icon: '📥', label: 'ENTRADAS', cls: '' });
    tiles.push({ route: 'quebras', icon: '⚠️', label: 'QUEBRAS', cls: '' });
    tiles.push({ route: 'relatorios', icon: '📊', label: 'RELATÓRIOS', cls: '' });
    tiles.push({ route: 'pesquisar', icon: '🔎', label: 'PESQUISAR', cls: '' });
  }

  return {
    html: `
      <div class="main-content main-narrow">
        <div class="page-header">
          <div>
            <h1 class="page-title">Olá, ${escapeHtml(user.nome.split(' ')[0])}</h1>
            <div class="page-date">${escapeHtml(ROLE_LABELS[user.perfil] || user.perfil)} • ${hoje}</div>
          </div>
        </div>

        <div class="module-grid">
          ${tiles.map((t) => `
            <button type="button" class="module-tile ${t.cls || ''}"
              ${t.route ? `data-go="${t.route}"` : ''}
              ${t.action ? `data-action="${t.action}"` : ''}>
              <span class="tile-ico">${t.icon}</span>
              <span>${escapeHtml(t.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `,
    mount: () => {
      document.querySelectorAll('[data-go]').forEach((btn) => {
        btn.addEventListener('click', () => navigate(btn.dataset.go));
      });
      document.querySelector('[data-action="voice-search"]')?.addEventListener('click', () => {
        if (onStartVoiceSearch) onStartVoiceSearch();
      });
    }
  };
}
