const STORAGE_KEY = 'loja_data_v2';
const THEME_KEY = 'loja_theme';
const AUTH_KEY = 'loja_auth_user';
const BACKUP_DATE_KEY = 'loja_last_backup';
const LOGIN_ATTEMPT_KEY = 'loja_login_attempts';
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

// ── Configuração ──────────────────────────────────────────
// Credenciais e usuários são lidos de config.js (não commitado).
// Copie config.example.js para config.js e preencha antes de usar.
if (!window.APP_CONFIG) {
  document.body.innerHTML = '<div style="padding:2rem;font-family:sans-serif;color:#dc2626"><h2>&#9888; Configuração ausente</h2><p>Copie <code>config.example.js</code> para <code>config.js</code> e preencha com suas credenciais do Supabase.</p></div>';
  throw new Error('APP_CONFIG não encontrado. Crie config.js a partir de config.example.js.');
}

const SUPABASE_URL      = window.APP_CONFIG.supabaseUrl      || '';
const SUPABASE_ANON_KEY = window.APP_CONFIG.supabaseAnonKey  || '';
const USERS             = window.APP_CONFIG.users            || [];

const sbConfigured = SUPABASE_URL && SUPABASE_URL !== 'COLOQUE_SUA_URL_AQUI'
                  && SUPABASE_ANON_KEY && SUPABASE_ANON_KEY !== 'COLOQUE_SUA_CHAVE_AQUI';
const sb = sbConfigured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

async function sha256(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function toast(msg, type = 'info', duration = 3500) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const icons = { success: 'ti-circle-check', error: 'ti-alert-circle', info: 'ti-info-circle', warn: 'ti-alert-triangle' };
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const icon = document.createElement('i');
  icon.className = `ti ${icons[type] || icons.info}`;
  const span = document.createElement('span');
  span.innerHTML = escapeHtml(msg).replace(/\n/g, '<br>');
  el.appendChild(icon);
  el.appendChild(span);
  container.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity 0.3s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, duration);
}

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getLoggedUser() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_KEY));
  } catch (e) {
    return null;
  }
}

function isValidAuthUser(user) {
  return user && USERS.some(u => u.username === user.username);
}

function setLoggedUser(user) {
  localStorage.setItem(AUTH_KEY, JSON.stringify(user));
}

function getLoginAttempts() {
  try { return JSON.parse(localStorage.getItem(LOGIN_ATTEMPT_KEY)) || { count: 0, lockedUntil: null }; }
  catch(e) { return { count: 0, lockedUntil: null }; }
}

function setLoginAttempts(obj) {
  localStorage.setItem(LOGIN_ATTEMPT_KEY, JSON.stringify(obj));
}

let inactivityTimer = null;
let inactivityActive = false;

function resetInactivityTimer() {
  clearTimeout(inactivityTimer);
  inactivityTimer = setTimeout(logout, SESSION_TIMEOUT_MS);
}

function startInactivityTimer() {
  if (inactivityActive) return;
  inactivityActive = true;
  ['click', 'keydown', 'touchstart'].forEach(ev =>
    document.addEventListener(ev, resetInactivityTimer, { passive: true })
  );
  resetInactivityTimer();
}

function stopInactivityTimer() {
  clearTimeout(inactivityTimer);
  if (!inactivityActive) return;
  inactivityActive = false;
  ['click', 'keydown', 'touchstart'].forEach(ev =>
    document.removeEventListener(ev, resetInactivityTimer)
  );
}

function showLogin() {
  document.getElementById('login-screen').classList.remove('hidden');
  document.querySelector('.top-header').classList.add('hidden');
  document.querySelector('.layout').classList.add('hidden');
  const logoutBtn = document.getElementById('logout-button');
  if (logoutBtn) logoutBtn.style.display = 'none';
  const info = document.getElementById('logged-user-info');
  if (info) info.textContent = '';
  const banner = document.getElementById('backup-warning');
  if (banner) banner.style.display = 'none';
  stopInactivityTimer();
}

function showApp() {
  document.getElementById('login-screen').classList.add('hidden');
  document.querySelector('.top-header').classList.remove('hidden');
  document.querySelector('.layout').classList.remove('hidden');
  const logoutBtn = document.getElementById('logout-button');
  if (logoutBtn) logoutBtn.style.display = 'inline-flex';
  const user = getLoggedUser();
  const info = document.getElementById('logged-user-info');
  if (info && user) info.textContent = `${user.username} (${user.role})`;
  updateBackupWarning();
  updateLixeiraBadge();
  startInactivityTimer();
}

function updateBackupWarning() {
  const banner = document.getElementById('backup-warning');
  const text = document.getElementById('backup-warning-text');
  if (!banner || !text) return;
  const lastBackup = localStorage.getItem(BACKUP_DATE_KEY);
  if (!lastBackup) {
    text.textContent = 'Nenhum backup foi feito ainda. Exporte seus dados regularmente para evitar perda.';
    banner.style.display = 'flex';
    return;
  }
  const diasSem = Math.floor((new Date(today()) - new Date(lastBackup)) / 86400000);
  if (diasSem >= 3) {
    text.textContent = `Último backup há ${diasSem} dia${diasSem !== 1 ? 's' : ''}. Considere exportar seus dados.`;
    banner.style.display = 'flex';
  } else {
    banner.style.display = 'none';
  }
}

function updateLixeiraBadge() {
  const badge = document.getElementById('lixeira-badge');
  if (!badge) return;
  const count = (data.lixeira || []).length;
  badge.textContent = count > 0 ? count : '';
  badge.style.display = count > 0 ? 'inline-flex' : 'none';
}

async function doLogin() {
  const username = document.getElementById('login-user').value.trim();
  const password = document.getElementById('login-pass').value;
  const error = document.getElementById('login-error');

  const attempts = getLoginAttempts();
  if (attempts.lockedUntil && Date.now() < new Date(attempts.lockedUntil).getTime()) {
    const mins = Math.ceil((new Date(attempts.lockedUntil).getTime() - Date.now()) / 60000);
    error.textContent = `Login bloqueado. Aguarde ${mins} minuto${mins !== 1 ? 's' : ''}.`;
    return;
  }

  const inputHash = await sha256(password);
  const user = USERS.find(u => u.username === username && u.hash === inputHash);

  if (!user) {
    const newCount = (attempts.count || 0) + 1;
    if (newCount >= 5) {
      const lockUntil = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      setLoginAttempts({ count: newCount, lockedUntil: lockUntil });
      error.textContent = 'Muitas tentativas incorretas. Login bloqueado por 5 minutos.';
    } else {
      setLoginAttempts({ count: newCount, lockedUntil: null });
      error.textContent = `Usuário ou senha inválidos. (${newCount}/5 tentativas)`;
    }
    return;
  }

  localStorage.removeItem(LOGIN_ATTEMPT_KEY);
  setLoggedUser({ username: user.username, role: user.role });
  error.textContent = '';
  showApp();
  renderFinanceiro();
}

function logout() {
  localStorage.removeItem(AUTH_KEY);
  document.getElementById('login-user').value = '';
  document.getElementById('login-pass').value = '';
  document.getElementById('login-error').textContent = '';
  showLogin();
  document.getElementById('login-user').focus();
}

function emptyData() {
  return { lancamentos: [], produtos: [], movEstoque: [], fiados: [], clientes: [], vendas: [], lixeira: [] };
}

function getLocalData() {
  try {
    const r = localStorage.getItem(STORAGE_KEY);
    if (r) return JSON.parse(r);
  } catch (e) {}
  return emptyData();
}

function rowToData(row) {
  return {
    lancamentos: row.lancamentos  || [],
    produtos:    row.produtos     || [],
    movEstoque:  row.mov_estoque  || [],
    fiados:      row.fiados       || [],
    clientes:    row.clientes     || [],
    vendas:      row.vendas       || [],
    lixeira:     row.lixeira      || [],
  };
}

async function loadDataFromSupabase() {
  if (!sb) return getLocalData();
  try {
    const { data: row, error } = await sb
      .from('app_data')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (!error && row) {
      const d = rowToData(row);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); } catch(e) {}
      return d;
    }

    // Supabase vazio — migrar dados locais se existirem
    const local = getLocalData();
    const temDados = local.lancamentos.length || local.produtos.length || local.vendas.length;
    if (temDados) await syncToSupabase(local);
    return local;

  } catch(e) {
    console.warn('Supabase indisponível, usando localStorage:', e);
    setSyncStatus('error');
    return getLocalData();
  }
}

async function syncToSupabase(d, _attempt = 0) {
  if (!sb) return;
  if (_attempt === 0) setSyncStatus('sync');
  try {
    const { error } = await sb.from('app_data').upsert({
      id:           'default',
      lancamentos:  d.lancamentos  || [],
      produtos:     d.produtos     || [],
      mov_estoque:  d.movEstoque   || [],
      fiados:       d.fiados       || [],
      clientes:     d.clientes     || [],
      vendas:       d.vendas       || [],
      lixeira:      d.lixeira      || [],
      updated_at:   new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    setSyncStatus('ok');
  } catch(e) {
    if (_attempt < 3) {
      setTimeout(() => syncToSupabase(data, _attempt + 1), 1000 * Math.pow(2, _attempt));
    } else {
      setSyncStatus('error');
    }
  }
}

function setSyncStatus(status) {
  const el = document.getElementById('sync-status');
  if (!el || !sbConfigured) return;
  const map = {
    ok:    { cls: 'ok',    icon: 'ti-cloud-check',  txt: 'Sincronizado' },
    sync:  { cls: 'sync',  icon: 'ti-cloud-upload', txt: 'Salvando...'  },
    error: { cls: 'error', icon: 'ti-cloud-x',      txt: 'Erro sync'   },
  };
  const s = map[status] || map.error;
  el.innerHTML = `<span class="sync-badge ${s.cls}"><i class="ti ${s.icon}"></i>${s.txt}</span>`;
}

function showLoading(on) {
  const el = document.getElementById('loading-overlay');
  if (el) el.style.display = on ? 'flex' : 'none';
}

function getTheme() {
  return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
}

function setTheme(theme) {
  document.body.classList.toggle('dark-theme', theme === 'dark');
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.innerHTML = theme === 'dark'
      ? '<i class="ti ti-moon"></i> Tema escuro'
      : '<i class="ti ti-sun"></i> Tema claro';
  }
  localStorage.setItem(THEME_KEY, theme);
}

function toggleTheme() {
  setTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

function loadTheme() {
  setTheme(getTheme());
}

function getClienteName(fiado) {
  if (fiado.cliente) return fiado.cliente;
  if (fiado.clienteId && data.clientes.length) {
    const cliente = data.clientes.find(c => c.id === fiado.clienteId || c.id === String(fiado.clienteId));
    if (cliente) return cliente.nome || cliente.name || '';
  }
  return '';
}

function populateClienteDatalist() {
  const list = document.getElementById('fiado-clientes');
  if (!list) return;
  list.innerHTML = (data.clientes || [])
    .map(c => `<option value="${escapeHtml(c.nome || c.name || '')}">`).join('');
}

function normalizeProduct(p) {
  return {
    id: p.id || p.nome?.toLowerCase().replace(/\s+/g, '_') || newId(),
    nome: p.nome || p.name || p.descricao || 'Produto',
    cat: p.cat || p.categoria || p.category || '',
    custo: Number(p.custo ?? p.preco_custo ?? p.price_cost ?? 0),
    venda: Number(p.venda ?? p.preco_venda ?? p.price ?? 0),
    min: parseInt(p.min ?? p.estoque_minimo ?? p.estoque_min ?? 0) || 0,
    estoqueInicial: parseInt(p.estoqueInicial ?? p.estoque_inicial ?? p.stock ?? p.quantidade ?? 0) || 0,
  };
}

function normalizeFiado(f) {
  const rawId = f.id;
  const id = (rawId !== null && rawId !== undefined && rawId !== '')
    ? (isNaN(Number(rawId)) ? rawId : Number(rawId))
    : newId();
  return {
    id,
    clienteId: f.cliente_id || f.clienteId || null,
    cliente: f.cliente || f.cliente_nome || '',
    desc: f.descricao || f.desc || '',
    valor: Number(f.valor ?? f.value ?? 0),
    data: f.data || (f.criado_em ? f.criado_em.slice(0, 10) : today()),
    pago: f.pago === true || f.pago === 'true' || f.pago === 1,
    itens: Array.isArray(f.itens) ? f.itens : [],
  };
}

function normalizeCliente(c) {
  return {
    id: c.id || c.cliente_id || newId(),
    nome: c.nome || c.name || '',
    telefone: c.telefone || c.phone || '',
    criado_em: c.criado_em || c.criadoEm || '',
  };
}

function mapImportData(importado) {
  if (!importado || typeof importado !== 'object') throw new Error('Formato inválido');
  if (importado.lancamentos || importado.produtos || importado.movEstoque || importado.movimentacoes || importado.fiado || importado.fiados || importado.clientes) {
    return {
      lancamentos: Array.isArray(importado.lancamentos) ? importado.lancamentos : [],
      produtos: Array.isArray(importado.produtos) ? importado.produtos.map(normalizeProduct) : [],
      movEstoque: Array.isArray(importado.movEstoque) ? importado.movEstoque : Array.isArray(importado.movimentacoes) ? importado.movimentacoes : [],
      fiados: Array.isArray(importado.fiados) ? importado.fiados.map(normalizeFiado) : Array.isArray(importado.fiado) ? importado.fiado.map(normalizeFiado) : [],
      clientes: Array.isArray(importado.clientes) ? importado.clientes.map(normalizeCliente) : [],
      vendas:      Array.isArray(importado.vendas)  ? importado.vendas  : [],
      lixeira:     Array.isArray(importado.lixeira) ? importado.lixeira : [],
    };
  }
  throw new Error('Formato inválido');
}

function saveData(d) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); } catch (e) {}
  syncToSupabase(d);
}

