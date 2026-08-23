// ============================================================
// ESTOQUE-ME — Main Application Logic
// Uses Firebase for auth + Firestore for data
// ============================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  getDoc,
  query,
  orderBy,
  where,
  onSnapshot,
  serverTimestamp,
  Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ── Firebase Init ──────────────────────────────────────────
import firebaseConfig from './firebase-config.js';
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db   = getFirestore(app);

// Diagnóstico: confirma no console que o módulo foi carregado
console.log('[estoque-me] módulo carregado, listeners serão registrados…');

// Helper: registra listener com segurança (ignora se elemento não existe)
function safeOn(id, event, handler) {
  const el = document.getElementById(id);
  if (!el) {
    console.warn(`[estoque-me] elemento #${id} não encontrado, listener ignorado.`);
    return null;
  }
  el.addEventListener(event, handler);
  return el;
}

// ── Global State ───────────────────────────────────────────
let currentPage  = 'dashboard';
let chartType    = 'bar';
let mainChart    = null;
let topStockChart = null;
let topValueChart = null;

let items     = [];
let movements = [];
let events    = [];
let selectedEventIds = new Set();

const DEFAULT_INVENTORY_ITEMS = [
  { name: 'Carrinho', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Bike', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Ombrelone', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Lâmpadas', category: 'Equipamentos', unit: 'un', quantity: 4 },
  { name: 'Cesto de flores', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Moinho', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Chocolateira', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Cúpula moinho', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Gaveta de borra', category: 'Equipamentos', unit: 'un', quantity: 1, notes: 'Sinalizado' },
  { name: 'Porta filtro', category: 'Equipamentos', unit: 'un', quantity: 2, notes: 'Sinalizado' },
  { name: 'Mangueira de esgoto', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Tamper', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Pincel', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Borracha de compactação', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Extensão', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Galão de água', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Galão de esgoto', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Caixa de gelo com pá', category: 'Equipamentos', unit: 'un', quantity: 1, notes: 'Sinalizado' },
  { name: 'Pitcher grandes 1000ml', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Pitcher 350ml', category: 'Equipamentos', unit: 'un', quantity: 2 },
  { name: 'Pitcher 100ml', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Pitcher/colher/tesoura', category: 'Equipamentos', unit: 'un', quantity: 6, notes: 'Composto por 3 pitchers, 2 colheres e 1 tesoura.' },
  { name: 'Prato', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Polvilhador', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Garrafa de chantilly', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Organizador de açúcar', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Quadro para cardápio', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Máquina Bunn', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Água Bunn', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Filtro Bunn', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Bisnaga', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Suqueira', category: 'Equipamentos', unit: 'un', quantity: 0 },
  { name: 'Borrifador', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Jarra', category: 'Equipamentos', unit: 'un', quantity: 1 },
  { name: 'Chá quente (sachês)', category: 'Insumos de bebidas', unit: 'un', quantity: 0 },
  { name: 'Calda chocolate/caramelo', category: 'Insumos de bebidas', unit: 'L', quantity: 0 },
  { name: 'Chocolate quente', category: 'Insumos de bebidas', unit: 'kg', quantity: 0 },
  { name: 'Xarope limão', category: 'Insumos de bebidas', unit: 'L', quantity: 1 },
  { name: 'Xarope baunilha', category: 'Insumos de bebidas', unit: 'L', quantity: 0 },
  { name: 'Xarope avelã', category: 'Insumos de bebidas', unit: 'L', quantity: 0 },
  { name: 'Xarope caramelo', category: 'Insumos de bebidas', unit: 'L', quantity: 1 },
  { name: 'Canudo', category: 'Insumos de bebidas', unit: 'pct', quantity: 1 },
  { name: 'Guardanapo', category: 'Insumos de bebidas', unit: 'pct', quantity: 1 },
  { name: 'Mexedor', category: 'Insumos de bebidas', unit: 'pct', quantity: 1 },
  { name: 'Açúcar', category: 'Insumos de bebidas', unit: 'kg', quantity: 1 },
  { name: 'Adoçante', category: 'Insumos de bebidas', unit: 'cx', quantity: 1 },
  { name: 'Água tônica', category: 'Insumos de bebidas', unit: 'un', quantity: 4 },
  { name: 'Leite vegetal', category: 'Insumos de bebidas', unit: 'L', quantity: 3 },
  { name: 'Leite integral', category: 'Insumos de bebidas', unit: 'L', quantity: 36 },
  { name: 'Pacote café grãos', category: 'Insumos de bebidas', unit: 'kg', quantity: 5 },
  { name: 'Café grãos', category: 'Insumos de bebidas', unit: 'kg', quantity: 0 },
  { name: 'Pacote 250g', category: 'Insumos de bebidas', unit: 'pct', quantity: 0 },
  { name: 'Nutella', category: 'Descartáveis e complementos', unit: 'un', quantity: 1, notes: 'Pote' },
  { name: 'Pistache', category: 'Descartáveis e complementos', unit: 'kg', quantity: 0 },
  { name: 'Chantilly', category: 'Descartáveis e complementos', unit: 'un', quantity: 4 },
  { name: 'Adesivos cápsula de gás', category: 'Descartáveis e complementos', unit: 'un', quantity: 10 },
  { name: 'Álcool', category: 'Descartáveis e complementos', unit: 'L', quantity: 1 },
  { name: 'Cardápio', category: 'Descartáveis e complementos', unit: 'un', quantity: 2 },
  { name: 'Stencil', category: 'Descartáveis e complementos', unit: 'un', quantity: 0 },
  { name: 'Chocolate para polvilhar', category: 'Descartáveis e complementos', unit: 'kg', quantity: 0 },
  { name: 'Saco de lixo', category: 'Descartáveis e complementos', unit: 'pct', quantity: 1 },
  { name: 'Petit full', category: 'Descartáveis e complementos', unit: 'un', quantity: 0 },
  { name: 'Vasilha pet full + pegador', category: 'Descartáveis e complementos', unit: 'un', quantity: 1 },
  { name: 'Copos 100ml', category: 'Descartáveis e complementos', unit: 'un', quantity: 0 },
  { name: 'Copos papel 180ml', category: 'Descartáveis e complementos', unit: 'un', quantity: 90 },
  { name: 'Copos acrílico 200ml', category: 'Descartáveis e complementos', unit: 'un', quantity: 100 },
  { name: 'Taça de acrílico', category: 'Descartáveis e complementos', unit: 'un', quantity: 0 },
  { name: 'Saco de gelo', category: 'Descartáveis e complementos', unit: 'kg', quantity: 300 }
];

const INVENTORY_CATEGORY_ORDER = [
  'Equipamentos',
  'Insumos de bebidas',
  'Descartáveis e complementos'
];

// Expose needed functions globally for inline HTML handlers.
// Usa expose() em vez de atribuição direta para que uma função ausente
// NÃO impeça o módulo inteiro de inicializar (foi exatamente o que quebrou
// o login na última release — um nome de função sem implementação fazia
// o módulo abortar antes do listener de submit ser registrado).
function expose(name) {
  const fn = typeof window !== 'undefined' ? null : null; // placeholder p/ lint
  const value = (function (n) {
    switch (n) {
      case 'navigate':                  return typeof navigate                  === 'function' ? navigate                  : undefined;
      case 'openItemModal':             return typeof openItemModal             === 'function' ? openItemModal             : undefined;
      case 'closeModal':                return typeof closeModal                === 'function' ? closeModal                : undefined;
      case 'saveItem':                  return typeof saveItem                  === 'function' ? saveItem                  : undefined;
      case 'editItem':                  return typeof editItem                  === 'function' ? editItem                  : undefined;
      case 'deleteItem':                return typeof deleteItem                === 'function' ? deleteItem                : undefined;
      case 'viewPriceHistory':          return typeof viewPriceHistory          === 'function' ? viewPriceHistory          : undefined;
      case 'openEventModal':            return typeof openEventModal            === 'function' ? openEventModal            : undefined;
      case 'saveEvent':                 return typeof saveEvent                 === 'function' ? saveEvent                 : undefined;
      case 'editEvent':                 return typeof editEvent                 === 'function' ? editEvent                 : undefined;
      case 'deleteEvent':               return typeof deleteEvent               === 'function' ? deleteEvent               : undefined;
      case 'viewEventDetail':           return typeof viewEventDetail           === 'function' ? viewEventDetail           : undefined;
      case 'closeEventItems':           return typeof closeEventItems           === 'function' ? closeEventItems           : undefined;
      case 'generateEventLink':         return typeof generateEventLink         === 'function' ? generateEventLink         : undefined;
      case 'generateCollaboratorLink':  return typeof generateCollaboratorLink  === 'function' ? generateCollaboratorLink  : undefined;
      case 'addEventItemRow':           return typeof addEventItemRow           === 'function' ? addEventItemRow           : undefined;
      case 'removeEventItemRow':        return typeof removeEventItemRow        === 'function' ? removeEventItemRow        : undefined;
      case 'toggleEventSelection':      return typeof toggleEventSelection      === 'function' ? toggleEventSelection      : undefined;
      case 'toggleSelectAllEvents':     return typeof toggleSelectAllEvents     === 'function' ? toggleSelectAllEvents     : undefined;
      case 'openBatchCloseModal':       return typeof openBatchCloseModal       === 'function' ? openBatchCloseModal       : undefined;
      case 'confirmBatchClose':         return typeof confirmBatchClose         === 'function' ? confirmBatchClose         : undefined;
      case 'updateBatchRetQty':         return typeof updateBatchRetQty         === 'function' ? updateBatchRetQty         : undefined;
      case 'openMovementModal':         return typeof openMovementModal         === 'function' ? openMovementModal         : undefined;
      case 'saveMovement':              return typeof saveMovement              === 'function' ? saveMovement              : undefined;
      case 'deleteMovement':            return typeof deleteMovement            === 'function' ? deleteMovement            : undefined;
      case 'renderInventory':           return typeof renderInventory           === 'function' ? renderInventory           : undefined;
      case 'renderEvents':              return typeof renderEvents              === 'function' ? renderEvents              : undefined;
      case 'renderMovements':           return typeof renderMovements           === 'function' ? renderMovements           : undefined;
      case 'renderFinancial':           return typeof renderFinancial           === 'function' ? renderFinancial           : undefined;
      case 'renderCharts':              return typeof renderCharts              === 'function' ? renderCharts              : undefined;
      case 'setChartType':              return typeof setChartType              === 'function' ? setChartType              : undefined;
      case 'exportCSV':                 return typeof exportCSV                 === 'function' ? exportCSV                 : undefined;
      case 'toggleTheme':               return typeof toggleTheme               === 'function' ? toggleTheme               : undefined;
      default: return undefined;
    }
  })(name);
  if (typeof value === 'function') window[name] = value;
  else console.warn(`[estoque-me] função global "${name}" não foi encontrada, ignorada.`);
}
[
  'navigate','openItemModal','closeModal','saveItem','editItem','deleteItem',
  'viewPriceHistory','openEventModal','saveEvent','editEvent','deleteEvent',
  'viewEventDetail','closeEventItems','generateEventLink','generateCollaboratorLink',
  'addEventItemRow','removeEventItemRow','toggleEventSelection','toggleSelectAllEvents',
  'openBatchCloseModal','confirmBatchClose','updateBatchRetQty',
  'openMovementModal','saveMovement','deleteMovement','renderInventory','renderEvents',
  'renderMovements','renderFinancial','renderCharts','setChartType','exportCSV','toggleTheme'
].forEach(expose);

// ── Theme (Dark / Light Mode) ──────────────────────────────
let currentTheme = localStorage.getItem('estoque-me-theme') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

function applyTheme(theme) {
  currentTheme = theme;
  if (theme === 'dark') {
    document.documentElement.classList.add('dark-theme');
    document.body.classList.add('dark-theme');
  } else {
    document.documentElement.classList.remove('dark-theme');
    document.body.classList.remove('dark-theme');
  }
  localStorage.setItem('estoque-me-theme', theme);
  updateThemeIcons();
  if (currentPage === 'charts') renderCharts();
}

function toggleTheme() {
  const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
  applyTheme(nextTheme);
}

function updateThemeIcons() {
  const isDark = currentTheme === 'dark';
  const sunSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
  const moonSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>`;

  const navThemeIcon = document.getElementById('nav-theme-icon');
  const navThemeText = document.getElementById('nav-theme-text');
  if (navThemeIcon) navThemeIcon.innerHTML = isDark ? sunSvg : moonSvg;
  if (navThemeText) navThemeText.textContent = isDark ? 'Modo Claro' : 'Modo Escuro';

  const btn1 = document.getElementById('theme-toggle-btn');
  const btn2 = document.getElementById('theme-toggle-mobile-btn');
  if (btn1) btn1.innerHTML = isDark ? sunSvg : moonSvg;
  if (btn2) btn2.innerHTML = isDark ? sunSvg : moonSvg;
}

// Inicializa o tema ao carregar a página
applyTheme(currentTheme);

// ── Auth ───────────────────────────────────────────────────
onAuthStateChanged(auth, user => {
  if (user) {
    showApp(user);
  } else {
    showLogin();
  }
});

function showLogin() {
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
}

async function showApp(user) {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').style.display = 'block';

  // Set user display
  const name = user.displayName || user.email.split('@')[0];
  document.getElementById('user-name-display').textContent = name;
  document.getElementById('user-avatar').textContent = name.charAt(0).toUpperCase();

  // Load data & render
  await loadAllData();
  navigate('dashboard');
}

// LOGIN FORM
safeOn('login-form', 'submit', async e => {
  e.preventDefault();
  const btn = document.getElementById('login-btn');
  const spinner = btn.querySelector('.btn-spinner');
  const label   = btn.querySelector('span');
  const errEl   = document.getElementById('login-error');

  btn.disabled = true;
  label.style.display = 'none';
  spinner.style.display = 'block';
  errEl.style.display = 'none';

  const email = document.getElementById('login-email').value.trim();
  const pass  = document.getElementById('login-password').value;

  try {
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (err) {
    const messages = {
      'auth/user-not-found':  'E-mail não encontrado.',
      'auth/wrong-password':  'Senha incorreta.',
      'auth/invalid-email':   'E-mail inválido.',
      'auth/too-many-requests': 'Muitas tentativas. Tente mais tarde.',
      'auth/invalid-credential': 'Credenciais inválidas. Verifique e-mail e senha.'
    };
    errEl.textContent = messages[err.code] || 'Erro ao entrar. Verifique suas credenciais.';
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    label.style.display = 'inline';
    spinner.style.display = 'none';
  }
});

// LOGOUT
safeOn('logout-btn', 'click', async () => {
  await signOut(auth);
});

// Toggle password visibility
safeOn('toggle-pw', 'click', () => {
  const inp = document.getElementById('login-password');
  if (!inp) return;
  inp.type = inp.type === 'password' ? 'text' : 'password';
});

// ── Mobile sidebar ─────────────────────────────────────────
safeOn('hamburger-btn', 'click', () => {
  const sidebar  = document.getElementById('sidebar');
  const overlay  = document.getElementById('sidebar-overlay');
  const hamburger= document.getElementById('hamburger-btn');
  if (sidebar)   sidebar.classList.toggle('open');
  if (overlay)   overlay.classList.toggle('open');
  if (hamburger) hamburger.classList.toggle('open');
});

safeOn('sidebar-overlay', 'click', () => {
  const sidebar  = document.getElementById('sidebar');
  const overlay  = document.getElementById('sidebar-overlay');
  const hamburger= document.getElementById('hamburger-btn');
  if (sidebar)   sidebar.classList.remove('open');
  if (overlay)   overlay.classList.remove('open');
  if (hamburger) hamburger.classList.remove('open');
});

// ── Navigation ─────────────────────────────────────────────
function navigate(page) {
  // Close mobile sidebar
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebar-overlay').classList.remove('open');
  document.getElementById('hamburger-btn').classList.remove('open');

  // Update nav active state
  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  const navEl = document.getElementById(`nav-${page}`);
  if (navEl) navEl.classList.add('active');

  // Hide all pages, show target
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const pageEl = document.getElementById(`page-${page}`);
  if (pageEl) pageEl.classList.add('active');

  currentPage = page;

  // Render the page
  switch(page) {
    case 'dashboard':  renderDashboard(); break;
    case 'inventory':  renderInventory(); break;
    case 'events':     renderEvents(); break;
    case 'financial':  renderFinancial(); break;
    case 'charts':     renderCharts(); break;
    case 'movements':  renderMovements(); break;
  }
}

// Nav item clicks
document.querySelectorAll('.nav-item').forEach(el => {
  el.addEventListener('click', e => {
    e.preventDefault();
    navigate(el.dataset.page);
  });
});

// ── Data Loading ───────────────────────────────────────────
async function loadAllData() {
  await Promise.all([loadItems(), loadMovements(), loadEvents()]);
  updateAlerts();
}

async function loadItems() {
  const snap = await getDocs(query(collection(db, 'items'), orderBy('name')));
  items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  await ensureDefaultInventoryItems();
  updateCategoryFilters();
}

async function ensureDefaultInventoryItems() {
  const existingKeys = new Set(items.map(i => inventoryKey(i.name, i.category)));
  const missingItems = DEFAULT_INVENTORY_ITEMS.filter(i => !existingKeys.has(inventoryKey(i.name, i.category)));

  if (!missingItems.length) return;

  await Promise.all(missingItems.map(i => addDoc(collection(db, 'items'), {
    name: i.name,
    category: i.category,
    unit: i.unit,
    quantity: i.quantity,
    minStock: 0,
    lastPrice: null,
    notes: i.notes || '',
    priceHistory: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  })));

  const snap = await getDocs(query(collection(db, 'items'), orderBy('name')));
  items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function loadMovements() {
  const snap = await getDocs(query(collection(db, 'movements'), orderBy('date', 'desc')));
  movements = snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function loadEvents() {
  const snap = await getDocs(query(collection(db, 'events'), orderBy('date', 'desc')));
  events = snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// ── Alert System ───────────────────────────────────────────
function updateAlerts() {
  const criticals = items.filter(isCriticalStock);
  const badge = document.getElementById('alert-badge');
  const mobileDot = document.getElementById('mobile-alert-dot');
  const banner = document.getElementById('alert-banner');

  if (criticals.length > 0) {
    badge.textContent = criticals.length;
    badge.style.display = 'flex';
    mobileDot.style.display = 'block';
    banner.style.display = 'flex';
    document.getElementById('alert-banner-text').textContent =
      `⚠️ ${criticals.length} item(s) com estoque crítico!`;
  } else {
    badge.style.display = 'none';
    mobileDot.style.display = 'none';
    banner.style.display = 'none';
  }
}

// ── Category Filters ───────────────────────────────────────
function updateCategoryFilters() {
  const cats = [...new Set(items.map(i => i.category).filter(Boolean))].sort();
  const datalist = document.getElementById('categories-datalist');
  const filters = ['inventory-category-filter', 'chart-category-filter'];

  datalist.innerHTML = cats.map(c => `<option value="${c}">`).join('');
  filters.forEach(id => {
    const sel = document.getElementById(id);
    const val = sel.value;
    sel.innerHTML = `<option value="">Todas as categorias</option>` +
      cats.map(c => `<option value="${c}" ${c===val?'selected':''}>${c}</option>`).join('');
  });
}

// ── Dashboard ──────────────────────────────────────────────
function renderDashboard() {
  // Date
  document.getElementById('dash-date').textContent = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  // Stats
  document.getElementById('stat-total-items').textContent = items.length;

  const criticals = items.filter(isCriticalStock);
  document.getElementById('stat-alerts').textContent = criticals.length;

  const totalValue = items.reduce((sum, i) => sum + (i.quantity * (i.lastPrice || 0)), 0);
  document.getElementById('stat-total-value').textContent = formatCurrency(totalValue);

  const now = new Date();
  const eventsThisMonth = events.filter(e => {
    const d = new Date(e.date);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  });
  document.getElementById('stat-events-month').textContent = eventsThisMonth.length;

  // Alerts table
  const alertsSection = document.getElementById('dash-alerts-section');
  const alertsTbody   = document.getElementById('dash-alerts-tbody');
  if (criticals.length > 0) {
    alertsSection.style.display = 'block';
    alertsTbody.innerHTML = criticals.map(i => `
      <tr>
        <td><strong>${esc(i.name)}</strong></td>
        <td>${esc(i.category || '—')}</td>
        <td>${formatNum(i.quantity)} ${esc(i.unit)}</td>
        <td>${formatNum(i.minStock)} ${esc(i.unit)}</td>
        <td><span class="badge badge-critical">Crítico</span></td>
      </tr>
    `).join('');
  } else {
    alertsSection.style.display = 'none';
  }

  // Recent movements (last 5)
  const recentMov = movements.slice(0, 5);
  const movTbody = document.getElementById('dash-movements-tbody');
  movTbody.innerHTML = recentMov.length ? recentMov.map(m => {
    const item = items.find(i => i.id === m.itemId);
    return `<tr>
      <td>${formatDate(m.date)}</td>
      <td>${esc(item?.name || '—')}</td>
      <td><span class="badge ${m.type==='in'?'badge-ok':'badge-critical'}">${m.type==='in'?'Entrada':'Saída'}</span></td>
      <td>${formatNum(m.quantity)} ${esc(item?.unit||'')}</td>
      <td>${esc(m.notes || '—')}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="5" class="empty-cell">Nenhuma movimentação ainda</td></tr>`;

  // Recent events (last 3)
  const recentEvs = events.slice(0, 3);
  const evList = document.getElementById('dash-events-list');
  evList.innerHTML = recentEvs.length ? recentEvs.map(e => `
    <div class="event-mini-item">
      <div>
        <div style="font-weight:600;">${esc(e.name)}</div>
        <div style="font-size:0.75rem; color: var(--text-muted);">${formatDate(e.date)} · ${esc(e.responsible||'')}</div>
      </div>
      <span class="badge ${statusBadgeClass(e.status)}">${statusLabel(e.status)}</span>
    </div>
  `).join('') : `<p class="empty-msg">Nenhum evento cadastrado</p>`;
}

// ── Inventory ──────────────────────────────────────────────
function renderInventory() {
  const search   = (document.getElementById('inventory-search')?.value || '').toLowerCase();
  const catFilter= document.getElementById('inventory-category-filter')?.value || '';
  const alertFil = document.getElementById('inventory-alert-filter')?.value || '';

  let filtered = items.filter(i => {
    const matchSearch = !search ||
      i.name.toLowerCase().includes(search) ||
      (i.category||'').toLowerCase().includes(search);
    const matchCat = !catFilter || i.category === catFilter;
    const isCritical = isCriticalStock(i);
    const matchAlert = !alertFil ||
      (alertFil === 'critical' && isCritical) ||
      (alertFil === 'ok' && !isCritical);
    return matchSearch && matchCat && matchAlert;
  });

  const tbody = document.getElementById('inventory-tbody');
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="empty-cell">Nenhum item encontrado</td></tr>`;
    return;
  }

  const grouped = groupInventoryByCategory(filtered);

  tbody.innerHTML = grouped.map(group => {
    const rows = group.items.map(i => {
      const isCritical = isCriticalStock(i);
      const ph = i.priceHistory || [];
      const prices = ph.map(p => p.price).filter(Boolean);
      const avgPrice  = prices.length ? prices.reduce((a,b)=>a+b,0)/prices.length : null;
      const bestPrice = prices.length ? Math.min(...prices) : null;

      return `<tr>
        <td><strong>${esc(i.name)}</strong>${i.notes?`<div style="font-size:0.75rem;color:var(--text-muted)">${esc(i.notes)}</div>`:''}</td>
        <td>${esc(i.category||'—')}</td>
        <td>${esc(i.unit)}</td>
        <td style="font-weight:600;">${formatNum(i.quantity)}</td>
        <td>${formatNum(i.minStock)}</td>
        <td>${i.lastPrice != null ? formatCurrency(i.lastPrice) : '—'}</td>
        <td>${avgPrice  != null ? formatCurrency(avgPrice)  : '—'}</td>
        <td>${bestPrice != null ? formatCurrency(bestPrice) : '—'}</td>
        <td><span class="badge ${isCritical?'badge-critical':'badge-ok'}">${isCritical?'Crítico':'Normal'}</span></td>
        <td>
          <div class="actions-cell">
            <button class="icon-btn" onclick="viewPriceHistory('${i.id}')" title="Histórico de preços">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
            </button>
            <button class="icon-btn" onclick="openMovementModal('${i.id}')" title="Registrar movimentação">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 014-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 01-4 4H3"/></svg>
            </button>
            <button class="icon-btn" onclick="editItem('${i.id}')" title="Editar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="icon-btn danger" onclick="deleteItem('${i.id}')" title="Excluir">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
            </button>
          </div>
        </td>
      </tr>`;
    }).join('');

    return `
      <tr class="inventory-group-row">
        <td colspan="10">
          <div class="inventory-group-title">
            <span>${esc(group.category)}</span>
            <small>${group.items.length} ${group.items.length === 1 ? 'item' : 'itens'}</small>
          </div>
        </td>
      </tr>
      ${rows}
    `;
  }).join('');
}

// ── Item CRUD ──────────────────────────────────────────────
function openItemModal(id) {
  document.getElementById('item-form').reset();
  document.getElementById('item-id').value = '';
  document.getElementById('item-modal-title').textContent = 'Novo Item';
  document.getElementById('item-submit-btn').textContent = 'Salvar Item';
  openModal('item-modal');
}

function editItem(id) {
  const item = items.find(i => i.id === id);
  if (!item) return;

  document.getElementById('item-id').value         = id;
  document.getElementById('item-name').value       = item.name;
  document.getElementById('item-category').value   = item.category || '';
  document.getElementById('item-unit').value       = item.unit;
  document.getElementById('item-quantity').value   = item.quantity;
  document.getElementById('item-min-stock').value  = item.minStock;
  document.getElementById('item-last-price').value = item.lastPrice || '';
  document.getElementById('item-notes').value      = item.notes || '';
  document.getElementById('item-modal-title').textContent = 'Editar Item';
  document.getElementById('item-submit-btn').textContent  = 'Atualizar Item';
  openModal('item-modal');
}

async function saveItem(e) {
  e.preventDefault();
  const id       = document.getElementById('item-id').value;
  const name     = document.getElementById('item-name').value.trim();
  const category = document.getElementById('item-category').value.trim();
  const unit     = document.getElementById('item-unit').value;
  const quantity = parseFloat(document.getElementById('item-quantity').value);
  const minStock = parseFloat(document.getElementById('item-min-stock').value);
  const lastPriceVal = document.getElementById('item-last-price').value;
  const lastPrice = lastPriceVal ? parseFloat(lastPriceVal) : null;
  const notes    = document.getElementById('item-notes').value.trim();

  const btn = document.getElementById('item-submit-btn');
  btn.disabled = true;

  try {
    if (id) {
      // EDIT existing
      const existing = items.find(i => i.id === id);
      const updateData = { name, category, unit, quantity, minStock, notes, updatedAt: serverTimestamp() };

      // If price changed, add to history
      if (lastPrice != null && lastPrice !== existing.lastPrice) {
        const history = existing.priceHistory || [];
        history.push({ price: lastPrice, date: new Date().toISOString().split('T')[0] });
        updateData.priceHistory = history;
        updateData.lastPrice = lastPrice;
      }
      await updateDoc(doc(db, 'items', id), updateData);
      toast('Item atualizado com sucesso!', 'success');
    } else {
      // NEW item
      const priceHistory = lastPrice != null
        ? [{ price: lastPrice, date: new Date().toISOString().split('T')[0] }]
        : [];
      await addDoc(collection(db, 'items'), {
        name, category, unit, quantity, minStock, lastPrice, notes, priceHistory,
        createdAt: serverTimestamp()
      });
      toast('Item adicionado com sucesso!', 'success');
    }

    await loadItems();
    updateAlerts();
    closeModal('item-modal');
    if (currentPage === 'inventory') renderInventory();
    if (currentPage === 'dashboard') renderDashboard();
  } catch(err) {
    toast('Erro ao salvar item: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function deleteItem(id) {
  if (!confirm('Tem certeza que deseja excluir este item? Esta ação não pode ser desfeita.')) return;
  try {
    await deleteDoc(doc(db, 'items', id));
    await loadItems();
    updateAlerts();
    if (currentPage === 'inventory') renderInventory();
    if (currentPage === 'dashboard') renderDashboard();
    toast('Item excluído.', 'success');
  } catch(err) {
    toast('Erro ao excluir: ' + err.message, 'error');
  }
}

function viewPriceHistory(id) {
  const item = items.find(i => i.id === id);
  if (!item) return;

  const ph = item.priceHistory || [];
  document.getElementById('price-history-title').textContent = `Histórico de Preços — ${item.name}`;
  const prices = ph.map(p => p.price).filter(Boolean);
  const avg  = prices.length ? prices.reduce((a,b)=>a+b,0)/prices.length : null;
  const best = prices.length ? Math.min(...prices) : null;

  document.getElementById('price-history-content').innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:12px; margin-bottom:16px;">
      <div class="stat-card" style="flex-direction:column; gap:4px; padding:12px;">
        <span class="stat-label">Último Preço</span>
        <span style="font-size:1.2rem; font-weight:700; color:var(--brown-dark)">${item.lastPrice!=null?formatCurrency(item.lastPrice):'—'}</span>
      </div>
      <div class="stat-card" style="flex-direction:column; gap:4px; padding:12px;">
        <span class="stat-label">Melhor Preço</span>
        <span style="font-size:1.2rem; font-weight:700; color:var(--green)">${best!=null?formatCurrency(best):'—'}</span>
      </div>
      <div class="stat-card" style="flex-direction:column; gap:4px; padding:12px;">
        <span class="stat-label">Preço Médio</span>
        <span style="font-size:1.2rem; font-weight:700; color:var(--brown-mid)">${avg!=null?formatCurrency(avg):'—'}</span>
      </div>
    </div>
    ${ph.length ? `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Data</th><th>Preço</th><th>vs. Média</th></tr></thead>
        <tbody>
          ${ph.slice().reverse().map(p => {
            const diff = avg ? ((p.price - avg) / avg * 100) : 0;
            const cls  = diff > 2 ? 'price-up' : diff < -2 ? 'price-down' : 'price-neutral';
            return `<tr>
              <td>${formatDate(p.date)}</td>
              <td><strong>${formatCurrency(p.price)}</strong></td>
              <td class="${cls}">${diff >= 0 ? '+' : ''}${diff.toFixed(1)}%</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>` : '<p class="empty-msg">Nenhum histórico de preço ainda.</p>'}
  `;
  openModal('price-history-modal');
}

// ── Events ─────────────────────────────────────────────────
function openEventModal(id) {
  document.getElementById('event-form').reset();
  document.getElementById('event-id').value = '';
  document.getElementById('event-modal-title').textContent = 'Novo Evento';
  document.getElementById('event-items-list').innerHTML = '';
  document.getElementById('event-date').value = new Date().toISOString().split('T')[0];
  addEventItemRow(); // Add one blank row
  openModal('event-modal');
}

function addEventItemRow(item = null) {
  const container = document.getElementById('event-items-list');
  const idx = container.children.length;
  const itemOptions = items.map(i =>
    `<option value="${i.id}" ${item && item.itemId===i.id?'selected':''}>${esc(i.name)} (${esc(i.unit)})</option>`
  ).join('');

  const row = document.createElement('div');
  row.className = 'event-item-row';
  row.innerHTML = `
    <div class="form-group" style="margin:0">
      <label style="font-size:0.75rem">Produto</label>
      <select name="event-item-select" required>
        <option value="">Selecione...</option>
        ${itemOptions}
      </select>
    </div>
    <div class="form-group" style="margin:0">
      <label style="font-size:0.75rem">Qtd. Levada</label>
      <input type="number" name="event-item-qty" min="0.01" step="0.01" placeholder="0" value="${item?.quantity||''}" required />
    </div>
    <div class="form-group" style="margin:0">
      <label style="font-size:0.75rem">Qtd. Voltou</label>
      <input type="number" name="event-item-returned" min="0" step="0.01" placeholder="0" value="${item?.returned||''}" />
    </div>
    <button type="button" class="icon-btn danger" onclick="this.parentElement.remove()" title="Remover" style="align-self:flex-end; margin-bottom:2px;">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </button>
  `;
  container.appendChild(row);
}

function removeEventItemRow(btn) {
  btn.closest('.event-item-row').remove();
}

function editEvent(id) {
  const ev = events.find(e => e.id === id);
  if (!ev) return;
  document.getElementById('event-id').value = id;
  document.getElementById('event-name').value = ev.name;
  document.getElementById('event-date').value = ev.date;
  document.getElementById('event-responsible').value = ev.responsible || '';
  document.getElementById('event-notes').value = ev.notes || '';
  document.getElementById('event-items-list').innerHTML = '';
  (ev.items || []).forEach(item => addEventItemRow(item));
  document.getElementById('event-modal-title').textContent = 'Editar Evento';
  openModal('event-modal');
}

async function saveEvent(e) {
  e.preventDefault();
  const id = document.getElementById('event-id').value;
  const name = document.getElementById('event-name').value.trim();
  const date = document.getElementById('event-date').value;
  const responsible = document.getElementById('event-responsible').value.trim();
  const notes = document.getElementById('event-notes').value.trim();

  // Collect items
  const rows = document.querySelectorAll('#event-items-list .event-item-row');
  const eventItems = [];
  for (const row of rows) {
    const itemId  = row.querySelector('[name="event-item-select"]').value;
    const qty     = parseFloat(row.querySelector('[name="event-item-qty"]').value);
    const returned= parseFloat(row.querySelector('[name="event-item-returned"]').value) || 0;
    if (itemId && qty > 0) {
      const itemObj = items.find(i => i.id === itemId);
      eventItems.push({ itemId, quantity: qty, returned, itemName: itemObj?.name || '' });
    }
  }

  const token = id ? (events.find(ev=>ev.id===id)?.token || genToken()) : genToken();
  const data = { name, date, responsible, notes, items: eventItems, token, status: 'open', updatedAt: serverTimestamp() };

  try {
    if (id) {
      await updateDoc(doc(db, 'events', id), data);
      toast('Evento atualizado!', 'success');
    } else {
      data.createdAt = serverTimestamp();
      await addDoc(collection(db, 'events'), data);
      toast('Evento criado!', 'success');
    }
    await loadEvents();
    closeModal('event-modal');
    if (currentPage === 'events') renderEvents();
    if (currentPage === 'dashboard') renderDashboard();
  } catch(err) {
    toast('Erro ao salvar evento: ' + err.message, 'error');
  }
}

async function deleteEvent(id) {
  if (!confirm('Deseja excluir este evento?')) return;
  try {
    await deleteDoc(doc(db, 'events', id));
    await loadEvents();
    if (currentPage === 'events') renderEvents();
    if (currentPage === 'dashboard') renderDashboard();
    toast('Evento excluído.', 'success');
  } catch(err) {
    toast('Erro: ' + err.message, 'error');
  }
}

function renderEvents() {
  const filter = document.getElementById('event-status-filter').value;
  let filtered = events.filter(e => !filter || e.status === filter);

  const container = document.getElementById('events-list');
  if (!filtered.length) {
    container.innerHTML = `
      <div class="empty-card">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="48" height="48"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        <p>Nenhum evento encontrado</p>
        <button class="btn btn-primary btn-sm" onclick="openEventModal()">Criar evento</button>
      </div>`;
    updateBatchActionBar();
    return;
  }

  container.innerHTML = filtered.map(ev => `
    <div class="event-card ${ev.status === 'returned_pending' ? 'event-pending-card' : ''}">
      <div class="event-card-header">
        <div style="display:flex; align-items:flex-start; gap:10px;">
          ${ev.status !== 'closed' ? `
            <input type="checkbox" class="event-select-cb" value="${ev.id}"
              ${selectedEventIds.has(ev.id) ? 'checked' : ''}
              onchange="toggleEventSelection('${ev.id}', this.checked)"
              title="Selecionar para baixa em lote"
              style="width:18px; height:18px; cursor:pointer; accent-color:var(--brown-mid); margin-top:2px;" />
          ` : ''}
          <div>
            <div class="event-card-title">${esc(ev.name)}</div>
            <div class="event-card-date">${formatDate(ev.date)}</div>
          </div>
        </div>
        <span class="badge ${statusBadgeClass(ev.status)}">${statusLabel(ev.status)}</span>
      </div>
      <div class="event-card-meta">
        <div class="event-card-resp">👤 ${esc(ev.responsible||'—')}</div>
        <div style="font-size:0.8rem; color:var(--text-muted);">📦 ${(ev.items||[]).length} item(s)</div>
        ${ev.publicNotes ? `<div style="font-size:0.8rem; color:var(--brown-mid); font-weight:600;">💬 Obs. Retorno: ${esc(ev.publicNotes)}</div>` : ''}
        ${ev.notes ? `<div style="font-size:0.8rem; color:var(--text-muted);">📝 ${esc(ev.notes)}</div>` : ''}
      </div>
      <div class="event-card-actions">
        ${ev.status === 'returned_pending' 
          ? `<button class="btn btn-primary btn-sm" onclick="viewEventDetail('${ev.id}')">Conferir e Dar Baixa</button>` 
          : `<button class="btn btn-outline btn-sm" onclick="viewEventDetail('${ev.id}')">Ver Detalhes</button>`}
        <button class="btn btn-ghost btn-sm" onclick="generateEventLink('${ev.id}')">🔗 Link</button>
        ${ev.status !== 'closed' ? `<button class="btn btn-ghost btn-sm" onclick="editEvent('${ev.id}')">Editar</button>` : ''}
        ${ev.status !== 'closed' && ev.status !== 'returned_pending' ? `<button class="btn btn-primary btn-sm" onclick="closeEventItems('${ev.id}')">Encerrar</button>` : ''}
        <button class="btn btn-ghost btn-sm danger" style="color:var(--alert-red)" onclick="deleteEvent('${ev.id}')">Excluir</button>
      </div>
    </div>
  `).join('');

  updateBatchActionBar();
}

// ── Batch Event Close ──────────────────────────────────────
function toggleEventSelection(id, isChecked) {
  if (isChecked) {
    selectedEventIds.add(id);
  } else {
    selectedEventIds.delete(id);
  }
  updateBatchActionBar();
}

function toggleSelectAllEvents(isChecked) {
  const filter = document.getElementById('event-status-filter').value;
  const eligibleEvents = events.filter(e => e.status !== 'closed' && (!filter || e.status === filter));
  
  if (isChecked) {
    eligibleEvents.forEach(e => selectedEventIds.add(e.id));
  } else {
    eligibleEvents.forEach(e => selectedEventIds.delete(e.id));
  }
  renderEvents();
}

function updateBatchActionBar() {
  const bar = document.getElementById('batch-actions-bar');
  const countEl = document.getElementById('batch-selected-count');
  const selectAllCb = document.getElementById('select-all-events-cb');
  if (!bar) return;

  const count = selectedEventIds.size;
  if (count > 0) {
    bar.style.display = 'flex';
    countEl.textContent = `${count} evento(s) selecionado(s)`;
  } else {
    bar.style.display = 'none';
    if (selectAllCb) selectAllCb.checked = false;
  }
}

function openBatchCloseModal() {
  const selectedEvents = events.filter(e => selectedEventIds.has(e.id));
  if (!selectedEvents.length) {
    toast('Selecione pelo menos um evento para dar baixa em lote.', 'warning');
    return;
  }

  // Aggregate items across selected events
  const itemMap = new Map();

  selectedEvents.forEach(ev => {
    (ev.items || []).forEach(ei => {
      const catalogItem = items.find(i => i.id === ei.itemId);
      const unit = catalogItem?.unit || 'un';
      const name = catalogItem?.name || ei.itemName || 'Produto';

      if (!itemMap.has(ei.itemId)) {
        itemMap.set(ei.itemId, {
          itemId: ei.itemId,
          name,
          unit,
          totalQuantity: 0,
          totalReturned: 0
        });
      }
      const agg = itemMap.get(ei.itemId);
      agg.totalQuantity += (ei.quantity || 0);
      agg.totalReturned += (ei.returned || 0);
    });
  });

  const aggItems = Array.from(itemMap.values());

  const modalContent = document.getElementById('batch-close-content');
  modalContent.innerHTML = `
    <div style="padding:12px 16px; background:var(--cream); border:1px solid var(--border); border-radius:var(--radius-md); font-size:0.9rem;">
      <h4 style="margin-bottom:6px; color:var(--brown-dark);">📌 Eventos Selecionados (${selectedEvents.length}):</h4>
      <div style="display:flex; flex-wrap:wrap; gap:6px;">
        ${selectedEvents.map(e => `<span class="badge badge-open" style="font-size:0.8rem; padding:4px 10px;">${esc(e.name)} (${formatDate(e.date)})</span>`).join('')}
      </div>
    </div>

    <div class="section-header" style="margin-top:12px; margin-bottom:8px;">
      <h4>Soma Consolidada dos Materiais</h4>
      <span class="section-hint">Ajuste a quantidade total acumulada que voltou de todos os eventos</span>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Produto</th>
            <th>Qtd. Total Levada</th>
            <th>Qtd. Total Voltou</th>
            <th>Consumido (Baixa)</th>
          </tr>
        </thead>
        <tbody>
          ${aggItems.length ? aggItems.map((ai, idx) => {
            const consumed = Math.max(0, ai.totalQuantity - ai.totalReturned);
            return `
              <tr>
                <td><strong>${esc(ai.name)}</strong></td>
                <td>${formatNum(ai.totalQuantity)} ${esc(ai.unit)}</td>
                <td>
                  <input type="number" id="batch-ret-input-${idx}" data-itemid="${ai.itemId}" data-took="${ai.totalQuantity}"
                    value="${ai.totalReturned}" step="0.01" min="0" max="${ai.totalQuantity * 2}"
                    style="width:90px; padding:6px 8px; border:1.5px solid var(--border); border-radius:4px; font-weight:600;"
                    oninput="updateBatchRetQty(${idx})" /> ${esc(ai.unit)}
                </td>
                <td>
                  <strong id="batch-consumed-${idx}" style="color:var(--alert-red); font-size:0.95rem;">${formatNum(consumed)} ${esc(ai.unit)}</strong>
                </td>
              </tr>
            `;
          }).join('') : '<tr><td colspan="4" class="empty-cell">Nenhum item cadastrado nos eventos selecionados.</td></tr>'}
        </tbody>
      </table>
    </div>

    <div class="modal-actions" style="padding-top:16px;">
      <button type="button" class="btn btn-ghost" onclick="closeModal('batch-close-modal')">Cancelar</button>
      <button type="button" class="btn btn-primary" onclick="confirmBatchClose()">
        ⚡ Confirmar Baixa de ${selectedEvents.length} Evento(s)
      </button>
    </div>
  `;

  openModal('batch-close-modal');
}

function updateBatchRetQty(idx) {
  const input = document.getElementById(`batch-ret-input-${idx}`);
  const consumedEl = document.getElementById(`batch-consumed-${idx}`);
  if (!input || !consumedEl) return;

  const took = parseFloat(input.dataset.took) || 0;
  const ret  = parseFloat(input.value) || 0;
  const consumed = Math.max(0, took - ret);
  const unit = input.nextSibling ? input.nextSibling.textContent.trim() : '';

  consumedEl.textContent = `${formatNum(consumed)} ${unit}`;
}

async function confirmBatchClose() {
  const selectedEvents = events.filter(e => selectedEventIds.has(e.id));
  if (!selectedEvents.length) return;

  if (!confirm(`Tem certeza que deseja encerrar os ${selectedEvents.length} eventos selecionados e dar baixa no estoque?`)) return;

  try {
    const inputs = document.querySelectorAll('[id^="batch-ret-input-"]');
    const consumedMap = new Map(); // itemId => consumedQty

    inputs.forEach(inp => {
      const itemId = inp.dataset.itemid;
      const took   = parseFloat(inp.dataset.took) || 0;
      const ret    = parseFloat(inp.value) || 0;
      const consumed = Math.max(0, took - ret);
      consumedMap.set(itemId, consumed);
    });

    const eventNames = selectedEvents.map(e => e.name).join(', ');
    const todayStr = new Date().toISOString().split('T')[0];

    // 1. Deduct total consumed from inventory and record movements
    for (const [itemId, consumedQty] of consumedMap.entries()) {
      if (consumedQty > 0) {
        const item = items.find(i => i.id === itemId);
        const currentQty = item?.quantity || 0;
        const newQty = Math.max(0, currentQty - consumedQty);

        // Update stock
        await updateDoc(doc(db, 'items', itemId), { quantity: newQty, updatedAt: serverTimestamp() });

        // Record single aggregated movement for batch exit
        await addDoc(collection(db, 'movements'), {
          itemId,
          type: 'out',
          quantity: consumedQty,
          date: todayStr,
          notes: `Baixa em Lote (${selectedEvents.length} eventos): ${eventNames}`,
          createdAt: serverTimestamp()
        });
      }
    }

    // 2. Mark all selected events as closed
    for (const ev of selectedEvents) {
      await updateDoc(doc(db, 'events', ev.id), {
        status: 'closed',
        closedAt: serverTimestamp()
      });
    }

    // Reset selection and refresh interface
    selectedEventIds.clear();
    updateBatchActionBar();
    await loadAllData();
    closeModal('batch-close-modal');

    if (currentPage === 'events') renderEvents();
    if (currentPage === 'dashboard') renderDashboard();

    toast(`🎉 ${selectedEvents.length} evento(s) encerrado(s) em lote e estoque atualizado!`, 'success');

  } catch(err) {
    console.error("Batch close error:", err);
    toast('Erro ao dar baixa em lote: ' + err.message, 'error');
  }
}

async function generateEventLink(id) {
  const ev = events.find(e => e.id === id);
  if (!ev) return;

  // Inclui .html para compatibilidade perfeita no Vercel e hospedagens estáticas
  const url = `${window.location.origin}/event-public.html?id=${ev.id}`;

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(() => {
      toast('Link do evento copiado com sucesso!', 'success');
    }).catch(() => {
      prompt('Copie o link do evento abaixo:', url);
    });
  } else {
    prompt('Copie o link do evento abaixo:', url);
  }
}

// Gera e copia o link dedicado para o colaborador (responsável) declarar
// o retorno dos itens. Reaproveita a mesma página pública, mas usa o token
// do colaborador quando ele está definido no evento.
async function generateCollaboratorLink(id) {
  const ev = events.find(e => e.id === id);
  if (!ev) return;

  // Se o evento tiver um token específico do colaborador, usa ele; senão,
  // gera o link padrão da página pública com o id do evento.
  const token = ev.collaboratorToken || ev.publicToken || ev.token || '';
  const url = token
    ? `${window.location.origin}/event-public.html?token=${encodeURIComponent(token)}`
    : `${window.location.origin}/event-public.html?id=${ev.id}`;

  const message = token
    ? 'Link do colaborador copiado com sucesso!'
    : 'Link do evento copiado com sucesso (sem token de colaborador definido).';

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(() => {
      toast(message, 'success');
    }).catch(() => {
      prompt('Copie o link para o colaborador abaixo:', url);
    });
  } else {
    prompt('Copie o link para o colaborador abaixo:', url);
  }
}

function viewEventDetail(id) {
  const ev = events.find(e => e.id === id);
  if (!ev) return;
  document.getElementById('event-detail-title').textContent = ev.name;

  const usedItems = (ev.items || []).map(ei => {
    const item = items.find(i => i.id === ei.itemId);
    const consumed = Math.max(0, ei.quantity - (ei.returned || 0));
    return { ...ei, item, consumed };
  });

  document.getElementById('event-detail-content').innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:12px; margin-bottom:20px;">
      <div class="stat-card" style="flex-direction:column; gap:4px; padding:12px;">
        <span class="stat-label">Data</span>
        <span style="font-weight:700">${formatDate(ev.date)}</span>
      </div>
      <div class="stat-card" style="flex-direction:column; gap:4px; padding:12px;">
        <span class="stat-label">Responsável</span>
        <span style="font-weight:700">${esc(ev.responsible||'—')}</span>
      </div>
      <div class="stat-card" style="flex-direction:column; gap:4px; padding:12px;">
        <span class="stat-label">Status</span>
        <span class="badge ${statusBadgeClass(ev.status)}">${statusLabel(ev.status)}</span>
      </div>
    </div>
    ${ev.publicNotes ? `<div style="padding:12px; background:var(--amber-bg); border:1px solid var(--amber); border-radius:var(--radius-sm); margin-bottom:16px; font-size:0.875rem;">💬 <strong>Obs. enviada pelo organizador no retorno:</strong> ${esc(ev.publicNotes)}</div>` : ''}
    ${ev.notes ? `<div style="padding:12px; background:var(--cream); border-radius:var(--radius-sm); margin-bottom:16px; font-size:0.875rem;">${esc(ev.notes)}</div>` : ''}
    
    <div class="section-header" style="margin-bottom:8px;">
      <h4>Conferência de Itens do Evento</h4>
      <span class="section-hint">Você pode ajustar a quantidade que voltou antes de dar baixa</span>
    </div>
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Produto</th><th>Qtd. Levada</th><th>Qtd. Voltou</th><th>Consumido (Baixa)</th></tr></thead>
        <tbody>
          ${usedItems.length ? usedItems.map((ei, idx) => `
            <tr>
              <td><strong>${esc(ei.item?.name||ei.itemName||'—')}</strong></td>
              <td>${formatNum(ei.quantity)} ${esc(ei.item?.unit||'')}</td>
              <td>
                ${ev.status !== 'closed' ? `
                  <input type="number" id="detail-ret-input-${idx}" data-itemid="${ei.itemId}" data-took="${ei.quantity}" value="${ei.returned||0}" step="0.01" min="0" 
                    style="width:80px; padding:4px 8px; border:1px solid var(--border); border-radius:4px;"
                    onchange="updateDetailConsumed(${idx})" /> ${esc(ei.item?.unit||'')}
                ` : `${formatNum(ei.returned||0)} ${esc(ei.item?.unit||'')}`}
              </td>
              <td>
                <strong id="detail-consumed-${idx}" style="color:var(--alert-red)">${formatNum(ei.consumed)} ${esc(ei.item?.unit||'')}</strong>
              </td>
            </tr>`).join('') : '<tr><td colspan="4" class="empty-cell">Nenhum item neste evento</td></tr>'}
        </tbody>
      </table>
    </div>
    ${ev.status !== 'closed' ? `
      <div class="modal-actions" style="padding-top:12px;">
        <button class="btn btn-ghost" onclick="closeModal('event-detail-modal')">Fechar</button>
        <button class="btn btn-primary" onclick="closeEventItems('${ev.id}')">Encerrar e dar baixa no estoque</button>
      </div>` : `
      <div class="modal-actions" style="padding-top:12px;">
        <button class="btn btn-ghost" onclick="closeModal('event-detail-modal')">Fechar</button>
      </div>`}
  `;
  openModal('event-detail-modal');
}

async function closeEventItems(id) {
  const ev = events.find(e => e.id === id);
  if (!ev) return;
  if (!confirm(`Encerrar o evento "${ev.name}" e dar baixa no estoque dos itens consumidos?`)) return;

  try {
    // For each event item, create a movement (out) for the consumed qty
    for (const ei of (ev.items || [])) {
      const consumed = ei.quantity - (ei.returned || 0);
      if (consumed > 0) {
        const item = items.find(i => i.id === ei.itemId);
        const newQty = Math.max(0, (item?.quantity || 0) - consumed);
        // Update stock
        await updateDoc(doc(db, 'items', ei.itemId), { quantity: newQty, updatedAt: serverTimestamp() });
        // Add movement
        await addDoc(collection(db, 'movements'), {
          itemId: ei.itemId,
          type: 'out',
          quantity: consumed,
          date: ev.date,
          notes: `Evento: ${ev.name}`,
          eventId: id,
          createdAt: serverTimestamp()
        });
      }
    }
    // Mark event as closed
    await updateDoc(doc(db, 'events', id), { status: 'closed', closedAt: serverTimestamp() });

    await loadAllData();
    closeModal('event-detail-modal');
    if (currentPage === 'events') renderEvents();
    if (currentPage === 'dashboard') renderDashboard();
    toast('Evento encerrado! Estoque atualizado.', 'success');
  } catch(err) {
    toast('Erro ao encerrar evento: ' + err.message, 'error');
  }
}

// ── Movements ──────────────────────────────────────────────
function openMovementModal(preItemId) {
  document.getElementById('movement-form').reset();
  document.getElementById('mov-date').value = new Date().toISOString().split('T')[0];

  // Populate item select
  const sel = document.getElementById('mov-item');
  sel.innerHTML = `<option value="">Selecione...</option>` +
    items.map(i => `<option value="${i.id}" ${i.id===preItemId?'selected':''}>${esc(i.name)} (${esc(i.unit)})</option>`).join('');

  openModal('movement-modal');
}

async function saveMovement(e) {
  e.preventDefault();
  const itemId   = document.getElementById('mov-item').value;
  const type     = document.getElementById('mov-type').value;
  const quantity = parseFloat(document.getElementById('mov-quantity').value);
  const price    = parseFloat(document.getElementById('mov-price').value) || null;
  const date     = document.getElementById('mov-date').value;
  const notes    = document.getElementById('mov-notes').value.trim();

  if (!itemId || !quantity) return;

  try {
    const item = items.find(i => i.id === itemId);
    const newQty = type === 'in'
      ? (item.quantity + quantity)
      : Math.max(0, item.quantity - quantity);

    // Update item stock
    const updateData = { quantity: newQty, updatedAt: serverTimestamp() };
    if (type === 'in' && price) {
      const history = [...(item.priceHistory || []), { price, date }];
      updateData.priceHistory = history;
      updateData.lastPrice = price;
    }
    await updateDoc(doc(db, 'items', itemId), updateData);

    // Add movement record
    await addDoc(collection(db, 'movements'), {
      itemId, type, quantity, price, date, notes, createdAt: serverTimestamp()
    });

    await loadAllData();
    closeModal('movement-modal');
    if (currentPage === 'movements') renderMovements();
    if (currentPage === 'inventory') renderInventory();
    if (currentPage === 'dashboard') renderDashboard();
    toast(`${type==='in'?'Entrada':'Saída'} registrada com sucesso!`, 'success');
  } catch(err) {
    toast('Erro: ' + err.message, 'error');
  }
}

async function deleteMovement(id) {
  if (!confirm('Excluir esta movimentação? Atenção: o estoque não será revertido automaticamente.')) return;
  try {
    await deleteDoc(doc(db, 'movements', id));
    await loadMovements();
    renderMovements();
    toast('Movimentação excluída.', 'success');
  } catch(err) {
    toast('Erro: ' + err.message, 'error');
  }
}

function renderMovements() {
  const search  = (document.getElementById('movement-search')?.value || '').toLowerCase();
  const typeF   = document.getElementById('movement-type-filter')?.value || '';
  const dateF   = document.getElementById('movement-date-filter')?.value || '';

  let filtered = movements.filter(m => {
    const item = items.find(i => i.id === m.itemId);
    const matchSearch = !search ||
      (item?.name||'').toLowerCase().includes(search) ||
      (m.notes||'').toLowerCase().includes(search);
    const matchType = !typeF || m.type === typeF;
    const matchDate = !dateF || m.date === dateF;
    return matchSearch && matchType && matchDate;
  });

  const tbody = document.getElementById('movements-tbody');
  tbody.innerHTML = filtered.length ? filtered.map(m => {
    const item = items.find(i => i.id === m.itemId);
    const ev   = m.eventId ? events.find(e => e.id === m.eventId) : null;
    const total = m.price ? m.quantity * m.price : null;
    return `<tr>
      <td>${formatDate(m.date)}</td>
      <td><strong>${esc(item?.name||'—')}</strong></td>
      <td><span class="badge ${m.type==='in'?'badge-ok':'badge-critical'}">${m.type==='in'?'Entrada':'Saída'}</span></td>
      <td>${formatNum(m.quantity)} ${esc(item?.unit||'')}</td>
      <td>${m.price != null ? formatCurrency(m.price) : '—'}</td>
      <td>${total  != null ? formatCurrency(total)   : '—'}</td>
      <td>${ev ? esc(ev.name) : '—'}</td>
      <td>${esc(m.notes||'—')}</td>
      <td>
        <div class="actions-cell">
          <button class="icon-btn danger" onclick="deleteMovement('${m.id}')" title="Excluir">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>
          </button>
        </div>
      </td>
    </tr>`;
  }).join('') : `<tr><td colspan="9" class="empty-cell">Nenhuma movimentação encontrada</td></tr>`;
}

// ── Financial ──────────────────────────────────────────────
function renderFinancial() {
  const monthInput = document.getElementById('financial-month');
  if (!monthInput.value) {
    const now = new Date();
    monthInput.value = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  }
  const [year, month] = monthInput.value.split('-').map(Number);

  // Filter movements for the month
  const monthMov = movements.filter(m => {
    const d = new Date(m.date + 'T00:00:00');
    return d.getFullYear() === year && d.getMonth()+1 === month;
  });

  const entriesVal = monthMov
    .filter(m => m.type==='in' && m.price)
    .reduce((s, m) => s + m.quantity * m.price, 0);
  const exitsVal = monthMov
    .filter(m => m.type==='out' && m.price)
    .reduce((s, m) => s + m.quantity * m.price, 0);

  document.getElementById('fin-entries').textContent = formatCurrency(entriesVal);
  document.getElementById('fin-exits').textContent   = formatCurrency(exitsVal);
  document.getElementById('fin-total').textContent   = formatCurrency(entriesVal + exitsVal);
  document.getElementById('fin-events-closed').textContent = events.filter(e => e.status==='closed').length;

  // Price comparison
  const tbody = document.getElementById('price-comparison-tbody');
  const itemsWithPrices = items.filter(i => (i.priceHistory||[]).length > 0);
  tbody.innerHTML = itemsWithPrices.length ? itemsWithPrices.map(i => {
    const prices = i.priceHistory.map(p=>p.price).filter(Boolean);
    const avg  = prices.reduce((a,b)=>a+b,0)/prices.length;
    const best = Math.min(...prices);
    const last = i.lastPrice;
    const diff = avg ? ((last - avg)/avg*100) : 0;
    const cls  = diff > 2 ? 'price-up' : diff < -2 ? 'price-down' : 'price-neutral';
    return `<tr>
      <td><strong>${esc(i.name)}</strong></td>
      <td>${formatCurrency(last)}</td>
      <td style="color:var(--green); font-weight:600">${formatCurrency(best)}</td>
      <td>${formatCurrency(avg)}</td>
      <td class="${cls}">${diff>=0?'+':''}${diff.toFixed(1)}% ${diff > 2 ? '↑ caro' : diff < -2 ? '↓ barato' : '≈ normal'}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="5" class="empty-cell">Nenhum dado de preço ainda</td></tr>`;

  // Monthly history (last 12 months)
  const histTbody = document.getElementById('monthly-history-tbody');
  const monthRows = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(year, month-1 - i, 1);
    const y = d.getFullYear(); const m2 = d.getMonth()+1;
    const mv = movements.filter(mv => {
      const dd = new Date(mv.date + 'T00:00:00');
      return dd.getFullYear()===y && dd.getMonth()+1===m2;
    });
    const ins  = mv.filter(mv=>mv.type==='in' && mv.price).reduce((s,mv)=>s+mv.quantity*mv.price,0);
    const outs = mv.filter(mv=>mv.type==='out' && mv.price).reduce((s,mv)=>s+mv.quantity*mv.price,0);
    monthRows.push({ label: d.toLocaleDateString('pt-BR',{month:'long',year:'numeric'}), ins, outs, total: ins-outs });
  }
  histTbody.innerHTML = monthRows.some(r=>r.ins>0||r.outs>0)
    ? monthRows.map(r => `
      <tr>
        <td style="text-transform:capitalize">${r.label}</td>
        <td style="color:var(--green)">${formatCurrency(r.ins)}</td>
        <td style="color:var(--alert-red)">${formatCurrency(r.outs)}</td>
        <td style="font-weight:700;color:${r.total>=0?'var(--green)':'var(--alert-red)'}">${formatCurrency(r.total)}</td>
      </tr>`).join('')
    : `<tr><td colspan="4" class="empty-cell">Sem histórico de movimentações com preço</td></tr>`;
}

// ── Charts ─────────────────────────────────────────────────
function setChartType(type, btn) {
  chartType = type;
  document.querySelectorAll('.chart-type-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderCharts();
}

function renderCharts() {
  const dataType = document.getElementById('chart-data-type')?.value || 'stock';
  const catFilter= document.getElementById('chart-category-filter')?.value || '';

  let filteredItems = catFilter ? items.filter(i => i.category === catFilter) : [...items];

  const COLORS = [
    '#6B3A2A','#C49A6C','#3B1F0F','#E8D5B7','#8B5E3C',
    '#A67C5B','#D4A76A','#5C3317','#F5ECD7','#9E6B4A'
  ];

  let labels = [], data = [];

  switch(dataType) {
    case 'stock':
      labels = filteredItems.map(i=>i.name);
      data   = filteredItems.map(i=>i.quantity);
      break;
    case 'value':
      labels = filteredItems.map(i=>i.name);
      data   = filteredItems.map(i=>i.quantity*(i.lastPrice||0));
      break;
    case 'movements': {
      const last7 = Array.from({length:7},(_,k)=>{
        const d = new Date(); d.setDate(d.getDate()-k);
        return d.toISOString().split('T')[0];
      }).reverse();
      labels = last7.map(d => new Date(d+'T00:00:00').toLocaleDateString('pt-BR',{month:'short',day:'numeric'}));
      data   = last7.map(d => movements.filter(m=>m.date===d && m.type==='out').reduce((s,m)=>s+m.quantity,0));
      break;
    }
    case 'monthly': {
      const now = new Date();
      const months = Array.from({length:6},(_,k)=>{
        const d = new Date(now.getFullYear(), now.getMonth()-k, 1);
        return { y: d.getFullYear(), m: d.getMonth()+1, label: d.toLocaleDateString('pt-BR',{month:'short', year:'2-digit'}) };
      }).reverse();
      labels = months.map(m=>m.label);
      data   = months.map(({y,m}) =>
        movements.filter(mv=>{
          const d=new Date(mv.date+'T00:00:00');
          return d.getFullYear()===y && d.getMonth()+1===m && mv.type==='in' && mv.price;
        }).reduce((s,mv)=>s+mv.quantity*mv.price,0)
      );
      break;
    }
  }

  // Destroy old chart
  if (mainChart) { mainChart.destroy(); mainChart = null; }

  const ctx = document.getElementById('main-chart');
  if (!ctx) return;

  // For scatter, convert data to {x,y} format
  let chartData = data;
  if (chartType === 'scatter') {
    chartData = data.map((v,i) => ({ x: i, y: v }));
  }

  const isCircular = ['pie','doughnut'].includes(chartType);

  mainChart = new Chart(ctx, {
    type: chartType === 'area' ? 'line' : chartType,
    data: {
      labels,
      datasets: [{
        label: dataTypeLabel(dataType),
        data: chartType === 'scatter' ? chartData : data,
        backgroundColor: isCircular
          ? COLORS.slice(0, labels.length)
          : 'rgba(107,58,42,0.75)',
        borderColor: isCircular ? COLORS.slice(0,labels.length) : '#6B3A2A',
        borderWidth: 2,
        fill: chartType === 'area',
        tension: 0.4,
        pointRadius: chartType === 'scatter' ? 8 : 4,
        pointBackgroundColor: '#C49A6C',
        pointBorderColor: '#3B1F0F',
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: isCircular ? 'right' : 'top', labels: { color: '#3B1F0F', font: { size: 12 } } },
        tooltip: {
          callbacks: {
            label: ctx => {
              const v = chartType==='scatter' ? ctx.raw.y : ctx.raw;
              return dataType.includes('value') || dataType==='monthly'
                ? ` ${formatCurrency(v)}`
                : ` ${formatNum(v)}`;
            }
          }
        }
      },
      scales: isCircular ? {} : {
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(196,154,108,0.2)' },
          ticks: { color: '#6B5744' }
        },
        x: {
          grid: { color: 'rgba(196,154,108,0.1)' },
          ticks: { color: '#6B5744' }
        }
      }
    }
  });

  // Mini charts
  renderTopStockChart();
  renderTopValueChart();
}

function renderTopStockChart() {
  if (topStockChart) { topStockChart.destroy(); topStockChart = null; }
  const ctx = document.getElementById('top-stock-chart');
  if (!ctx) return;
  const top5 = [...items].sort((a,b)=>b.quantity-a.quantity).slice(0,5);
  topStockChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: top5.map(i=>i.name),
      datasets: [{ label: 'Quantidade', data: top5.map(i=>i.quantity),
        backgroundColor: 'rgba(107,58,42,0.75)', borderColor: '#6B3A2A', borderWidth: 2 }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: 'y',
      plugins: { legend: { display: false } },
      scales: {
        x: { beginAtZero: true, ticks: { color:'#6B5744' }, grid: { color:'rgba(196,154,108,0.2)' } },
        y: { ticks: { color:'#6B5744' } }
      }
    }
  });
}

function renderTopValueChart() {
  if (topValueChart) { topValueChart.destroy(); topValueChart = null; }
  const ctx = document.getElementById('top-value-chart');
  if (!ctx) return;
  const top5 = [...items]
    .map(i => ({ ...i, value: i.quantity*(i.lastPrice||0) }))
    .sort((a,b)=>b.value-a.value).slice(0,5);
  topValueChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: top5.map(i=>i.name),
      datasets: [{ label: 'Valor R$', data: top5.map(i=>i.value),
        backgroundColor: 'rgba(196,154,108,0.75)', borderColor: '#C49A6C', borderWidth: 2 }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: 'y',
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${formatCurrency(ctx.raw)}` } } },
      scales: {
        x: { beginAtZero: true, ticks: { color:'#6B5744', callback: v => formatCurrency(v) }, grid: { color:'rgba(196,154,108,0.2)' } },
        y: { ticks: { color:'#6B5744' } }
      }
    }
  });
}