let data = emptyData();
const state = {
  editingFiadoId: null,
  editingProdutoId: null,
  editingLancamentoId: null,
  editingClienteId: null,
  carrinhoVenda: [],
  fiadoCarrinho: [],
};

// ── Ordenação de tabelas ─────────────────────────────────
const sortState = {};

function thSort(tableId, col, label) {
  const s = sortState[tableId];
  const active = s && s.col === col;
  const icon = active ? (s.dir === 1 ? '↑' : '↓') : '⇅';
  return `<th class="th-sort${active ? ' th-sort-active' : ''}" onclick="onSortClick('${tableId}','${col}')">${label} <span class="sort-icon">${icon}</span></th>`;
}

const SORT_RENDERERS = {
  'tabela-lancamentos': renderFinanceiro,
  'tabela-vendas':      renderVendas,
  'tabela-produtos':    renderProdutos,
  'tabela-estoque':     renderEstoque,
  'tabela-clientes':    renderClientes,
};

function onSortClick(tableId, col) {
  const s = sortState[tableId] || { col: null, dir: 1 };
  sortState[tableId] = { col, dir: s.col === col ? -s.dir : 1 };
  if (SORT_RENDERERS[tableId]) SORT_RENDERERS[tableId]();
}

function sortedRows(rows, tableId, fallbackCol, fallbackDir) {
  const dir = fallbackDir === undefined ? -1 : fallbackDir;
  const s = sortState[tableId];
  const col = (s && s.col) ? s.col : fallbackCol;
  const d   = (s && s.col) ? s.dir : dir;
  if (!col) return rows;
  return [...rows].sort((a, b) => {
    const va = a[col] !== undefined ? a[col] : '';
    const vb = b[col] !== undefined ? b[col] : '';
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * d;
    const sa = String(va).toLowerCase();
    const sb = String(vb).toLowerCase();
    return sa < sb ? -d : sa > sb ? d : 0;
  });
}

// ── Utilitários ──────────────────────────────────────────

function fmt(v) {
  return 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(s) {
  if (!s) return '';
  const p = s.split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function newId() {
  return Date.now() * 1000 + (Math.random() * 999 | 0);
}

function renderMetrics(targetId, metrics) {
  document.getElementById(targetId).innerHTML = metrics.map(metric => `
    <div class="metric">
      <div class="label">${metric.label}</div>
      <div class="value ${metric.color || 'blue'}">${metric.value}</div>
    </div>
  `).join('');
}

function setEmptyState(target, message, extraClass = '') {
  target.innerHTML = `<div class="empty ${extraClass}">${message}</div>`;
}

const SECTION_RENDERERS = {
  financeiro: renderFinanceiro,
  vendas: renderVendas,
  estoque: () => {
    populateProdutoSelect();
    renderEstoque();
  },
  fiados: renderFiados,
  produtos: renderProdutos,
  relatorio: renderRelatorio,
  clientes: renderClientes,
};

// ── Navegação ────────────────────────────────────────────

function showSection(id, btn) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav button').forEach(b => b.classList.remove('active'));
  document.getElementById('sec-' + id).classList.add('active');
  btn.classList.add('active');
  if (SECTION_RENDERERS[id]) SECTION_RENDERERS[id]();
}

// ── Financeiro ───────────────────────────────────────────

function resetLancamentoForm() {
  state.editingLancamentoId = null;
  document.getElementById('fin-desc').value  = '';
  document.getElementById('fin-valor').value = '';
  document.getElementById('fin-data').value  = today();
  const btn = document.getElementById('lanc-submit-button');
  if (btn) btn.innerHTML = '<i class="ti ti-plus"></i> Adicionar';
  const cancelBtn = document.getElementById('lanc-cancel-edit');
  if (cancelBtn) cancelBtn.style.display = 'none';
  const banner = document.getElementById('lanc-edit-banner');
  if (banner) { banner.textContent = ''; banner.style.display = 'none'; }
  const formCard = document.querySelector('#sec-financeiro .card');
  if (formCard) formCard.classList.remove('editing-mode');
}

function editLancamento(id) {
  const l = data.lancamentos.find(l => l.id === id);
  if (!l) return;
  state.editingLancamentoId = id;
  document.getElementById('fin-data').value  = l.data;
  document.getElementById('fin-tipo').value  = l.tipo;
  document.getElementById('fin-cat').value   = l.cat;
  document.getElementById('fin-desc').value  = l.desc;
  document.getElementById('fin-valor').value = l.valor;
  document.getElementById('fin-pag').value   = l.pag || 'Dinheiro';
  const btn = document.getElementById('lanc-submit-button');
  if (btn) btn.innerHTML = '<i class="ti ti-device-floppy"></i> Salvar alterações';
  const cancelBtn = document.getElementById('lanc-cancel-edit');
  if (cancelBtn) cancelBtn.style.display = 'inline-block';
  const banner = document.getElementById('lanc-edit-banner');
  if (banner) { banner.textContent = `Editando: ${l.desc}`; banner.style.display = 'block'; }
  const formCard = document.querySelector('#sec-financeiro .card');
  if (formCard) { formCard.classList.add('editing-mode'); formCard.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  toast('Editando lançamento — altere os campos e clique em Salvar', 'info', 4000);
}

function cancelEditLancamento() {
  resetLancamentoForm();
}

function getLancamentosFiltrados() {
  const de   = document.getElementById('fin-filtro-de').value;
  const ate  = document.getElementById('fin-filtro-ate').value;
  const tipo = document.getElementById('fin-filtro-tipo').value;
  return data.lancamentos.filter(l => {
    if (de   && l.data < de)   return false;
    if (ate  && l.data > ate)  return false;
    if (tipo && l.tipo !== tipo) return false;
    return true;
  });
}

function limparFiltroFin() {
  ['fin-filtro-de', 'fin-filtro-ate'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('fin-filtro-tipo').value = '';
  renderFinanceiro();
}

function addLancamento() {
  const desc  = document.getElementById('fin-desc').value.trim();
  const valor = parseFloat(document.getElementById('fin-valor').value);
  if (!desc || isNaN(valor) || valor <= 0) { toast('Preencha descrição e valor.', 'error'); return; }

  if (state.editingLancamentoId !== null) {
    data.lancamentos = data.lancamentos.map(l => l.id == state.editingLancamentoId ? {
      ...l,
      data:  document.getElementById('fin-data').value,
      tipo:  document.getElementById('fin-tipo').value,
      cat:   document.getElementById('fin-cat').value,
      desc,
      valor,
      pag:   document.getElementById('fin-pag').value,
    } : l);
    saveData(data);
    resetLancamentoForm();
    renderFinanceiro();
    toast('Lançamento atualizado!', 'success');
    return;
  }

  data.lancamentos.push({
    id:   newId(),
    data: document.getElementById('fin-data').value,
    tipo: document.getElementById('fin-tipo').value,
    cat:  document.getElementById('fin-cat').value,
    desc,
    valor,
    pag:  document.getElementById('fin-pag').value,
  });
  saveData(data);
  resetLancamentoForm();
  renderFinanceiro();
}

let pendingConfirmCallback = null;

function moverParaLixeira(tipo, item) {
  if (!data.lixeira) data.lixeira = [];
  data.lixeira.push({ tipo, item, deletadoEm: today() });
}

function showConfirmDialog(message, onConfirm, options = {}) {
  const modal = document.getElementById('modal-confirm');
  const text = document.getElementById('confirm-text');
  const okButton = document.getElementById('confirm-ok-button');
  const cancelButton = document.getElementById('confirm-cancel-button');
  if (!modal || !text || !okButton || !cancelButton) return;
  text.textContent = message;
  okButton.innerHTML = `<i class="ti ti-check"></i> ${options.confirmLabel || 'Confirmar'}`;
  cancelButton.innerHTML = `<i class="ti ti-x"></i> ${options.cancelLabel || 'Cancelar'}`;
  pendingConfirmCallback = () => {
    closeConfirmDialog();
    if (typeof onConfirm === 'function') onConfirm();
  };
  modal.style.display = 'flex';
}

function closeConfirmDialog() {
  const modal = document.getElementById('modal-confirm');
  if (modal) modal.style.display = 'none';
  pendingConfirmCallback = null;
}

function runConfirmAction() {
  if (typeof pendingConfirmCallback === 'function') pendingConfirmCallback();
}

function deleteLancamento(id) {
  showConfirmDialog('Mover este lançamento para a lixeira?', () => {
    const item = data.lancamentos.find(l => l.id === id);
    if (!item) return;
    moverParaLixeira('lancamento', item);
    data.lancamentos = data.lancamentos.filter(l => l.id !== id);
    saveData(data);
    updateLixeiraBadge();
    renderFinanceiro();
  }, { confirmLabel: 'Mover', cancelLabel: 'Cancelar' });
}

function renderFinanceiro() {
  const lista  = getLancamentosFiltrados();
  const ent    = lista.filter(l => l.tipo === 'Entrada').reduce((s, l) => s + l.valor, 0);
  const sai    = lista.filter(l => l.tipo === 'Saída').reduce((s, l) => s + l.valor, 0);
  const saldo  = ent - sai;

  renderMetrics('cards-financeiro', [
    { label: 'Entradas', value: fmt(ent), color: 'green' },
    { label: 'Saídas', value: fmt(sai), color: 'red' },
    { label: 'Saldo', value: fmt(saldo), color: saldo >= 0 ? 'blue' : 'red' },
    { label: 'Lançamentos', value: lista.length, color: 'blue' },
  ]);

  const cont = document.getElementById('tabela-lancamentos');
  if (!lista.length) { setEmptyState(cont, 'Nenhum lançamento encontrado.'); return; }

  const sorted = sortedRows(lista, 'tabela-lancamentos', 'data', -1);
  cont.innerHTML = `
    <table>
      <thead><tr>${thSort('tabela-lancamentos','data','Data')}${thSort('tabela-lancamentos','desc','Descrição')}${thSort('tabela-lancamentos','tipo','Tipo')}${thSort('tabela-lancamentos','valor','Valor')}<th></th></tr></thead>
      <tbody>
        ${sorted.map(l => `
          <tr>
            <td>${fmtDate(l.data)}</td>
            <td>${escapeHtml(l.desc)}</td>
            <td><span class="badge ${l.tipo === 'Entrada' ? 'badge-green' : 'badge-red'}">${l.tipo}</span></td>
            <td class="${l.tipo === 'Entrada' ? 'price-in' : 'price-out'}">${fmt(l.valor)}</td>
            <td class="cell-actions">
              <button class="btn btn-primary btn-compact" onclick="editLancamento(${l.id})"><i class="ti ti-pencil"></i></button>
              <button class="btn btn-danger btn-compact" onclick="deleteLancamento(${l.id})"><i class="ti ti-trash"></i></button>
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

// ── Estoque ──────────────────────────────────────────────

function getEstoqueAtual() {
  const est = {};
  data.produtos.forEach(p => { est[p.id] = p.estoqueInicial || 0; });
  data.movEstoque.forEach(m => {
    if (est[m.prodId] === undefined) est[m.prodId] = 0;
    if (m.tipo === 'entrada')       est[m.prodId] += m.qty;
    else if (m.tipo === 'saida')    est[m.prodId] -= m.qty;
    else                            est[m.prodId]  = m.qty;
  });
  return est;
}

function populateProdutoSelect() {
  const sel = document.getElementById('est-produto');
  sel.innerHTML = '<option value="">Selecione...</option>' +
    data.produtos.map(p => `<option value="${p.id}">${escapeHtml(p.nome)}</option>`).join('');
}

function addMovEstoque() {
  const selValue = document.getElementById('est-produto').value;
  const prodId = isNaN(Number(selValue)) ? selValue : Number(selValue);
  const qty    = parseInt(document.getElementById('est-qty').value);
  const tipo   = document.getElementById('est-tipo').value;
  if (!selValue || isNaN(qty) || qty <= 0) { toast('Selecione produto e quantidade.', 'error'); return; }
  if (tipo === 'saida') {
    const est = getEstoqueAtual();
    const disponivel = est[prodId] || 0;
    if (qty > disponivel) {
      toast(`Estoque insuficiente. Disponível: ${disponivel} unidade${disponivel !== 1 ? 's' : ''}.`, 'error');
      return;
    }
  }
  data.movEstoque.push({
    id:     newId(),
    prodId,
    tipo,
    qty,
    obs:    document.getElementById('est-obs').value,
    data:   today(),
  });
  saveData(data);
  document.getElementById('est-qty').value = '';
  document.getElementById('est-obs').value = '';
  renderEstoque();
}

function renderEstoque() {
  const est  = getEstoqueAtual();
  const cont = document.getElementById('tabela-estoque');
  if (!data.produtos.length) { setEmptyState(cont, 'Cadastre produtos primeiro.'); return; }

  const estRows = sortedRows(data.produtos.map(p => ({
    id: p.id, nome: p.nome, qtd: est[p.id] || 0, min: p.min || 0,
  })), 'tabela-estoque', 'nome', 1);
  cont.innerHTML = `
    <table>
      <thead><tr>${thSort('tabela-estoque','nome','Produto')}${thSort('tabela-estoque','qtd','Qtd')}${thSort('tabela-estoque','min','Mínimo')}<th>Situação</th></tr></thead>
      <tbody>
        ${estRows.map(r => {
          const sit = r.qtd <= 0
            ? '<span class="badge badge-red">Zerado</span>'
            : r.qtd <= r.min
              ? '<span class="badge badge-amber">Baixo</span>'
              : '<span class="badge badge-green">Ok</span>';
          return `<tr><td class="cell-name">${escapeHtml(r.nome)}</td><td>${r.qtd}</td><td>${r.min}</td><td>${sit}</td></tr>`;
        }).join('')}
      </tbody>
    </table>`;
}

function getFiadosFiltrados() {
  const status = document.getElementById('fiado-filtro-status').value;
  const busca = (document.getElementById('fiado-filtro-cliente')?.value || '').toLowerCase().trim();
  return data.fiados.filter(f => {
    if (status === 'true' && !f.pago) return false;
    if (status === 'false' && f.pago) return false;
    if (busca) {
      const nome = (getClienteName(f) || f.cliente || '').toLowerCase();
      if (!nome.includes(busca)) return false;
    }
    return true;
  });
}

function resetFiadoForm() {
  state.editingFiadoId = null;
  ['fiado-cliente', 'fiado-valor', 'fiado-desc'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('fiado-data').value = today();
  document.getElementById('fiado-pago').value = 'false';
  const btn = document.getElementById('fiado-submit-button');
  if (btn) btn.innerHTML = '<i class="ti ti-plus"></i> Adicionar fiado';
  const cancelBtn = document.getElementById('fiado-cancel-edit');
  if (cancelBtn) cancelBtn.style.display = 'none';
  const banner = document.getElementById('fiado-edit-banner');
  if (banner) { banner.textContent = ''; banner.style.display = 'none'; }
  const formCard = document.querySelector('#sec-fiados .card');
  if (formCard) formCard.classList.remove('editing-mode');
  state.fiadoCarrinho = [];
  renderFiadoCarrinho();
}

function addFiado() {
  const cliente = document.getElementById('fiado-cliente').value.trim();
  const desc = document.getElementById('fiado-desc').value.trim();
  const dataFiado = document.getElementById('fiado-data').value;
  const pago = document.getElementById('fiado-pago').value === 'true';

  const itens = state.fiadoCarrinho.length ? state.fiadoCarrinho.map(i => ({...i})) : [];
  const valorAuto = itens.reduce((s, i) => s + i.total, 0);
  const valorCampo = parseFloat(document.getElementById('fiado-valor').value);
  const valor = itens.length ? valorAuto : valorCampo;

  if (!cliente) { toast('Preencha o nome do cliente.', 'error'); return; }
  if (isNaN(valor) || valor <= 0) { toast('Adicione produtos ou informe um valor.', 'error'); return; }

  const descFinal = desc || (itens.length ? itens.map(i => `${i.qty}x ${i.nome}`).join(', ') : '');

  const matchedCliente = data.clientes.find(c => c.nome.trim().toLowerCase() === cliente.toLowerCase());
  const clienteId = matchedCliente ? matchedCliente.id : null;

  if (state.editingFiadoId !== null) {
    data.fiados = data.fiados.map(f => f.id === state.editingFiadoId ? {
      ...f, cliente, clienteId, desc: descFinal, valor, data: dataFiado || today(), pago, itens,
    } : f);
    saveData(data);
    resetFiadoForm();
    renderFiados();
    toast('Fiado atualizado com sucesso!', 'success');
    return;
  }

  const fiadoId = newId();
  data.fiados.push({
    id: fiadoId, cliente, clienteId, desc: descFinal, valor,
    data: dataFiado || today(), pago, itens,
  });

  // Baixa estoque dos produtos do fiado
  itens.forEach((item) => {
    data.movEstoque.push({
      id: newId(), prodId: item.prodId, tipo: 'saida',
      qty: item.qty, obs: `Fiado: ${cliente}`, data: today(), fiadoId,
    });
  });

  saveData(data);
  resetFiadoForm();
  renderFiados();
  toast('Fiado registrado!', 'success');
}

function editFiado(id) {
  const numId = isNaN(Number(id)) ? id : Number(id);
  const fiado = data.fiados.find(f => f.id === numId);
  if (!fiado) {
    toast('Fiado não encontrado. Tente recarregar a página.', 'error');
    return;
  }
  state.editingFiadoId = fiado.id;
  const nomeCliente = getClienteName(fiado) || fiado.cliente || '';
  document.getElementById('fiado-cliente').value = nomeCliente;
  document.getElementById('fiado-valor').value = fiado.valor;
  document.getElementById('fiado-desc').value = fiado.desc || '';
  document.getElementById('fiado-data').value = fiado.data || today();
  document.getElementById('fiado-pago').value = fiado.pago ? 'true' : 'false';

  const btn = document.getElementById('fiado-submit-button');
  if (btn) btn.innerHTML = '<i class="ti ti-device-floppy"></i> Salvar alterações';
  const cancelBtn = document.getElementById('fiado-cancel-edit');
  if (cancelBtn) cancelBtn.style.display = 'inline-block';

  const banner = document.getElementById('fiado-edit-banner');
  if (banner) { banner.textContent = `Editando fiado de: ${nomeCliente}`; banner.style.display = 'block'; }

  const formCard = document.querySelector('#sec-fiados .card');
  if (formCard) {
    formCard.classList.add('editing-mode');
    formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  state.fiadoCarrinho = fiado.itens ? fiado.itens.map(i => ({...i})) : [];
  renderFiadoCarrinho();

  toast(`Editando fiado de ${nomeCliente} — altere os campos e clique em Salvar`, 'info', 4000);
}

function cancelEditFiado() {
  resetFiadoForm();
}

// ── Carrinho de mercadorias no fiado ────────────────────

function filtrarProdutosFiado() {
  const q = document.getElementById('fiado-produto-busca').value.toLowerCase().trim();
  const dropdown = document.getElementById('fiado-produto-dropdown');
  document.getElementById('fiado-produto').value = '';
  const est = getEstoqueAtual();
  const matches = q ? data.produtos.filter(p => p.nome.toLowerCase().includes(q)) : data.produtos;
  if (!matches.length) { dropdown.style.display = 'none'; return; }
  dropdown.innerHTML = matches.map(p => {
    const qtd = est[p.id] || 0;
    return `<div class="pdv-item" onclick="selecionarProdutoFiado(${JSON.stringify(p.id)})">
      <span class="pdv-item-nome">${escapeHtml(p.nome)}</span>
      <span class="pdv-item-info">${fmt(p.venda)} · ${qtd} un.</span>
    </div>`;
  }).join('');
  dropdown.style.display = 'block';
}

function selecionarProdutoFiado(prodId) {
  const produto = data.produtos.find(p => p.id == prodId);
  if (!produto) return;
  document.getElementById('fiado-produto').value = prodId;
  document.getElementById('fiado-produto-busca').value = produto.nome;
  document.getElementById('fiado-produto-dropdown').style.display = 'none';
}

function addItemFiadoCarrinho() {
  const selValue = document.getElementById('fiado-produto').value;
  if (!selValue) { toast('Selecione um produto.', 'error'); return; }
  const qty = parseInt(document.getElementById('fiado-qty').value) || 1;
  if (qty < 1) { toast('Quantidade mínima é 1.', 'error'); return; }
  const prodId = isNaN(Number(selValue)) ? selValue : Number(selValue);
  const produto = data.produtos.find(p => p.id == prodId);
  if (!produto) return;
  const existente = state.fiadoCarrinho.find(i => i.prodId == prodId);
  if (existente) {
    existente.qty += qty;
    existente.total = existente.qty * existente.precoUnit;
  } else {
    state.fiadoCarrinho.push({ prodId: produto.id, nome: produto.nome, qty, precoUnit: produto.venda, total: qty * produto.venda });
  }
  document.getElementById('fiado-produto-busca').value = '';
  document.getElementById('fiado-produto').value = '';
  document.getElementById('fiado-qty').value = '1';
  renderFiadoCarrinho();
}

function removeItemFiadoCarrinho(idx) {
  state.fiadoCarrinho.splice(idx, 1);
  renderFiadoCarrinho();
}

function renderFiadoCarrinho() {
  const wrap = document.getElementById('fiado-carrinho-wrap');
  const cont = document.getElementById('fiado-carrinho-display');
  if (!wrap || !cont) return;
  if (!state.fiadoCarrinho.length) { wrap.style.display = 'none'; return; }
  wrap.style.display = 'block';
  const total = state.fiadoCarrinho.reduce((s, i) => s + i.total, 0);
  const valorEl = document.getElementById('fiado-valor');
  if (valorEl) valorEl.value = total.toFixed(2);
  cont.innerHTML = `
    <table>
      <thead><tr><th>Produto</th><th>Qtd</th><th>Unit.</th><th>Total</th><th></th></tr></thead>
      <tbody>
        ${state.fiadoCarrinho.map((item, idx) => `
          <tr>
            <td class="cell-name">${escapeHtml(item.nome)}</td>
            <td>${item.qty}</td>
            <td>${fmt(item.precoUnit)}</td>
            <td class="total-in">${fmt(item.total)}</td>
            <td><button class="btn btn-danger btn-xs" onclick="removeItemFiadoCarrinho(${idx})"><i class="ti ti-x"></i></button></td>
          </tr>`).join('')}
        <tr>
          <td colspan="3" style="text-align:right">Total</td>
          <td class="total-in">${fmt(total)}</td>
          <td></td>
        </tr>
      </tbody>
    </table>`;
}

// ── Edição de produtos ───────────────────────────────────

function resetProdutoForm() {
  state.editingProdutoId = null;
  ['prod-nome', 'prod-cat', 'prod-custo', 'prod-venda', 'prod-min', 'prod-ini']
    .forEach(id => document.getElementById(id).value = '');
  const btn = document.getElementById('prod-submit-button');
  if (btn) btn.innerHTML = '<i class="ti ti-plus"></i> Cadastrar';
  const cancelBtn = document.getElementById('prod-cancel-edit');
  if (cancelBtn) cancelBtn.style.display = 'none';
}

function editProduto(id) {
  const p = data.produtos.find(p => p.id == id);
  if (!p) return;
  state.editingProdutoId = id;
  document.getElementById('prod-nome').value = p.nome;
  document.getElementById('prod-cat').value = p.cat || '';
  document.getElementById('prod-custo').value = p.custo || '';
  document.getElementById('prod-venda').value = p.venda || '';
  document.getElementById('prod-min').value = p.min || '';
  document.getElementById('prod-ini').value = '';
  const btn = document.getElementById('prod-submit-button');
  if (btn) btn.innerHTML = '<i class="ti ti-device-floppy"></i> Salvar alterações';
  const cancelBtn = document.getElementById('prod-cancel-edit');
  if (cancelBtn) cancelBtn.style.display = 'inline-block';
  document.getElementById('sec-produtos').scrollIntoView({ behavior: 'smooth' });
}

function cancelEditProduto() {
  resetProdutoForm();
}

function addCompraFiado(id) {
  const numId = isNaN(Number(id)) ? id : Number(id);
  const fiado = data.fiados.find(f => f.id === numId);
  if (!fiado) return;
  resetFiadoForm();
  document.getElementById('fiado-cliente').value = getClienteName(fiado) || fiado.cliente || '';
  document.getElementById('fiado-desc').value = 'Compra adicional';
  document.getElementById('fiado-data').value = today();
  document.getElementById('fiado-pago').value = 'false';
  const btn = document.getElementById('fiado-submit-button');
  if (btn) btn.textContent = 'Adicionar fiado';
}

function toggleFiadoPago(id) {
  const numId = isNaN(Number(id)) ? id : Number(id);
  const item = data.fiados.find(f => f.id === numId);
  if (!item) return;
  const marcandoPago = !item.pago;
  if (marcandoPago) {
    const SETE_DIAS = 7 * 86400000;
    const dataFiado = new Date(item.data).getTime();
    const lancamentoRelacionado = data.lancamentos.find(l =>
      l.tipo === 'Entrada' &&
      l.valor === item.valor &&
      Math.abs(new Date(l.data).getTime() - dataFiado) <= SETE_DIAS
    );
    if (!lancamentoRelacionado) {
      toast(`Fiado marcado como pago. Lembre-se de registrar a entrada de ${fmt(item.valor)} no Financeiro.`, 'warn', 5500);
    }
  }
  item.pago = marcandoPago;
  saveData(data);
  renderFiados();
}

function deleteFiado(id) {
  const numId = isNaN(Number(id)) ? id : Number(id);
  showConfirmDialog('Mover este fiado para a lixeira?', () => {
    const item = data.fiados.find(f => f.id === numId);
    if (!item) return;
    moverParaLixeira('fiado', item);
    data.fiados = data.fiados.filter(f => f.id !== numId);
    saveData(data);
    updateLixeiraBadge();
    renderFiados();
  }, { confirmLabel: 'Mover', cancelLabel: 'Cancelar' });
}

function renderFiados() {
  populateClienteDatalist();

  // Preserva quais grupos estavam abertos antes de re-renderizar
  const openKeys = new Set(
    [...document.querySelectorAll('#tabela-fiados details[open]')]
      .map(d => d.dataset.key)
  );

  const lista = getFiadosFiltrados();
  const abertos = lista.filter(f => !f.pago).reduce((s, f) => s + f.valor, 0);
  const pagos = lista.filter(f => f.pago).reduce((s, f) => s + f.valor, 0);
  const total = lista.reduce((s, f) => s + f.valor, 0);
  renderMetrics('cards-fiados', [
    { label: 'Fiados', value: lista.length, color: 'blue' },
    { label: 'Em aberto', value: fmt(abertos), color: 'red' },
    { label: 'Pagos', value: fmt(pagos), color: 'green' },
    { label: 'Total', value: fmt(total), color: 'blue' },
  ]);

  const cont = document.getElementById('tabela-fiados');
  if (!lista.length) { cont.innerHTML = '<div class="empty">Nenhum fiado cadastrado.</div>'; return; }

  const groups = lista.reduce((acc, f) => {
    const cliente = getClienteName(f) || f.cliente || 'Sem nome';
    const key = f.clienteId ? String(f.clienteId) : cliente.trim().toLowerCase();
    if (!acc[key]) acc[key] = { cliente, key, entries: [] };
    acc[key].entries.push(f);
    return acc;
  }, {});

  const sortedGroups = Object.values(groups).sort((a, b) => {
    const totalA = a.entries.reduce((s, f) => s + f.valor, 0);
    const totalB = b.entries.reduce((s, f) => s + f.valor, 0);
    return totalB - totalA;
  });

  cont.innerHTML = sortedGroups.map(group => {
    const aberto = group.entries.filter(f => !f.pago).reduce((s, f) => s + f.valor, 0);
    const pago = group.entries.filter(f => f.pago).reduce((s, f) => s + f.valor, 0);
    const totalCliente = aberto + pago;
    const entriesSorted = [...group.entries].sort((a, b) => b.data.localeCompare(a.data));
    return `
      <div class="fiado-group">
        <div class="fiado-group-header">
          <div>
            <div class="group-title">${escapeHtml(group.cliente)}</div>
            <div class="group-subtitle">${entriesSorted.length} compras | ${fmt(totalCliente)} no total</div>
          </div>
          <div class="group-sums">
            <span class="badge badge-red">${fmt(aberto)} aberto</span>
            <span class="badge badge-green">${fmt(pago)} pago</span>
          </div>
        </div>
        <details data-key="${escapeHtml(group.key)}">
          <summary>Ver compras</summary>
          <div class="fiado-group-table">
            <table>
              <thead><tr><th>Data</th><th>Descrição</th><th>Valor</th><th>Status</th><th></th></tr></thead>
              <tbody>
                ${entriesSorted.map(f => `
                  <tr>
                    <td>${fmtDate(f.data)}</td>
                    <td>
                      ${f.itens && f.itens.length
                        ? f.itens.map(i => `${i.qty}× ${escapeHtml(i.nome)}`).join('<br>')
                        : escapeHtml(f.desc || '')}
                    </td>
                    <td class="${f.pago ? 'price-in' : 'price-out'}">${fmt(f.valor)}</td>
                    <td><span class="badge ${f.pago ? 'badge-green' : 'badge-red'}">${f.pago ? 'Pago' : 'Em aberto'}</span></td>
                    <td class="cell-actions">
                      <button class="btn btn-primary btn-compact" data-fid="${escapeHtml(String(f.id))}" onclick="editFiado(this.dataset.fid)">Editar</button>
                      <button class="btn btn-success btn-compact" data-fid="${escapeHtml(String(f.id))}" onclick="toggleFiadoPago(this.dataset.fid)">${f.pago ? 'Cancelar' : 'Marcar pago'}</button>
                      <button class="btn btn-danger btn-compact" data-fid="${escapeHtml(String(f.id))}" onclick="deleteFiado(this.dataset.fid)"><i class="ti ti-trash"></i></button>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    `;
  }).join('');

  // Restaura acordeões que estavam abertos
  if (openKeys.size) {
    cont.querySelectorAll('details').forEach(d => {
      if (openKeys.has(d.dataset.key)) d.open = true;
    });
  }
}

// ── Produtos ─────────────────────────────────────────────

function addProduto() {
  const nome = document.getElementById('prod-nome').value.trim();
  if (!nome) { toast('Digite o nome do produto.', 'error'); return; }
  const venda = parseFloat(document.getElementById('prod-venda').value) || 0;
  if (venda <= 0) { toast('O preço de venda deve ser maior que zero.', 'error'); return; }

  if (state.editingProdutoId !== null) {
    if (data.produtos.some(p => p.nome.toLowerCase() === nome.toLowerCase() && p.id != state.editingProdutoId)) {
      toast(`Já existe um produto chamado "${nome}".`, 'error'); return;
    }
    data.produtos = data.produtos.map(p => p.id == state.editingProdutoId ? {
      ...p,
      nome,
      cat:   document.getElementById('prod-cat').value.trim(),
      custo: parseFloat(document.getElementById('prod-custo').value) || 0,
      venda,
      min:   parseInt(document.getElementById('prod-min').value) || 0,
    } : p);
    saveData(data);
    resetProdutoForm();
    renderProdutos();
    toast('Produto atualizado com sucesso!', 'success');
    return;
  }

  if (data.produtos.some(p => p.nome.toLowerCase() === nome.toLowerCase())) {
    toast(`Já existe um produto chamado "${nome}".`, 'error'); return;
  }
  data.produtos.push({
    id:             newId(),
    nome,
    cat:            document.getElementById('prod-cat').value.trim(),
    custo:          parseFloat(document.getElementById('prod-custo').value) || 0,
    venda,
    min:            parseInt(document.getElementById('prod-min').value) || 0,
    estoqueInicial: parseInt(document.getElementById('prod-ini').value) || 0,
  });
  saveData(data);
  resetProdutoForm();
  renderProdutos();
  toast('Produto cadastrado com sucesso!', 'success');
}

function importarProdutosCSV(input) {
  const file = input.files[0];
  if (!file) return;
  input.value = '';

  const reader = new FileReader();
  reader.onload = function(e) {
    let text = e.target.result.replace(/^﻿/, ''); // remove BOM
    // O separador é definido pelo cabeçalho: assim "0,50" (vírgula decimal) não confunde o ";".
    const cabecalho = text.split(/\r?\n/)[0] || '';
    const sep = cabecalho.includes(';') ? ';' : ',';
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) { toast('CSV vazio ou sem dados.', 'error'); return; }

    const norm = s => s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const headers = lines[0].split(sep).map(h => norm(h.replace(/^"|"$/g, '')));

    const findCol = (...aliases) => {
      for (const alias of aliases) {
        const idx = headers.indexOf(norm(alias));
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const iNome  = findCol('nome', 'name', 'produto', 'descricao');
    const iCat   = findCol('categoria', 'cat', 'category');
    const iCusto = findCol('custo', 'preco_custo', 'price_cost', 'cost');
    const iVenda = findCol('venda', 'preco_venda', 'price', 'preco');
    const iMin   = findCol('estoque_minimo', 'min', 'minimo', 'estoque_min');
    const iIni   = findCol('estoque_inicial', 'estoque', 'inicial', 'stock', 'quantidade');

    if (iNome === -1) { toast('Coluna "nome" não encontrada no CSV.', 'error'); return; }
    if (iVenda === -1) { toast('Coluna "venda" ou "preco_venda" não encontrada no CSV.', 'error'); return; }

    let importados = 0, duplicados = 0, erros = 0;
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(sep).map(c => c.trim().replace(/^"|"$/g, ''));
      const nome = cols[iNome] || '';
      if (!nome) { erros++; continue; }
      const venda = parseFloat((cols[iVenda] || '').replace(',', '.')) || 0;
      if (venda <= 0) { erros++; continue; }
      if (data.produtos.some(p => p.nome.toLowerCase() === nome.toLowerCase())) {
        duplicados++; continue;
      }
      data.produtos.push({
        id:             newId(),
        nome,
        cat:            iCat   !== -1 ? cols[iCat]  || '' : '',
        custo:          iCusto !== -1 ? parseFloat((cols[iCusto] || '').replace(',', '.')) || 0 : 0,
        venda,
        min:            iMin   !== -1 ? parseInt(cols[iMin])  || 0 : 0,
        estoqueInicial: iIni   !== -1 ? parseInt(cols[iIni])  || 0 : 0,
      });
      importados++;
    }

    saveData(data);
    renderProdutos();
    populateProdutoSelect();

    const parts = [];
    if (importados) parts.push(`${importados} produto(s) importado(s)`);
    if (duplicados) parts.push(`${duplicados} duplicado(s) ignorado(s)`);
    if (erros)      parts.push(`${erros} linha(s) com erro`);
    toast(parts.join(', ') || 'Nenhum produto importado.', importados > 0 ? 'success' : 'error');
  };
  reader.readAsText(file, 'utf-8');
}

function baixarModeloCSV() {
  const linhas = [
    'nome,categoria,custo,venda,estoque_minimo,estoque_inicial',
    'Camiseta branca M,Roupas,20.00,35.00,5,10',
    'Caneta azul BIC,Papelaria,1.00,2.50,20,50',
  ];
  const blob = new Blob([linhas.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'modelo_produtos.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function deleteProduto(id) {
  showConfirmDialog('Mover este produto para a lixeira?', () => {
    const item = data.produtos.find(p => p.id === id);
    if (!item) return;
    moverParaLixeira('produto', item);
    data.produtos    = data.produtos.filter(p => p.id !== id);
    data.movEstoque  = data.movEstoque.filter(m => m.prodId !== id);
    saveData(data);
    updateLixeiraBadge();
    renderProdutos();
  }, { confirmLabel: 'Mover', cancelLabel: 'Cancelar' });
}

function renderProdutos() {
  const cont = document.getElementById('tabela-produtos');
  if (!data.produtos.length) { setEmptyState(cont, 'Nenhum produto cadastrado.'); return; }

  const est = getEstoqueAtual();
  const prodRows = sortedRows(data.produtos.map(p => ({
    ...p,
    estoque:   est[p.id] || 0,
    margemNum: p.custo > 0 ? (p.venda - p.custo) / p.custo * 100 : -1,
  })), 'tabela-produtos', 'nome', 1);
  cont.innerHTML = `
    <table>
      <thead><tr>
        <th style="width:2rem"><input type="checkbox" id="prod-sel-all" title="Selecionar todos" onchange="toggleSelecaoTodosProdutos(this.checked)"></th>
        ${thSort('tabela-produtos','nome','Nome')}${thSort('tabela-produtos','custo','Custo')}${thSort('tabela-produtos','venda','Venda')}${thSort('tabela-produtos','margemNum','Margem')}${thSort('tabela-produtos','estoque','Estoque')}
        <th></th>
      </tr></thead>
      <tbody>
        ${prodRows.map(p => {
          const margem = p.custo > 0 ? ((p.venda - p.custo) / p.custo * 100).toFixed(1) + '%' : '-';
          return `
            <tr>
              <td><input type="checkbox" class="prod-sel-cb" data-id="${escapeHtml(String(p.id))}" onchange="atualizarBotaoLote()"></td>
              <td class="cell-name">${escapeHtml(p.nome)}</td>
              <td>${fmt(p.custo)}</td>
              <td>${fmt(p.venda)}</td>
              <td class="text-green">${margem}</td>
              <td><span class="badge ${p.estoque <= 0 ? 'badge-red' : p.estoque <= (p.min || 0) ? 'badge-amber' : 'badge-green'}">${p.estoque}</span></td>
              <td class="cell-actions">
                <button class="btn btn-primary btn-compact" onclick="editProduto(${JSON.stringify(p.id)})"><i class="ti ti-pencil"></i></button>
                <button class="btn btn-danger btn-compact" onclick="deleteProduto(${JSON.stringify(p.id)})"><i class="ti ti-trash"></i></button>
              </td>
            </tr>`;
        }).join('')}
      </tbody>
    </table>`;
}

function toggleSelecaoTodosProdutos(checked) {
  document.querySelectorAll('.prod-sel-cb').forEach(cb => { cb.checked = checked; });
  atualizarBotaoLote();
}

function atualizarBotaoLote() {
  const selecionados = document.querySelectorAll('.prod-sel-cb:checked');
  const btn = document.getElementById('btn-excluir-lote');
  if (!btn) return;
  const n = selecionados.length;
  if (n > 0) {
    btn.style.display = 'inline-flex';
    btn.textContent = ` Excluir ${n} selecionado${n !== 1 ? 's' : ''}`;
    btn.prepend(Object.assign(document.createElement('i'), { className: 'ti ti-trash' }));
  } else {
    btn.style.display = 'none';
  }
  const selAll = document.getElementById('prod-sel-all');
  if (selAll) {
    const total = document.querySelectorAll('.prod-sel-cb').length;
    selAll.indeterminate = n > 0 && n < total;
    selAll.checked = total > 0 && n === total;
  }
}

function excluirProdutosEmLote() {
  const checkboxes = [...document.querySelectorAll('.prod-sel-cb:checked')];
  if (!checkboxes.length) return;
  const ids = checkboxes.map(cb => cb.dataset.id);
  const nomes = ids.map(id => (data.produtos.find(p => String(p.id) === id) || {}).nome || id);
  showConfirmDialog(
    `Mover ${ids.length} produto${ids.length !== 1 ? 's' : ''} para a lixeira?\n${nomes.join(', ')}`,
    () => {
      ids.forEach(id => {
        const item = data.produtos.find(p => String(p.id) === id);
        if (!item) return;
        moverParaLixeira('produto', item);
        data.produtos   = data.produtos.filter(p => String(p.id) !== id);
        data.movEstoque = data.movEstoque.filter(m => String(m.prodId) !== id);
      });
      saveData(data);
      updateLixeiraBadge();
      renderProdutos();
      atualizarBotaoLote();
      toast(`${ids.length} produto${ids.length !== 1 ? 's' : ''} movido${ids.length !== 1 ? 's' : ''} para a lixeira.`, 'success');
    },
    { confirmLabel: 'Mover para lixeira', cancelLabel: 'Cancelar' }
  );
}

// ── Relatório ────────────────────────────────────────────

function getRelLancamentos() {
  const de  = document.getElementById('rel-filtro-de').value;
  const ate = document.getElementById('rel-filtro-ate').value;
  return data.lancamentos.filter(l => {
    if (de  && l.data < de)  return false;
    if (ate && l.data > ate) return false;
    return true;
  });
}

function limparFiltroRel() {
  ['rel-filtro-de', 'rel-filtro-ate'].forEach(id => document.getElementById(id).value = '');
  renderRelatorio();
}

function renderRelatorio() {
  const lista    = getRelLancamentos();
  const ent      = lista.filter(l => l.tipo === 'Entrada').reduce((s, l) => s + l.valor, 0);
  const sai      = lista.filter(l => l.tipo === 'Saída').reduce((s, l) => s + l.valor, 0);
  const est      = getEstoqueAtual();
  const totalEst = data.produtos.reduce((s, p) => s + (p.custo || 0) * (est[p.id] || 0), 0);

  renderMetrics('cards-relatorio', [
    { label: 'Receita', value: fmt(ent), color: 'green' },
    { label: 'Despesas', value: fmt(sai), color: 'red' },
    { label: 'Resultado', value: fmt(ent - sai), color: ent - sai >= 0 ? 'blue' : 'red' },
    { label: 'Valor em estoque', value: fmt(totalEst), color: 'blue' },
  ]);

  const cats = {};
  lista.forEach(l => {
    if (!cats[l.cat]) cats[l.cat] = { ent: 0, sai: 0 };
    if (l.tipo === 'Entrada') cats[l.cat].ent += l.valor;
    else cats[l.cat].sai += l.valor;
  });

  const chartDiv  = document.getElementById('chart-cat');
  const catKeys   = Object.keys(cats);
  if (!catKeys.length) {
    setEmptyState(chartDiv, 'Sem lançamentos no período.');
  } else {
    const max = Math.max(...catKeys.flatMap(k => [cats[k].ent, cats[k].sai]));
    chartDiv.innerHTML = catKeys.map(k => {
      const wE = max > 0 ? Math.round(cats[k].ent / max * 100) : 0;
      const wS = max > 0 ? Math.round(cats[k].sai / max * 100) : 0;
      return `
        <div class="chart-row">
          <div class="chart-row-header">
            <span>${k}</span><span>${fmt(cats[k].ent - cats[k].sai)}</span>
          </div>
          ${cats[k].ent > 0 ? `
            <div class="chart-bar-row">
              <span class="chart-label-in">Entrada</span>
              <div class="chart-bar-bg">
                <div class="chart-fill-in" style="width:${wE}%"></div>
              </div>
              <span class="chart-amount-in">${fmt(cats[k].ent)}</span>
            </div>` : ''}
          ${cats[k].sai > 0 ? `
            <div class="chart-bar-row">
              <span class="chart-label-out">Saída</span>
              <div class="chart-bar-bg">
                <div class="chart-fill-out" style="width:${wS}%"></div>
              </div>
              <span class="chart-amount-out">${fmt(cats[k].sai)}</span>
            </div>` : ''}
        </div>`;
    }).join('');
  }

  const baixo    = data.produtos.filter(p => (est[p.id] || 0) <= (p.min || 0));
  const baixoDiv = document.getElementById('estoque-baixo');
  if (!baixo.length) {
    setEmptyState(baixoDiv, 'Todos os produtos estão com estoque ok.', 'text-green');
  } else {
    baixoDiv.innerHTML = `
      <table>
        <thead><tr><th>Produto</th><th>Qtd atual</th><th>Mínimo</th></tr></thead>
        <tbody>
          ${baixo.map(p => `
            <tr>
              <td class="cell-name">${p.nome}</td>
              <td class="price-out">${est[p.id] || 0}</td>
              <td>${p.min}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }
}

// ── Backup JSON ──────────────────────────────────────────

function exportarDados() {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  const now  = new Date();
  const nome = `loja_backup_${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}.json`;
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
  localStorage.setItem(BACKUP_DATE_KEY, today());
  updateBackupWarning();
}

function importarDados(input) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function (e) {
    try {
      const importado = JSON.parse(e.target.result);
      const mapped = mapImportData(importado);
      showConfirmDialog(`Importar ${mapped.lancamentos.length} lançamentos, ${mapped.produtos.length} produtos e ${mapped.fiados.length} fiados?\n\nIsso vai substituir os dados atuais.`, () => {
        data = mapped;
        saveData(data);
        renderFinanceiro();
        toast('Dados importados com sucesso!', 'success');
      }, { confirmLabel: 'Importar', cancelLabel: 'Cancelar' });
    } catch (err) {
      toast('Erro ao ler o arquivo. Certifique-se de que é um backup válido.', 'error', 5000);
    }
  };
  reader.readAsText(file);
  input.value = '';
}

// ── Exportar PDF ─────────────────────────────────────────

function exportarPDF(tipo) {
  if (typeof window.jspdf === 'undefined') {
    toast('Biblioteca PDF ainda carregando, aguarde e tente novamente.', 'warn');
    return;
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  const now = new Date().toLocaleDateString('pt-BR');

  if (tipo === 'financeiro') {
    const lista   = getLancamentosFiltrados();
    const de      = document.getElementById('fin-filtro-de').value;
    const ate     = document.getElementById('fin-filtro-ate').value;
    const periodo = de || ate ? `${de ? fmtDate(de) : 'início'} até ${ate ? fmtDate(ate) : 'hoje'}` : 'Todos os períodos';
    const ent     = lista.filter(l => l.tipo === 'Entrada').reduce((s, l) => s + l.valor, 0);
    const sai     = lista.filter(l => l.tipo === 'Saída').reduce((s, l) => s + l.valor, 0);
    doc.setFontSize(16); doc.text('Relatório Financeiro', 14, 18);
    doc.setFontSize(10); doc.setTextColor(120); doc.text(`Período: ${periodo}   |   Gerado em: ${now}`, 14, 26);
    doc.setTextColor(0); doc.setFontSize(11);
    doc.text(`Entradas: ${fmt(ent)}   Saídas: ${fmt(sai)}   Saldo: ${fmt(ent - sai)}`, 14, 34);
    doc.autoTable({
      startY: 40,
      head: [['Data', 'Descrição', 'Categoria', 'Pagamento', 'Tipo', 'Valor']],
      body: lista.sort((a, b) => b.data.localeCompare(a.data)).map(l => [fmtDate(l.data), l.desc, l.cat, l.pag, l.tipo, fmt(l.valor)]),
      styles: { fontSize: 9 }, headStyles: { fillColor: [29, 78, 216] },
      columnStyles: { 5: { halign: 'right' } },
    });
    doc.save('financeiro.pdf');

  } else if (tipo === 'estoque') {
    const est = getEstoqueAtual();
    doc.setFontSize(16); doc.text('Relatório de Estoque', 14, 18);
    doc.setFontSize(10); doc.setTextColor(120); doc.text(`Gerado em: ${now}`, 14, 26);
    doc.autoTable({
      startY: 32,
      head: [['Produto', 'Categoria', 'Qtd atual', 'Mínimo', 'Situação']],
      body: data.produtos.map(p => {
        const qtd = est[p.id] || 0, min = p.min || 0;
        return [p.nome, p.cat || '-', qtd, min, qtd <= 0 ? 'Zerado' : qtd <= min ? 'Estoque baixo' : 'Ok'];
      }),
      styles: { fontSize: 9 }, headStyles: { fillColor: [29, 78, 216] },
    });
    doc.save('estoque.pdf');

  } else if (tipo === 'produtos') {
    const est = getEstoqueAtual();
    doc.setFontSize(16); doc.text('Catálogo de Produtos', 14, 18);
    doc.setFontSize(10); doc.setTextColor(120); doc.text(`Gerado em: ${now}`, 14, 26);
    doc.autoTable({
      startY: 32,
      head: [['Nome', 'Categoria', 'Custo', 'Venda', 'Margem', 'Estoque']],
      body: data.produtos.map(p => {
        const m = p.custo > 0 ? ((p.venda - p.custo) / p.custo * 100).toFixed(1) + '%' : '-';
        return [p.nome, p.cat || '-', fmt(p.custo), fmt(p.venda), m, est[p.id] || 0];
      }),
      styles: { fontSize: 9 }, headStyles: { fillColor: [29, 78, 216] },
      columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } },
    });
    doc.save('produtos.pdf');

  } else if (tipo === 'relatorio') {
    const lista   = getRelLancamentos();
    const de      = document.getElementById('rel-filtro-de').value;
    const ate     = document.getElementById('rel-filtro-ate').value;
    const periodo = de || ate ? `${de ? fmtDate(de) : 'início'} até ${ate ? fmtDate(ate) : 'hoje'}` : 'Todos os períodos';
    const ent     = lista.filter(l => l.tipo === 'Entrada').reduce((s, l) => s + l.valor, 0);
    const sai     = lista.filter(l => l.tipo === 'Saída').reduce((s, l) => s + l.valor, 0);
    const est     = getEstoqueAtual();
    const totalEst = data.produtos.reduce((s, p) => s + (p.custo || 0) * (est[p.id] || 0), 0);
    doc.setFontSize(16); doc.text('Relatório Geral da Loja', 14, 18);
    doc.setFontSize(10); doc.setTextColor(120); doc.text(`Período: ${periodo}   |   Gerado em: ${now}`, 14, 26);
    doc.setTextColor(0); doc.setFontSize(11);
    doc.text(`Receita: ${fmt(ent)}   Despesas: ${fmt(sai)}   Resultado: ${fmt(ent - sai)}   Estoque: ${fmt(totalEst)}`, 14, 34);
    const cats = {};
    lista.forEach(l => {
      if (!cats[l.cat]) cats[l.cat] = { ent: 0, sai: 0 };
      if (l.tipo === 'Entrada') cats[l.cat].ent += l.valor; else cats[l.cat].sai += l.valor;
    });
    doc.autoTable({
      startY: 42,
      head: [['Categoria', 'Entradas', 'Saídas', 'Resultado']],
      body: Object.keys(cats).map(k => [k, fmt(cats[k].ent), fmt(cats[k].sai), fmt(cats[k].ent - cats[k].sai)]),
      styles: { fontSize: 9 }, headStyles: { fillColor: [29, 78, 216] },
      columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    });
    const baixo = data.produtos.filter(p => (est[p.id] || 0) <= (p.min || 0));
    if (baixo.length) {
      doc.autoTable({
        startY: doc.lastAutoTable.finalY + 10,
        head: [['Produtos com estoque baixo', 'Qtd atual', 'Mínimo']],
        body: baixo.map(p => [p.nome, est[p.id] || 0, p.min]),
        styles: { fontSize: 9 }, headStyles: { fillColor: [220, 53, 69] },
      });
    }
    doc.save('relatorio-geral.pdf');

  } else if (tipo === 'vendas') {
    const vendas = (data.vendas || []).sort((a, b) => b.data.localeCompare(a.data));
    const totalGeral = vendas.reduce((s, v) => s + v.total, 0);
    doc.setFontSize(16); doc.text('Histórico de Vendas', 14, 18);
    doc.setFontSize(10); doc.setTextColor(120); doc.text(`Total: ${vendas.length} vendas   Faturamento: ${fmt(totalGeral)}   Gerado em: ${now}`, 14, 26);
    doc.autoTable({
      startY: 32,
      head: [['Data', 'Itens', 'Pagamento', 'Desconto', 'Total']],
      body: vendas.map(v => [
        fmtDate(v.data),
        v.itens.map(i => `${i.qty}x ${i.nome}`).join(', '),
        v.pagamento + (v.cliente ? ` (${v.cliente})` : ''),
        v.desconto > 0 ? fmt(v.desconto) : '-',
        fmt(v.total),
      ]),
      styles: { fontSize: 8 }, headStyles: { fillColor: [29, 78, 216] },
      columnStyles: { 4: { halign: 'right' } },
    });
    doc.save('vendas.pdf');
  }
}

// ── Lixeira ──────────────────────────────────────────────

const TIPO_LABELS = { lancamento: 'Lançamento', produto: 'Produto', fiado: 'Fiado', venda: 'Venda' };

function abrirLixeira() {
  if (!data.lixeira) data.lixeira = [];
  const limite = new Date(today());
  limite.setDate(limite.getDate() - 30);
  const limiteStr = limite.toISOString().slice(0, 10);
  const antes = data.lixeira.length;
  data.lixeira = data.lixeira.filter(e => e.deletadoEm >= limiteStr);
  if (data.lixeira.length !== antes) saveData(data);
  renderLixeira();
  document.getElementById('modal-lixeira').style.display = 'flex';
}

function fecharLixeira() {
  document.getElementById('modal-lixeira').style.display = 'none';
}

function renderLixeira() {
  const cont = document.getElementById('lixeira-lista');
  if (!cont) return;
  const lixeira = data.lixeira || [];
  updateLixeiraBadge();
  if (!lixeira.length) {
    cont.innerHTML = '<div class="empty">A lixeira está vazia.</div>';
    return;
  }
  cont.innerHTML = `
    <table>
      <thead><tr><th>Tipo</th><th>Descrição</th><th>Excluído em</th><th></th></tr></thead>
      <tbody>
        ${[...lixeira].reverse().map((entry, revIdx) => {
          const idx = lixeira.length - 1 - revIdx;
          const desc = entry.tipo === 'lancamento' ? escapeHtml(entry.item.desc)
            : entry.tipo === 'produto' ? escapeHtml(entry.item.nome)
            : entry.tipo === 'fiado' ? `${escapeHtml(entry.item.cliente)} — ${fmt(entry.item.valor)}`
            : entry.tipo === 'venda' ? `Venda ${fmt(entry.item.total)}`
            : escapeHtml(JSON.stringify(entry.item).slice(0, 40));
          return `
            <tr>
              <td><span class="badge badge-blue">${TIPO_LABELS[entry.tipo] || entry.tipo}</span></td>
              <td class="cell-sm">${desc}</td>
              <td class="cell-muted">${fmtDate(entry.deletadoEm)}</td>
              <td><button class="btn btn-success btn-sm" onclick="restaurarItem(${idx})"><i class="ti ti-restore"></i> Restaurar</button></td>
            </tr>`;
        }).join('')}
      </tbody>
    </table>`;
}

function restaurarItem(idx) {
  const entry = (data.lixeira || [])[idx];
  if (!entry) return;
  switch (entry.tipo) {
    case 'lancamento': data.lancamentos.push(entry.item); break;
    case 'produto':    data.produtos.push(entry.item); break;
    case 'fiado':      data.fiados.push(entry.item); break;
    case 'venda':
      if (!data.vendas) data.vendas = [];
      data.vendas.push(entry.item);
      toast('Venda restaurada. Os movimentos de estoque e lançamentos vinculados não são recuperados — confira o estoque e o financeiro manualmente.', 'warn', 7000);
      break;
  }
  data.lixeira.splice(idx, 1);
  saveData(data);
  renderLixeira();
  const activeId = document.querySelector('.section.active')?.id?.replace('sec-', '');
  if (activeId && SECTION_RENDERERS[activeId]) SECTION_RENDERERS[activeId]();
}

function esvaziarLixeira() {
  if (!(data.lixeira || []).length) return;
  showConfirmDialog('Excluir permanentemente todos os itens? Esta ação não pode ser desfeita.', () => {
    data.lixeira = [];
    saveData(data);
    renderLixeira();
  }, { confirmLabel: 'Excluir', cancelLabel: 'Cancelar' });
}

// ── Comprovante de venda ─────────────────────────────────

function gerarComprovante(id) {
  const venda = (data.vendas || []).find(v => v.id === id);
  if (!venda) return;
  const body = document.getElementById('comprovante-body');
  if (!body) return;

  const itemRows = venda.itens.map(i => `
    <tr>
      <td>${escapeHtml(i.nome)}</td>
      <td class="rec-center">${i.qty}</td>
      <td class="rec-right">${fmt(i.precoUnit)}</td>
      <td class="rec-right">${fmt(i.total)}</td>
    </tr>`).join('');

  const descontoRow = venda.desconto > 0
    ? `<div class="rec-row"><span>Desconto</span><span class="rec-red">-${fmt(venda.desconto)}</span></div>` : '';
  const trocoRow = (venda.pagamento === 'Dinheiro' && venda.troco > 0)
    ? `<div class="rec-row"><span>Troco</span><span class="rec-green">${fmt(venda.troco)}</span></div>` : '';
  const clienteRow = venda.cliente
    ? `<div class="rec-row"><span>Cliente</span><span>${escapeHtml(venda.cliente)}</span></div>` : '';
  const obsRow = venda.obs
    ? `<div class="rec-row rec-obs"><span>Obs.</span><span>${escapeHtml(venda.obs)}</span></div>` : '';

  body.innerHTML = `
    <div class="receipt">
      <div class="receipt-store">
        <div class="receipt-store-name"><i class="ti ti-building-store"></i> Econpel</div>
        <div class="receipt-store-sub">Mercadinho e Papelaria</div>
        <div class="receipt-store-info">Venda #${venda.id} &nbsp;·&nbsp; ${fmtDate(venda.data)}</div>
      </div>
      <div class="receipt-divider"></div>
      <table class="receipt-items">
        <thead><tr><th>Item</th><th class="rec-center">Qtd</th><th class="rec-right">Unit.</th><th class="rec-right">Total</th></tr></thead>
        <tbody>${itemRows}</tbody>
      </table>
      <div class="receipt-divider"></div>
      <div class="receipt-totals">
        <div class="rec-row"><span>Subtotal</span><span>${fmt(venda.subtotal)}</span></div>
        ${descontoRow}
        <div class="rec-row rec-total"><span>TOTAL</span><span>${fmt(venda.total)}</span></div>
        <div class="rec-row"><span>Pagamento</span><span>${escapeHtml(venda.pagamento)}</span></div>
        ${clienteRow}
        ${trocoRow}
        ${obsRow}
      </div>
      <div class="receipt-divider"></div>
      <div class="receipt-footer">Obrigado pela preferência!</div>
    </div>`;

  document.getElementById('modal-comprovante').style.display = 'flex';
}

function fecharComprovante() {
  document.getElementById('modal-comprovante').style.display = 'none';
}

function imprimirComprovante() {
  window.print();
}

// ── Clientes ─────────────────────────────────────────────

function resetClienteForm() {
  state.editingClienteId = null;
  ['cli-nome', 'cli-tel'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  const btn = document.getElementById('cli-submit-button');
  if (btn) btn.innerHTML = '<i class="ti ti-plus"></i> Cadastrar';
  const cancelBtn = document.getElementById('cli-cancel-edit');
  if (cancelBtn) cancelBtn.style.display = 'none';
  const banner = document.getElementById('cli-edit-banner');
  if (banner) { banner.textContent = ''; banner.style.display = 'none'; }
  const formCard = document.querySelector('#sec-clientes .card');
  if (formCard) formCard.classList.remove('editing-mode');
}

function addCliente() {
  const nome = document.getElementById('cli-nome').value.trim();
  if (!nome) { toast('Preencha o nome do cliente.', 'error'); return; }
  const tel = document.getElementById('cli-tel').value.trim();
  const telDigits = tel.replace(/\D/g, '');
  if (tel && (telDigits.length < 10 || telDigits.length > 11)) {
    toast('Telefone inválido. Use o formato (11) 99999-9999 ou (11) 9999-9999.', 'error');
    return;
  }

  if (state.editingClienteId !== null) {
    const nomeAntigo = (data.clientes.find(c => c.id == state.editingClienteId) || {}).nome;
    data.clientes = data.clientes.map(c => c.id == state.editingClienteId ? { ...c, nome, telefone: tel } : c);
    if (nomeAntigo && nomeAntigo !== nome) {
      data.fiados = data.fiados.map(f => f.cliente === nomeAntigo ? { ...f, cliente: nome } : f);
    }
    saveData(data);
    resetClienteForm();
    renderClientes();
    toast('Cliente atualizado!', 'success');
    return;
  }

  if (data.clientes.some(c => c.nome.toLowerCase() === nome.toLowerCase())) {
    toast(`Já existe um cliente chamado "${nome}".`, 'error'); return;
  }
  data.clientes.push({ id: newId(), nome, telefone: tel, criado_em: today() });
  saveData(data);
  resetClienteForm();
  renderClientes();
  toast('Cliente cadastrado!', 'success');
}

function editCliente(id) {
  const c = data.clientes.find(c => c.id == id);
  if (!c) return;
  state.editingClienteId = id;
  document.getElementById('cli-nome').value = c.nome;
  document.getElementById('cli-tel').value  = c.telefone || '';
  const btn = document.getElementById('cli-submit-button');
  if (btn) btn.innerHTML = '<i class="ti ti-device-floppy"></i> Salvar alterações';
  const cancelBtn = document.getElementById('cli-cancel-edit');
  if (cancelBtn) cancelBtn.style.display = 'inline-block';
  const banner = document.getElementById('cli-edit-banner');
  if (banner) { banner.textContent = `Editando: ${c.nome}`; banner.style.display = 'block'; }
  const formCard = document.querySelector('#sec-clientes .card');
  if (formCard) {
    formCard.classList.add('editing-mode');
    formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  toast(`Editando ${c.nome} — altere os campos e clique em Salvar`, 'info', 4000);
}

function cancelEditCliente() {
  resetClienteForm();
}

function deleteCliente(id) {
  const c = data.clientes.find(c => c.id == id);
  if (!c) return;
  const nomeNorm = c.nome.toLowerCase();
  const fiadosVinculados = data.fiados.filter(f =>
    (f.cliente || '').toLowerCase() === nomeNorm || f.clienteId == c.id
  );
  const abertos = fiadosVinculados.filter(f => !f.pago);
  let msgExtra = '';
  if (fiadosVinculados.length) {
    msgExtra = `\n\nEste cliente tem ${fiadosVinculados.length} fiado(s)` +
      (abertos.length ? ` — ${abertos.length} em aberto (${fmt(abertos.reduce((s,f)=>s+f.valor,0))})` : ' (todos pagos)') +
      '. Os fiados não serão excluídos.';
  }
  showConfirmDialog(`Excluir o cliente "${c.nome}"?${msgExtra}`, () => {
    data.clientes = data.clientes.filter(c => c.id != id);
    saveData(data);
    renderClientes();
    toast('Cliente excluído.', 'success');
  }, { confirmLabel: 'Excluir', cancelLabel: 'Cancelar' });
}

function renderClientes() {
  const cont = document.getElementById('tabela-clientes');
  if (!cont) return;

  const clientesComSaldo = data.clientes.map(c => {
    const fiados = data.fiados.filter(f => f.cliente === c.nome || f.clienteId == c.id);
    const emAberto = fiados.filter(f => !f.pago).reduce((s, f) => s + f.valor, 0);
    return { ...c, emAberto };
  });

  renderMetrics('cards-clientes', [
    { label: 'Total de clientes', value: data.clientes.length, color: 'blue' },
    { label: 'Com fiado em aberto', value: clientesComSaldo.filter(c => c.emAberto > 0).length, color: 'red' },
    { label: 'Total em aberto', value: fmt(clientesComSaldo.reduce((s, c) => s + c.emAberto, 0)), color: 'red' },
  ]);

  if (!data.clientes.length) { setEmptyState(cont, 'Nenhum cliente cadastrado.'); return; }

  const rows = sortedRows(clientesComSaldo, 'tabela-clientes', 'nome', 1);
  cont.innerHTML = `
    <table>
      <thead><tr>${thSort('tabela-clientes','nome','Nome')}${thSort('tabela-clientes','telefone','Telefone')}${thSort('tabela-clientes','emAberto','Fiado em aberto')}<th></th></tr></thead>
      <tbody>
        ${rows.map(c => `
          <tr>
            <td class="cell-name">${escapeHtml(c.nome)}</td>
            <td>${c.telefone ? escapeHtml(c.telefone) : '<span class="text-muted">—</span>'}</td>
            <td>${c.emAberto > 0 ? `<span class="price-out">${fmt(c.emAberto)}</span>` : '<span class="text-muted">—</span>'}</td>
            <td class="cell-actions">
              <button class="btn btn-primary btn-compact" onclick="editCliente(${c.id})"><i class="ti ti-pencil"></i></button>
              <button class="btn btn-danger btn-compact" onclick="deleteCliente(${c.id})"><i class="ti ti-trash"></i></button>
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

// ── Vendas / PDV ─────────────────────────────────────────

function getVendasFiltradas() {
  const de  = document.getElementById('venda-filtro-de')  ? document.getElementById('venda-filtro-de').value  : '';
  const ate = document.getElementById('venda-filtro-ate') ? document.getElementById('venda-filtro-ate').value : '';
  const pag = document.getElementById('venda-filtro-pag') ? document.getElementById('venda-filtro-pag').value : '';
  return (data.vendas || []).filter(v => {
    if (de  && v.data < de)           return false;
    if (ate && v.data > ate)          return false;
    if (pag && v.pagamento !== pag)   return false;
    return true;
  });
}

function limparFiltroVendas() {
  ['venda-filtro-de', 'venda-filtro-ate'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  const pag = document.getElementById('venda-filtro-pag');
  if (pag) pag.value = '';
  renderVendas();
}

function populateProdVendasSelect() {
  const busca = document.getElementById('venda-produto-busca');
  if (busca) busca.value = '';
  const info = document.getElementById('venda-prod-info');
  if (info) info.textContent = '';
  const dropdown = document.getElementById('venda-produto-dropdown');
  if (dropdown) dropdown.style.display = 'none';
  const hidden = document.getElementById('venda-produto');
  if (hidden) hidden.value = '';

  const list = document.getElementById('venda-clientes-list');
  if (list) {
    const nomes = [...new Set([
      ...data.fiados.map(f => f.cliente).filter(Boolean),
      ...data.clientes.map(c => c.nome || c.name).filter(Boolean),
    ])];
    list.innerHTML = nomes.map(n => `<option value="${escapeHtml(n)}">`).join('');
  }
}

function filtrarProdutosPDV() {
  const q = document.getElementById('venda-produto-busca').value.toLowerCase().trim();
  const dropdown = document.getElementById('venda-produto-dropdown');
  document.getElementById('venda-produto').value = '';
  const info = document.getElementById('venda-prod-info');
  if (info) info.textContent = '';

  const est = getEstoqueAtual();
  const matches = q
    ? data.produtos.filter(p => p.nome.toLowerCase().includes(q))
    : data.produtos;

  if (!matches.length && !q) { dropdown.style.display = 'none'; return; }

  if (!matches.length) {
    dropdown.innerHTML = '<div class="pdv-item vazio">Nenhum produto encontrado.</div>';
    dropdown.style.display = 'block';
    return;
  }

  dropdown.innerHTML = matches.map(p => {
    const qtd = est[p.id] || 0;
    const semEstoque = qtd <= 0;
    return `<div class="pdv-item${semEstoque ? ' sem-estoque' : ''}" ${semEstoque ? '' : `onclick="selecionarProdutoPDV(${JSON.stringify(p.id)})"`}>
      <span class="pdv-item-nome">${escapeHtml(p.nome)}</span>
      <span class="pdv-item-info">${fmt(p.venda)}${semEstoque ? ' · Sem estoque' : ` · ${qtd} un.`}</span>
    </div>`;
  }).join('');

  dropdown.style.display = 'block';
}

function selecionarProdutoPDV(prodId) {
  const produto = data.produtos.find(p => p.id == prodId);
  if (!produto) return;
  const est = getEstoqueAtual();
  const qtd = est[prodId] || 0;
  document.getElementById('venda-produto').value = prodId;
  document.getElementById('venda-produto-busca').value = produto.nome;
  document.getElementById('venda-produto-dropdown').style.display = 'none';
  const info = document.getElementById('venda-prod-info');
  if (info) info.textContent = `${fmt(produto.venda)} — ${qtd > 0 ? qtd + ' em estoque' : 'SEM ESTOQUE'}`;
}

function addItemCarrinho() {
  const selValue = document.getElementById('venda-produto').value;
  const qty = parseInt(document.getElementById('venda-qty').value) || 1;
  if (!selValue) { toast('Selecione um produto.', 'error'); return; }
  if (qty < 1) { toast('Quantidade mínima é 1.', 'error'); return; }

  const prodId = isNaN(Number(selValue)) ? selValue : Number(selValue);
  const produto = data.produtos.find(p => p.id == prodId);
  if (!produto) return;

  const est = getEstoqueAtual();
  const estoqueDisp = est[prodId] || 0;
  const existente = state.carrinhoVenda.find(i => i.prodId == prodId);
  const qtyAtual = existente ? existente.qty : 0;

  if (qtyAtual + qty > estoqueDisp) {
    toast(`Estoque insuficiente para "${produto.nome}".\nDisponível: ${estoqueDisp}${qtyAtual > 0 ? ` (${qtyAtual} já no carrinho)` : ''}`, 'error');
    return;
  }

  if (existente) {
    existente.qty += qty;
    existente.total = existente.qty * existente.precoUnit;
  } else {
    state.carrinhoVenda.push({ prodId: produto.id, nome: produto.nome, qty, precoUnit: produto.venda, total: qty * produto.venda });
  }

  document.getElementById('venda-qty').value = '1';
  renderCarrinho();
}

function removeItemCarrinho(idx) {
  state.carrinhoVenda.splice(idx, 1);
  renderCarrinho();
}

function limparCarrinho() {
  if (!state.carrinhoVenda.length) return;
  showConfirmDialog('Limpar o carrinho?', () => {
    state.carrinhoVenda = [];
    renderCarrinho();
  }, { confirmLabel: 'Limpar', cancelLabel: 'Cancelar' });
}

function renderCarrinho() {
  const cont = document.getElementById('carrinho-itens');
  if (!cont) return;
  const desconto = parseFloat(document.getElementById('venda-desconto').value) || 0;
  const subtotal = state.carrinhoVenda.reduce((s, i) => s + i.total, 0);
  const total = Math.max(0, subtotal - desconto);

  if (!state.carrinhoVenda.length) {
    cont.innerHTML = '<div class="empty empty-sm">Nenhum item no carrinho.</div>';
  } else {
    cont.innerHTML = `
      <table>
        <thead><tr><th>Produto</th><th>Qtd</th><th>Unit.</th><th>Total</th><th></th></tr></thead>
        <tbody>
          ${state.carrinhoVenda.map((item, idx) => `
            <tr>
              <td class="cell-name">${escapeHtml(item.nome)}</td>
              <td>${item.qty}</td>
              <td>${fmt(item.precoUnit)}</td>
              <td class="total-in">${fmt(item.total)}</td>
              <td><button class="btn btn-danger btn-xs" onclick="removeItemCarrinho(${idx})"><i class="ti ti-x"></i></button></td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  document.getElementById('venda-subtotal').textContent = fmt(subtotal);
  document.getElementById('venda-total-display').textContent = fmt(total);
  updateTrocoDisplay();
}

function updateTrocoDisplay() {
  const pag = document.getElementById('venda-pagamento').value;
  const trocoRow = document.getElementById('troco-row');
  const clienteRow = document.getElementById('venda-cliente-row');
  if (trocoRow) trocoRow.style.display = pag === 'Dinheiro' ? '' : 'none';
  if (clienteRow) clienteRow.style.display = pag === 'Fiado' ? 'block' : 'none';
  if (pag === 'Dinheiro') calcTroco();
}

function calcTroco() {
  const desconto = parseFloat(document.getElementById('venda-desconto').value) || 0;
  const subtotal = state.carrinhoVenda.reduce((s, i) => s + i.total, 0);
  const total = Math.max(0, subtotal - desconto);
  const recebido = parseFloat(document.getElementById('venda-recebido').value) || 0;
  const troco = recebido - total;
  const el = document.getElementById('troco-valor');
  if (!el) return;
  if (recebido <= 0) { el.textContent = fmt(0); el.style.color = '#16a34a'; return; }
  el.textContent = troco >= 0 ? fmt(troco) : 'Valor insuficiente';
  el.style.color = troco >= 0 ? '#16a34a' : '#dc2626';
}

function finalizarVenda() {
  if (!state.carrinhoVenda.length) { toast('Adicione pelo menos um item ao carrinho.', 'error'); return; }

  const pagamento = document.getElementById('venda-pagamento').value;
  const desconto = parseFloat(document.getElementById('venda-desconto').value) || 0;
  const subtotal = state.carrinhoVenda.reduce((s, i) => s + i.total, 0);
  const total = Math.max(0, subtotal - desconto);
  const obs = document.getElementById('venda-obs').value.trim();

  if (pagamento === 'Dinheiro') {
    const recebido = parseFloat(document.getElementById('venda-recebido').value) || 0;
    if (recebido < total) { toast('Valor recebido é menor que o total da venda.', 'error'); return; }
  }

  let cliente = '';
  if (pagamento === 'Fiado') {
    cliente = document.getElementById('venda-cliente').value.trim();
    if (!cliente) { toast('Informe o nome do cliente para venda no fiado.', 'error'); return; }
  }

  const est = getEstoqueAtual();
  for (const item of state.carrinhoVenda) {
    if ((est[item.prodId] || 0) < item.qty) {
      toast(`Estoque insuficiente para "${item.nome}". Disponível: ${est[item.prodId] || 0}`, 'error');
      return;
    }
  }

  const recebidoFinal = pagamento === 'Dinheiro'
    ? (parseFloat(document.getElementById('venda-recebido').value) || 0)
    : total;
  const troco = pagamento === 'Dinheiro' ? recebidoFinal - total : 0;
  const vendaId = newId();

  if (!data.vendas) data.vendas = [];
  data.vendas.push({
    id: vendaId,
    data: today(),
    itens: state.carrinhoVenda.map(i => ({ ...i })),
    subtotal,
    desconto,
    total,
    pagamento,
    valorPago: recebidoFinal,
    troco,
    cliente,
    obs,
  });

  state.carrinhoVenda.forEach((item) => {
    data.movEstoque.push({ id: newId(), prodId: item.prodId, tipo: 'saida', qty: item.qty, obs: `Venda #${vendaId}`, data: today(), vendaId });
  });

  const descItems = state.carrinhoVenda.map(i => `${i.qty}x ${i.nome}`).join(', ');

  if (pagamento === 'Fiado') {
    data.fiados.push({ id: newId(), cliente, desc: `Venda: ${descItems}`, valor: total, data: today(), pago: false, vendaId });
  } else {
    data.lancamentos.push({ id: newId(), data: today(), tipo: 'Entrada', cat: 'Venda', desc: `Venda: ${descItems}`, valor: total, pag: pagamento, vendaId });
  }

  saveData(data);

  state.carrinhoVenda = [];
  ['venda-desconto', 'venda-recebido', 'venda-obs', 'venda-cliente'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });

  renderCarrinho();
  renderCardsVendas();
  renderVendas();
  populateProdVendasSelect();

  const trocoMsg = pagamento === 'Dinheiro' && troco > 0 ? `\nTroco: ${fmt(troco)}` : '';
  toast(`Venda finalizada!\nTotal: ${fmt(total)}\nPagamento: ${pagamento}${trocoMsg}`, 'success', 5000);
}

function getBadgePag(pag) {
  if (pag === 'PIX' || pag === 'Cartão de Débito' || pag === 'Cartão de Crédito') return 'blue';
  if (pag === 'Fiado') return 'amber';
  return 'green';
}

function deleteVenda(id) {
  showConfirmDialog('Mover esta venda para a lixeira?\n\nMovimentos de estoque e lançamentos vinculados serão revertidos. Registros criados antes da versão atual precisam ser ajustados manualmente.', () => {
    const item = (data.vendas || []).find(v => v.id === id);
    if (!item) return;
    moverParaLixeira('venda', item);
    data.vendas      = (data.vendas || []).filter(v => v.id !== id);
    data.movEstoque  = data.movEstoque.filter(m => m.vendaId !== id);
    data.lancamentos = data.lancamentos.filter(l => l.vendaId !== id);
    data.fiados      = data.fiados.filter(f => f.vendaId !== id);
    saveData(data);
    updateLixeiraBadge();
    renderVendas();
  }, { confirmLabel: 'Mover e reverter', cancelLabel: 'Cancelar' });
}

function renderCardsVendas() {
  const hoje = today();
  const vendas = data.vendas || [];
  const vendasHoje = vendas.filter(v => v.data === hoje);
  const totalHoje = vendasHoje.reduce((s, v) => s + v.total, 0);
  const totalGeral = vendas.reduce((s, v) => s + v.total, 0);
  const ticketMedio = vendas.length ? totalGeral / vendas.length : 0;
  renderMetrics('cards-vendas', [
    { label: 'Vendas hoje', value: vendasHoje.length, color: 'blue' },
    { label: 'Faturamento hoje', value: fmt(totalHoje), color: 'green' },
    { label: 'Total de vendas', value: vendas.length, color: 'blue' },
    { label: 'Ticket médio', value: fmt(ticketMedio), color: 'blue' },
  ]);
}

function renderVendas() {
  renderCardsVendas();
  populateProdVendasSelect();
  const cont = document.getElementById('tabela-vendas');
  const vendas = getVendasFiltradas();
  if (!vendas.length) {
    setEmptyState(cont, (data.vendas || []).length ? 'Nenhuma venda encontrada com estes filtros.' : 'Nenhuma venda registrada.');
    return;
  }
  const sorted = sortedRows(vendas, 'tabela-vendas', 'data', -1);
  cont.innerHTML = `
    <table>
      <thead><tr>${thSort('tabela-vendas','data','Data')}<th>Itens</th>${thSort('tabela-vendas','pagamento','Pagamento')}${thSort('tabela-vendas','desconto','Desconto')}${thSort('tabela-vendas','total','Total')}<th></th></tr></thead>
      <tbody>
        ${sorted.map(v => `
          <tr>
            <td>${fmtDate(v.data)}</td>
            <td class="cell-items">${v.itens.map(i => `${i.qty}× ${escapeHtml(i.nome)}`).join(', ')}${v.obs ? `<br><small class="text-muted">${escapeHtml(v.obs)}</small>` : ''}</td>
            <td>
              <span class="badge badge-${getBadgePag(v.pagamento)}">${v.pagamento}</span>
              ${v.cliente ? `<br><small class="text-muted">${escapeHtml(v.cliente)}</small>` : ''}
              ${v.troco > 0 ? `<br><small class="text-green">Troco: ${fmt(v.troco)}</small>` : ''}
            </td>
            <td>${v.desconto > 0 ? `<span class="text-red">${fmt(v.desconto)}</span>` : '<span class="text-muted">—</span>'}</td>
            <td class="total-in">${fmt(v.total)}</td>
            <td class="cell-actions">
              <button class="btn btn-sm btn-compact" onclick="gerarComprovante(${v.id})" title="Comprovante"><i class="ti ti-receipt"></i></button>
              <button class="btn btn-danger btn-compact" onclick="deleteVenda(${v.id})"><i class="ti ti-trash"></i></button>
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

// ── Init ─────────────────────────────────────────────────
document.getElementById('login-pass').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
document.getElementById('login-user').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });

// PDV: Enter na busca seleciona o primeiro item do dropdown
document.getElementById('venda-produto-busca').addEventListener('keydown', e => {
  const dropdown = document.getElementById('venda-produto-dropdown');
  if (e.key === 'Enter') {
    e.preventDefault();
    const first = dropdown.querySelector('.pdv-item:not(.sem-estoque):not(.vazio)');
    if (first) first.click();
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    const first = dropdown.querySelector('.pdv-item:not(.sem-estoque):not(.vazio)');
    if (first) { first.setAttribute('tabindex', '-1'); first.focus(); }
  } else if (e.key === 'Escape') {
    dropdown.style.display = 'none';
  }
});

// PDV: Enter na quantidade adiciona ao carrinho
document.getElementById('venda-qty').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); addItemCarrinho(); }
});

// PDV: Ctrl+Enter finaliza a venda (quando a seção de vendas estiver ativa)
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    const sec = document.getElementById('sec-vendas');
    if (sec && sec.classList.contains('active')) { e.preventDefault(); finalizarVenda(); }
  }
});
document.addEventListener('click', e => {
  const wrapVenda = document.querySelector('.pdv-search-wrap');
  if (wrapVenda && !wrapVenda.contains(e.target)) {
    const dropdown = document.getElementById('venda-produto-dropdown');
    if (dropdown) dropdown.style.display = 'none';
  }
  const wrapFiado = document.getElementById('fiado-prod-search-wrap');
  if (wrapFiado && !wrapFiado.contains(e.target)) {
    const dropdown = document.getElementById('fiado-produto-dropdown');
    if (dropdown) dropdown.style.display = 'none';
  }
});
document.getElementById('fin-data').value = today();
document.getElementById('fiado-data').value = today();
loadTheme();

(async function init() {
  showLoading(true);
  data = await loadDataFromSupabase();
  showLoading(false);
  const user = getLoggedUser();
  if (user && isValidAuthUser(user)) {
    showApp();
    renderFinanceiro();
  } else {
    showLogin();
  }
})();