// ── CSV Export ─────────────────────────────────────────────
function exportCSV() {
  const rows = [['Produto','Categoria','Unidade','Quantidade','Mínimo','Último Preço','Preço Médio','Melhor Preço','Status']];
  items.forEach(i => {
    const prices = (i.priceHistory||[]).map(p=>p.price).filter(Boolean);
    const avg = prices.length ? (prices.reduce((a,b)=>a+b,0)/prices.length).toFixed(2) : '';
    const best = prices.length ? Math.min(...prices).toFixed(2) : '';
    rows.push([i.name, i.category||'', i.unit, i.quantity, i.minStock, i.lastPrice||'', avg, best, isCriticalStock(i)?'Crítico':'Normal']);
  });
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob(['\uFEFF'+csv], { type:'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `estoque-me_${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
  toast('Relatório CSV exportado!', 'success');
}

// ── Modal Helpers ──────────────────────────────────────────
function openModal(id) {
  const el = document.getElementById(id);
  el.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  document.getElementById(id).style.display = 'none';
  document.body.style.overflow = '';
}

// Close modal on backdrop click
document.querySelectorAll('.modal-overlay').forEach(el => {
  el.addEventListener('click', e => {
    if (e.target === el) closeModal(el.id);
  });
});

// ── Toast ──────────────────────────────────────────────────
function toast(msg, type = 'info') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast ${type}`;
  el.style.display = 'block';
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.style.display = 'none'; }, 3500);
}

// ── Utilities ──────────────────────────────────────────────
function inventoryKey(name, category) {
  return `${name || ''}::${category || ''}`.trim().toLowerCase();
}

function isCriticalStock(item) {
  const minStock = Number(item.minStock || 0);
  return minStock > 0 && Number(item.quantity || 0) <= minStock;
}

function groupInventoryByCategory(list) {
  const groups = new Map();

  list.forEach(item => {
    const category = item.category || 'Sem categoria';
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(item);
  });

  return [...groups.entries()]
    .sort(([a], [b]) => {
      const orderA = INVENTORY_CATEGORY_ORDER.indexOf(a);
      const orderB = INVENTORY_CATEGORY_ORDER.indexOf(b);
      if (orderA !== -1 || orderB !== -1) {
        if (orderA === -1) return 1;
        if (orderB === -1) return -1;
        return orderA - orderB;
      }
      return a.localeCompare(b, 'pt-BR');
    })
    .map(([category, groupItems]) => ({
      category,
      items: groupItems.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    }));
}

function esc(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function formatCurrency(v) {
  return Number(v).toLocaleString('pt-BR', { style:'currency', currency:'BRL' });
}

function formatNum(v) {
  return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

function formatDate(str) {
  if (!str) return '—';
  // Handles YYYY-MM-DD strings without timezone issues
  const parts = str.split('-');
  if (parts.length === 3) {
    return new Date(parseInt(parts[0]), parseInt(parts[1])-1, parseInt(parts[2])).toLocaleDateString('pt-BR');
  }
  return new Date(str).toLocaleDateString('pt-BR');
}

function genToken() {
  return Math.random().toString(36).substring(2,10) + Math.random().toString(36).substring(2,10);
}

function statusLabel(s) {
  return { open:'Aberto', returned_pending:'🔔 Retorno Declarado', in_progress:'Em andamento', closed:'Encerrado' }[s] || s;
}

function statusBadgeClass(s) {
  return { open:'badge-open', returned_pending:'badge-warning', in_progress:'badge-progress', closed:'badge-closed' }[s] || 'badge-open';
}

function dataTypeLabel(t) {
  return { stock:'Quantidade em Estoque', value:'Valor em Estoque', movements:'Saídas (7 dias)', monthly:'Gasto Mensal' }[t] || t;
}
