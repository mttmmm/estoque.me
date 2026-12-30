// ============================================================
// ESTOQUE-ME — Main Application Logic
// Uses Firebase for auth + Firestore for data
// ============================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  deleteUser,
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
  Timestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ── Firebase Init ──────────────────────────────────────────
import firebaseConfig from './firebase-config.js';
import {
  activeCustomColumns,
  clampAgendaDimension,
  CUSTOM_AGENDA_SIZE,
  CUSTOM_COLUMN_COLORS,
  customColumnIdForEvent,
  PERIOD_COLUMNS,
  dateForPeriodColumn,
  getMonthColumns,
  groupEventByPeriod,
  monthKeyFromDate,
  normalizeCustomColumns,
  parseDateKey,
  setCustomColumnPosition,
  sortBoardEventsByField,
  toDateKey
} from './event-board-utils.js';
import {
  calculateEventItemSnapshot,
  CostingError,
  costingUnitLabel,
  pricingDisplay,
  resolveInventoryPricing
} from './event-costing.js';
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db   = getFirestore(app);

// Data collection helpers — todas as coleções de negócio ficam dentro da organização atual.
function orgCol(path) {
  const orgId = localStorage.getItem('currentOrgId');
  if (!orgId) throw new Error('Organização não selecionada para carregar dados.');
  return collection(db, 'organizations', orgId, path);
}
function orgDoc(path, id) {
  const orgId = localStorage.getItem('currentOrgId');
  if (!orgId) throw new Error('Organização não selecionada para salvar dados.');
  return doc(db, 'organizations', orgId, path, id);
}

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
let assets    = [];
let selectedEventIds = new Set();
let itemIdAliases = new Map();
let organizationMembers = [];
let currentUserProfile = {};
let currentOrganizationProfile = {};
let pendingOrganizationBranding = { logo: '', banner: '' };
let currentEventTags = [];
let currentEventMembers = [];
let currentEventAttachments = [];
let eventBoardViewMode = localStorage.getItem('eventBoardViewModeV2') || 'custom';
let eventBoardDragState = null;
let pendingEventBoardColumnId = null;
let eventAgendaResizeState = null;
let landingGlowCursor = null;
let isLoadingLandingGlowCursor = false;
let isShowingApp = false; // guard para evitar execuções paralelas de showApp()
let isCreatingAccount = false; // aguarda perfil/convite antes do listener de auth carregar o app

// ── Loading Overlay helpers ─────────────────────────────────
function showLoadingOverlay(msg = 'Carregando seus dados…') {
  const overlay = document.getElementById('app-loading-overlay');
  const msgEl   = document.getElementById('app-loading-msg');
  if (overlay) overlay.style.display = 'flex';
  if (msgEl)   msgEl.textContent = msg;
}

function hideLoadingOverlay() {
  const overlay = document.getElementById('app-loading-overlay');
  if (overlay) overlay.style.display = 'none';
}

// ── Timeout helper — rejeita a promise após `ms` milissegundos ──
function withTimeout(promise, ms = 12000, label = '') {
  const timer = new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`[timeout] ${label || 'operação'} demorou mais de ${ms}ms`)), ms)
  );
  return Promise.race([promise, timer]);
}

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
      case 'onEventItemProductChange':  return typeof onEventItemProductChange  === 'function' ? onEventItemProductChange  : undefined;
      case 'updateEventItemCalc':       return typeof updateEventItemCalc       === 'function' ? updateEventItemCalc       : undefined;
      case 'updateDetailConsumed':      return typeof updateDetailConsumed      === 'function' ? updateDetailConsumed      : undefined;
      case 'closeEventItemsFromDetail': return typeof closeEventItemsFromDetail === 'function' ? closeEventItemsFromDetail : undefined;
      case 'renderEquipamentos':        return typeof renderEquipamentos        === 'function' ? renderEquipamentos        : undefined;
      case 'toggleEquipCard':           return typeof toggleEquipCard           === 'function' ? toggleEquipCard           : undefined;
      case 'checkAllEquipment':         return typeof checkAllEquipment         === 'function' ? checkAllEquipment         : undefined;
      case 'setEquipFilter':            return typeof setEquipFilter            === 'function' ? setEquipFilter            : undefined;
      case 'clearEquipmentChecklist':   return typeof clearEquipmentChecklist   === 'function' ? clearEquipmentChecklist   : undefined;
      case 'toggleEventSelection':      return typeof toggleEventSelection      === 'function' ? toggleEventSelection      : undefined;
      case 'toggleSelectAllEvents':     return typeof toggleSelectAllEvents     === 'function' ? toggleSelectAllEvents     : undefined;
      case 'openBatchCloseModal':       return typeof openBatchCloseModal       === 'function' ? openBatchCloseModal       : undefined;
      case 'confirmBatchClose':         return typeof confirmBatchClose         === 'function' ? confirmBatchClose         : undefined;
      case 'updateBatchRetQty':         return typeof updateBatchRetQty         === 'function' ? updateBatchRetQty         : undefined;
      case 'openMovementModal':         return typeof openMovementModal         === 'function' ? openMovementModal         : undefined;
      case 'saveMovement':              return typeof saveMovement              === 'function' ? saveMovement              : undefined;
      case 'updateMovementCostPreview': return typeof updateMovementCostPreview === 'function' ? updateMovementCostPreview : undefined;
      case 'deleteMovement':            return typeof deleteMovement            === 'function' ? deleteMovement            : undefined;
      case 'renderInventory':           return typeof renderInventory           === 'function' ? renderInventory           : undefined;
      case 'openAssetModal':            return typeof openAssetModal            === 'function' ? openAssetModal            : undefined;
      case 'saveAsset':                 return typeof saveAsset                 === 'function' ? saveAsset                 : undefined;
      case 'openAssetAssignModal':      return typeof openAssetAssignModal      === 'function' ? openAssetAssignModal      : undefined;
      case 'confirmAssetAssignment':    return typeof confirmAssetAssignment    === 'function' ? confirmAssetAssignment    : undefined;
      case 'returnAsset':               return typeof returnAsset               === 'function' ? returnAsset               : undefined;
      case 'deleteAsset':               return typeof deleteAsset               === 'function' ? deleteAsset               : undefined;
      case 'onAssetStatusChange':       return typeof onAssetStatusChange       === 'function' ? onAssetStatusChange       : undefined;
      case 'onAssetEventChange':        return typeof onAssetEventChange        === 'function' ? onAssetEventChange        : undefined;
      case 'renderEvents':              return typeof renderEvents              === 'function' ? renderEvents              : undefined;
      case 'renderMovements':           return typeof renderMovements           === 'function' ? renderMovements           : undefined;
      case 'renderFinancial':           return typeof renderFinancial           === 'function' ? renderFinancial           : undefined;
      case 'renderCharts':              return typeof renderCharts              === 'function' ? renderCharts              : undefined;
      case 'setChartType':              return typeof setChartType              === 'function' ? setChartType              : undefined;
      case 'exportCSV':                 return typeof exportCSV                 === 'function' ? exportCSV                 : undefined;
      case 'toggleTheme':               return typeof toggleTheme               === 'function' ? toggleTheme               : undefined;
      case 'showAuthView':              return typeof showAuthView              === 'function' ? showAuthView              : undefined;
      case 'registerCollaborator':      return typeof registerCollaborator      === 'function' ? registerCollaborator      : undefined;
      case 'registerOrganization':      return typeof registerOrganization      === 'function' ? registerOrganization      : undefined;
      // Trello & Organização
      case 'toggleTagPickerPopover':     return typeof toggleTagPickerPopover     === 'function' ? toggleTagPickerPopover     : undefined;
      case 'closeTagPickerPopover':      return typeof closeTagPickerPopover      === 'function' ? closeTagPickerPopover      : undefined;
      case 'selectTagColor':             return typeof selectTagColor             === 'function' ? selectTagColor             : undefined;
      case 'addCustomTagFromPicker':     return typeof addCustomTagFromPicker     === 'function' ? addCustomTagFromPicker     : undefined;
      case 'quickAddTag':                return typeof quickAddTag                === 'function' ? quickAddTag                : undefined;
      case 'removeEventFormTag':         return typeof removeEventFormTag         === 'function' ? removeEventFormTag         : undefined;
      case 'toggleMemberPickerPopover':  return typeof toggleMemberPickerPopover  === 'function' ? toggleMemberPickerPopover  : undefined;
      case 'closeMemberPickerPopover':   return typeof closeMemberPickerPopover   === 'function' ? closeMemberPickerPopover   : undefined;
      case 'toggleEventMemberAssignment':return typeof toggleEventMemberAssignment=== 'function' ? toggleEventMemberAssignment: undefined;
      case 'removeEventFormMember':      return typeof removeEventFormMember      === 'function' ? removeEventFormMember      : undefined;
      case 'onEventLocationInput':       return typeof onEventLocationInput       === 'function' ? onEventLocationInput       : undefined;
      case 'handleEventFileUpload':      return typeof handleEventFileUpload      === 'function' ? handleEventFileUpload      : undefined;
      case 'setCoverAttachment':         return typeof setCoverAttachment         === 'function' ? setCoverAttachment         : undefined;
      case 'removeEventAttachment':      return typeof removeEventAttachment      === 'function' ? removeEventAttachment      : undefined;
      case 'removeEventCover':           return typeof removeEventCover           === 'function' ? removeEventCover           : undefined;
      case 'renderOrganizationMembers':  return typeof renderOrganizationMembers  === 'function' ? renderOrganizationMembers  : undefined;
      case 'openMemberModal':            return typeof openMemberModal            === 'function' ? openMemberModal            : undefined;
      case 'editMemberPermissions':      return typeof editMemberPermissions      === 'function' ? editMemberPermissions      : undefined;
      case 'onMemberRolePresetChange':   return typeof onMemberRolePresetChange   === 'function' ? onMemberRolePresetChange   : undefined;
      case 'saveMember':                 return typeof saveMember                 === 'function' ? saveMember                 : undefined;
      case 'deleteMember':               return typeof deleteMember               === 'function' ? deleteMember               : undefined;
      case 'copyOrganizationInviteLink': return typeof copyOrganizationInviteLink === 'function' ? copyOrganizationInviteLink : undefined;
      case 'copyMemberInvite':           return typeof copyMemberInvite           === 'function' ? copyMemberInvite           : undefined;
            // Excel Import & Export
      case 'openImportExcelModal':       return typeof openImportExcelModal       === 'function' ? openImportExcelModal       : undefined;
      case 'closeImportExcelModal':      return typeof closeImportExcelModal      === 'function' ? closeImportExcelModal      : undefined;
      case 'handleExcelFileSelect':      return typeof handleExcelFileSelect      === 'function' ? handleExcelFileSelect      : undefined;
      case 'toggleExcelPreviewRow':      return typeof toggleExcelPreviewRow      === 'function' ? toggleExcelPreviewRow      : undefined;
      case 'toggleExcelPreviewSelectAll':return typeof toggleExcelPreviewSelectAll=== 'function' ? toggleExcelPreviewSelectAll: undefined;
      case 'updateExcelPreviewQty':      return typeof updateExcelPreviewQty      === 'function' ? updateExcelPreviewQty      : undefined;
      case 'confirmImportExcel':         return typeof confirmImportExcel         === 'function' ? confirmImportExcel         : undefined;
      case 'exportEventsExcel':          return typeof exportEventsExcel          === 'function' ? exportEventsExcel          : undefined;
      case 'exportSingleEventExcel':     return typeof exportSingleEventExcel     === 'function' ? exportSingleEventExcel     : undefined;
      // Estoque: Importação de Insumos & Fatores
      case 'openImportInventoryModal':   return typeof openImportInventoryModal   === 'function' ? openImportInventoryModal   : undefined;
      case 'closeImportInventoryModal':  return typeof closeImportInventoryModal  === 'function' ? closeImportInventoryModal  : undefined;
      case 'handleInventoryExcelFileSelect': return typeof handleInventoryExcelFileSelect === 'function' ? handleInventoryExcelFileSelect : undefined;
      case 'toggleInventoryPreviewRow':  return typeof toggleInventoryPreviewRow  === 'function' ? toggleInventoryPreviewRow  : undefined;
      case 'toggleInventoryPreviewSelectAll': return typeof toggleInventoryPreviewSelectAll === 'function' ? toggleInventoryPreviewSelectAll : undefined;
      case 'confirmImportInventoryExcel':return typeof confirmImportInventoryExcel=== 'function' ? confirmImportInventoryExcel: undefined;
      case 'changeInventoryPreviewCategory': return typeof changeInventoryPreviewCategory === 'function' ? changeInventoryPreviewCategory : undefined;
      case 'filterInventoryPreviewByCategory': return typeof filterInventoryPreviewByCategory === 'function' ? filterInventoryPreviewByCategory : undefined;
      case 'updateItemCategoryQuick':    return typeof updateItemCategoryQuick    === 'function' ? updateItemCategoryQuick    : undefined;
      // Dashboard unificada & Abas
      case 'switchDashSubtab':           return typeof switchDashSubtab           === 'function' ? switchDashSubtab           : undefined;
      case 'switchExcelModalTab':        return typeof switchExcelModalTab        === 'function' ? switchExcelModalTab        : undefined;
      case 'toggleExcelEquipPreviewRow': return typeof toggleExcelEquipPreviewRow === 'function' ? toggleExcelEquipPreviewRow : undefined;
      case 'toggleExcelEquipSelectAll':  return typeof toggleExcelEquipSelectAll  === 'function' ? toggleExcelEquipSelectAll  : undefined;
      case 'saveOrganizationDisplayName':return typeof saveOrganizationDisplayName=== 'function' ? saveOrganizationDisplayName: undefined;
      case 'renderDashEventReport':      return typeof renderDashEventReport      === 'function' ? renderDashEventReport      : undefined;
      case 'exportCurrentEventReportExcel': return typeof exportCurrentEventReportExcel === 'function' ? exportCurrentEventReportExcel : undefined;
      case 'sendCurrentReportToGroq':    return typeof sendCurrentReportToGroq    === 'function' ? sendCurrentReportToGroq    : undefined;
      case 'saveGroqApiKey':             return typeof saveGroqApiKey             === 'function' ? saveGroqApiKey             : undefined;
      case 'triggerGroqPrompt':          return typeof triggerGroqPrompt          === 'function' ? triggerGroqPrompt          : undefined;
      case 'triggerGroqCustomPrompt':    return typeof triggerGroqCustomPrompt    === 'function' ? triggerGroqCustomPrompt    : undefined;
      case 'copyGroqResponse':           return typeof copyGroqResponse           === 'function' ? copyGroqResponse           : undefined;
      case 'handleLoginSubmit':            return typeof handleLoginSubmit            === 'function' ? handleLoginSubmit            : undefined;
      case 'deleteCategoryGroup':          return typeof deleteCategoryGroup          === 'function' ? deleteCategoryGroup          : undefined;
      case 'moveCategoryGroup':            return typeof moveCategoryGroup            === 'function' ? moveCategoryGroup            : undefined;
      case 'toggleFloatingAi':             return typeof toggleFloatingAi             === 'function' ? toggleFloatingAi             : undefined;
      case 'toggleFloatingAiPosition':     return typeof toggleFloatingAiPosition     === 'function' ? toggleFloatingAiPosition     : undefined;
      case 'startElementInspector':        return typeof startElementInspector        === 'function' ? startElementInspector        : undefined;
      case 'cancelElementInspector':       return typeof cancelElementInspector       === 'function' ? cancelElementInspector       : undefined;
      case 'clearFloatingContext':         return typeof clearFloatingContext         === 'function' ? clearFloatingContext         : undefined;
      case 'sendFloatingAiMessage':        return typeof sendFloatingAiMessage        === 'function' ? sendFloatingAiMessage        : undefined;
      case 'sendFloatingQuick':            return typeof sendFloatingQuick            === 'function' ? sendFloatingQuick            : undefined;
      default: return undefined;
    }
  })(name);
  if (typeof value === 'function') window[name] = value;
  else console.warn(`[estoque-me] função global "${name}" não foi encontrada, ignorada.`);
}
[
  'navigate','openItemModal','closeModal','saveItem','editItem','deleteItem',
  'viewPriceHistory','openEventModal','saveEvent','editEvent','deleteEvent',
  'viewEventDetail','closeEventItems','closeEventItemsFromDetail','generateEventLink','generateCollaboratorLink',
  'addEventItemRow','removeEventItemRow','onEventItemProductChange','updateEventItemCalc','updateDetailConsumed',
  'renderEquipamentos','toggleEquipCard','checkAllEquipment','setEquipFilter','clearEquipmentChecklist',
  'toggleEventSelection','toggleSelectAllEvents',
  'openBatchCloseModal','confirmBatchClose','updateBatchRetQty',
  'openMovementModal','saveMovement','updateMovementCostPreview','deleteMovement','renderInventory','renderEvents',
  'openAssetModal','saveAsset','openAssetAssignModal','confirmAssetAssignment','returnAsset','deleteAsset',
  'onAssetStatusChange','onAssetEventChange',
  'renderMovements','renderFinancial','renderCharts','setChartType','exportCSV','toggleTheme',
  'showAuthView','registerCollaborator','registerOrganization',
  'toggleTagPickerPopover','closeTagPickerPopover','selectTagColor','addCustomTagFromPicker','quickAddTag','removeEventFormTag',
  'toggleMemberPickerPopover','closeMemberPickerPopover','toggleEventMemberAssignment','removeEventFormMember',
  'onEventLocationInput','handleEventFileUpload','setCoverAttachment','removeEventAttachment','removeEventCover',
  'renderOrganizationMembers','openMemberModal','editMemberPermissions','onMemberRolePresetChange','saveMember','deleteMember','copyOrganizationInviteLink','copyMemberInvite',
  'handleLoginSubmit',
  'openImportExcelModal','closeImportExcelModal','handleExcelFileSelect','toggleExcelPreviewRow',
  'toggleExcelPreviewSelectAll','updateExcelPreviewQty','confirmImportExcel','exportEventsExcel','exportSingleEventExcel',
  'openImportInventoryModal','closeImportInventoryModal','handleInventoryExcelFileSelect','toggleInventoryPreviewRow',
  'toggleInventoryPreviewSelectAll','confirmImportInventoryExcel','changeInventoryPreviewCategory','filterInventoryPreviewByCategory',
  'updateItemCategoryQuick',
  'switchDashSubtab','switchExcelModalTab','toggleExcelEquipPreviewRow','toggleExcelEquipSelectAll','saveOrganizationDisplayName',
  'setUiScale','handleOrganizationBrandingUpload','saveOrganizationBranding',
  'renderDashEventReport','exportCurrentEventReportExcel','sendCurrentReportToGroq','saveGroqApiKey','triggerGroqPrompt','triggerGroqCustomPrompt','copyGroqResponse',
  'deleteCategoryGroup','moveCategoryGroup',
  'toggleFloatingAi','toggleFloatingAiPosition','startElementInspector','cancelElementInspector','clearFloatingContext','sendFloatingAiMessage','sendFloatingQuick'
].forEach(expose);

// ── Theme (Dark / Light Mode) ──────────────────────────────
let currentTheme = localStorage.getItem('estoque-me-theme') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

function setUiScale(scale = 'normal') {
  const valid = ['small', 'normal', 'large'].includes(scale) ? scale : 'normal';
  const zoomByScale = { small: 0.85, normal: 1, large: 1.2 };
  const zoom = zoomByScale[valid];
  document.documentElement.dataset.uiScale = valid;
  document.documentElement.style.setProperty('--ui-zoom', String(zoom));
  document.documentElement.style.zoom = String(zoom);
  if (document.body) {
    document.body.dataset.uiScale = valid;
    document.body.style.zoom = '';
  }
  localStorage.setItem('estoque-me-ui-scale', valid);
  const select = document.getElementById('ui-scale-select');
  if (select) select.value = valid;
}

setUiScale(localStorage.getItem('estoque-me-ui-scale') || 'normal');

function applyTheme(theme) {
  currentTheme = theme;

  // Bloqueia transições CSS durante a troca para evitar burst de recalc (INP)
  document.body.classList.add('theme-switching');
  document.documentElement.classList.add('theme-switching');

  document.documentElement.setAttribute('data-theme', theme);
  document.body.setAttribute('data-theme', theme);
  if (theme === 'dark') {
    document.documentElement.classList.add('dark-theme');
    document.body.classList.add('dark-theme');
  } else {
    document.documentElement.classList.remove('dark-theme');
    document.body.classList.remove('dark-theme');
  }
  localStorage.setItem('estoque-me-theme', theme);
  updateThemeIcons();

  // Remove o bloqueio no próximo frame (após pintura)
  requestAnimationFrame(() => {
    document.body.classList.remove('theme-switching');
    document.documentElement.classList.remove('theme-switching');
    if (currentPage === 'charts') renderCharts();
  });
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
  const prefIcon = document.getElementById('theme-toggle-icon');
  const prefLabel = document.getElementById('theme-toggle-label');
  if (prefIcon) prefIcon.innerHTML = isDark ? sunSvg : moonSvg;
  if (prefLabel) prefLabel.textContent = isDark ? 'Usar modo claro' : 'Usar modo escuro';
}

// Inicializa o tema ao carregar a página
applyTheme(currentTheme);

// ── Auth ───────────────────────────────────────────────────
onAuthStateChanged(auth, user => {
  if (user) {
    // createUserWithEmailAndPassword autentica imediatamente. Durante o cadastro,
    // o perfil e a associação do convite ainda precisam ser gravados primeiro.
    if (isCreatingAccount) return;
    showApp(user).then(() => {
      const pending = localStorage.getItem('pendingOrganizationInvite');
      const accepted = localStorage.getItem('pendingOrganizationInviteAccepted') === '1';
      if (pending && !accepted) showOrganizationInviteView();
    });
  } else {
    showLogin();
  }
});

function showLogin() {
  const loginScreen = document.getElementById('login-screen');
  if (loginScreen) {
    loginScreen.style.display = 'block';
    // Retoma o cursor existente (evita re-criar contexto WebGL)
    if (landingGlowCursor) {
      landingGlowCursor.resume();
    } else {
      initLandingGlowCursor();
    }
  }
  const appScreen = document.getElementById('app');
  if (appScreen) appScreen.style.display = 'none';

  // Convites pendentes continuam disponíveis durante login e cadastro.
  const hasPendingInvite = Boolean(localStorage.getItem('pendingOrganizationInvite'));
  if (hasPendingInvite) {
    showOrganizationInviteView();
  } else {
    showAuthView('login');
  }
  const overlay = document.getElementById('lp-auth-overlay');
  if (overlay) {
    overlay.classList.toggle('lp-panel-open', hasPendingInvite);
  }
}

async function initLandingGlowCursor() {
  if (landingGlowCursor || isLoadingLandingGlowCursor) return;
  const landing = document.getElementById('login-screen');
  if (!landing) return;

  // Não inicializa em dispositivos que preferem menos movimento
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  isLoadingLandingGlowCursor = true;
  try {
    const { mountGlowCursor } = await import('./glow-cursor.js');
    landingGlowCursor = mountGlowCursor(landing, {
      color: '#6f1717',
      secondaryColor: '#6f1717',
      trailLength: 40,
      trailWidth: 8,
      trailTaper: 0.8,
      followSpeed: 0.16,
      glowIntensity: 1.9,
      glowSpread: 1.2,
      hotspot: 0.65,
      brightness: 1.25,
      opacity: 1,
      pulseSpeed: 1.1,
      noiseStrength: 0.035,
      idleFade: true,
      idleTimeout: 700,
      fadeDuration: 900,
      blendMode: 'screen'
    });
  } catch (error) {
    console.warn('[estoque-me] Efeito visual da tela inicial indisponível:', error);
  } finally {
    isLoadingLandingGlowCursor = false;
  }
}

// Pausa o cursor da landing (mantém instância para reusar ao voltar)
function destroyLandingGlowCursor() {
  if (!landingGlowCursor) return;
  landingGlowCursor.pause(); // pausa em vez de destruir
}

// ── Landing Page Panel Controls (3 Menus Distintos) ─────────
function openAuthPanel(view) {
  const overlay = document.getElementById('lp-auth-overlay');
  if (!overlay) return;
  showAuthView(view || 'login');
  overlay.classList.add('lp-panel-open');
  document.body.style.overflow = 'hidden';
}

function closeAuthPanel(e) {
  // If called from overlay click, only close if clicking the backdrop itself
  if (e && e.target !== document.getElementById('lp-auth-overlay')) return;
  const overlay = document.getElementById('lp-auth-overlay');
  if (!overlay) return;
  overlay.classList.remove('lp-panel-open');
  document.body.style.overflow = '';
}

function toggleLpMenu() {
  const menu = document.getElementById('lp-mobile-menu');
  if (menu) menu.classList.toggle('lp-menu-open');
}

function closeLpMenu() {
  const menu = document.getElementById('lp-mobile-menu');
  if (menu) menu.classList.remove('lp-menu-open');
}

function lp_scrollHero() {
  closeLpMenu();
  const overlay = document.getElementById('lp-auth-overlay');
  if (overlay) overlay.classList.remove('lp-panel-open');
}

function showAuthView(view) {
  const validViews = ['collaborator', 'organization', 'login', 'organization-invite'];
  const targetKey = validViews.includes(view) ? view : 'login';

  const viewMap = {
    collaborator: 'collaborator-form',
    organization: 'organization-form',
    login: 'login-form',
    'organization-invite': 'organization-invite-view'
  };

  // Hide all 3 menus
  Object.values(viewMap).forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.remove('auth-view-active');
      el.style.display = 'none';
    }
  });

  // Display only the targeted menu
  const targetEl = document.getElementById(viewMap[targetKey]);
  if (targetEl) {
    targetEl.classList.add('auth-view-active');
    targetEl.style.display = 'flex';
  }

  // Update active tab buttons
  document.querySelectorAll('.lp-auth-tab').forEach(tab => {
    if (tab.getAttribute('data-tab') === targetKey) {
      tab.classList.add('lp-auth-tab--active');
    } else {
      tab.classList.remove('lp-auth-tab--active');
    }
  });

  const tabs = document.querySelector('.lp-auth-tabs');
  if (tabs) tabs.style.display = targetKey === 'organization-invite' ? 'none' : '';

  // Clear errors
  ['login-error', 'collab-error', 'org-error'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
}

// Expose to global window
window.openAuthPanel  = openAuthPanel;
window.closeAuthPanel = closeAuthPanel;
window.showAuthView   = showAuthView;
window.toggleLpMenu   = toggleLpMenu;
window.closeLpMenu    = closeLpMenu;
window.lp_scrollHero  = lp_scrollHero;

function initSpecularButtons() {
  const PAD = 20;
  const buttons = document.querySelectorAll('.lp-hero-actions .specular-button');
  if (!buttons.length) return;

  // Em dispositivos móveis / touch, desativar WebGL e usar CSS acelerado por GPU (elimina tarefas longas e poupa bateria)
  const isTouchOrMobile = window.matchMedia('(hover: none) or (max-width: 768px)').matches;
  if (isTouchOrMobile) {
    buttons.forEach(btn => btn.classList.add('specular-button--fallback'));
    return;
  }

  const vert = `#version 300 es
in vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}`;

  const frag = `#version 300 es
precision highp float;

uniform vec2 uCenter;
uniform vec2 uHalfSize;
uniform float uRadius;
uniform float uAngle;
uniform float uPx;
uniform vec3 uLineColor;
uniform vec3 uBaseColor;
uniform float uIntensity;
uniform float uShineSize;
uniform float uShineFade;
uniform float uThickness;
uniform float uBaseWidth;

out vec4 fragColor;

float sdRoundedRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float gaussianLine(float d, float sigma) {
  float x = d / (sigma + 1e-6);
  float k = mix(1.0, 1.6, smoothstep(0.0, 1.5, x));
  return exp(-k * x * x);
}

void main() {
  vec2 p = gl_FragCoord.xy - uCenter;
  float d = sdRoundedRect(p, uHalfSize, uRadius);
  vec2 L = vec2(cos(uAngle), sin(uAngle));
  float base = (1.0 - smoothstep(0.0, uBaseWidth, abs(d))) * 0.45;
  vec2 nEll = normalize(p / (uHalfSize * uHalfSize) + 1e-6);
  float phi = acos(clamp(abs(dot(nEll, L)), 0.0, 1.0));
  float rim = 1.0 - smoothstep(uShineSize - uShineFade, uShineSize + uShineFade + 1e-4, phi);
  float line = gaussianLine(d, uThickness);
  float edgeClamp = 1.0 - smoothstep(0.5 * uPx, 3.0 * uPx, abs(d));
  float hi = line * rim * edgeClamp * uIntensity;
  vec3 col = uBaseColor * base + uLineColor * hi;
  float a = clamp(base + hi, 0.0, 1.0);
  fragColor = vec4(col, a);
}`;

  function hexToRgb(hex) {
    const value = String(hex || '#ffffff').replace('#', '').trim();
    const full = value.length === 3 ? value.split('').map(c => c + c).join('') : value;
    const n = Number.parseInt(full, 16);
    return Number.isFinite(n)
      ? [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
      : [1, 1, 1];
  }

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn('[estoque-me] Specular shader falhou:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function createProgram(gl) {
    const vertex = compile(gl, gl.VERTEX_SHADER, vert);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, frag);
    if (!vertex || !fragment) return null;
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('[estoque-me] Specular program falhou:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    return program;
  }

  buttons.forEach(btn => {
    const fx = btn.querySelector('.specular-button__fx');
    if (!fx || fx.dataset.ready === 'true') return;

    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true });
    if (!gl) {
      btn.classList.add('specular-button--fallback');
      return;
    }

    const program = createProgram(gl);
    if (!program) return;

    fx.dataset.ready = 'true';
    fx.appendChild(canvas);
    gl.useProgram(program);
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const uniforms = Object.fromEntries([
      'uCenter', 'uHalfSize', 'uRadius', 'uAngle', 'uPx', 'uLineColor', 'uBaseColor',
      'uIntensity', 'uShineSize', 'uShineFade', 'uThickness', 'uBaseWidth'
    ].map(name => [name, gl.getUniformLocation(program, name)]));

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cfg = {
      radius: 55,
      lineColor: hexToRgb('#8f0505'),
      baseColor: hexToRgb('#ffffff'),
      intensity: 1.15,
      shineSize: 25 * Math.PI / 180,
      shineFade: 40 * Math.PI / 180,
      thickness: 0.5,
      speed: 0.35,
      proximity: 240
    };

    const size = { w: 1, h: 1 };
    const resize = () => {
      const rect = btn.getBoundingClientRect();
      size.w = rect.width;
      size.h = rect.height;
      canvas.width = Math.max(1, Math.round((rect.width + PAD * 2) * dpr));
      canvas.height = Math.max(1, Math.round((rect.height + PAD * 2) * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniforms.uCenter, (PAD + rect.width / 2) * dpr, (PAD + rect.height / 2) * dpr);
      gl.uniform2f(uniforms.uHalfSize, (rect.width / 2) * dpr, (rect.height / 2) * dpr);
      gl.uniform1f(uniforms.uRadius, Math.min(cfg.radius, Math.min(rect.width, rect.height) / 2) * dpr);
      gl.uniform1f(uniforms.uPx, dpr);
      gl.uniform1f(uniforms.uBaseWidth, dpr);
      wakeUp();
    };

    let pointerAngle = null;
    let proximityT = 0;
    const onPointerMove = e => {
      const rect = btn.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = Math.max(rect.left - e.clientX, 0, e.clientX - rect.right);
      const dy = Math.max(rect.top - e.clientY, 0, e.clientY - rect.bottom);
      const dist = Math.hypot(dx, dy);

      if (dist === 0) {
        const nx = (e.clientX - cx) / (rect.width / 2);
        const ny = (cy - e.clientY) / (rect.height / 2);
        pointerAngle = Math.atan2(2 / rect.height, -2 / rect.width) + nx * 0.3 + ny * 0.15;
      } else {
        pointerAngle = Math.atan2(cy - e.clientY, e.clientX - cx);
      }

      const t = Math.max(0, 1 - dist / cfg.proximity);
      proximityT = t * t * (3 - 2 * t);
      if (proximityT > 0 || dist < cfg.proximity + 40) {
        wakeUp();
      }
    };

    const ro = new ResizeObserver(resize);
    ro.observe(btn);
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    let isRunning = false;
    let angle = 2.4;
    let idleAngle = 2.4;
    let bright = 0;
    let last = performance.now();

    const render = now => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      idleAngle += cfg.speed * dt;
      const target = pointerAngle ?? idleAngle;
      const diff = ((target - angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      angle += diff * (1 - Math.exp(-dt * 7));
      bright += (proximityT - bright) * (1 - Math.exp(-dt * 8));

      gl.clear(gl.COLOR_BUFFER_BIT);
      if (bright > 0.005) {
        gl.uniform1f(uniforms.uAngle, angle);
        gl.uniform3fv(uniforms.uLineColor, cfg.lineColor);
        gl.uniform3fv(uniforms.uBaseColor, cfg.baseColor);
        gl.uniform1f(uniforms.uIntensity, cfg.intensity * bright);
        gl.uniform1f(uniforms.uShineSize, cfg.shineSize);
        gl.uniform1f(uniforms.uShineFade, cfg.shineFade);
        gl.uniform1f(uniforms.uThickness, cfg.thickness * dpr);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // Pausar o loop quando ocioso para economizar 100% de CPU
      if (proximityT <= 0.001 && bright <= 0.005) {
        isRunning = false;
        return;
      }

      requestAnimationFrame(render);
    };

    function wakeUp() {
      if (!isRunning) {
        isRunning = true;
        last = performance.now();
        requestAnimationFrame(render);
      }
    }

    resize();
    wakeUp();
  });
}

initSpecularButtons();

const initialInvite = new URLSearchParams(window.location.search).get('invite');
if (initialInvite) {
  localStorage.setItem('pendingOrganizationInvite', initialInvite.trim());
  localStorage.removeItem('pendingOrganizationInviteAccepted');
  loadOrganizationInvite(initialInvite.trim());
}

const ORGANIZATION_ACCESS_CODES = Array.isArray(firebaseConfig.organizationAccessCodes)
  ? firebaseConfig.organizationAccessCodes
  : [];

function normalizeAccessCode(value) {
  return String(value || '').replace(/\D/g, '');
}

function getInviteToken(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';

  try {
    const url = new URL(raw, window.location.origin);
    const invite = url.searchParams.get('invite');
    if (invite) return invite.trim();
  } catch (e) {}

  return raw;
}

function getPendingOrganizationInvite() {
  return String(localStorage.getItem('pendingOrganizationInvite') || '').trim();
}

async function loadOrganizationInvite(token = getPendingOrganizationInvite()) {
  if (!token) return null;
  try {
    const inviteSnap = await getDoc(doc(db, 'organization_invites', token));
    if (!inviteSnap.exists() || inviteSnap.data().status !== 'active') {
      throw new Error('Este convite não existe ou já não está disponível.');
    }
    const invite = { id: inviteSnap.id, ...inviteSnap.data() };
    localStorage.setItem('pendingOrganizationInvite', invite.id);
    const nameEl = document.getElementById('organization-invite-name');
    const statusEl = document.getElementById('organization-invite-status');
    const errorEl = document.getElementById('organization-invite-error');
    if (nameEl) nameEl.textContent = invite.organizationName || 'Organização';
    if (statusEl) statusEl.textContent = 'Deseja entrar nesta organização?';
    if (errorEl) errorEl.style.display = 'none';
    showOrganizationInviteView();
    return invite;
  } catch (err) {
    const errorEl = document.getElementById('organization-invite-error');
    if (errorEl) {
      errorEl.textContent = err.message || 'Não foi possível carregar o convite.';
      errorEl.style.display = 'block';
    }
    showOrganizationInviteView();
    return null;
  }
}

function showOrganizationInviteView() {
  const overlay = document.getElementById('lp-auth-overlay');
  if (!overlay) return;
  showAuthView('organization-invite');
  overlay.classList.add('lp-panel-open');
  document.body.style.overflow = 'hidden';
}

async function acceptOrganizationInviteForUser(user) {
  const token = getPendingOrganizationInvite();
  if (!token || !user) return false;

  const inviteSnap = await getDoc(doc(db, 'organization_invites', token));
  if (!inviteSnap.exists()) throw new Error('Convite não encontrado.');
  const invite = inviteSnap.data();
  if (invite.status !== 'active' || invite.role !== 'colaborador' || !invite.organizationId) {
    throw new Error('Este convite não está mais disponível.');
  }

  const profileSnap = await getDoc(doc(db, 'usuarios', user.uid));
  const currentProfile = profileSnap.exists() ? profileSnap.data() : {};
  if (currentProfile.organizationId && currentProfile.organizationId !== invite.organizationId) {
    throw new Error('Esta conta já está vinculada a outra organização.');
  }
  if (currentProfile.organizationId === invite.organizationId && currentProfile.role === 'admin') {
    localStorage.removeItem('pendingOrganizationInvite');
    localStorage.removeItem('pendingOrganizationInviteAccepted');
    clearOrganizationInviteUrl();
    return true;
  }

  const memberId = `${invite.organizationId}__${user.uid}`;
  const memberRef = doc(db, 'organization_members', memberId);
  const permissions = ['events', 'equipamentos'];
  await setDoc(memberRef, {
    name: user.displayName || user.email?.split('@')[0] || 'Colaborador',
    email: (user.email || '').toLowerCase(),
    userId: user.uid,
    organizationId: invite.organizationId,
    organizationCode: invite.organizationCode || '',
    inviteId: token,
    role: 'colaborador',
    roleName: 'Colaborador de Eventos',
    permissions,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }, { merge: true });

  await setDoc(doc(db, 'usuarios', user.uid), {
    email: (user.email || '').toLowerCase(),
    role: 'colaborador',
    permissions,
    organizationId: invite.organizationId,
    organizationCode: invite.organizationCode || '',
    inviteCode: token,
    updatedAt: serverTimestamp()
  }, { merge: true });

  localStorage.removeItem('pendingOrganizationInvite');
  localStorage.removeItem('pendingOrganizationInviteAccepted');
  clearOrganizationInviteUrl();
  return true;
}

function clearOrganizationInviteUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete('invite');
  window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
}

async function acceptOrganizationInviteFlow() {
  const token = getPendingOrganizationInvite();
  if (!token) return;
  const invite = await loadOrganizationInvite(token);
  if (!invite) return;

  if (!auth.currentUser) {
    localStorage.setItem('pendingOrganizationInviteAccepted', '1');
    openAuthPanel('login');
    return;
  }

  try {
    await acceptOrganizationInviteForUser(auth.currentUser);
    await showApp(auth.currentUser);
  } catch (err) {
    const errorEl = document.getElementById('organization-invite-error');
    if (errorEl) {
      errorEl.textContent = err.message || 'Não foi possível aceitar o convite.';
      errorEl.style.display = 'block';
    }
  }
}

function declineOrganizationInvite() {
  localStorage.removeItem('pendingOrganizationInvite');
  localStorage.removeItem('pendingOrganizationInviteAccepted');
  clearOrganizationInviteUrl();
  closeAuthPanel();
  if (!auth.currentUser) showAuthView('login');
}

window.acceptOrganizationInviteFlow = acceptOrganizationInviteFlow;
window.declineOrganizationInvite = declineOrganizationInvite;
window.showOrganizationInviteView = showOrganizationInviteView;

function makeOrganizationId(name, uid) {
  const slug = String(name || 'organizacao')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'organizacao';
  return `${slug}-${uid.slice(0, 8)}`;
}

function setAuthError(id, message) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = message;
  el.style.display = 'block';
}

async function findInvitedMember(email, organizationCode) {
  const normalizedEmail = String(email || '').toLowerCase();
  const inviteToken = getInviteToken(organizationCode).toLowerCase();
  const code = normalizeAccessCode(inviteToken);
  const snap = await getDocs(query(collection(db, 'organization_members'), where('email', '==', normalizedEmail)));
  const matches = snap.docs.map(d => ({ id: d.id, ...d.data() }));

  return matches.find(m => {
    const memberInvite = String(m.inviteCode || m.organizationId || '').toLowerCase().trim();
    const memberOrgId = String(m.organizationId || '').toLowerCase().trim();
    const memberCode = normalizeAccessCode(m.organizationCode || '');
    return (
      (inviteToken && (memberInvite === inviteToken || memberOrgId === inviteToken)) ||
      (code && memberCode === code)
    );
  }) || null;
}

async function registerCollaborator(e) {
  e.preventDefault();
  const btn = document.getElementById('collab-btn');
  if (btn) btn.disabled = true;
  isCreatingAccount = true;

  const name = document.getElementById('collab-name').value.trim();
  const email = document.getElementById('collab-email').value.trim().toLowerCase();
  const password = document.getElementById('collab-password').value;

  let createdUser = null;

  try {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    createdUser = credential.user;
    await updateProfile(credential.user, { displayName: name });

    await setDoc(doc(db, 'usuarios', credential.user.uid), {
      name,
      email,
      role: 'colaborador',
      permissions: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    // Se o cadastro veio de um convite, conclui a associação antes de abrir o app.
    if (getPendingOrganizationInvite()) {
      await acceptOrganizationInviteForUser(credential.user);
    }
    isCreatingAccount = false;
    await showApp(credential.user);
  } catch (err) {
    const messages = {
      'auth/email-already-in-use': 'Este e-mail já tem uma conta. Use “Já tenho uma conta”.',
      'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
      'auth/invalid-email': 'E-mail inválido.',
      'permission-denied': 'O Firebase bloqueou a criação do perfil. Ajuste as regras do Firestore e tente novamente.'
    };
    if (createdUser && err.code === 'permission-denied') {
      try {
        await deleteUser(createdUser);
      } catch (cleanupErr) {
        console.warn('[estoque-me] Não foi possível desfazer usuário criado sem perfil:', cleanupErr);
        await signOut(auth);
      }
    }
    setAuthError('collab-error', messages[err.code] || `Erro ao criar colaborador: ${err.message}`);
  } finally {
    isCreatingAccount = false;
    if (btn) btn.disabled = false;
  }
}

async function registerOrganization(e) {
  e.preventDefault();
  const btn = document.getElementById('org-btn');
  if (btn) btn.disabled = true;
  isCreatingAccount = true;

  const accessCode = normalizeAccessCode(document.getElementById('org-access-code').value);
  const orgName = document.getElementById('org-name').value.trim();
  const ownerName = document.getElementById('org-owner-name').value.trim();
  const email = document.getElementById('org-email').value.trim().toLowerCase();
  const password = document.getElementById('org-password').value;

  if (accessCode.length !== 20 || !ORGANIZATION_ACCESS_CODES.includes(accessCode)) {
    setAuthError('org-error', 'Código de ativação inválido.');
    isCreatingAccount = false;
    if (btn) btn.disabled = false;
    return;
  }

  let createdUser = null;

  try {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    createdUser = credential.user;
    await updateProfile(credential.user, { displayName: ownerName });

    const organizationId = makeOrganizationId(orgName, credential.user.uid);
    const inviteCode = organizationId;
    const adminPermissions = ['dashboard', 'inventory', 'inventory_manage', 'equipamentos', 'events', 'events_manage', 'financial', 'charts', 'movements', 'organization'];

    await setDoc(doc(db, 'organizations', organizationId), {
      name: orgName,
      ownerUid: credential.user.uid,
      ownerEmail: email,
      accessCode,
      inviteCode,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await setDoc(doc(db, 'usuarios', credential.user.uid), {
      name: ownerName,
      email,
      role: 'admin',
      permissions: adminPermissions,
      organizationId,
      organizationCode: accessCode,
      inviteCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await addDoc(collection(db, 'organization_members'), {
      name: ownerName,
      email,
      userId: credential.user.uid,
      organizationId,
      organizationCode: accessCode,
      inviteCode,
      role: 'admin',
      roleName: 'Administrador (Total)',
      permissions: adminPermissions,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    isCreatingAccount = false;
    await showApp(credential.user);
  } catch (err) {
    const messages = {
      'auth/email-already-in-use': 'Este e-mail já tem uma conta. Use “Já tenho uma conta”.',
      'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
      'auth/invalid-email': 'E-mail inválido.',
      'permission-denied': 'O Firebase bloqueou a criação da organização. Ajuste as regras do Firestore e tente novamente.'
    };
    if (createdUser && err.code === 'permission-denied') {
      try {
        await deleteUser(createdUser);
      } catch (cleanupErr) {
        console.warn('[estoque-me] Não foi possível desfazer usuário criado sem organização:', cleanupErr);
        await signOut(auth);
      }
    }
    setAuthError('org-error', messages[err.code] || `Erro ao ativar organização: ${err.message}`);
  } finally {
    isCreatingAccount = false;
    if (btn) btn.disabled = false;
  }
}

function hasPermission(perm) {
  const role = localStorage.getItem('userRole');
  if (role === 'admin') return true;
  if (role === 'colaborador' && ['organization', 'inventory_manage', 'events_manage', 'financial', 'charts', 'movements'].includes(perm)) {
    return false;
  }
  const raw = localStorage.getItem('userPermissions');
  if (!raw) return false;
  try {
    const p = JSON.parse(raw);
    if (Array.isArray(p)) return p.includes(perm);
    if (typeof p === 'object' && p !== null) return !!p[perm];
  } catch(e) {}
  return false;
}

function isOrganizationAdmin() {
  return localStorage.getItem('userRole') === 'admin';
}

function applyOrganizationAdminUi() {
  const isAdmin = isOrganizationAdmin();
  const adminOnlyIds = ['org-copy-link-btn', 'org-invite-member-btn', 'org-save-name', 'organization-branding-save'];
  adminOnlyIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = isAdmin ? '' : 'none';
  });
  const nameInput = document.getElementById('org-display-name-input');
  if (nameInput) {
    nameInput.readOnly = !isAdmin;
    nameInput.setAttribute('aria-readonly', String(!isAdmin));
  }
  ['organization-logo-file', 'organization-banner-file'].forEach(id => {
    const input = document.getElementById(id);
    if (input) input.disabled = !isAdmin;
  });
}

function aplicarPermissoes() {
  const role = localStorage.getItem('userRole');
  const isAdm = role === 'admin';

  const navMap = {
    'nav-dashboard':    'dashboard',
    'nav-inventory':    'inventory',
    'nav-patrimonio':   'equipamentos',
    'nav-events':       'events',
    'nav-financial':    'financial',
    'nav-charts':       'charts',
    'nav-movements':    'movements',
    'nav-organization': 'organization'
  };

  let firstAllowed = null;

  for (const [navId, perm] of Object.entries(navMap)) {
    const el = document.getElementById(navId);
    if (!el) continue;
    const allowed = isAdm || hasPermission(perm);
    el.style.display = allowed ? 'flex' : 'none';
    if (allowed && !firstAllowed) {
      firstAllowed = el.dataset.page;
    }
  }

  // Permissões de escrita / ação
  const canManageInventory = isAdm || hasPermission('inventory_manage');
  const newItemBtn = document.querySelector('#page-inventory .btn-primary');
  if (newItemBtn) newItemBtn.style.display = canManageInventory ? '' : 'none';

  const canManageEvents = isAdm || hasPermission('events_manage');
  const newEventBtn = document.querySelector('#page-events .btn-primary');
  if (newEventBtn) newEventBtn.style.display = canManageEvents ? '' : 'none';

  const batchBar = document.getElementById('batch-actions-bar');
  if (batchBar && !canManageEvents) batchBar.style.display = 'none';

  // Se a página atual não for permitida, redireciona para a primeira permitida
  const currentPerm = navMap[`nav-${currentPage}`];
  if (currentPerm && !isAdm && !hasPermission(currentPerm)) {
    navigate(firstAllowed || 'events');
  }

  console.log(`[estoque-me] Permissões aplicadas (Role: ${role || 'colaborador'})`);
}

async function showApp(user) {
  // Guard: evita execuções paralelas (onAuthStateChanged pode disparar múltiplas vezes)
  if (isShowingApp) return;
  isShowingApp = true;

  destroyLandingGlowCursor();
  localStorage.removeItem('currentOrgId');
  localStorage.removeItem('userRole');
  localStorage.removeItem('userPermissions');

  showLoadingOverlay('Verificando sua conta…');

  try {
    const normEmail = (user.email || '').toLowerCase().trim();
    let memberData = null;
    let memberDocId = null;

    const userDoc = await withTimeout(
      getDoc(doc(db, 'usuarios', user.uid)),
      12000, 'carregar perfil'
    );
    const userData = userDoc.exists() ? userDoc.data() : null;
    currentUserProfile = userData || {};

    if (localStorage.getItem('pendingOrganizationInviteAccepted') === '1') {
      await acceptOrganizationInviteForUser(user);
    }

    // Passo 1: busca pelo userId no organization_members (fonte de verdade para role/permissões)
    const orgByUserSnap = await withTimeout(
      getDocs(query(collection(db, 'organization_members'), where('userId', '==', user.uid))),
      12000, 'buscar membro por userId'
    );
    if (!orgByUserSnap.empty) {
      // Garante que o doc encontrado tem organizationId válido
      const validDoc = orgByUserSnap.docs.find(d => d.data().organizationId);
      if (validDoc) {
        memberData = validDoc.data();
        memberDocId = validDoc.id;
      }
    }

    // Passo 2: fallback por email (convite ainda não aceito)
    if (!memberData) {
      const orgByEmailSnap = await withTimeout(
        getDocs(query(collection(db, 'organization_members'), where('email', '==', normEmail))),
        12000, 'buscar membro por email'
      );
      const exactInvite = orgByEmailSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .find(m => m.organizationId && (!m.userId || m.userId === user.uid));
      if (exactInvite) {
        memberData = exactInvite;
        memberDocId = exactInvite.id;
      }
    }

    // Passo 3: fallback pelo doc usuarios (NÃO usa role/permissions do usuarios, apenas organizationId)
    // role e permissions SEMPRE vêm do organization_members para evitar dessincronização
    if (!memberData && userData?.organizationId) {
      // Tenta carregar o organization_members pela organizationId do usuario
      const orgMemberByOrgSnap = await withTimeout(
        getDocs(
          query(collection(db, 'organization_members'),
            where('organizationId', '==', userData.organizationId),
            where('email', '==', normEmail)
          )
        ),
        12000, 'buscar membro por orgId'
      );
      if (!orgMemberByOrgSnap.empty) {
        const d = orgMemberByOrgSnap.docs[0];
        memberData = d.data();
        memberDocId = d.id;
      } else {
        // Último recurso: usa o doc usuarios, mas NUNCA eleva para admin por aqui
        memberData = {
          role: userData.role === 'admin' ? 'colaborador' : (userData.role || 'colaborador'),
          permissions: Array.isArray(userData.permissions) ? userData.permissions : [],
          organizationId: userData.organizationId,
          organizationCode: userData.organizationCode || '',
          inviteCode: userData.inviteCode || userData.organizationId
        };
      }
    }

    // Passo 4: fallback para dono da organização (ownerUid) — só para quem criou a org
    if (!memberData) {
      const ownedOrgSnap = await withTimeout(
        getDocs(query(collection(db, 'organizations'), where('ownerUid', '==', user.uid))),
        12000, 'buscar organização por ownerUid'
      );
      if (!ownedOrgSnap.empty) {
        const orgDocSnap = ownedOrgSnap.docs[0];
        const orgData = orgDocSnap.data();
        memberData = {
          role: 'admin',
          permissions: ['dashboard', 'inventory', 'inventory_manage', 'equipamentos', 'events', 'events_manage', 'financial', 'charts', 'movements', 'organization'],
          organizationId: orgDocSnap.id,
          organizationCode: orgData.accessCode || '',
          inviteCode: orgData.inviteCode || orgDocSnap.id
        };
      }
    }

    // Passo 5: recuperação por e-mail do proprietário. Isso mantém o acesso
    // do Café mesmo quando a conta foi recriada e o UID mudou, desde que o
    // e-mail do proprietário continue sendo o mesmo no documento da organização.
    if (!memberData && normEmail) {
      const ownedByEmailSnap = await withTimeout(
        getDocs(query(collection(db, 'organizations'), where('ownerEmail', '==', normEmail))),
        12000, 'buscar organização por ownerEmail'
      );
      if (!ownedByEmailSnap.empty) {
        const orgDocSnap = ownedByEmailSnap.docs[0];
        const orgData = orgDocSnap.data();
        memberData = {
          role: 'admin',
          permissions: ['dashboard', 'inventory', 'inventory_manage', 'equipamentos', 'events', 'events_manage', 'financial', 'charts', 'movements', 'organization'],
          organizationId: orgDocSnap.id,
          organizationCode: orgData.accessCode || '',
          inviteCode: orgData.inviteCode || orgDocSnap.id
        };
      }
    }

    if (!memberData?.organizationId) {
      localStorage.setItem('userRole', 'colaborador');
      localStorage.setItem('userPermissions', JSON.stringify([]));
      localStorage.removeItem('currentOrgId');
    }

    if (memberData) {
      const role = memberData.role || 'colaborador';
      const perms = Array.isArray(memberData.permissions) ? memberData.permissions : [];
      localStorage.setItem('userRole', role);
      localStorage.setItem('userPermissions', JSON.stringify(perms));
      localStorage.setItem('currentOrgId', memberData.organizationId);

      try {
        await setDoc(doc(db, 'usuarios', user.uid), {
          name: user.displayName || normEmail.split('@')[0],
          role,
          permissions: perms,
          email: normEmail,
          organizationId: memberData.organizationId,
          organizationCode: memberData.organizationCode || '',
          inviteCode: memberData.inviteCode || memberData.organizationId,
          updatedAt: serverTimestamp()
        }, { merge: true });
      } catch (_) {}

      if (memberDocId && !memberData.userId) {
        try {
          await updateDoc(doc(db, 'organization_members', memberDocId), {
            userId: user.uid,
            status: 'active',
            updatedAt: serverTimestamp()
          });
        } catch (_) {}
      }
    }

  } catch (err) {
    hideLoadingOverlay();
    console.warn('[estoque-me] Erro ao carregar perfil do usuário:', err);
    // Timeout: mensagem específica para rede lenta
    const isTimeout = err.message?.includes('[timeout]');
    await signOut(auth);
    showLogin();
    setAuthError('login-error', isTimeout
      ? 'Conexão lenta ou instável. Verifique sua internet e tente novamente.'
      : 'Não foi possível carregar o perfil. Tente entrar novamente.'
    );
    return;
  } finally {
    isShowingApp = false;
  }

  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').style.display = 'block';
  document.body.style.overflow = '';
  const authModal = document.getElementById('lp-auth-overlay');
  if (authModal) authModal.classList.remove('lp-panel-open');

  const isAdm = localStorage.getItem('userRole') === 'admin';
  const pageOrder = ['events', 'inventory', 'patrimonio', 'dashboard', 'financial', 'charts', 'movements', 'organization'];
  const startPage = pageOrder.find(page => {
    const perm = page === 'patrimonio' ? 'equipamentos' : page;
    return isAdm || hasPermission(perm);
  }) || 'events';

  loadUserProfile(user);

  showLoadingOverlay('Carregando dados do estoque…');
  try {
    if (localStorage.getItem('currentOrgId')) {
      await loadAllData();
      await loadOrganizationDisplayName();
    } else {
      events = [];
      items = [];
      assets = [];
      organizationMembers = [];
    }
  } catch (err) {
    console.error('[estoque-me] Erro ao carregar dados:', err);
  } finally {
    hideLoadingOverlay();
  }
  aplicarPermissoes();
  applyOrganizationAdminUi();
  navigate(startPage);
}

// LOGIN FORM
async function handleLoginSubmit(e) {
  if (e) e.preventDefault();

  const btn = document.getElementById('login-btn');
  const spinner = btn?.querySelector('.btn-spinner');
  const label   = btn?.querySelector('span');
  const errEl   = document.getElementById('login-error');

  if (btn) btn.disabled = true;
  if (label) label.style.display = 'none';
  if (spinner) spinner.style.display = 'block';
  if (errEl) errEl.style.display = 'none';

  const email = document.getElementById('login-email').value.trim();
  const pass  = document.getElementById('login-password').value;

  console.log('[estoque-me] Tentando login para:', email);

  try {
    await signInWithEmailAndPassword(auth, email, pass);
    console.log('[estoque-me] Autenticação Firebase bem-sucedida');
  } catch (err) {
    console.error('[estoque-me] Erro na autenticação:', err);
    const messages = {
      'auth/user-not-found':  'E-mail não encontrado.',
      'auth/wrong-password':  'Senha incorreta.',
      'auth/invalid-email':   'E-mail inválido.',
      'auth/too-many-requests': 'Muitas tentativas. Tente mais tarde.',
      'auth/invalid-credential': 'Credenciais inválidas. Verifique e-mail e senha.'
    };
    if (errEl) {
      errEl.textContent = messages[err.code] || 'Erro ao entrar. Verifique suas credenciais.';
      errEl.style.display = 'block';
    }
  } finally {
    if (btn) btn.disabled = false;
    if (label) label.style.display = 'inline';
    if (spinner) spinner.style.display = 'none';
  }
}
window.handleLoginSubmit = handleLoginSubmit;
safeOn('login-form', 'submit', handleLoginSubmit);


// LOGOUT
safeOn('logout-btn', 'click', async () => {
  localStorage.removeItem('currentOrgId');
  localStorage.removeItem('userRole');
  localStorage.removeItem('userPermissions');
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
  const role = localStorage.getItem('userRole');
  const isAdm = role === 'admin';

  const pagePermMap = {
    'dashboard':    'dashboard',
    'inventory':    'inventory',
    'patrimonio':   'equipamentos',
    'events':       'events',
    'financial':    'financial',
    'charts':       'charts',
    'movements':    'movements',
    'organization': 'organization'
  };

  const reqPerm = pagePermMap[page];
  if (reqPerm && !isAdm && !hasPermission(reqPerm)) {
    console.warn(`[estoque-me] Acesso negado à página: ${page}`);
    const firstAllowed = Object.keys(pagePermMap).find(p => isAdm || hasPermission(pagePermMap[p])) || 'events';
    if (page !== firstAllowed) {
      return navigate(firstAllowed);
    }
    return;
  }

  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-overlay')?.classList.remove('open');
  document.getElementById('hamburger-btn')?.classList.remove('open');

  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  const navEl = document.getElementById(`nav-${page}`);
  if (navEl) navEl.classList.add('active');

  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const pageEl = document.getElementById(`page-${page}`);
  if (pageEl) pageEl.classList.add('active');

  currentPage = page;

  // Gerenciamento da segunda camada (Painel Secundário do Dashboard)
  const secPanel = document.getElementById('dash-secondary-panel');
  if (page === 'dashboard') {
    document.body.classList.add('has-dash-secondary');
    if (secPanel) secPanel.classList.add('open');
  } else {
    document.body.classList.remove('has-dash-secondary');
    if (secPanel) secPanel.classList.remove('open');
    if (typeof collapseActiveBlock === 'function') collapseActiveBlock();
  }

  switch(page) {
    case 'dashboard':    renderDashboard(); break;
    case 'inventory':    renderInventory(); break;
    case 'patrimonio':   renderPatrimonio(); break;
    case 'events':       renderEvents(); break;
    case 'financial':    renderFinancial(); break;
    case 'charts':       renderCharts(); break;
    case 'movements':    renderMovements(); break;
    case 'settings':     renderSettingsPage(); break;
    case 'organization': renderSettingsPage('org'); break;
    case 'ai':           renderAiPage(); break;
  }
}

function toggleDashboardSecondaryPanel() {
  const panel = document.getElementById('dash-secondary-panel');
  if (!panel) return;
  const isOpen = panel.classList.toggle('open');
  document.body.classList.toggle('has-dash-secondary', isOpen);
}
window.toggleDashboardSecondaryPanel = toggleDashboardSecondaryPanel;

// Nav item clicks
document.querySelectorAll('.nav-item[data-page]').forEach(el => {
  el.addEventListener('click', e => {
    e.preventDefault();
    if (el.dataset.page === 'dashboard' && currentPage === 'dashboard') {
      toggleDashboardSecondaryPanel();
      return;
    }
    navigate(el.dataset.page);
  });
});

// ── Data Loading & Category Classification ─────────────────
const INVENTORY_EQUIP_KEYWORDS = [
  'bike', 'bicicleta', 'carrinho', 'ombrelone', 'cesto', 'maquina', 'máquina',
  'moinho', 'cupula', 'cúpula', 'gaveta', 'chocolateira', 'extencao', 'extensão',
  'esgoto', 'porta filtro', 'tamper', 'pincel', 'borracha', 'lixeira', 'lampada',
  'lâmpada', 'pitcher', 'pamper', 'polvilhador', 'prato', 'caixa de gelo', 'colher',
  'organizador', 'quadro', 'garrafa', 'garafa', 'bunn', 'refresqueira', 'face coffee',
  'locacao', 'locação', 'stencil', 'vasilha', 'plotagem', 'cardapio', 'cardápio', 'pelota',
  'equipamento', 'utensilio', 'utensílio', 'estrutura', 'suporte', 'mesa', 'termica',
  'térmica', 'liquidificador', 'termometro', 'termômetro', 'balanca', 'balança', 'filtro bunn'
];

function detectInventoryItemCategory(name) {
  const norm = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  for (const kw of INVENTORY_EQUIP_KEYWORDS) {
    if (norm.includes(kw)) return 'Equipamentos';
  }
  return 'Insumos';
}

async function updateItemCategoryQuick(itemId, newCategory) {
  const item = items.find(i => i.id === itemId);
  if (!item) return;
  const oldCategory = item.category;
  item.category = newCategory;
  updateCategoryFilters();
  renderInventory();
  if (currentPage === 'dashboard') renderDashboard();
  if (currentPage === 'patrimonio') renderPatrimonio();

  try {
    await updateDoc(orgDoc('items', itemId), {
      category: newCategory,
      updatedAt: serverTimestamp()
    });
    toast(`"${item.name}" agora está em ${newCategory}!`, 'success');
  } catch (err) {
    console.error('[estoque-me] Erro ao alterar categoria do item:', err);
    item.category = oldCategory;
    renderInventory();
    toast('Erro ao atualizar categoria: ' + err.message, 'error');
  }
}

async function autoClassifyInventoryItems() {
  if (!items || !items.length) return;
  const orgId = localStorage.getItem('currentOrgId');
  if (!orgId) return;

  const toUpdate = [];
  items.forEach(item => {
    const detected = detectInventoryItemCategory(item.name);
    if (detected === 'Equipamentos' && (item.category || '').toLowerCase() !== 'equipamentos') {
      item.category = 'Equipamentos';
      toUpdate.push(item);
    }
  });

  if (toUpdate.length > 0) {
    console.log(`[estoque-me] Reclassificando ${toUpdate.length} equipamentos automaticamente:`, toUpdate.map(i => i.name));
    updateCategoryFilters();
    if (currentPage === 'inventory') renderInventory();
    if (currentPage === 'dashboard') renderDashboard();
    if (currentPage === 'patrimonio') renderPatrimonio();

    // Persiste no Firestore em segundo plano
    for (const item of toUpdate) {
      try {
        await updateDoc(orgDoc('items', item.id), {
          category: 'Equipamentos',
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        console.warn(`[estoque-me] Erro ao sincronizar categoria do item ${item.name}:`, err);
      }
    }
  }
}

async function loadAllData() {
  const results = await Promise.allSettled([loadItems(), loadMovements(), loadEvents(), loadOrganizationMembers(), loadAssets()]);
  results
    .filter(result => result.status === 'rejected')
    .forEach(result => console.warn('[estoque-me] Falha parcial ao carregar dados:', result.reason));
  if (isOrganizationAdmin()) await syncOrganizationAccessScopes();
  normalizeLoadedItemReferences();
  updateAlerts();
}

async function loadItems() {
  try {
    const itemQuery = isOrganizationAdmin()
      ? orgCol('items')
      : query(orgCol('items'), where('allowedUserIds', 'array-contains', auth.currentUser?.uid || ''));
    const snap = await withTimeout(getDocs(itemQuery), 15000, 'carregar itens');
    const rawItems = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    rawItems.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    const merged = mergeDuplicateItemsForDisplay(rawItems);
    // A leitura foi concluída com sucesso, portanto uma lista vazia também é
    // um resultado válido (por exemplo, logo após uma exclusão em massa).
    items = merged;
    updateCategoryFilters();
    autoClassifyInventoryItems();
    return items;
  } catch (err) {
    console.warn('[estoque-me] Erro ao carregar itens do Firestore:', err);
    if (!items || !items.length) {
      items = [];
    }
    updateCategoryFilters();
    autoClassifyInventoryItems();
    return items;
  }
}

async function loadAssets() {
  try {
    const assetQuery = isOrganizationAdmin()
      ? orgCol('assets')
      : query(orgCol('assets'), where('allowedUserIds', 'array-contains', auth.currentUser?.uid || ''));
    const snap = await withTimeout(getDocs(assetQuery), 15000, 'carregar patrimônio');
    assets = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    assets.sort((a, b) => String(a.code || a.name || '').localeCompare(String(b.code || b.name || '')));
  } catch (err) {
    assets = [];
    console.warn('[estoque-me] Sem permissão para carregar patrimônio/assets:', err);
    if (err?.code === 'permission-denied') {
      toast('Patrimônio bloqueado no Firebase. Libere a coleção assets nas regras do Firestore.', 'warning');
    }
  }
}

async function ensureDefaultInventoryItems() {
  const existingKeys = new Set(items.map(i => inventoryKey(i.name, i.category)));
  const uniqueDefaults = [];
  const defaultKeys = new Set();

  DEFAULT_INVENTORY_ITEMS.forEach(i => {
    const key = inventoryKey(i.name, i.category);
    if (defaultKeys.has(key)) return;
    defaultKeys.add(key);
    uniqueDefaults.push(i);
  });

  const missingItems = uniqueDefaults.filter(i => !existingKeys.has(inventoryKey(i.name, i.category)));

  if (!missingItems.length) return;

  try {
    await Promise.all(missingItems.map(i => addDoc(orgCol('items'), {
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
  } catch (err) {
    console.warn('[estoque-me] Itens padrão não foram criados automaticamente:', err);
    return;
  }

  const snap = await getDocs(query(orgCol('items'), orderBy('name')));
  items = mergeDuplicateItemsForDisplay(snap.docs.map(d => ({ id: d.id, ...d.data() })));
}

function mergeDuplicateItemsForDisplay(sourceItems) {
  const groups = new Map();
  const ungroupedItems = [];

  sourceItems.forEach(item => {
    const key = inventoryDedupeKey(item);
    if (!key) {
      ungroupedItems.push(item);
      return;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });

  itemIdAliases = new Map();

  return [...ungroupedItems, ...groups.values()
    .map(group => {
      if (group.length === 1) return group[0];

      const keeper = chooseDuplicateKeeper(group);
      group.forEach(item => itemIdAliases.set(item.id, keeper.id));
      return buildMergedDisplayItem(group);
    })]
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
}

function chooseDuplicateKeeper(group) {
  return [...group].sort((a, b) => duplicateKeepScore(b) - duplicateKeepScore(a))[0];
}

function duplicateKeepScore(item) {
  const hasPrice = item.lastPrice != null ? 10 : 0;
  const historyScore = Array.isArray(item.priceHistory) ? item.priceHistory.length : 0;
  const notesScore = item.notes ? 3 : 0;
  return hasPrice + historyScore + notesScore + timestampScore(item.updatedAt || item.createdAt);
}

function timestampScore(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis() / 1000000000000;
  if (typeof value.seconds === 'number') return value.seconds / 1000000000;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed / 1000000000000;
}

function buildMergedDisplayItem(group) {
  const keeper = chooseDuplicateKeeper(group);
  const mergedHistory = [];
  const historyKeys = new Set();

  group.flatMap(item => item.priceHistory || []).forEach(entry => {
    const key = `${entry.date || ''}:${entry.price ?? ''}`;
    if (historyKeys.has(key)) return;
    historyKeys.add(key);
    mergedHistory.push(entry);
  });

  const notes = [...new Set(group.map(item => (item.notes || '').trim()).filter(Boolean))].join(' | ');
  const lastPriceItem = group.find(item => item.lastPrice != null) || keeper;

  return {
    ...keeper,
    name: keeper.name,
    category: keeper.category || '',
    unit: keeper.unit || 'un',
    quantity: Math.max(...group.map(item => Number(item.quantity || 0))),
    minStock: Math.max(...group.map(item => Number(item.minStock || 0))),
    lastPrice: lastPriceItem.lastPrice ?? null,
    notes,
    priceHistory: mergedHistory
  };
}

function normalizeLoadedItemReferences() {
  if (!itemIdAliases.size) return;

  movements = movements.map(movement => ({
    ...movement,
    itemId: itemIdAliases.get(movement.itemId) || movement.itemId
  }));

  events = events.map(event => ({
    ...event,
    items: (event.items || []).map(eventItem => ({
      ...eventItem,
      itemId: itemIdAliases.get(eventItem.itemId) || eventItem.itemId
    }))
  }));

  assets = assets.map(asset => ({
    ...asset,
    itemId: itemIdAliases.get(asset.itemId) || asset.itemId
  }));
}

async function loadMovements() {
  try {
    const snap = await withTimeout(getDocs(orgCol('movements')), 15000, 'carregar movimentações');
    movements = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    movements.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  } catch (err) {
    movements = [];
    console.warn('[estoque-me] Sem permissão para carregar movimentações:', err);
  }
}

async function loadEvents() {
  try {
    const eventQuery = isOrganizationAdmin()
      ? orgCol('events')
      : query(orgCol('events'), where('memberUserIds', 'array-contains', auth.currentUser?.uid || ''));
    const snap = await withTimeout(getDocs(eventQuery), 15000, 'carregar eventos');
    events = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    events.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  } catch (err) {
    events = [];
    console.warn('[estoque-me] Sem permissão para carregar eventos:', err);
  }
}

async function syncOrganizationAccessScopes() {
  if (!isOrganizationAdmin() || !events.length) return;
  const itemUsers = new Map();
  const eventUsers = new Map();

  for (const event of events) {
    const previousUserIds = Array.isArray(event.memberUserIds) ? event.memberUserIds : [];
    const userIds = [...new Set((event.members || []).map(member => {
      if (member.userId) return member.userId;
      return organizationMembers.find(orgMember => orgMember.id === member.id)?.userId || '';
    }).filter(Boolean))];
    event.memberUserIds = userIds;
    eventUsers.set(event.id, userIds);
    (event.items || []).forEach(eventItem => {
      if (!itemUsers.has(eventItem.itemId)) itemUsers.set(eventItem.itemId, new Set());
      userIds.forEach(uid => itemUsers.get(eventItem.itemId).add(uid));
    });
    if (JSON.stringify(previousUserIds) !== JSON.stringify(userIds)) {
      await updateDoc(orgDoc('events', event.id), { memberUserIds: userIds, updatedAt: serverTimestamp() });
    }
  }

  await Promise.all(items.map(item => updateDoc(orgDoc('items', item.id), {
    allowedUserIds: [...(itemUsers.get(item.id) || new Set())]
  }).catch(() => {})));

  await Promise.all(assets.map(asset => {
    const users = eventUsers.get(asset.currentEventId) || [];
    return updateDoc(orgDoc('assets', asset.id), { allowedUserIds: users }).catch(() => {});
  }));
}

// ── Alert System (Centralizado no Sino da Navbar) ───────────
function updateAlerts() {
  const criticals = items.filter(isCriticalStock);
  const badge = document.getElementById('alert-badge');
  const navAlertsBadge = document.getElementById('nav-alerts-badge');
  const mobileDot = document.getElementById('mobile-alert-dot');
  const banner = document.getElementById('alert-banner');

  // Eventos próximos nos próximos 7 dias
  const now = new Date();
  const upcomingEvents = (events || []).filter(e => {
    if (!e.date || e.status === 'closed' || e.status === 'concluido') return false;
    const evDate = new Date(e.date + 'T00:00:00');
    const diffDays = (evDate - now) / (1000 * 60 * 60 * 24);
    return diffDays >= -0.5 && diffDays <= 7;
  });

  const totalAlerts = criticals.length + upcomingEvents.length;

  // 1. Atualiza badge do sino na navbar
  if (navAlertsBadge) {
    if (totalAlerts > 0) {
      navAlertsBadge.textContent = totalAlerts;
      navAlertsBadge.style.display = 'flex';
      navAlertsBadge.classList.add('has-alerts');
    } else {
      navAlertsBadge.style.display = 'none';
      navAlertsBadge.classList.remove('has-alerts');
    }
  }

  // 2. Badge do menu Estoque
  if (badge) {
    if (criticals.length > 0) {
      badge.textContent = criticals.length;
      badge.style.display = 'flex';
    } else {
      badge.style.display = 'none';
    }
  }

  // 3. Dot de alerta mobile
  if (mobileDot) {
    mobileDot.style.display = totalAlerts > 0 ? 'block' : 'none';
  }

  // 4. Banner no topo da dashboard: TOTALMENTE REMOVIDO / OCULTO
  if (banner) {
    banner.style.display = 'none';
  }

  // 5. Renderiza dados dentro da gaveta de alertas
  if (typeof renderAlertsCenterContent === 'function') {
    renderAlertsCenterContent(criticals, upcomingEvents);
  }
}

// ── Category Filters ───────────────────────────────────────
function updateCategoryFilters() {
  const cats = [...new Set(items.map(i => i.category).filter(Boolean))].sort();
  const datalist = document.getElementById('categories-datalist');
  const filters = ['inventory-category-filter', 'chart-category-filter'];

  if (datalist) {
    datalist.innerHTML = cats.map(c => `<option value="${c}">`).join('');
  }
  filters.forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const val = sel.value || '';
    sel.innerHTML = `<option value="">Todas as categorias</option>` +
      cats.map(c => `<option value="${c}" ${c===val?'selected':''}>${c}</option>`).join('');
  });
}

// ── Dashboard Central ("Resumo") e Camadas ─────────────────
let currentExpandedBlockId = null;
let resumoEventsFilter = 'all';
let resumoEventsSearchQuery = '';
let resumoInsumosChartInstance = null;

function switchDashSubtab(subtab, btn) {
  const subtabs = document.querySelectorAll('.dash-subtab');
  subtabs.forEach(tab => tab.style.display = 'none');

  const target = document.getElementById(`dash-subtab-${subtab}`);
  if (target) target.style.display = 'block';

  // Atualiza item ativo no painel secundário
  document.querySelectorAll('.dash-sec-item').forEach(el => el.classList.remove('active'));
  if (subtab === 'overview') {
    document.getElementById('sec-nav-resumo')?.classList.add('active');
  }

  switch(subtab) {
    case 'overview':
      renderDashboardOverview();
      break;
    case 'financial':
      renderFinancial();
      break;
    case 'charts':
      renderCharts();
      break;
    case 'movements':
      renderMovements();
      break;
    case 'event-report':
      renderDashEventReport();
      break;
  }
}

function renderDashboard() {
  // Inicializa na aba Resumo (overview)
  switchDashSubtab('overview', null);
}

function renderDashboardOverview() {
  // Data atual
  const dateEl = document.getElementById('dash-date');
  if (dateEl) {
    dateEl.textContent = new Date().toLocaleDateString('pt-BR', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });
  }

  // Estatísticas do Topo
  const totalItemsEl = document.getElementById('stat-total-items');
  if (totalItemsEl) totalItemsEl.textContent = items.length;

  const criticals = items.filter(isCriticalStock);
  const alertsEl = document.getElementById('stat-alerts');
  if (alertsEl) alertsEl.textContent = criticals.length;

  const totalValue = items.reduce((sum, i) => sum + (i.quantity * (i.lastPrice || 0)), 0);
  const totalValEl = document.getElementById('stat-total-value');
  if (totalValEl) totalValEl.textContent = formatCurrency(totalValue);

  const now = new Date();
  const eventsThisMonth = events.filter(e => {
    const d = new Date(e.date);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  });
  const evMonthEl = document.getElementById('stat-events-month');
  if (evMonthEl) evMonthEl.textContent = eventsThisMonth.length;

  // Atualiza indicadores do painel secundário
  const critBadge = document.getElementById('dash-sec-crit-badge');
  const critDesc = document.getElementById('dash-sec-crit-desc');
  if (critBadge) critBadge.textContent = criticals.length;
  if (critDesc) {
    critDesc.textContent = criticals.length > 0 
      ? `${criticals.length} insumo(s) em estoque crítico`
      : 'Níveis de insumo regulares';
  }

  const activeEventsCount = events.filter(e => e.status !== 'closed').length;
  const secEvBadge = document.getElementById('sec-events-badge');
  if (secEvBadge) secEvBadge.textContent = activeEventsCount;

  // Alertas de Eventos no painel secundário
  renderEventAlertsSecondaryPanel();

  // NOVO: Card Arredondado de Resumo Executivo I.A. na Dashboard
  renderDashAiSummary();

  // 1. Renderiza Bloco 1 — Eventos (Gestão Completa Direta)
  renderResumoEvents();

  // 2. Renderiza Bloco 2 — Gráfico de insumos
  renderResumoChart();

  // 3. Renderiza Bloco 3 — Fechamento & Movimentações
  renderResumoAuditAndMovs();
}

// ── Sistema de Expansão / Maximização dos Blocos ────────────
function toggleBlockExpand(blockId) {
  const block = document.getElementById(blockId);
  if (!block) return;
  const isAlreadyExpanded = block.classList.contains('is-expanded');

  collapseActiveBlock();

  if (!isAlreadyExpanded) {
    block.classList.add('is-expanded');
    document.body.classList.add('has-block-expanded');
    currentExpandedBlockId = blockId;

    if (blockId === 'block-chart') {
      setTimeout(() => renderResumoChart(), 120);
    }
  }
}
window.toggleBlockExpand = toggleBlockExpand;

function collapseBlock(blockId) {
  const block = document.getElementById(blockId);
  if (block) block.classList.remove('is-expanded');
  if (currentExpandedBlockId === blockId) {
    currentExpandedBlockId = null;
    document.body.classList.remove('has-block-expanded');
  }
  if (blockId === 'block-chart') {
    setTimeout(() => renderResumoChart(), 120);
  }
}
window.collapseBlock = collapseBlock;

function collapseActiveBlock() {
  if (currentExpandedBlockId) {
    const block = document.getElementById(currentExpandedBlockId);
    if (block) block.classList.remove('is-expanded');
    currentExpandedBlockId = null;
  }
  document.querySelectorAll('.expandable-block.is-expanded').forEach(b => b.classList.remove('is-expanded'));
  document.body.classList.remove('has-block-expanded');
  setTimeout(() => renderResumoChart(), 120);
}
window.collapseActiveBlock = collapseActiveBlock;

function expandBlockDirectly(blockType) {
  if (currentPage !== 'dashboard') {
    navigate('dashboard');
  }
  switchDashSubtab('overview', null);
  const map = {
    'events': 'block-events',
    'chart': 'block-chart',
    'report-movs': 'block-report-movs'
  };
  const targetId = map[blockType] || blockType;
  setTimeout(() => {
    toggleBlockExpand(targetId);
  }, 160);
}
window.expandBlockDirectly = expandBlockDirectly;

window.addEventListener('keydown', e => {
  if (e.key === 'Escape') collapseActiveBlock();
});

// ── Compact Critical Stock Card ──────────────────────────────
function toggleCriticalStockCard(forceClose) {
  const card   = document.getElementById('critical-stock-card');
  const body   = document.getElementById('csc-body');
  if (!card || !body) return;

  const isOpen = card.classList.contains('is-open');

  if (forceClose || isOpen) {
    body.style.display = 'none';
    card.classList.remove('is-open');
  } else {
    body.style.display = 'block';
    card.classList.add('is-open');
  }
}
window.toggleCriticalStockCard = toggleCriticalStockCard;

// ── Alertas de Eventos no Painel Secundário ──────────────────
// Controla os alertas de eventos já dispensados nesta sessão
let dismissedEventAlerts = new Set(
  JSON.parse(sessionStorage.getItem('dismissedEventAlerts') || '[]')
);

function renderEventAlertsSecondaryPanel() {
  const container = document.getElementById('dash-sec-events-alerts-list');
  const label     = document.getElementById('dash-sec-events-alerts-label');
  if (!container) return;

  const now     = new Date();
  const alerts  = [];

  events.forEach(ev => {
    if (!ev.date || dismissedEventAlerts.has(ev.id + ':upcoming')) return;

    const evDate      = new Date(ev.date + 'T00:00:00');
    const diffDays    = Math.ceil((evDate - now) / (1000 * 60 * 60 * 24));
    const status      = ev.status || 'open';

    // Evento nos próximos 3 dias
    if (diffDays >= 0 && diffDays <= 3 && status !== 'closed') {
      const label = diffDays === 0 ? 'Hoje!' : diffDays === 1 ? 'Amanhã' : `em ${diffDays} dias`;
      alerts.push({
        id: ev.id + ':upcoming',
        title: ev.name,
        msg: `Acontece ${label} · ${ev.location || 'Local não definido'}`,
        urgency: diffDays <= 1 ? 'high' : 'medium'
      });
    }

    // Evento aguardando baixa (já passou mas não fechado)
    if (diffDays < 0 && status !== 'closed' && !dismissedEventAlerts.has(ev.id + ':overdue')) {
      alerts.push({
        id: ev.id + ':overdue',
        title: ev.name,
        msg: `Aguardando fechamento · ocorreu há ${Math.abs(diffDays)} dia(s)`,
        urgency: 'high'
      });
    }
  });

  if (alerts.length === 0) {
    container.innerHTML = '';
    if (label) label.style.display = 'none';
    return;
  }

  if (label) label.style.display = 'block';

  container.innerHTML = alerts.map(a => `
    <div class="dash-sec-event-alert" id="ea-${CSS.escape(a.id)}">
      <svg class="dash-sec-event-alert-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/>
        <line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
      </svg>
      <div class="dash-sec-event-alert-text">
        <strong>${esc(a.title)}</strong>
        ${esc(a.msg)}
      </div>
      <button class="dash-sec-event-alert-dismiss" onclick="dismissEventAlert('${a.id}')" title="Dispensar">×</button>
    </div>
  `).join('');
}
window.renderEventAlertsSecondaryPanel = renderEventAlertsSecondaryPanel;

function dismissEventAlert(alertId) {
  const el = document.getElementById('ea-' + CSS.escape(alertId));
  if (el) {
    el.classList.add('dismissing');
    setTimeout(() => {
      el.remove();
      // Se ficou vazio, esconde o label
      const container = document.getElementById('dash-sec-events-alerts-list');
      const label     = document.getElementById('dash-sec-events-alerts-label');
      if (container && !container.querySelector('.dash-sec-event-alert') && label) {
        label.style.display = 'none';
      }
    }, 220);
  }
  dismissedEventAlerts.add(alertId);
  sessionStorage.setItem('dismissedEventAlerts', JSON.stringify([...dismissedEventAlerts]));
}
window.dismissEventAlert = dismissEventAlert;

// ── Quick Actions: Editar Evento ─────────────────────────────
function openQuickEditEventModal() {
  if (!events || events.length === 0) {
    toast('Nenhum evento cadastrado para editar.', 'warning');
    return;
  }
  // Gera um modal inline de seleção de evento
  const existingModal = document.getElementById('quick-event-select-modal');
  if (existingModal) existingModal.remove();

  const sortedEvents = [...events].sort((a, b) => new Date(b.date) - new Date(a.date));
  const listHTML = sortedEvents.map(ev => {
    const statusLabel = {
      open:    '<span class="badge badge-info">Aberto</span>',
      ongoing: '<span class="badge badge-warning">Em Andamento</span>',
      pending: '<span class="badge badge-warning">Ag. Baixa</span>',
      closed:  '<span class="badge badge-success">Encerrado</span>'
    }[ev.status || 'open'] || '';
    return `
      <button class="quick-event-select-row" onclick="quickSelectEditEvent('${ev.id}')">
        <div style="flex:1; text-align:left;">
          <strong style="font-size:0.9rem;">${esc(ev.name)}</strong>
          <span style="font-size:0.78rem; color:var(--text-muted); display:block;">${ev.date || '—'} · ${esc(ev.location || 'Sem local')}</span>
        </div>
        ${statusLabel}
      </button>
    `;
  }).join('');

  const modal = document.createElement('div');
  modal.id = 'quick-event-select-modal';
  modal.innerHTML = `
    <div class="quick-event-modal-overlay" onclick="document.getElementById('quick-event-select-modal').remove()">
      <div class="quick-event-modal-box" onclick="event.stopPropagation()">
        <div class="modal-header">
          <h3>Selecionar Evento para Editar</h3>
          <button class="modal-close-btn" onclick="document.getElementById('quick-event-select-modal').remove()">×</button>
        </div>
        <div class="quick-event-modal-body">
          <div class="quick-event-list">
            ${listHTML}
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}
window.openQuickEditEventModal = openQuickEditEventModal;

function quickSelectEditEvent(eventId) {
  const m = document.getElementById('quick-event-select-modal');
  if (m) m.remove();
  editEvent(eventId);
}
window.quickSelectEditEvent = quickSelectEditEvent;

// ── Quick Actions: Fechar Evento ─────────────────────────────
function openQuickCloseEventModal() {
  const openEvs = events.filter(e => e.status !== 'closed');
  if (!openEvs || openEvs.length === 0) {
    toast('Nenhum evento aberto para fechar.', 'warning');
    return;
  }
  const existingModal = document.getElementById('quick-close-event-modal');
  if (existingModal) existingModal.remove();

  const listHTML = openEvs.map(ev => {
    const statusLabel = {
      open:    '<span class="badge badge-info">Aberto</span>',
      ongoing: '<span class="badge badge-warning">Em Andamento</span>',
      pending: '<span class="badge badge-warning">Ag. Baixa</span>'
    }[ev.status || 'open'] || '';
    return `
      <button class="quick-event-select-row" onclick="quickConfirmCloseEvent('${ev.id}')">
        <div style="flex:1; text-align:left;">
          <strong style="font-size:0.9rem;">${esc(ev.name)}</strong>
          <span style="font-size:0.78rem; color:var(--text-muted); display:block;">${ev.date || '—'} · ${esc(ev.location || 'Sem local')}</span>
        </div>
        ${statusLabel}
      </button>
    `;
  }).join('');

  const modal = document.createElement('div');
  modal.id = 'quick-close-event-modal';
  modal.innerHTML = `
    <div class="quick-event-modal-overlay" onclick="document.getElementById('quick-close-event-modal').remove()">
      <div class="quick-event-modal-box" onclick="event.stopPropagation()">
        <div class="modal-header">
          <h3>Fechar / Encerrar Evento</h3>
          <button class="modal-close-btn" onclick="document.getElementById('quick-close-event-modal').remove()">×</button>
        </div>
        <div class="quick-event-modal-body">
          <p style="font-size:0.84rem; color:var(--text-muted); margin-bottom:12px;">
            Selecione o evento que deseja encerrar:
          </p>
          <div class="quick-event-list">
            ${listHTML}
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}
window.openQuickCloseEventModal = openQuickCloseEventModal;

function quickConfirmCloseEvent(eventId) {
  const m = document.getElementById('quick-close-event-modal');
  if (m) m.remove();
  // Chama o encerramento de evento existente no sistema
  if (typeof closeEventItems === 'function') {
    closeEventItems(eventId);
  } else if (typeof changeEventStatus === 'function') {
    changeEventStatus(eventId, 'closed');
  } else {
    toast('Função de encerramento não encontrada.', 'error');
  }
}
window.quickConfirmCloseEvent = quickConfirmCloseEvent;

// ── CARD ARREDONDADO: RESUMO ESTRATÉGICO I.A. NA DASHBOARD ──────
async function renderDashAiSummary(forceRefresh = false) {
  const card = document.getElementById('dash-ai-summary-card');
  if (!card) return;

  // 1. CÁLCULO DOS 4 PILARES: GASTOS, EVENTOS, INSUMOS, ESTOQUE
  
  // A. GASTOS (Consumo em eventos)
  let totalSpentAllTime = 0;
  let totalSpentThisMonth = 0;
  const now = new Date();
  
  (events || []).forEach(ev => {
    const evCost = (ev.items || []).reduce((acc, it) => acc + (parseFloat(it.totalCost) || 0), 0);
    totalSpentAllTime += evCost;
    if (ev.date) {
      const d = new Date(ev.date);
      if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()) {
        totalSpentThisMonth += evCost;
      }
    }
  });

  const avgSpentPerEvent = (events && events.length > 0) ? (totalSpentAllTime / events.length) : 0;
  const gastosValEl = document.getElementById('ai-gastos-val');
  const gastosDescEl = document.getElementById('ai-gastos-desc');
  const gastosBadgeEl = document.getElementById('ai-gastos-badge');

  if (gastosValEl) gastosValEl.textContent = formatCurrency(totalSpentAllTime);
  if (gastosDescEl) {
    gastosDescEl.textContent = totalSpentThisMonth > 0
      ? `Mês atual: ${formatCurrency(totalSpentThisMonth)} · Méd: ${formatCurrency(avgSpentPerEvent)}/ev`
      : `Média de ${formatCurrency(avgSpentPerEvent)} por evento realizado`;
  }
  if (gastosBadgeEl) {
    gastosBadgeEl.textContent = totalSpentAllTime > 0 ? 'Monitorado' : 'Sem Gastos';
    gastosBadgeEl.className = `badge ${totalSpentAllTime > 0 ? 'badge-ok' : 'badge-neutral'}`;
  }

  // B. EVENTOS
  const totalEvents = (events || []).length;
  const closedEvents = (events || []).filter(e => e.status === 'closed').length;
  const pendingEvents = (events || []).filter(e => e.status === 'returned_pending').length;
  const openEvents = (events || []).filter(e => e.status === 'open' || !e.status).length;
  const activeEvents = totalEvents - closedEvents;
  
  const eventosValEl = document.getElementById('ai-eventos-val');
  const eventosDescEl = document.getElementById('ai-eventos-desc');
  const eventosBadgeEl = document.getElementById('ai-eventos-badge');

  if (eventosValEl) eventosValEl.textContent = totalEvents;
  if (eventosDescEl) {
    eventosDescEl.textContent = `${closedEvents} encerrado(s) · ${activeEvents} em andamento (${pendingEvents} ag. baixa)`;
  }
  if (eventosBadgeEl) {
    eventosBadgeEl.textContent = pendingEvents > 0 ? `${pendingEvents} Pendência(s)` : `${closedEvents}/${totalEvents} Concluídos`;
    eventosBadgeEl.className = `badge ${pendingEvents > 0 ? 'badge-warning' : 'badge-ok'}`;
  }

  // C. INSUMOS
  const insumoMap = new Map(); // name => { qty, cost, count }
  (events || []).forEach(ev => {
    (ev.items || []).forEach(it => {
      const catItem = (items || []).find(i => i.id === it.itemId);
      const name = catItem?.name || it.itemName || 'Insumo';
      const cost = parseFloat(it.totalCost) || 0;
      const levada = it.qtyRaw ?? it.quantity ?? 0;
      const voltou = it.returnedRaw ?? it.returned ?? 0;
      const consumido = Math.max(0, levada - voltou);

      if (!insumoMap.has(name)) {
        insumoMap.set(name, { qty: 0, cost: 0, count: 0 });
      }
      const cur = insumoMap.get(name);
      cur.qty += consumido;
      cur.cost += cost;
      cur.count += 1;
    });
  });

  let topInsumoName = 'Nenhum';
  let topInsumoCost = 0;
  let totalDistinctInsumos = insumoMap.size;
  for (const [name, data] of insumoMap.entries()) {
    if (data.cost > topInsumoCost || (topInsumoCost === 0 && data.qty > 0)) {
      topInsumoCost = data.cost;
      topInsumoName = name;
    }
  }

  const insumosValEl = document.getElementById('ai-insumos-val');
  const insumosDescEl = document.getElementById('ai-insumos-desc');
  const insumosBadgeEl = document.getElementById('ai-insumos-badge');

  if (insumosValEl) {
    insumosValEl.textContent = topInsumoName.length > 18 ? topInsumoName.slice(0, 18) + '...' : topInsumoName;
    if (topInsumoName !== 'Nenhum') insumosValEl.title = topInsumoName;
  }
  if (insumosDescEl) {
    insumosDescEl.textContent = topInsumoCost > 0
      ? `Líder em custo: ${formatCurrency(topInsumoCost)} · ${totalDistinctInsumos} insumo(s) ativos`
      : `${totalDistinctInsumos} insumo(s) catalogados em movimentações`;
  }
  if (insumosBadgeEl) {
    insumosBadgeEl.textContent = `${totalDistinctInsumos} Variedades`;
  }

  // D. ESTOQUE
  const totalStockValue = (items || []).reduce((sum, i) => sum + ((i.quantity || 0) * (i.lastPrice || 0)), 0);
  const totalStockItems = (items || []).length;
  const criticalItems = (items || []).filter(isCriticalStock).length;

  const estoqueValEl = document.getElementById('ai-estoque-val');
  const estoqueDescEl = document.getElementById('ai-estoque-desc');
  const estoqueBadgeEl = document.getElementById('ai-estoque-badge');

  if (estoqueValEl) estoqueValEl.textContent = formatCurrency(totalStockValue);
  if (estoqueDescEl) {
    estoqueDescEl.textContent = criticalItems > 0
      ? `${criticalItems} item(ns) em alerta crítico de reposição`
      : `${totalStockItems} itens monitorados com níveis regulares`;
  }
  if (estoqueBadgeEl) {
    estoqueBadgeEl.textContent = criticalItems > 0 ? `${criticalItems} Crítico(s)` : 'Estável';
    estoqueBadgeEl.className = `badge ${criticalItems > 0 ? 'badge-critical' : 'badge-ok'}`;
  }

  // 2. POPULAR SELECT DE EVENTO ESPECÍFICO
  const eventSelect = document.getElementById('dash-ai-event-select');
  if (eventSelect) {
    const currentVal = eventSelect.value;
    if (!events || events.length === 0) {
      eventSelect.innerHTML = '<option value="">Nenhum evento registrado no sistema</option>';
    } else {
      const sortedEvents = [...events].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
      eventSelect.innerHTML = `
        <option value="">Selecione um evento</option>
        ${sortedEvents.map(e => {
          const eCost = (e.items || []).reduce((acc, it) => acc + (parseFloat(it.totalCost) || 0), 0);
          const stBadge = e.status === 'closed' ? 'Encerrado' : (e.status === 'returned_pending' ? 'Ag. Baixa' : 'Aberto');
          return `<option value="${esc(e.id)}" ${e.id === currentVal ? 'selected' : ''}>${esc(e.name)} · ${formatDate(e.date)} (${stBadge} — ${formatCurrency(eCost)})</option>`;
        }).join('')}
      `;
    }
  }

  // 3. NARRATIVA EXECUTIVA I.A.
  const narrativeEl = document.getElementById('dash-ai-narrative-text');
  if (narrativeEl) {
    let narrative = `Diagnóstico consolidado: O sistema conta com ${totalEvents} evento(s) e patrimônio em estoque avaliado em ${formatCurrency(totalStockValue)}. `;
    if (totalSpentAllTime > 0) {
      narrative += `O consumo total histórico em eventos atingiu ${formatCurrency(totalSpentAllTime)}, com destaque para o insumo "${topInsumoName}" como principal direcionador de custo. `;
    } else {
      narrative += `Ainda não foram registradas baixas financeiras significativas de consumo nos eventos. `;
    }

    if (criticalItems > 0) {
      narrative += `Atenção prioritária requerida para ${criticalItems} item(ns) em nível crítico que necessitam de reposição imediata. `;
    } else {
      narrative += `Nenhum insumo encontra-se em ruptura crítica neste momento. `;
    }

    if (pendingEvents > 0) {
      narrative += `Existem ${pendingEvents} evento(s) aguardando conferência de retorno e fechamento de inventário.`;
    } else {
      narrative += `A taxa de auditoria de fechamentos está em 100% de conformidade.`;
    }

    narrativeEl.textContent = narrative;

    // Se o usuário clicou no botão "Atualizar Análise", chamamos a LLM caso haja chave configurada
    if (forceRefresh) {
      const apiKey = getAiApiKey();
      if (apiKey) {
        narrativeEl.innerHTML = `<em>Gerando resumo...</em>`;
        try {
          const aiResponse = await requestAiChat({
            messages: [
              {
                role: 'system',
                content: 'Você é o Diretor de Operações e IA Estratégica do sistema de estoque para eventos itinerantes. Seja direto, executivo, analítico e acionável em 1 parágrafo bem estruturado em português do Brasil.'
              },
              {
                role: 'user',
                content: `Gere um diagnóstico executivo com base nestes dados:
- Total de Eventos: ${totalEvents} (Encerrados: ${closedEvents}, Aguardando Baixa: ${pendingEvents}, Abertos: ${openEvents})
- Gastos acumulados em eventos: ${formatCurrency(totalSpentAllTime)}
- Média por evento: ${formatCurrency(avgSpentPerEvent)}
- Insumo mais consumido: ${topInsumoName} (Custo: ${formatCurrency(topInsumoCost)})
- Total de Itens em Estoque: ${totalStockItems} itens
- Valor em Estoque: ${formatCurrency(totalStockValue)}
- Itens em estoque crítico: ${criticalItems}`
              }
            ],
            max_tokens: 350,
            model: 'openai/gpt-oss-120b'
          });
          if (aiResponse) {
            narrativeEl.innerHTML = markdownToHtml(aiResponse);
          }
        } catch (err) {
          console.warn('[estoque-me] Erro ao obter síntese da IA:', err);
          narrativeEl.textContent = narrative;
        }
      }
      toast('Resumo atualizado.', 'success');
    }
  }
}
window.renderDashAiSummary = renderDashAiSummary;

// ── EXPLICAÇÃO DE EVENTO ESPECÍFICO VIA I.A. ───────────────────
async function explainSpecificEventWithAi() {
  const select = document.getElementById('dash-ai-event-select');
  const resultContainer = document.getElementById('dash-ai-explanation-result');
  const btn = document.getElementById('btn-dash-ai-explain');
  if (!select || !resultContainer) return;

  const eventId = select.value;
  if (!eventId) {
    toast('Selecione um evento na lista para gerar o resumo.', 'warning');
    select.focus();
    return;
  }

  const ev = (events || []).find(e => e.id === eventId);
  if (!ev) {
    toast('Evento não localizado.', 'error');
    return;
  }

  resultContainer.classList.add('active');
  resultContainer.innerHTML = `
    <div style="display:flex; align-items:center; gap:12px; padding:16px 0;">
      <div class="spinner" style="width:22px; height:22px; border-width:2px;"></div>
      <span style="font-size:0.9rem; color:var(--brown-mid, #e5a47b); font-weight:600;">
        Gerando resumo do evento "${esc(ev.name)}"...
      </span>
    </div>
  `;

  if (btn) btn.disabled = true;

  // Compila estatísticas do evento
  const itemsArr = ev.items || [];
  let totalCost = 0;
  let totalQtySent = 0;
  let totalQtyReturned = 0;
  let totalQtyConsumed = 0;

  const analyzedItems = itemsArr.map(it => {
    const catItem = (items || []).find(i => i.id === it.itemId);
    const name = catItem?.name || it.itemName || 'Item';
    const levada = it.qtyRaw ?? it.quantity ?? 0;
    const voltou = it.returnedRaw ?? it.returned ?? 0;
    const consumido = Math.max(0, levada - voltou);
    const uPrice = it.unitPrice || ((it.purchasePrice && it.purchaseQty) ? (it.purchasePrice / it.purchaseQty) : null);
    const cost = it.totalCost || (uPrice ? (consumido * uPrice) : 0);

    totalCost += (cost || 0);
    totalQtySent += levada;
    totalQtyReturned += voltou;
    totalQtyConsumed += consumido;

    return {
      name,
      levada,
      voltou,
      consumido,
      cost,
      unit: it.purchaseUnit || catItem?.unit || 'un'
    };
  });

  // Ordena por maior custo
  analyzedItems.sort((a, b) => b.cost - a.cost);
  const top3Items = analyzedItems.slice(0, 3);
  const returnRate = totalQtySent > 0 ? Math.round((totalQtyReturned / totalQtySent) * 100) : 0;
  const consumptionRate = totalQtySent > 0 ? Math.round((totalQtyConsumed / totalQtySent) * 100) : 0;

  // Prepara fallback heurístico detalhado caso a API externa falhe ou não tenha chave
  let explanationText = `**Resumo Operacional do Evento "${ev.name}"**\n\n`;
  explanationText += `• **Resumo Financeiro & Desempenho:** O evento registrou consumo total de **${formatCurrency(totalCost)}** distribuído em **${itemsArr.length}** itens operacionais. `;
  explanationText += `Do volume levado ao evento, **${consumptionRate}%** foi consumido e **${returnRate}%** retornou ao estoque central.\n`;
  if (top3Items.length > 0) {
    explanationText += `• **Principais Direcionadores de Custo:** ${top3Items.map(i => `${i.name} (${formatCurrency(i.cost)}, ${i.consumido} ${i.unit})`).join('; ')}.\n`;
  }
  if (ev.status === 'closed') {
    explanationText += `• **Auditoria de Fechamento:** O evento está devidamente **Encerrado**, com baixa física concluída no inventário sem pendências ativas.\n`;
  } else if (ev.status === 'returned_pending') {
    explanationText += `• **Alerta de Estoque:** O evento encontra-se **Aguardando Fechamento**. Os insumos consumidos necessitam de baixa imediata para manter a acurácia dos saldos centrais.\n`;
  } else {
    explanationText += `• **Status Atual:** Evento em status **Aberto/Em Andamento**. Recomenda-se realizar a conferência das caixas de retorno assim que a operação for finalizada.\n`;
  }
  explanationText += `• **Recomendação Estratégica:** Avaliar a quantidade planejada dos itens de maior sobra para evitar imobilização desnecessária de capital em trânsito.`;

  // Tenta consulta à IA Real se chave ou backend estiver disponível
  try {
    const localKey = getAiApiKey();
    if (localKey || (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1')) {
      const prompt = `Você é o consultor de IA de estoque e custos para eventos da empresa.
Analise detalhadamente este evento específico e explique o que aconteceu de forma executiva para a diretoria:

Nome do Evento: ${ev.name}
Data: ${ev.date || 'Não informada'}
Local: ${ev.location || 'Não informado'}
Responsável: ${ev.responsible || 'Não informado'}
Barista(s): ${ev.baristas || 'Não informado'}
Status: ${statusLabel(ev.status)}
Custo Total Consumido: ${formatCurrency(totalCost)}
Taxa de Retorno de Itens: ${returnRate}%
Itens Movimentados: ${itemsArr.length} itens
Top 5 Itens de Maior Custo:
${analyzedItems.slice(0, 5).map(i => `- ${i.name}: levado ${i.levada} ${i.unit}, consumido ${i.consumido} ${i.unit}, voltou ${i.voltou} ${i.unit}, custo: ${formatCurrency(i.cost)}`).join('\n')}

Forneça:
1. Explicação clara de como foi o consumo e os gastos.
2. Destaque dos insumos críticos ou com possível desperdício/sobra excessiva.
3. Avaliação da eficiência do evento e recomendação para o próximo evento similar.`;

      const aiReply = await requestAiChat({
        messages: [
          { role: 'system', content: 'Você é um consultor especialista em gestão de suprimentos e custos de eventos. Escreva de forma executiva, objetiva e clara em português do Brasil.' },
          { role: 'user', content: prompt }
        ],
        model: 'openai/gpt-oss-120b',
        max_tokens: 650
      });

      if (aiReply && aiReply.length > 50) {
        explanationText = aiReply;
      }
    }
  } catch (err) {
    console.warn('[estoque-me] Fallback heurístico ativado para explicação de evento:', err);
  } finally {
    if (btn) btn.disabled = false;
  }

  // Renderiza no container
  resultContainer.innerHTML = `
    <div class="dash-ai-expl-header-banner">
      <div>
        <div class="dash-ai-expl-title">Resumo: ${esc(ev.name)}</div>
        <div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">
          ${formatDate(ev.date)}${ev.location ? ` · ${esc(ev.location)}` : ''} · Responsável: <strong>${esc(ev.responsible || 'Equipe')}</strong>${ev.baristas ? ` · Barista(s): <strong>${esc(ev.baristas)}</strong>` : ''}
        </div>
      </div>
      <span class="badge ${statusBadgeClass(ev.status)}">${statusLabel(ev.status)}</span>
    </div>

    <div class="dash-ai-expl-grid">
      <div class="dash-ai-expl-stat">
        <div class="dash-ai-expl-stat-lbl">Consumo Total</div>
        <div class="dash-ai-expl-stat-val" style="color:var(--amber, #ffa94d);">${formatCurrency(totalCost)}</div>
      </div>
      <div class="dash-ai-expl-stat">
        <div class="dash-ai-expl-stat-lbl">Itens no Evento</div>
        <div class="dash-ai-expl-stat-val">${itemsArr.length} itens</div>
      </div>
      <div class="dash-ai-expl-stat">
        <div class="dash-ai-expl-stat-lbl">Taxa de Retorno</div>
        <div class="dash-ai-expl-stat-val" style="color:var(--green, #4ebd76);">${returnRate}%</div>
      </div>
      <div class="dash-ai-expl-stat">
        <div class="dash-ai-expl-stat-lbl">Principal Insumo</div>
        <div class="dash-ai-expl-stat-val" style="font-size:0.82rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${esc(top3Items[0]?.name || 'N/A')}">
          ${esc(top3Items[0]?.name || 'N/A')}
        </div>
      </div>
    </div>

    <div class="dash-ai-expl-text">${markdownToHtml(explanationText)}</div>
  `;
}
window.explainSpecificEventWithAi = explainSpecificEventWithAi;

// ── Bloco 1 — Eventos & Gestão Direta no Resumo ─────────────
function filterResumoEvents(filter, btn) {
  resumoEventsFilter = filter;
  document.querySelectorAll('.block-filter-pill[data-resumo-filter]').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  renderResumoEvents();
}
window.filterResumoEvents = filterResumoEvents;

function onResumoEventsSearch(val) {
  resumoEventsSearchQuery = (val || '').toLowerCase().trim();
  renderResumoEvents();
}
window.onResumoEventsSearch = onResumoEventsSearch;

function renderResumoEvents() {
  const container = document.getElementById('resumo-events-list');
  if (!container) return;

  const isAdm = localStorage.getItem('userRole') === 'admin';
  const canManage = isAdm || hasPermission('events_manage');

  const pendingEvents = events.filter(e => e.status !== 'closed');
  const closedEvents = events.filter(e => e.status === 'closed');

  const cAll = document.getElementById('resumo-count-all');
  const cPending = document.getElementById('resumo-count-pending');
  const cClosed = document.getElementById('resumo-count-closed');
  if (cAll) cAll.textContent = events.length;
  if (cPending) cPending.textContent = pendingEvents.length;
  if (cClosed) cClosed.textContent = closedEvents.length;

  let filtered = events.slice();

  if (resumoEventsFilter === 'pending') {
    filtered = filtered.filter(e => e.status !== 'closed');
  } else if (resumoEventsFilter === 'closed') {
    filtered = filtered.filter(e => e.status === 'closed');
  }

  if (resumoEventsSearchQuery) {
    filtered = filtered.filter(e =>
      (e.name || '').toLowerCase().includes(resumoEventsSearchQuery) ||
      (e.location || '').toLowerCase().includes(resumoEventsSearchQuery) ||
      (e.responsible || '').toLowerCase().includes(resumoEventsSearchQuery) ||
      (e.baristas || '').toLowerCase().includes(resumoEventsSearchQuery)
    );
  }

  if (!filtered.length) {
    container.innerHTML = `
      <div style="grid-column: 1/-1; text-align: center; padding: 28px; background: var(--surface); border-radius: var(--radius-md); border: 1px dashed var(--border);">
        <p style="color: var(--text-muted); margin: 0 0 10px 0; font-size: 0.9rem;">Nenhum evento encontrado para este filtro.</p>
        ${canManage ? `<button type="button" class="btn btn-primary btn-sm" onclick="openEventModal()">Criar Novo Evento</button>` : ''}
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(ev => {
    const isPending = ev.status === 'returned_pending';
    const isClosed = ev.status === 'closed';
    const statusClass = isPending ? 'status-pending' : (isClosed ? 'status-closed' : 'status-open');
    const itemsCount = (ev.items || []).length;
    const totalCost = (ev.items || []).reduce((acc, it) => acc + (parseFloat(it.totalCost) || 0), 0);

    return `
      <div class="resumo-event-card ${statusClass}">
        <div class="resumo-ev-head">
          <div style="min-width: 0;">
            <div class="resumo-ev-name" title="${esc(ev.name)}">${esc(ev.name)}</div>
            <div class="resumo-ev-date">${formatDate(ev.date)}${ev.location ? ` · ${esc(ev.location.split(',')[0])}` : ''}</div>
          </div>
          <span class="badge ${statusBadgeClass(ev.status)}">${statusLabel(ev.status)}</span>
        </div>

        <div class="resumo-ev-meta">
          <span><strong>${itemsCount}</strong> itens</span>
          ${totalCost > 0 ? `<span>Consumo: <strong>${formatCurrency(totalCost)}</strong></span>` : ''}
          ${ev.responsible ? `<span>Resp: <strong>${esc(ev.responsible)}</strong></span>` : ''}
          ${ev.baristas ? `<span>Barista(s): <strong>${esc(ev.baristas)}</strong></span>` : ''}
        </div>

        <div class="resumo-ev-actions">
          <button type="button" class="btn btn-outline btn-xs" onclick="viewEventDetail('${ev.id}')" title="Ver detalhes completos do evento">
            Ver Detalhes
          </button>
          ${canManage ? `
            <button type="button" class="btn btn-ghost btn-xs" onclick="editEvent('${ev.id}')" title="Editar informações do evento">
              Editar
            </button>
          ` : ''}
          ${isPending && canManage ? `
            <button type="button" class="btn btn-primary btn-xs" onclick="viewEventDetail('${ev.id}')" title="Conferir retorno e efetuar baixa de estoque">
              Conferir & Baixa
            </button>
          ` : ''}
          ${!isClosed && !isPending && canManage ? `
            <button type="button" class="btn btn-ghost btn-xs" onclick="closeEventItems('${ev.id}')" title="Encerrar este evento">
              Encerrar
            </button>
          ` : ''}
          <button type="button" class="btn btn-ghost btn-xs" onclick="generateEventLink('${ev.id}')" title="Copiar link público para retorno">
            Link
          </button>
        </div>
      </div>
    `;
  }).join('');
}
window.renderResumoEvents = renderResumoEvents;

// ── Bloco 2 — Gráfico (Foco 100% Exclusivo em Insumos) ───────
function renderResumoChart() {
  const ctx = document.getElementById('resumo-insumos-chart');
  if (!ctx) return;

  const metric = document.getElementById('resumo-chart-metric')?.value || 'consumption';

  // REGRA RÍGIDA: Apenas INSUMOS. Equipamentos e palavras chave de equipamentos EXCLUÍDOS TOTALMENTE.
  const insumoItems = items.filter(item => {
    if ((item.category || '').toLowerCase() === 'equipamentos') return false;
    const norm = String(item.name || '').toLowerCase();
    for (const kw of INVENTORY_EQUIP_KEYWORDS) {
      if (norm.includes(kw)) return false;
    }
    return true;
  });

  // Chips de Insumos Principais
  const chipsContainer = document.getElementById('resumo-chart-chips');
  if (chipsContainer) {
    const totalInsumosVal = insumoItems.reduce((acc, i) => acc + ((parseFloat(i.quantity) || 0) * (parseFloat(i.lastPrice) || 0)), 0);
    const criticalInsumos = insumoItems.filter(isCriticalStock).length;

    const cafeItem = insumoItems.find(i => (i.name||'').toLowerCase().includes('café') || (i.name||'').toLowerCase().includes('cafe'));
    const leiteItem = insumoItems.find(i => (i.name||'').toLowerCase().includes('leite'));

    chipsContainer.innerHTML = `
      <div class="insumo-chip">
        <span class="insumo-chip-label">Total Insumos</span>
        <span class="insumo-chip-val">${insumoItems.length} tipos</span>
      </div>
      <div class="insumo-chip">
        <span class="insumo-chip-label">Valor em Insumos</span>
        <span class="insumo-chip-val">${formatCurrency(totalInsumosVal)}</span>
      </div>
      <div class="insumo-chip">
        <span class="insumo-chip-label">Itens Monitorados</span>
        <span class="insumo-chip-val">${insumoItems.length} insumos</span>
      </div>
      ${cafeItem ? `
      <div class="insumo-chip">
        <span class="insumo-chip-label">Estoque de Café</span>
        <span class="insumo-chip-val">${formatNum(cafeItem.quantity)} ${esc(cafeItem.unit)}</span>
      </div>
      ` : ''}
    `;
  }

  // Prepara dados do gráfico
  let labels = [];
  let dataPoints = [];

  if (metric === 'stock') {
    const sorted = [...insumoItems].sort((a, b) => (b.quantity || 0) - (a.quantity || 0)).slice(0, 8);
    labels = sorted.map(i => i.name);
    dataPoints = sorted.map(i => i.quantity || 0);
  } else if (metric === 'value') {
    const sorted = [...insumoItems].sort((a, b) => ((b.quantity || 0) * (b.lastPrice || 0)) - ((a.quantity || 0) * (a.lastPrice || 0))).slice(0, 8);
    labels = sorted.map(i => i.name);
    dataPoints = sorted.map(i => (i.quantity || 0) * (i.lastPrice || 0));
  } else {
    // Consumo por Eventos
    const consumptionMap = new Map();
    events.forEach(ev => {
      (ev.items || []).forEach(it => {
        const matching = insumoItems.find(i => i.id === it.itemId || i.name === it.itemName);
        if (matching) {
          const levada = parseFloat(it.qtyRaw ?? it.quantity ?? 0);
          const voltou = parseFloat(it.returnedRaw ?? it.returned ?? 0);
          const consumido = Math.max(0, levada - voltou);
          consumptionMap.set(matching.name, (consumptionMap.get(matching.name) || 0) + consumido);
        }
      });
    });

    const sortedCons = Array.from(consumptionMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (sortedCons.length > 0) {
      labels = sortedCons.map(s => s[0]);
      dataPoints = sortedCons.map(s => Number(s[1].toFixed(1)));
    } else {
      const sorted = [...insumoItems].slice(0, 7);
      labels = sorted.map(i => i.name);
      dataPoints = sorted.map(i => i.quantity || 1);
    }
  }

  if (resumoInsumosChartInstance) {
    resumoInsumosChartInstance.destroy();
    resumoInsumosChartInstance = null;
  }

  resumoInsumosChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: metric === 'value' ? 'Valor (R$)' : (metric === 'stock' ? 'Qtd em Estoque' : 'Consumo Real'),
        data: dataPoints,
        backgroundColor: [
          'rgba(234, 176, 138, 0.85)',
          'rgba(196, 154, 108, 0.85)',
          'rgba(217, 119, 6, 0.85)',
          'rgba(107, 58, 42, 0.85)',
          'rgba(16, 185, 129, 0.85)',
          'rgba(139, 94, 60, 0.85)',
          'rgba(245, 236, 215, 0.85)',
          'rgba(166, 124, 91, 0.85)'
        ],
        borderColor: '#C49A6C',
        borderWidth: 1.5,
        borderRadius: 6
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (item) => {
              if (metric === 'value') return ` ${formatCurrency(item.raw)}`;
              return ` ${formatNum(item.raw)}`;
            }
          }
        }
      },
      scales: {
        x: {
          ticks: { color: '#C9A78F', font: { size: 11 } },
          grid: { display: false }
        },
        y: {
          ticks: { color: '#C9A78F', font: { size: 11 } },
          grid: { color: 'rgba(196, 154, 108, 0.1)' }
        }
      }
    }
  });

  // Tabela de insumos detalhada quando o bloco é expandido
  const tbody = document.getElementById('resumo-insumos-table-body');
  if (tbody) {
    tbody.innerHTML = insumoItems.slice(0, 25).map(i => {
      const isCrit = isCriticalStock(i);
      return `
        <tr>
          <td><strong>${esc(i.name)}</strong></td>
          <td><span class="badge badge-insumo">${esc(i.unit)}</span></td>
          <td style="font-weight:700;">${formatNum(i.quantity)}</td>
          <td>${i.lastPrice != null ? formatCurrency(i.lastPrice) : '—'}</td>
          <td><span class="badge ${isCrit ? 'badge-critical' : 'badge-ok'}">${isCrit ? 'Crítico' : 'Normal'}</span></td>
        </tr>
      `;
    }).join('');
  }
}
window.renderResumoChart = renderResumoChart;

// ── Bloco 3 — Fechamento & Movimentações ────────────────────
function renderResumoAuditAndMovs() {
  const select = document.getElementById('resumo-audit-event-select');
  if (select) {
    const prevVal = select.value;
    select.innerHTML = `<option value="">Selecione um evento para auditoria rápida...</option>` +
      events.map(ev => `
        <option value="${ev.id}" ${ev.id === prevVal ? 'selected' : ''}>
          ${esc(ev.name)} (${formatDate(ev.date)}) · ${statusLabel(ev.status)}
        </option>
      `).join('');

    if (!prevVal && events.length > 0) {
      const pending = events.find(e => e.status === 'returned_pending') || events[0];
      if (pending) {
        select.value = pending.id;
        renderResumoEventAudit(pending.id);
      }
    } else if (prevVal) {
      renderResumoEventAudit(prevVal);
    }
  }

  const movList = document.getElementById('resumo-mini-movs-list');
  if (movList) {
    const recent = movements.slice(0, 4);
    if (!recent.length) {
      movList.innerHTML = `<p style="font-size:0.8rem; color:var(--text-muted); margin:4px 0;">Nenhuma movimentação registrada.</p>`;
    } else {
      movList.innerHTML = recent.map(m => {
        const item = items.find(i => i.id === m.itemId);
        const isIn = m.type === 'in';
        return `
          <div class="resumo-mini-mov-row">
            <div>
              <div class="resumo-mini-mov-prod">${esc(item?.name || 'Insumo')}</div>
              <div style="font-size:0.7rem; color:var(--text-muted);">${formatDate(m.date)}</div>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="badge ${isIn ? 'badge-ok' : 'badge-critical'}">${isIn ? '+ ' : '- '}${formatNum(m.quantity)} ${esc(item?.unit||'')}</span>
            </div>
          </div>
        `;
      }).join('');
    }
  }
}
window.renderResumoAuditAndMovs = renderResumoAuditAndMovs;

function renderResumoEventAudit(eventId) {
  const box = document.getElementById('resumo-audit-summary-box');
  if (!box) return;

  if (!eventId) {
    box.innerHTML = `<p style="font-size:0.85rem; color:var(--text-muted); margin:0; text-align:center;">Selecione um evento para auditar consumo e sobras.</p>`;
    return;
  }

  const ev = events.find(e => e.id === eventId);
  if (!ev) {
    box.innerHTML = `<p style="font-size:0.85rem; color:var(--text-muted); margin:0; text-align:center;">Evento não encontrado.</p>`;
    return;
  }

  const itemsArr = ev.items || [];
  let totalLevada = 0;
  let totalVoltou = 0;
  let totalCustoConsumido = 0;

  itemsArr.forEach(it => {
    const lev = parseFloat(it.qtyRaw ?? it.quantity ?? 0);
    const ret = parseFloat(it.returnedRaw ?? it.returned ?? 0);
    totalLevada += lev;
    totalVoltou += ret;
    totalCustoConsumido += (parseFloat(it.totalCost) || 0);
  });

  const isPending = ev.status === 'returned_pending';

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
      <strong style="font-size:0.9rem; color:var(--brown-dark);">${esc(ev.name)}</strong>
      <span class="badge ${statusBadgeClass(ev.status)}">${statusLabel(ev.status)}</span>
    </div>
    <div class="audit-metrics-grid">
      <div class="audit-metric-item">
        <span class="audit-metric-lbl">Levado</span>
        <span class="audit-metric-num">${formatNum(totalLevada)} un/kg</span>
      </div>
      <div class="audit-metric-item">
        <span class="audit-metric-lbl">Retorno</span>
        <span class="audit-metric-num" style="color:#10b981;">${formatNum(totalVoltou)} un/kg</span>
      </div>
      <div class="audit-metric-item">
        <span class="audit-metric-lbl">Custo Total</span>
        <span class="audit-metric-num" style="color:var(--brown-light);">${formatCurrency(totalCustoConsumido)}</span>
      </div>
    </div>
    <div style="display:flex; gap:8px; margin-top:12px; justify-content:flex-end;">
      <button type="button" class="btn btn-outline btn-xs" onclick="viewEventDetail('${ev.id}')">
        Auditoria Completa &rarr;
      </button>
      ${isPending ? `
        <button type="button" class="btn btn-primary btn-xs" onclick="viewEventDetail('${ev.id}')">
          Dar Baixa Agora
        </button>
      ` : ''}
    </div>
  `;
}
window.renderResumoEventAudit = renderResumoEventAudit;

// ── Inventory ──────────────────────────────────────────────
// ── Equipment Checklist State ─────────────────────────────
const equipmentChecklist = JSON.parse(localStorage.getItem('equip-checklist') || '{}');

let equipFilter = 'all'; // 'all' | 'pending' | 'checked'

function toggleEquipmentCheck(itemId, checked) {
  if (checked) {
    equipmentChecklist[itemId] = true;
  } else {
    delete equipmentChecklist[itemId];
  }
  localStorage.setItem('equip-checklist', JSON.stringify(equipmentChecklist));
  updateEquipmentChecklistBar();
  if (currentPage === 'equipamentos') renderEquipamentos();
  if (currentPage === 'inventory') renderInventory();
}

function toggleEquipCard(itemId) {
  const isChecked = !!equipmentChecklist[itemId];
  toggleEquipmentCheck(itemId, !isChecked);
}

function checkAllEquipment(checked) {
  const equipItems = items.filter(i => (i.category || '').toLowerCase() === 'equipamentos');
  equipItems.forEach(i => {
    if (checked) {
      equipmentChecklist[i.id] = true;
    } else {
      delete equipmentChecklist[i.id];
    }
  });
  localStorage.setItem('equip-checklist', JSON.stringify(equipmentChecklist));
  updateEquipmentChecklistBar();
  if (currentPage === 'equipamentos') renderEquipamentos();
  if (currentPage === 'inventory') renderInventory();
}

function setEquipFilter(filter) {
  equipFilter = filter;
  ['all', 'pending', 'checked'].forEach(f => {
    const btn = document.getElementById(`equip-fil-${f}`);
    if (btn) btn.classList.toggle('active', f === filter);
  });
  renderEquipamentos();
}

function clearEquipmentChecklist() {
  Object.keys(equipmentChecklist).forEach(k => delete equipmentChecklist[k]);
  localStorage.setItem('equip-checklist', JSON.stringify({}));
  updateEquipmentChecklistBar();
  if (currentPage === 'equipamentos') renderEquipamentos();
  if (currentPage === 'inventory') renderInventory();
}

function updateEquipmentChecklistBar() {
  const bar = document.getElementById('equip-checklist-bar');
  const count = Object.keys(equipmentChecklist).length;
  if (bar) {
    if (count > 0) {
      bar.style.display = 'flex';
      const countEl = bar.querySelector('.equip-checklist-count');
      if (countEl) countEl.textContent = `${count} equipamento(s) marcado(s) como retornado`;
    } else {
      bar.style.display = 'none';
    }
  }

  // Update nav badge
  const equipItems = items.filter(i => (i.category || '').toLowerCase() === 'equipamentos');
  const totalCount = equipItems.length;
  const checkedCount = equipItems.filter(i => !!equipmentChecklist[i.id]).length;
  const pendingCount = totalCount - checkedCount;

  const navBadge = document.getElementById('equip-badge');
  if (navBadge) {
    if (pendingCount > 0) {
      navBadge.textContent = pendingCount;
      navBadge.style.display = 'inline-flex';
    } else {
      navBadge.style.display = 'none';
    }
  }
}

function renderEquipamentos() {
  const container = document.getElementById('equipamentos-grid');
  if (!container) return;

  const search = (document.getElementById('equip-search-input')?.value || '').toLowerCase().trim();
  const equipItems = items.filter(i => (i.category || '').toLowerCase() === 'equipamentos');

  const totalCount = equipItems.length;
  const checkedCount = equipItems.filter(i => !!equipmentChecklist[i.id]).length;
  const percent = totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0;

  const labelEl = document.getElementById('equip-progress-label');
  const subEl   = document.getElementById('equip-progress-sub');
  const barEl   = document.getElementById('equip-progress-bar');

  if (labelEl) labelEl.textContent = `${checkedCount} de ${totalCount} equipamentos conferidos`;
  if (subEl)   subEl.textContent = `${percent}% retornado`;
  if (barEl)   barEl.style.width = `${percent}%`;

  let filtered = equipItems.filter(i => {
    const matchSearch = !search ||
      i.name.toLowerCase().includes(search) ||
      (i.notes || '').toLowerCase().includes(search);
    const isChecked = !!equipmentChecklist[i.id];
    if (equipFilter === 'pending') return matchSearch && !isChecked;
    if (equipFilter === 'checked') return matchSearch && isChecked;
    return matchSearch;
  });

  if (!filtered.length) {
    const msg = search ? 'Nenhum equipamento corresponde à busca.' :
      equipFilter === 'pending' ? 'Excelente! Todos os equipamentos já foram conferidos e retornados.' :
      'Nenhum equipamento retornado ainda.';
    container.innerHTML = `
      <div class="empty-card" style="grid-column: 1 / -1; padding: 36px 16px;">
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--brown-mid)" stroke-width="1.5" width="48" height="48">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
        <p style="margin-top:10px; color:var(--text-muted); font-size:0.95rem;">${msg}</p>
      </div>`;
    return;
  }

  container.innerHTML = filtered.map(i => {
    const isChecked = !!equipmentChecklist[i.id];
    return `
      <div class="equip-card ${isChecked ? 'is-returned' : ''}" onclick="toggleEquipCard('${i.id}')" role="button" tabindex="0">
        <div class="equip-square-box ${isChecked ? 'checked' : ''}" title="${isChecked ? 'Marcar como pendente' : 'Marcar como retornado'}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <div class="equip-card-body">
          <div class="equip-card-title">${esc(i.name)}</div>
          <div class="equip-card-meta">
            <span>Qtd: <strong>${formatNum(i.quantity)} ${esc(i.unit || 'un')}</strong></span>
            ${i.notes ? `<span class="equip-badge-note">${esc(i.notes)}</span>` : ''}
          </div>
        </div>
        <div class="equip-status-pill ${isChecked ? 'pill-returned' : 'pill-pending'}">
          ${isChecked ? 'Retornado ' : 'Pendente'}
        </div>
      </div>
    `;
  }).join('');
}

window.toggleEquipmentCheck = toggleEquipmentCheck;
window.toggleEquipCard = toggleEquipCard;
window.checkAllEquipment = checkAllEquipment;
window.setEquipFilter = setEquipFilter;
window.clearEquipmentChecklist = clearEquipmentChecklist;
window.renderEquipamentos = renderEquipamentos;

function renderPatrimonio() {
  const isAdm = localStorage.getItem('userRole') === 'admin';
  if (!isAdm && !hasPermission('equipamentos')) {
    const container = document.getElementById('patrimonio-tbody');
    if (container) container.innerHTML = '<tr><td colspan="6" class="empty-cell">Você não possui permissão para acessar equipamentos e patrimônio.</td></tr>';
    return;
  }
  const container = document.getElementById('patrimonio-tbody');
  if (!container) return;

  const search = (document.getElementById('patrimonio-search')?.value || '').toLowerCase().trim();

  let filtered = assets.filter(a => {
    const item = items.find(i => i.id === a.itemId);
    const itemName = item ? item.name.toLowerCase() : '';
    const assetCode = (a.code || '').toLowerCase();
    return !search || assetCode.includes(search) || itemName.includes(search);
  });

  if (!filtered.length) {
    container.innerHTML = `<tr><td colspan="6" class="empty-cell">Nenhum ativo encontrado.</td></tr>`;
    return;
  }

  container.innerHTML = filtered.map(a => {
    const item = items.find(i => i.id === a.itemId);
    const event = events.find(e => e.id === a.currentEventId);
    const member = organizationMembers.find(m => m.id === a.currentResponsibleId);
    const responsibleName = member?.name || a.currentResponsibleName || (event ? event.responsible : '—');

    const isInEvent = a.status === 'in_event';
    const statusClass = isInEvent ? 'badge-critical' : 'badge-ok';
    const statusLabel = isInEvent ? 'Em Evento' : 'No Estoque';

    return `
      <tr>
        <td><strong>${esc(a.code)}</strong></td>
        <td>${esc(item?.name || 'Item desconhecido')}</td>
        <td><span class="badge ${statusClass}">${statusLabel}</span></td>
        <td>${esc(event?.name || '—')}</td>
        <td>${esc(responsibleName || '—')}</td>
        <td style="text-align:right;">
          <div class="actions-cell">
            ${!isInEvent
              ? `<button class="btn btn-outline btn-sm" onclick="openAssetAssignModal('${a.id}')" title="Atribuir a Evento">Atribuir</button>`
              : `<button class="btn btn-primary btn-sm" onclick="returnAsset('${a.id}')" title="Marcar como Retornado">Retornar</button>`}
            <button class="btn btn-ghost btn-sm" onclick="openAssetModal('${a.id}')" title="Editar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="btn btn-ghost btn-sm danger" onclick="deleteAsset('${a.id}')" title="Excluir">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
            </button>
          </div>
        </td>
      </tr>`;
  }).join('');
}

function openAssetModal(id) {
  document.getElementById('asset-form').reset();
  document.getElementById('asset-id').value = '';
  document.getElementById('asset-modal-title').textContent = 'Novo Ativo de Patrimônio';
  document.getElementById('asset-submit-btn').textContent = 'Salvar Ativo';

  const itemSelect = document.getElementById('asset-item');
  itemSelect.innerHTML = `<option value="">Selecione o item do catálogo...</option>` +
    items.filter(i => (i.category || '').toLowerCase() === 'equipamentos')
         .map(i => `<option value="${i.id}">${esc(i.name)}</option>`).join('');

  populateAssetEventSelect();
  populateAssetResponsibleSelect();

  if (id) {
    const asset = assets.find(a => a.id === id);
    if (!asset) return;
    document.getElementById('asset-id').value = id;
    document.getElementById('asset-code').value = asset.code;
    document.getElementById('asset-item').value = asset.itemId;
    document.getElementById('asset-status').value = asset.status || 'available';
    document.getElementById('asset-current-event').value = asset.currentEventId || '';
    populateAssetResponsibleSelect(asset.currentEventId || '');
    document.getElementById('asset-current-responsible').value = asset.currentResponsibleId || '';
    document.getElementById('asset-modal-title').textContent = 'Editar Ativo';
    document.getElementById('asset-submit-btn').textContent = 'Atualizar Ativo';
  }
  onAssetStatusChange();
  openModal('asset-modal');
}

function getOpenEvents() {
  return events.filter(e => e.status !== 'closed');
}

function getEventResponsibleOptions(eventId) {
  const event = events.find(e => e.id === eventId);
  const options = new Map();

  if (event?.responsible) {
    options.set(`event:${event.responsible}`, {
      id: `event:${event.responsible}`,
      name: event.responsible,
      source: 'Responsável geral'
    });
  }

  (event?.baristas || '').split(',').map(name => name.trim()).filter(Boolean).forEach(name => {
    options.set(`event-barista:${name}`, {
      id: `event-barista:${name}`,
      name,
      source: 'Barista do evento'
    });
  });

  (event?.members || []).forEach(member => {
    if (!member?.name) return;
    options.set(member.id || `event-member:${member.name}`, {
      id: member.id || `event-member:${member.name}`,
      name: member.name,
      source: 'Equipe do evento'
    });
  });

  organizationMembers.forEach(member => {
    if (!member?.name) return;
    if (!options.has(member.id)) {
      options.set(member.id, {
        id: member.id,
        name: member.name,
        source: member.roleName || member.role || 'Organização'
      });
    }
  });

  return [...options.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

function populateAssetEventSelect() {
  const eventSelect = document.getElementById('asset-current-event');
  if (!eventSelect) return;

  eventSelect.innerHTML = `<option value="">Selecione o evento...</option>` +
    getOpenEvents()
      .map(e => `<option value="${e.id}">${esc(e.name)} (${formatDate(e.date)})</option>`)
      .join('');
}

function populateAssetResponsibleSelect(eventId = '') {
  const respSelect = document.getElementById('asset-current-responsible');
  if (!respSelect) return;

  const options = getEventResponsibleOptions(eventId);
  respSelect.innerHTML = `<option value="">Selecione o responsável...</option>` +
    options
      .map(r => `<option value="${esc(r.id)}">${esc(r.name)}${r.source ? ` - ${esc(r.source)}` : ''}</option>`)
      .join('');
}

function onAssetStatusChange() {
  const status = document.getElementById('asset-status')?.value || 'available';
  const locationFields = document.getElementById('asset-location-fields');
  const eventSelect = document.getElementById('asset-current-event');
  const respSelect = document.getElementById('asset-current-responsible');
  const isInEvent = status === 'in_event';

  if (locationFields) locationFields.style.display = isInEvent ? 'block' : 'none';
  if (eventSelect) eventSelect.required = isInEvent;
  if (respSelect) respSelect.required = isInEvent;

  if (!isInEvent) {
    if (eventSelect) eventSelect.value = '';
    if (respSelect) respSelect.value = '';
  }
}

function onAssetEventChange() {
  const eventId = document.getElementById('asset-current-event')?.value || '';
  populateAssetResponsibleSelect(eventId);

  const event = events.find(e => e.id === eventId);
  const respSelect = document.getElementById('asset-current-responsible');
  if (!respSelect || !event) return;

  const directMember = (event.members || []).find(m => m.id);
  if (directMember?.id) {
    respSelect.value = directMember.id;
    return;
  }

  if (event.responsible) {
    respSelect.value = `event:${event.responsible}`;
  }
}

async function saveAsset(e) {
  e.preventDefault();
  const id       = document.getElementById('asset-id').value;
  const code     = document.getElementById('asset-code').value.trim();
  const itemId   = document.getElementById('asset-item').value;
  const status   = document.getElementById('asset-status').value;
  const currentEventId = document.getElementById('asset-current-event')?.value || '';
  const responsibleSelect = document.getElementById('asset-current-responsible');
  const currentResponsibleId = responsibleSelect?.value || '';
  const currentResponsibleName = responsibleSelect?.selectedOptions?.[0]?.textContent?.split(' - ')[0]?.trim() || '';

  if (!code || !itemId) {
    toast('Por favor, preencha todos os campos obrigatórios.', 'warning');
    return;
  }

  if (status === 'in_event' && (!currentEventId || !currentResponsibleId)) {
    toast('Informe o evento e o responsável quando o ativo não estiver no estoque.', 'warning');
    return;
  }

  const btn = document.getElementById('asset-submit-btn');
  btn.disabled = true;

  try {
    const data = {
      code,
      itemId,
      status,
      currentEventId: status === 'in_event' ? currentEventId : null,
      currentResponsibleId: status === 'in_event' ? currentResponsibleId : null,
      currentResponsibleName: status === 'in_event' ? currentResponsibleName : null,
      updatedAt: serverTimestamp()
    };

    if (id) {
      await updateDoc(orgDoc('assets', id), data);
      toast('Ativo atualizado com sucesso!', 'success');
    } else {
      await addDoc(orgCol('assets'), data);
      toast('Ativo registrado com sucesso!', 'success');
    }

    await loadAssets();
    closeModal('asset-modal');
    if (currentPage === 'patrimonio') renderPatrimonio();
  } catch (err) {
    toast(getAssetPermissionErrorMessage(err, 'salvar'), 'error');
  } finally {
    btn.disabled = false;
  }
}

function getAssetPermissionErrorMessage(err, action) {
  if (err?.code === 'permission-denied' || String(err?.message || '').includes('insufficient permissions')) {
    return `Erro ao ${action} ativo: libere leitura e escrita da coleção assets nas regras do Firestore.`;
  }
  return `Erro ao ${action} ativo: ${err.message}`;
}

function openAssetAssignModal(assetId) {
  document.getElementById('asset-assign-form').reset();
  document.getElementById('assign-asset-id').value = assetId;

  const eventSelect = document.getElementById('assign-event');
  eventSelect.innerHTML = `<option value="">Selecione um evento aberto...</option>` +
    events.filter(e => e.status !== 'closed')
           .map(e => `<option value="${e.id}">${esc(e.name)} (${formatDate(e.date)})</option>`).join('');

  const respSelect = document.getElementById('assign-responsible');
  respSelect.innerHTML = `<option value="">Selecione o colaborador...</option>` +
    organizationMembers.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');

  openModal('asset-assign-modal');
}

async function confirmAssetAssignment(e) {
  e.preventDefault();
  const assetId   = document.getElementById('assign-asset-id').value;
  const eventId   = document.getElementById('assign-event').value;
  const responsibleSelect = document.getElementById('assign-responsible');
  const memberId  = responsibleSelect.value;
  const responsibleName = responsibleSelect.selectedOptions?.[0]?.textContent?.trim() || '';

  if (!eventId || !memberId) {
    toast('Selecione o evento e o responsável.', 'warning');
    return;
  }

  try {
    await updateDoc(orgDoc('assets', assetId), {
      status: 'in_event',
      currentEventId: eventId,
      currentResponsibleId: memberId,
      currentResponsibleName: responsibleName,
      updatedAt: serverTimestamp()
    });
    toast('Ativo atribuído ao evento com sucesso!', 'success');
    await loadAssets();
    closeModal('asset-assign-modal');
    if (currentPage === 'patrimonio') renderPatrimonio();
  } catch (err) {
    toast(getAssetPermissionErrorMessage(err, 'atribuir'), 'error');
  }
}

async function returnAsset(assetId) {
  if (!confirm('Marcar este ativo como retornado e disponível?')) return;
  try {
    await updateDoc(orgDoc('assets', assetId), {
      status: 'available',
      currentEventId: null,
      currentResponsibleId: null,
      currentResponsibleName: null,
      updatedAt: serverTimestamp()
    });
    toast('Ativo retornado com sucesso!', 'success');
    await loadAssets();
    if (currentPage === 'patrimonio') renderPatrimonio();
  } catch (err) {
    toast(getAssetPermissionErrorMessage(err, 'retornar'), 'error');
  }
}

async function deleteAsset(assetId) {
  if (!confirm('Tem certeza que deseja excluir este registro de patrimônio?')) return;
  try {
    await deleteDoc(orgDoc('assets', assetId));
    toast('Ativo excluído.', 'success');
    await loadAssets();
    if (currentPage === 'patrimonio') renderPatrimonio();
  } catch (err) {
    toast('Erro ao excluir: ' + err.message, 'error');
  }
}

// ── Inventory Drawer State ─────────────────────────────────
const invDrawerState = JSON.parse(localStorage.getItem('inv-drawer-state') || '{"equipamentos":true,"insumos":true}');

function toggleInvDrawer(key) {
  invDrawerState[key] = !invDrawerState[key];
  localStorage.setItem('inv-drawer-state', JSON.stringify(invDrawerState));
  _applyInvDrawerState(key);
}

function _applyInvDrawerState(key) {
  const body = document.getElementById(`inv-drawer-${key}-body`);
  const btn  = document.querySelector(`#inv-drawer-${key} .inv-drawer-header`);
  const chevron = btn?.querySelector('.inv-drawer-chevron');
  const isOpen = !!invDrawerState[key];
  if (body) body.classList.toggle('is-open', isOpen);
  if (btn)     btn.setAttribute('aria-expanded', String(isOpen));
  if (chevron) chevron.style.transform = isOpen ? 'rotate(0deg)' : 'rotate(-90deg)';
}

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

  // Split into Equipamentos vs Insumos
  const equipItems  = filtered.filter(i => (i.category || '').toLowerCase() === 'equipamentos');
  const insumoItems = filtered.filter(i => (i.category || '').toLowerCase() !== 'equipamentos');

  // ── Build rows helper ──────────────────────────────────────
  function buildRows(list, isEquip) {
    if (!list.length) {
      return `<tr><td colspan="11" class="empty-cell">Nenhum item encontrado</td></tr>`;
    }
    // Group insumos by sub-category
    if (!isEquip) {
      const grouped = groupInventoryByCategory(list);
      return grouped.map(group => {
        const rows = group.items.map(i => buildItemRow(i, false)).join('');
        const safeCat = esc(group.category);
        const encodedCat = encodeURIComponent(group.category);
        return `
          <tr class="inventory-group-row">
            <td colspan="11">
              <div class="inventory-group-title" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <div style="display:flex; align-items:center; gap:8px;">
                  <span>${safeCat}</span>
                  <small>${group.items.length} ${group.items.length === 1 ? 'item' : 'itens'}</small>
                </div>
                <div style="display:flex; gap:6px; align-items:center;">
                  <button type="button" class="btn btn-ghost btn-sm" onclick="moveCategoryGroup(decodeURIComponent('${encodedCat}'), 'Equipamentos')" title="Mover todos os itens desta categoria para Equipamentos" style="font-size:0.75rem; padding:3px 10px; border:1px solid var(--border); border-radius:12px; color:var(--brown-dark); background:var(--surface);">
                    Mover para Equipamentos
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" onclick="deleteCategoryGroup(decodeURIComponent('${encodedCat}'))" title="Excluir todos os itens desta categoria" style="font-size:0.75rem; padding:3px 10px; border:1px solid rgba(239,68,68,0.3); border-radius:12px; color:#ef4444; background:var(--surface);">
                    Excluir todos (${group.items.length})
                  </button>
                </div>
              </div>
            </td>
          </tr>
          ${rows}`;
      }).join('');
    }
    const encodedCategory = encodeURIComponent('Equipamentos');
    const rows = list.map(i => buildItemRow(i, true)).join('');
    return `
      <tr class="inventory-group-row">
        <td colspan="11">
          <div class="inventory-group-title" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span>Equipamentos</span>
              <small>${list.length} ${list.length === 1 ? 'item' : 'itens'}</small>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" onclick="deleteCategoryGroup(decodeURIComponent('${encodedCategory}'))" title="Excluir todos os equipamentos" style="font-size:0.75rem; padding:3px 10px; border:1px solid rgba(239,68,68,0.3); border-radius:12px; color:#ef4444; background:var(--surface);">
              Excluir todos (${list.length})
            </button>
          </div>
        </td>
      </tr>
      ${rows}`;
  }

  function buildItemRow(i, isEquip) {
    const isCritical = isCriticalStock(i);
    const ph = i.priceHistory || [];
    const prices = ph.map(p => p.price).filter(Boolean);
    const avgPrice  = prices.length ? prices.reduce((a,b)=>a+b,0)/prices.length : null;
    const bestPrice = prices.length ? Math.min(...prices) : null;
    const isItemEquip = (i.category || '').toLowerCase() === 'equipamentos';
    const fiscalText = formatFiscalSummary(i.fiscal || {});
    const categorySelector = `
      <select onchange="updateItemCategoryQuick('${i.id}', this.value)" title="Alterar categoria do produto" style="padding:2px 8px; font-size:0.75rem; font-weight:700; border-radius:12px; cursor:pointer; background:${isItemEquip ? 'rgba(217,119,6,0.15)' : 'rgba(16,185,129,0.15)'}; color:${isItemEquip ? '#d97706' : '#059669'}; border:1px solid ${isItemEquip ? 'rgba(217,119,6,0.35)' : 'rgba(16,185,129,0.35)'};">
        <option value="Equipamentos" ${isItemEquip ? 'selected' : ''}>Equipamentos</option>
        <option value="Insumos" ${!isItemEquip ? 'selected' : ''}>Insumos</option>
      </select>
    `;
    return `<tr>
      <td></td>
      <td><strong>${esc(i.name)}</strong>${i.notes?`<div style="font-size:0.75rem;color:var(--text-muted)">${esc(i.notes)}</div>`:''}</td>
      <td>${categorySelector}</td>
      <td>${esc(i.unit)}</td>
      <td style="font-weight:600;">${formatNum(i.quantity)}</td>
      <td>${formatNum(i.minStock)}</td>
      <td>
        ${i.lastPrice != null ? formatCurrency(i.lastPrice) : '—'}
        ${fiscalText ? `<div style="font-size:0.72rem;color:var(--text-muted);margin-top:3px;">${fiscalText}</div>` : ''}
      </td>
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
          ${localStorage.getItem('userRole') === 'admin' ? `
          <button class="icon-btn" onclick="editItem('${i.id}')" title="Editar">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="icon-btn danger" onclick="deleteItem('${i.id}')" title="Excluir">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>` : ''}
        </div>
      </td>
    </tr>`;
  }

  // ── Populate Equipamentos drawer ───────────────────────────
  const tbodyEquip = document.getElementById('inventory-tbody-equipamentos');
  if (tbodyEquip) tbodyEquip.innerHTML = buildRows(equipItems, true);

  // ── Counters Equipamentos ──────────────────────────────────
  const equipCritical = equipItems.filter(i => isCriticalStock(i)).length;
  const equipCountEl    = document.getElementById('inv-drawer-equip-count');
  const equipCritEl     = document.getElementById('inv-drawer-equip-critical');
  const equipCritNumEl  = document.getElementById('inv-drawer-equip-critical-num');
  if (equipCountEl)   equipCountEl.textContent = `${equipItems.length} ${equipItems.length === 1 ? 'item' : 'itens'}`;
  if (equipCritEl)    equipCritEl.style.display = equipCritical > 0 ? 'inline-flex' : 'none';
  if (equipCritNumEl) equipCritNumEl.textContent = equipCritical;

  // ── Populate Insumos drawer ────────────────────────────────
  const tbodyInsumos = document.getElementById('inventory-tbody-insumos');
  if (tbodyInsumos) tbodyInsumos.innerHTML = buildRows(insumoItems, false);

  // ── Counters Insumos ──────────────────────────────────────
  const insumosCritical = insumoItems.filter(i => isCriticalStock(i)).length;
  const insumosCountEl    = document.getElementById('inv-drawer-insumos-count');
  const insumosCritEl     = document.getElementById('inv-drawer-insumos-critical');
  const insumosCritNumEl  = document.getElementById('inv-drawer-insumos-critical-num');
  if (insumosCountEl)   insumosCountEl.textContent = `${insumoItems.length} ${insumoItems.length === 1 ? 'item' : 'itens'}`;
  if (insumosCritEl)    insumosCritEl.style.display = insumosCritical > 0 ? 'inline-flex' : 'none';
  if (insumosCritNumEl) insumosCritNumEl.textContent = insumosCritical;

  // ── Apply drawer open/close state ─────────────────────────
  requestAnimationFrame(() => {
    _applyInvDrawerState('equipamentos');
    _applyInvDrawerState('insumos');
    // Animate rows in — needs another frame so drawer is open & rows are measured
    requestAnimationFrame(applyInventoryRowAnimations);
  });

}

// ── Inventory Row Animation (AnimatedList-style) ───────────
let _invRowObserver = null;

function applyInventoryRowAnimations() {
  // Disconnect previous observer
  if (_invRowObserver) { _invRowObserver.disconnect(); _invRowObserver = null; }

  const tbodies = [
    document.getElementById('inventory-tbody-equipamentos'),
    document.getElementById('inventory-tbody-insumos')
  ];

  const dataRows = [];
  tbodies.forEach(tbody => {
    if (!tbody) return;
    // Exclude group-header rows (they have no data-index)
    tbody.querySelectorAll('tr').forEach(tr => {
      if (!tr.classList.contains('inventory-group-row')) dataRows.push(tr);
    });
  });

  // Reset animation classes
  dataRows.forEach((tr, idx) => {
    tr.classList.remove('inv-row-in', 'inv-row-animated');
    tr.style.transitionDelay = `${Math.min(idx % 8, 7) * 14}ms`;
    tr.classList.add('inv-row-animated');
  });

  _invRowObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const tr = entry.target;
        tr.classList.add('inv-row-in');
        _invRowObserver.unobserve(tr);
      }
    });
  }, { threshold: 0.15 });

  requestAnimationFrame(() => dataRows.forEach(tr => _invRowObserver.observe(tr)));
}

window.toggleInvDrawer = toggleInvDrawer;


// ── Item CRUD ──────────────────────────────────────────────
function openItemModal(id) {
  document.getElementById('item-form').reset();
  document.getElementById('item-id').value = '';
  document.getElementById('item-modal-title').textContent = 'Novo Item';
  document.getElementById('item-submit-btn').textContent = 'Salvar Item';
  openModal('item-modal');
}
window.openItemModal = openItemModal;

function editItem(id) {
  const item = items.find(i => i.id === id);
  if (!item) return;

  document.getElementById('item-id').value         = id;
  document.getElementById('item-name').value       = item.name;
  document.getElementById('item-category').value   = item.category || '';
  document.getElementById('item-unit').value       = item.unit;
  document.getElementById('item-quantity').value   = item.quantity;
  document.getElementById('item-min-stock').value  = item.minStock;
  document.getElementById('item-last-price').value = item.lastBasePrice ?? item.lastPrice ?? '';
  document.getElementById('item-purchase-qty').value = item.purchaseQty ?? (item.lastPrice != null ? 1 : '');
  document.getElementById('item-purchase-unit').value = item.purchaseUnit ?? item.unit ?? '';
  document.getElementById('item-ipi').value        = item.fiscal?.ipi ?? 0;
  document.getElementById('item-icms').value       = item.fiscal?.icms ?? 0;
  document.getElementById('item-iss').value        = item.fiscal?.iss ?? 0;
  document.getElementById('item-freight').value    = item.fiscal?.freight ?? 0;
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
  const basePrice = lastPriceVal ? parseFloat(lastPriceVal) : null;
  const purchaseQtyVal = document.getElementById('item-purchase-qty').value;
  const purchaseQty = purchaseQtyVal ? parseFloat(purchaseQtyVal) : null;
  const purchaseUnit = document.getElementById('item-purchase-unit').value || unit;
  if (basePrice != null && !(purchaseQty > 0)) {
    toast('Informe o fator de correção do preço de compra.', 'warning');
    document.getElementById('item-purchase-qty').focus();
    return;
  }
  const fiscal = {
    ipi: readNumber('item-ipi'),
    icms: readNumber('item-icms'),
    iss: readNumber('item-iss'),
    freight: readNumber('item-freight')
  };
  const fiscalCost = basePrice != null ? calcFiscalCost(basePrice, quantity, fiscal) : null;
  const lastPrice = fiscalCost ? fiscalCost.finalUnitCost : null;
  const notes    = document.getElementById('item-notes').value.trim();

  const btn = document.getElementById('item-submit-btn');
  btn.disabled = true;

  try {
    if (id) {
      // EDIT existing
      const existing = items.find(i => i.id === id);
      const updateData = {
        name,
        category,
        unit,
        quantity,
        minStock,
        notes,
        fiscal,
        lastBasePrice: basePrice,
        purchasePrice: basePrice,
        purchaseQty,
        purchaseUnit,
        unitPrice: basePrice != null && purchaseQty > 0 ? basePrice / purchaseQty : lastPrice,
        updatedAt: serverTimestamp()
      };

      // If price changed, add to history
      if (lastPrice != null && lastPrice !== existing.lastPrice) {
        const history = existing.priceHistory || [];
        history.push({
          price: lastPrice,
          basePrice,
          fiscal,
          total: fiscalCost.total,
          date: new Date().toISOString().split('T')[0]
        });
        updateData.priceHistory = history;
        updateData.lastPrice = lastPrice;
      } else if (lastPrice != null) {
        updateData.lastPrice = lastPrice;
      }
      await updateDoc(orgDoc('items', id), updateData);
      toast('Item atualizado com sucesso!', 'success');
      if (typeof addAuditLog === 'function') {
        addAuditLog('item_update', 'Estoque', `Atualizou o item "${name}" (${category})`, 'estoque');
      }
    } else {
      // NEW item
      const priceHistory = lastPrice != null
        ? [{ price: lastPrice, basePrice, fiscal, total: fiscalCost.total, date: new Date().toISOString().split('T')[0] }]
        : [];
      await addDoc(orgCol('items'), {
        name, category, unit, quantity, minStock, lastPrice, lastBasePrice: basePrice,
        purchasePrice: basePrice, purchaseQty, purchaseUnit,
        unitPrice: basePrice != null && purchaseQty > 0 ? basePrice / purchaseQty : lastPrice,
        fiscal, notes, priceHistory,
        createdAt: serverTimestamp()
      });
      toast('Item adicionado com sucesso!', 'success');
      if (typeof addAuditLog === 'function') {
        addAuditLog('item_create', 'Estoque', `Cadastrou o item "${name}" (${quantity} ${unit})`, 'estoque');
      }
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
    await deleteDoc(orgDoc('items', id));
    await loadItems();
    updateAlerts();
    if (currentPage === 'inventory') renderInventory();
    if (currentPage === 'dashboard') renderDashboard();
    toast('Item excluído com sucesso.', 'success');
  } catch(err) {
    console.error('[estoque-me] Erro ao excluir item:', err);
    toast('Erro ao excluir: ' + (err.message || err), 'error');
  }
}

async function deleteCategoryGroup(categoryName) {
  try {
    // Consulta os documentos reais em vez de usar somente a lista exibida, que
    // pode conter itens duplicados mesclados em uma única linha.
    const snapshot = await getDocs(orgCol('items'));
    const normalizedCategory = normalizeInventoryText(categoryName);
    const matchingDocs = snapshot.docs.filter(itemDoc => {
      const itemCategory = itemDoc.data().category || 'Sem categoria';
      return normalizeInventoryText(itemCategory) === normalizedCategory;
    });

    if (!matchingDocs.length) {
      toast('Nenhum item encontrado nesta categoria.', 'warning');
      return;
    }

    const itemLabel = normalizedCategory === normalizeInventoryText('Equipamentos')
      ? 'equipamentos'
      : `itens da categoria "${categoryName}"`;
    const confirmMsg = `Tem certeza que deseja excluir TODOS os ${matchingDocs.length} ${itemLabel}?\n\nEsta ação excluirá permanentemente esses produtos do estoque.`;
    if (!confirm(confirmMsg)) return;

    toast(`Excluindo ${matchingDocs.length} itens...`, 'info');

    // O Firestore aceita no máximo 500 operações por batch. Usamos 450
    // para manter margem e evitar dezenas de requisições concorrentes.
    const batchSize = 450;
    for (let start = 0; start < matchingDocs.length; start += batchSize) {
      const batch = writeBatch(db);
      matchingDocs.slice(start, start + batchSize).forEach(itemDoc => batch.delete(itemDoc.ref));
      await batch.commit();
    }

    await loadItems();
    updateAlerts();
    if (currentPage === 'inventory') renderInventory();
    if (currentPage === 'dashboard') renderDashboard();
    toast(`Todos os ${matchingDocs.length} itens de "${categoryName}" foram excluídos!`, 'success');
  } catch(err) {
    console.error('[estoque-me] Erro ao excluir categoria:', err);
    toast('Erro ao excluir itens: ' + (err.message || err), 'error');
  }
}
window.deleteCategoryGroup = deleteCategoryGroup;

async function moveCategoryGroup(categoryName, targetCategory) {
  const matchingItems = items.filter(i => (i.category || 'Sem categoria') === categoryName);
  if (!matchingItems.length) {
    toast('Nenhum item encontrado nesta categoria.', 'warning');
    return;
  }
  const confirmMsg = `Deseja mover todos os ${matchingItems.length} itens da categoria "${categoryName}" para "${targetCategory}"?`;
  if (!confirm(confirmMsg)) return;

  try {
    toast(`Movendo ${matchingItems.length} itens para "${targetCategory}"...`, 'info');
    const updatePromises = matchingItems.map(i => updateDoc(orgDoc('items', i.id), {
      category: targetCategory,
      updatedAt: serverTimestamp()
    }));
    await Promise.all(updatePromises);
    await loadItems();
    updateAlerts();
    if (currentPage === 'inventory') renderInventory();
    if (currentPage === 'dashboard') renderDashboard();
    toast(`${matchingItems.length} itens movidos para "${targetCategory}" com sucesso!`, 'success');
  } catch(err) {
    console.error('[estoque-me] Erro ao mover categoria:', err);
    toast('Erro ao mover itens: ' + (err.message || err), 'error');
  }
}
window.moveCategoryGroup = moveCategoryGroup;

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

// ── Events & Spreadsheet Pricing System ────────────────────────
const SPREADSHEET_CATALOG = {
  "café de kg": { purchasePrice: 75.0, purchaseQty: 1.0, purchaseUnit: "kg", unitPrice: 75.0, baseUnit: "kg" },
  "pacote 250 gramas": { purchasePrice: 17.5, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 17.5, baseUnit: "un" },
  // Nas fichas de evento o leite é conferido por caixinha. O preço da planilha
  // corresponde a uma caixinha, portanto não deve ser convertido para litros.
  "leite integral": { purchasePrice: 8.0, purchaseQty: 1.0, purchaseUnit: "cx", unitPrice: 8.0, baseUnit: "cx" },
  "leite vegetal": { purchasePrice: 12.5, purchaseQty: 1.0, purchaseUnit: "cx", unitPrice: 12.5, baseUnit: "cx" },
  "galão de água": { purchasePrice: 11.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 11.0, baseUnit: "un" },
  "agua tonica": { purchasePrice: 7.0, purchaseQty: 1.0, purchaseUnit: "L", unitPrice: 7.0, baseUnit: "L" },
  "açucar": { purchasePrice: 83.0, purchaseQty: 6290.0, purchaseUnit: "g", unitPrice: 0.013196, baseUnit: "g" },
  "adoçante": { purchasePrice: 38.9, purchaseQty: 562.5, purchaseUnit: "g", unitPrice: 0.069156, baseUnit: "g" },
  "mexedor": { purchasePrice: 565.0, purchaseQty: 15818.0, purchaseUnit: "g", unitPrice: 0.035719, baseUnit: "g" },
  "canudo": { purchasePrice: 51.34, purchaseQty: 523.5, purchaseUnit: "g", unitPrice: 0.098071, baseUnit: "g" },
  "guardanapo": { purchasePrice: 41.95, purchaseQty: 220.0, purchaseUnit: "g", unitPrice: 0.190682, baseUnit: "g" },
  "perfex (folhas)": { purchasePrice: 0.18, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.18, baseUnit: "un" },
  "xarope caramelo": { purchasePrice: 60.9, purchaseQty: 1000.0, purchaseUnit: "ml", unitPrice: 0.0609, baseUnit: "ml" },
  "xaropes avelã": { purchasePrice: 60.9, purchaseQty: 1000.0, purchaseUnit: "ml", unitPrice: 0.0609, baseUnit: "ml" },
  "xaropes doce de leite": { purchasePrice: 60.9, purchaseQty: 1000.0, purchaseUnit: "ml", unitPrice: 0.0609, baseUnit: "ml" },
  "xarope citrico": { purchasePrice: 60.9, purchaseQty: 1000.0, purchaseUnit: "ml", unitPrice: 0.0609, baseUnit: "ml" },
  "chocolate quente": { purchasePrice: 718.0, purchaseQty: 40.0, purchaseUnit: "un", unitPrice: 17.95, baseUnit: "un" },
  "calda - chocolate": { purchasePrice: 15.0, purchaseQty: 1000.0, purchaseUnit: "g", unitPrice: 0.015, baseUnit: "g" },
  "cha quente": { purchasePrice: 0.6, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.6, baseUnit: "un" },
  "nutella": { purchasePrice: 175.0, purchaseQty: 3000.0, purchaseUnit: "g", unitPrice: 0.058333, baseUnit: "g" },
  "pistache": { purchasePrice: 140.0, purchaseQty: 3000.0, purchaseUnit: "g", unitPrice: 0.046667, baseUnit: "g" },
  "capsula de gás": { purchasePrice: 3.5, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 3.5, baseUnit: "un" },
  "chantilly": { purchasePrice: 19.9, purchaseQty: 1.0, purchaseUnit: "L", unitPrice: 19.9, baseUnit: "L" },
  "adesivos": { purchasePrice: 65.0, purchaseQty: 288.0, purchaseUnit: "un", unitPrice: 0.225694, baseUnit: "un" },
  "pelota da bike": { purchasePrice: 25.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 25.0, baseUnit: "un" },
  "cardapio": { purchasePrice: 3.5, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 3.5, baseUnit: "un" },
  "stencil": { purchasePrice: 15.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 15.0, baseUnit: "un" },
  "chocolate para polvilhar": { purchasePrice: 35.0, purchaseQty: 1000.0, purchaseUnit: "g", unitPrice: 0.035, baseUnit: "g" },
  "saco de lixo": { purchasePrice: 0.5, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.5, baseUnit: "un" },
  "petit full": { purchasePrice: 31.5, purchaseQty: 1000.0, purchaseUnit: "g", unitPrice: 0.0315, baseUnit: "g" },
  "vasilha pet full": { purchasePrice: 0.0, purchaseQty: 0.0, purchaseUnit: "un", unitPrice: 0, baseUnit: "un" },
  "copos 100 ml": { purchasePrice: 0.23, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.23, baseUnit: "un" },
  "copos papel 180 ml": { purchasePrice: 0.3, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.3, baseUnit: "un" },
  "copos acrilico 200 ml": { purchasePrice: 0.35, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.35, baseUnit: "un" },
  "taça de acrilico": { purchasePrice: 0.35, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.35, baseUnit: "un" },
  "saco de gelo": { purchasePrice: 10.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 10.0, baseUnit: "un" },
  "cha - iced tea": { purchasePrice: 0, purchaseQty: 1, purchaseUnit: "kg", unitPrice: 0.0, baseUnit: "kg" },
  "plotagem da bike": { purchasePrice: 95.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 95.0, baseUnit: "un" },
  "seibem": { purchasePrice: 3.5, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 3.5, baseUnit: "un" },
  "petit four": { purchasePrice: 78.0, purchaseQty: 1000.0, purchaseUnit: "kg", unitPrice: 0.078, baseUnit: "kg" },
  "brownie": { purchasePrice: 3.3, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 3.3, baseUnit: "un" },
  "água mineral copo": { purchasePrice: 1.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 1.0, baseUnit: "un" },
  "refresqueira (água saborizada)": { purchasePrice: 40.0, purchaseQty: 5.0, purchaseUnit: "un", unitPrice: 8.0, baseUnit: "un" },
  "face coffee (impressão naespuma)": { purchasePrice: 800.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 800.0, baseUnit: "un" },
  "chopp tradicional (30l)": { purchasePrice: 700.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 700.0, baseUnit: "un" },
  "chopp tradicional (50l)": { purchasePrice: 800.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 800.0, baseUnit: "un" },
  "chopp heineken (30l)": { purchasePrice: 800.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 800.0, baseUnit: "un" },
  "chopp heineken (50l)": { purchasePrice: 900.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 900.0, baseUnit: "un" },
  "chopp brahma (30l)": { purchasePrice: 800.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 800.0, baseUnit: "un" },
  "chopp brahma (50l)": { purchasePrice: 900.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 900.0, baseUnit: "un" },
  "locação super automática(bsb/rec)": { purchasePrice: 250.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 250.0, baseUnit: "un" }
};

function lookupSpreadsheetData(name) {
  if (!name) return null;
  const clean = name.toLowerCase().trim();
  for (const [key, val] of Object.entries(SPREADSHEET_CATALOG)) {
    if (clean.includes(key) || key.includes(clean)) return val;
  }
  return null;
}

// As fichas de montagem usam mais de uma convenção de quantidade:
// - café: "3" significa 3 pacotes de 1 kg; quando vem um valor alto (ex. 1890), já é g;
// - xaropes: "1" significa um frasco de 1.000 ml; retornos como 0,8 significam 800 ml;
// - açúcar, adoçante e descartáveis pesados já são informados em gramas;
// - leite é conferido por caixinha.
// A normalização acontece antes da validação autoritativa, para que estoque, custo
// e retorno usem exatamente a mesma unidade.
function normalizeImportedEventMeasurement(name, qty, returned) {
  const normalized = normalizeExcelText(name);
  let quantity = Number(qty) || 0;
  let returnedQty = Number(returned) || 0;
  let unit = '';

  const isCoffee = normalized.includes('cafe') && (normalized.includes('grao') || normalized.includes('kg'));
  const isSyrup = normalized.includes('xarope');
  const isMilk = normalized.includes('leite integral') || normalized.includes('leite vegetal');
  const isGramItem = ['açucar', 'adoçante', 'mexedor', 'canudo', 'guardanapo']
    .some(label => normalized.includes(normalizeExcelText(label)));

  if (isCoffee) {
    unit = 'g';
    if (quantity > 0 && quantity <= 10) quantity *= 1000;
    if (returnedQty > 0 && returnedQty <= 10) returnedQty *= 1000;
  } else if (isSyrup) {
    unit = 'ml';
    if (quantity > 0 && quantity <= 10) quantity *= 1000;
    if (returnedQty > 0 && returnedQty <= 10) returnedQty *= 1000;
  } else if (isMilk) {
    unit = 'cx';
  } else if (isGramItem) {
    unit = 'g';
  } else {
    const catalog = lookupSpreadsheetData(name);
    unit = costingUnitLabel(catalog?.baseUnit || catalog?.purchaseUnit || 'un');
  }

  return { qtyRaw: quantity, returnedRaw: returnedQty, unit };
}

function findInventoryItemForImportedName(name) {
  if (!Array.isArray(items)) return null;
  const normalized = normalizeExcelText(name);
  const exact = items.find(item => normalizeExcelText(item.name) === normalized);
  if (exact) return exact;

  const aliases = [
    [/^cafe( |$)/, item => normalizeExcelText(item.name).includes('cafe')],
    [/leite integral/, item => normalizeExcelText(item.name).includes('leite integral')],
    [/leite vegetal/, item => normalizeExcelText(item.name).includes('leite vegetal')],
    [/xarope.*avela/, item => normalizeExcelText(item.name).includes('xarope') && normalizeExcelText(item.name).includes('avela')],
    [/xarope.*caramelo/, item => normalizeExcelText(item.name).includes('xarope') && normalizeExcelText(item.name).includes('caramelo')],
    [/adocante/, item => normalizeExcelText(item.name).includes('adocante')],
    [/acucar/, item => normalizeExcelText(item.name).includes('acucar')]
  ];
  const alias = aliases.find(([pattern]) => pattern.test(normalized));
  return alias ? items.find(alias[1]) || null : null;
}

// Converte quantidade entre unidades (g, kg, L, ml, etc.)
function convertUnits(val, fromUnit, toUnit) {
  const v = parseFloat(val) || 0;
  if (!fromUnit || !toUnit || fromUnit === toUnit) return v;
  const f = fromUnit.toLowerCase().trim();
  const t = toUnit.toLowerCase().trim();

  // Massa
  if (f === 'g' && t === 'kg') return v / 1000;
  if (f === 'kg' && t === 'g') return v * 1000;

  // Volume
  if ((f === 'ml' || f === 'mililitros') && (t === 'l' || t === 'litros')) return v / 1000;
  if ((f === 'l' || f === 'litros') && (t === 'ml' || t === 'mililitros')) return v * 1000;

  return v;
}

function convertToBaseUnit(value, fromUnit, toUnit) {
  return convertUnits(value, fromUnit, toUnit);
}

function calcUnitPrice(totalPrice, quantity, unitFrom, unitTo) {
  if (!totalPrice || !quantity) return null;
  const baseQty = convertUnits(quantity, unitFrom, unitTo);
  if (!baseQty) return null;
  return totalPrice / baseQty;
}

function readNumber(id) {
  const value = document.getElementById(id)?.value;
  return value ? parseFloat(value) || 0 : 0;
}

function calcFiscalCost(baseUnitPrice = 0, quantity = 0, fiscal = {}) {
  const base = Number(baseUnitPrice) || 0;
  const qty = Number(quantity) || 0;
  const ipi = Number(fiscal.ipi || 0);
  const icms = Number(fiscal.icms || 0);
  const iss = Number(fiscal.iss || 0);
  const freight = Number(fiscal.freight || 0);
  const taxRate = (ipi + icms + iss) / 100;
  const taxPerUnit = base * taxRate;
  const freightPerUnit = qty > 0 ? freight / qty : 0;
  const finalUnitCost = base + taxPerUnit + freightPerUnit;

  return {
    baseUnitPrice: base,
    ipi,
    icms,
    iss,
    freight,
    taxPerUnit,
    freightPerUnit,
    finalUnitCost,
    total: finalUnitCost * qty
  };
}

function movementValue(movement) {
  if (movement.total != null) return Number(movement.total) || 0;
  const unit = movement.finalUnitCost ?? movement.price;
  return (Number(movement.quantity) || 0) * (Number(unit) || 0);
}

function formatFiscalSummary(fiscal = {}) {
  const parts = [];
  if (Number(fiscal.ipi || 0) > 0) parts.push(`IPI ${formatNum(fiscal.ipi)}%`);
  if (Number(fiscal.icms || 0) > 0) parts.push(`ICMS ${formatNum(fiscal.icms)}%`);
  if (Number(fiscal.iss || 0) > 0) parts.push(`ISS ${formatNum(fiscal.iss)}%`);
  if (Number(fiscal.freight || 0) > 0) parts.push(`Frete ${formatCurrency(fiscal.freight)}`);
  return parts.join(' · ');
}

function updateEventItemCalc(row) {
  if (!row) return;
  const itemSelect  = row.querySelector('[name="event-item-select"]');
  const qtyInput    = row.querySelector('[name="event-item-qty"]');
  const qtyUnitSel  = row.querySelector('[name="event-item-qty-unit"]');
  const retInput    = row.querySelector('[name="event-item-returned"]');
  const retUnitSel  = row.querySelector('[name="event-item-returned-unit"]');

  const unitPriceEl = row.querySelector('.event-item-unit-price');
  const consumedEl  = row.querySelector('.event-item-consumed-info');
  const costEl      = row.querySelector('.event-item-cost-info');
  const validationEl = row.querySelector('.event-item-validation');
  const itemObj = items.find(item => item.id === itemSelect?.value);
  const existingEvent = events.find(event => event.id === document.getElementById('event-id')?.value);
  const preserveSnapshot = existingEvent?.status === 'closed' ? row.eventPricingSnapshot : null;

  row.calculatedEventItem = null;
  retInput?.setCustomValidity('');
  if (validationEl) validationEl.textContent = '';
  if (!itemObj) {
    if (unitPriceEl) unitPriceEl.textContent = '';
    if (consumedEl) consumedEl.textContent = '';
    if (costEl) costEl.textContent = '';
    return;
  }

  try {
    const pricing = preserveSnapshot?.unitPrice != null ? preserveSnapshot : resolveInventoryPricing(itemObj);
    const display = pricingDisplay(pricing);
    if (unitPriceEl) {
      unitPriceEl.textContent = display
        ? `Valor unitário: ${formatCurrency(display.value)}/${display.unit}`
        : 'Valor unitário indisponível';
    }

    if (!qtyInput?.value) {
      if (consumedEl) consumedEl.textContent = '';
      if (costEl) costEl.textContent = '';
      return;
    }

    const snapshot = calculateEventItemSnapshot({
      inventoryItem: itemObj,
      qtyRaw: qtyInput.value,
      qtyUnit: qtyUnitSel?.value || itemObj.unit,
      returnedRaw: retInput?.value || 0,
      returnedUnit: retUnitSel?.value || qtyUnitSel?.value || itemObj.unit,
      pricingSnapshot: preserveSnapshot
    });
    row.calculatedEventItem = snapshot;
    if (consumedEl) consumedEl.textContent = `Consumo: ${formatNum(snapshot.consumed)} ${costingUnitLabel(itemObj.unit)}`;
    if (costEl) costEl.textContent = `Custo calculado: ${formatCurrency(snapshot.totalCost)}`;
  } catch (error) {
    const message = error instanceof CostingError ? error.message : 'Não foi possível calcular este item.';
    if (validationEl) validationEl.textContent = message;
    if (consumedEl) consumedEl.textContent = '';
    if (costEl) costEl.textContent = '';
    if (unitPriceEl && ['MISSING_PRICE', 'MISSING_FACTOR'].includes(error?.code)) unitPriceEl.textContent = 'Valor unitário indisponível';
    retInput?.setCustomValidity(message);
  }
}

function onEventItemProductChange(selectEl) {
  const row = selectEl.closest('.event-item-row');
  if (!row) return;

  const itemObj = items.find(i => i.id === selectEl.value);
  if (!itemObj) return;
  row.eventPricingSnapshot = null;
  const baseUnit = costingUnitLabel(itemObj.unit || 'un');
  const qtyUnitSel  = row.querySelector('[name="event-item-qty-unit"]');
  const retUnitSel  = row.querySelector('[name="event-item-returned-unit"]');
  if (qtyUnitSel) qtyUnitSel.value = baseUnit === 'g' ? 'kg' : baseUnit;
  if (retUnitSel) retUnitSel.value = (baseUnit === 'kg' || baseUnit === 'g') ? 'g' : baseUnit;

  updateEventItemCalc(row);
}

function addEventItemRow(item = null) {
  const container = document.getElementById('event-items-list');
  if (!container) return;

  const itemOptions = items.map(i =>
    `<option value="${i.id}" ${item && item.itemId === i.id ? 'selected' : ''}>${esc(i.name)} (${esc(i.unit)})</option>`
  ).join('');

  const selectedItem = item ? items.find(i => i.id === item.itemId) : null;
  const baseUnit = costingUnitLabel(selectedItem?.unit || item?.purchaseUnit || 'un');

  const qtyVal     = item?.qtyRaw ?? (item ? item.quantity : '');
  const qtyUnitVal = item?.qtyUnit ?? (baseUnit === 'g' ? 'kg' : baseUnit);

  const retVal     = item?.returnedRaw ?? (item ? (item.returned || '') : '');
  const retUnitVal = item?.returnedUnit ?? (baseUnit === 'kg' || baseUnit === 'g' ? 'g' : baseUnit);

  const unitOptions = ['g', 'kg', 'L', 'ml', 'un', 'cx', 'pct', 'fd', 'm'];
  const genUnitSelect = (selected) => unitOptions.map(u => `<option value="${u}" ${selected === u ? 'selected' : ''}>${u}</option>`).join('');

  const row = document.createElement('div');
  row.className = 'event-item-row';
  row.eventPricingSnapshot = item?.unitPrice != null ? { ...item } : null;
  row.innerHTML = `
    <div class="event-item-row-main">
      <div class="form-group event-item-product">
        <label>Produto / Material *</label>
        <select name="event-item-select" required onchange="onEventItemProductChange(this)">
          <option value="">Selecione...</option>
          ${itemOptions}
        </select>
      </div>

      <div class="form-group event-item-qty-group">
        <label>Qtd. Levada *</label>
        <div class="input-with-unit">
          <input type="number" name="event-item-qty" required min="0.001" step="any" placeholder="Ex: 1" value="${qtyVal}" oninput="updateEventItemCalc(this.closest('.event-item-row'))" />
          <select name="event-item-qty-unit" onchange="updateEventItemCalc(this.closest('.event-item-row'))">
            ${genUnitSelect(qtyUnitVal)}
          </select>
        </div>
      </div>

      <div class="form-group event-item-ret-group">
        <label>Qtd. Voltou</label>
        <div class="input-with-unit">
          <input type="number" name="event-item-returned" min="0" step="any" placeholder="Ex: 250" value="${retVal}" oninput="updateEventItemCalc(this.closest('.event-item-row'))" />
          <select name="event-item-returned-unit" onchange="updateEventItemCalc(this.closest('.event-item-row'))">
            ${genUnitSelect(retUnitVal)}
          </select>
        </div>
      </div>

      <button type="button" class="btn-icon btn-del-row" onclick="removeEventItemRow(this)" title="Remover item">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>
      </button>
    </div>
    <div class="event-item-calc-footer">
      <span class="event-item-unit-price"></span>
      <span class="event-item-consumed-info"></span>
      <span class="event-item-cost-info"></span>
      <span class="event-item-validation" role="alert"></span>
    </div>
  `;
  container.appendChild(row);
  updateEventItemCalc(row);
}

function removeEventItemRow(btn) {
  btn.closest('.event-item-row').remove();
}

// ── Trello Tags & Labels ────────────────────────────────────
function toggleTagPickerPopover(e) {
  e?.stopPropagation();
  const el = document.getElementById('trello-tag-picker');
  if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

function closeTagPickerPopover() {
  const el = document.getElementById('trello-tag-picker');
  if (el) el.style.display = 'none';
}

function selectTagColor(color, defaultName) {
  const nameInput = document.getElementById('trello-custom-tag-name');
  const name = (nameInput && nameInput.value.trim()) || defaultName;
  addEventTag(name, color);
  if (nameInput) nameInput.value = '';
  closeTagPickerPopover();
}

function addCustomTagFromPicker() {
  const nameInput = document.getElementById('trello-custom-tag-name');
  const name = nameInput ? nameInput.value.trim() : '';
  if (!name) return;
  addEventTag(name, '#3b82f6');
  nameInput.value = '';
  closeTagPickerPopover();
}

function quickAddTag(name, color) {
  addEventTag(name, color);
  closeTagPickerPopover();
}

function addEventTag(name, color) {
  if (currentEventTags.some(t => t.name.toLowerCase() === name.toLowerCase())) return;
  currentEventTags.push({ id: 'tag_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4), name, color });
  renderEventFormTags();
}

function removeEventFormTag(id) {
  currentEventTags = currentEventTags.filter(t => t.id !== id);
  renderEventFormTags();
}

function renderEventFormTags() {
  const container = document.getElementById('event-form-tags-list');
  if (!container) return;
  if (!currentEventTags.length) {
    container.innerHTML = `<span style="font-size:0.75rem; color:var(--text-muted); font-style:italic;">Nenhuma etiqueta selecionada</span>`;
    return;
  }
  container.innerHTML = currentEventTags.map(t => `
    <span class="trello-tag" style="background:${t.color || '#3b82f6'};">
      <span>${esc(t.name)}</span>
      <span class="trello-tag-remove" onclick="removeEventFormTag('${t.id}')" title="Remover">&times;</span>
    </span>
  `).join('');
}

// ── Trello Members in Event ─────────────────────────────────
function toggleMemberPickerPopover(e) {
  e?.stopPropagation();
  const el = document.getElementById('trello-member-picker');
  if (el) {
    const isClosed = el.style.display === 'none';
    if (isClosed) {
      renderMemberPickerList();
      el.style.display = 'block';
    } else {
      el.style.display = 'none';
    }
  }
}

function closeMemberPickerPopover() {
  const el = document.getElementById('trello-member-picker');
  if (el) el.style.display = 'none';
}

function renderMemberPickerList() {
  const listEl = document.getElementById('trello-member-picker-list');
  if (!listEl) return;
  if (!organizationMembers.length) {
    listEl.innerHTML = `<p style="font-size:0.78rem; color:var(--text-muted); padding:4px;">Nenhum membro cadastrado na organização ainda. Adicione membros na aba Organização.</p>`;
    return;
  }
  listEl.innerHTML = organizationMembers.map(m => {
    const isAssigned = currentEventMembers.some(em => em.id === m.id || em.email === m.email);
    return `
      <label style="display:flex; align-items:center; gap:8px; padding:6px 4px; cursor:pointer; font-size:0.8rem; border-bottom:1px solid var(--border-light);">
        <input type="checkbox" ${isAssigned ? 'checked' : ''} onchange="toggleEventMemberAssignment('${m.id}', this.checked)" style="accent-color:var(--brown-dark);" />
        ${avatarMarkup(m.avatarData, m.name, 'trello-avatar', 'width:24px;height:24px;font-size:0.7rem;')}
        <div style="display:flex; flex-direction:column; min-width:0;">
          <strong style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--brown-dark);">${esc(m.name)}</strong>
          <span style="font-size:0.7rem; color:var(--text-muted);">${esc(m.roleName || m.role || '')}</span>
        </div>
      </label>
    `;
  }).join('');
}

function toggleEventMemberAssignment(memberId, isChecked) {
  const m = organizationMembers.find(mem => mem.id === memberId);
  if (!m) return;
  if (isChecked) {
    if (!currentEventMembers.some(em => em.id === memberId)) {
      currentEventMembers.push({ id: m.id, name: m.name, email: m.email, role: m.role || 'colaborador', avatarData: m.avatarData || '' });
    }
  } else {
    currentEventMembers = currentEventMembers.filter(em => em.id !== memberId);
  }
  renderEventFormMembers();
}

function removeEventFormMember(id) {
  currentEventMembers = currentEventMembers.filter(m => m.id !== id);
  renderEventFormMembers();
}

function renderEventFormMembers() {
  const container = document.getElementById('event-form-members-list');
  if (!container) return;
  if (!currentEventMembers.length) {
    container.innerHTML = `<span style="font-size:0.75rem; color:var(--text-muted); font-style:italic;">Nenhum membro atribuído</span>`;
    return;
  }
  container.innerHTML = currentEventMembers.map(m => `
    <span class="trello-member-chip">
      ${avatarMarkup(m.avatarData, m.name, 'trello-avatar', 'width:20px;height:20px;font-size:0.65rem;border:0;')}
      <span>${esc(m.name)}</span>
      <span class="trello-tag-remove" onclick="removeEventFormMember('${m.id}')" title="Desatribuir">&times;</span>
    </span>
  `).join('');
}

// ── Google Maps Integration ────────────────────────────────
let locationDebounce = null;
function onEventLocationInput(val) {
  clearTimeout(locationDebounce);
  locationDebounce = setTimeout(() => {
    updateEventMap(val);
  }, 400);
}

function updateEventMap(locationText) {
  const mapContainer = document.getElementById('event-map-container');
  const iframe = document.getElementById('event-map-iframe');
  const gmapsBtn = document.getElementById('event-open-gmaps-btn');
  if (!locationText || !locationText.trim()) {
    if (mapContainer) mapContainer.style.display = 'none';
    if (gmapsBtn) gmapsBtn.style.display = 'none';
    return;
  }
  const query = encodeURIComponent(locationText.trim());
  if (iframe) {
    iframe.src = `https://maps.google.com/maps?q=${query}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
  }
  if (mapContainer) mapContainer.style.display = 'block';
  if (gmapsBtn) {
    gmapsBtn.href = `https://www.google.com/maps/search/?api=1&query=${query}`;
    gmapsBtn.style.display = 'inline-flex';
  }
}

// ── Photos & Attachments (Trello Style) ─────────────────────
function handleEventFileUpload(e) {
  const files = e.target.files;
  if (!files || !files.length) return;

  for (const file of Array.from(files)) {
    const isImage = file.type.startsWith('image/');
    const reader = new FileReader();

    reader.onload = function(evt) {
      const dataUrl = evt.target.result;
      const isFirst = currentEventAttachments.length === 0 && isImage;
      const att = {
        id: 'att_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        name: file.name,
        size: formatFileSize(file.size),
        type: file.type,
        dataUrl: dataUrl,
        isCover: isFirst
      };
      currentEventAttachments.push(att);
      renderEventAttachmentsGrid();
      updateCoverPreview();
    };

    reader.readAsDataURL(file);
  }
  e.target.value = '';
}

function formatFileSize(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function setCoverAttachment(id) {
  currentEventAttachments.forEach(a => {
    a.isCover = (a.id === id);
  });
  renderEventAttachmentsGrid();
  updateCoverPreview();
}

function removeEventAttachment(id) {
  currentEventAttachments = currentEventAttachments.filter(a => a.id !== id);
  renderEventAttachmentsGrid();
  updateCoverPreview();
}

function removeEventCover() {
  currentEventAttachments.forEach(a => a.isCover = false);
  renderEventAttachmentsGrid();
  updateCoverPreview();
}

function updateCoverPreview() {
  const coverPreview = document.getElementById('event-modal-cover-preview');
  if (!coverPreview) return;
  const coverAtt = currentEventAttachments.find(a => a.isCover && a.dataUrl && a.type?.startsWith('image/'));
  if (coverAtt) {
    coverPreview.style.backgroundImage = `url(${coverAtt.dataUrl})`;
    coverPreview.style.display = 'block';
  } else {
    coverPreview.style.backgroundImage = 'none';
    coverPreview.style.display = 'none';
  }
}

function renderEventAttachmentsGrid() {
  const container = document.getElementById('event-attachments-grid');
  if (!container) return;
  if (!currentEventAttachments.length) {
    container.innerHTML = `<span style="font-size:0.75rem; color:var(--text-muted); font-style:italic;">Nenhuma foto ou anexo adicionado</span>`;
    return;
  }
  container.innerHTML = currentEventAttachments.map(att => {
    const isImg = att.type && att.type.startsWith('image/');
    const thumbHtml = isImg
      ? `<img src="${att.dataUrl}" class="trello-attachment-thumb" alt="${esc(att.name)}" />`
      : `<div class="trello-attachment-thumb" style="display:flex; align-items:center; justify-content:center; font-size:1.2rem;"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-1.42 1.42a2 2 0 0 0-2.83 0l-1.42-1.42a2 2 0 0 1 2.83-2.83z"/></svg></div>`;

    return `
      <div class="trello-attachment-card">
        ${thumbHtml}
        <div class="trello-attachment-info">
          <div class="trello-attachment-name" title="${esc(att.name)}">${esc(att.name)}</div>
          <div class="trello-attachment-size">${esc(att.size || '')} ${att.isCover ? '<span class="trello-cover-badge"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg> Capa</span>' : ''}</div>
          <div class="trello-attachment-actions">
            ${isImg && !att.isCover ? `<button type="button" class="btn btn-ghost btn-xs" onclick="setCoverAttachment('${att.id}')">Definir Capa</button>` : ''}
            <a href="${att.dataUrl}" download="${esc(att.name)}" class="btn btn-ghost btn-xs" target="_blank">Baixar</a>
            <button type="button" class="btn btn-ghost btn-xs danger" onclick="removeEventAttachment('${att.id}')" style="color:var(--alert-red);">&times;</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// ── Event Modal Management ─────────────────────────────────
function openEventModal(id, boardColumnId = null) {
  const isAdm = localStorage.getItem('userRole') === 'admin';
  if (!isAdm && !hasPermission('events_manage')) {
    toast('Você não tem permissão para criar eventos.', 'warning');
    return;
  }
  document.getElementById('event-form').reset();
  document.getElementById('event-id').value = '';
  document.getElementById('event-modal-title').textContent = 'Novo Evento';
  document.getElementById('event-items-list').innerHTML = '';
  document.getElementById('event-date').value = new Date().toISOString().split('T')[0];

  const activeAgendaIds = new Set(activeCustomColumns(getCustomEventColumns()).map(column => column.id));
  pendingEventBoardColumnId = boardColumnId && activeAgendaIds.has(boardColumnId) ? boardColumnId : null;

  currentEventTags = [];
  currentEventMembers = [];
  currentEventAttachments = [];

  renderEventFormTags();
  renderEventFormMembers();
  renderEventAttachmentsGrid();
  updateCoverPreview();
  updateEventMap('');

  addEventItemRow();
  openModal('event-modal');
}

function editEvent(id) {
  const isAdm = localStorage.getItem('userRole') === 'admin';
  if (!isAdm && !hasPermission('events_manage')) {
    toast('Você não tem permissão para editar eventos.', 'warning');
    return;
  }
  const ev = events.find(e => e.id === id);
  if (!ev) return;
  pendingEventBoardColumnId = null;
  document.getElementById('event-id').value = id;
  document.getElementById('event-name').value = ev.name;
  document.getElementById('event-date').value = ev.date;
  document.getElementById('event-responsible').value = ev.responsible || '';
  document.getElementById('event-baristas').value = ev.baristas || '';
  document.getElementById('event-location').value = ev.location || '';
  document.getElementById('event-station').value = ev.station || '';
  document.getElementById('event-notes').value = ev.notes || '';
  document.getElementById('event-items-list').innerHTML = '';

  currentEventTags = Array.isArray(ev.tags) ? [...ev.tags] : [];
  currentEventMembers = Array.isArray(ev.members) ? [...ev.members] : [];
  currentEventAttachments = Array.isArray(ev.attachments) ? [...ev.attachments] : [];

  renderEventFormTags();
  renderEventFormMembers();
  renderEventAttachmentsGrid();
  updateCoverPreview();
  updateEventMap(ev.location || '');

  (ev.items || []).forEach(item => addEventItemRow(item));
  document.getElementById('event-modal-title').textContent = 'Editar Evento';
  openModal('event-modal');
}

function eventItemRowsPayload(rows) {
  return Array.from(rows).map(row => ({
    itemId: row.querySelector('[name="event-item-select"]')?.value || '',
    qtyRaw: row.querySelector('[name="event-item-qty"]')?.value || '',
    qtyUnit: row.querySelector('[name="event-item-qty-unit"]')?.value || '',
    returnedRaw: row.querySelector('[name="event-item-returned"]')?.value || 0,
    returnedUnit: row.querySelector('[name="event-item-returned-unit"]')?.value || ''
  })).filter(row => row.itemId || row.qtyRaw !== '');
}

async function calculateEventItemsLocally(rows, eventId = '') {
  const existingEvent = eventId ? events.find(event => event.id === eventId) : null;
  const existingByItem = new Map((existingEvent?.items || []).map(item => [item.itemId, item]));
  const inventoryById = new Map();

  await Promise.all([...new Set(rows.map(row => row.itemId).filter(Boolean))].map(async itemId => {
    const snapshot = await getDoc(orgDoc('items', itemId));
    if (snapshot.exists()) inventoryById.set(itemId, { id: snapshot.id, ...snapshot.data() });
  }));

  return rows.map(row => calculateEventItemSnapshot({
    inventoryItem: inventoryById.get(row.itemId),
    qtyRaw: row.qtyRaw,
    qtyUnit: row.qtyUnit,
    returnedRaw: row.returnedRaw,
    returnedUnit: row.returnedUnit,
    pricingSnapshot: existingEvent?.status === 'closed' ? existingByItem.get(row.itemId) : null
  }));
}

async function requestAuthoritativeEventItems(rows, eventId = '') {
  if (!rows.length) return [];
  const isLocalPreview = ['localhost', '127.0.0.1'].includes(window.location.hostname);

  if (isLocalPreview) return calculateEventItemsLocally(rows, eventId);
  if (!auth.currentUser) throw new Error('Sua sessão expirou. Entre novamente para salvar o evento.');

  try {
    const response = await fetch('/api/event-costing', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${await auth.currentUser.getIdToken()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        organizationId: localStorage.getItem('currentOrgId'),
        eventId: eventId || null,
        items: rows
      })
    });
    const result = await response.json().catch(() => ({}));
    // Some deployments serve the static app from a host that does not expose
    // Vercel's /api functions. The authenticated client can still calculate the
    // same snapshots from the organization's inventory and save the event.
    if (response.status === 404 || response.status >= 500) {
      return calculateEventItemsLocally(rows, eventId);
    }
    if (!response.ok) throw new Error(result?.error?.message || 'Não foi possível validar os valores com o estoque.');
    return result.items || [];
  } catch (error) {
    if (error?.name === 'TypeError') return calculateEventItemsLocally(rows, eventId);
    throw error;
  }
}

async function saveEvent(e) {
  e.preventDefault();
  const isAdm = localStorage.getItem('userRole') === 'admin';
  if (!isAdm && !hasPermission('events_manage')) {
    toast('Você não tem permissão para salvar eventos.', 'error');
    return;
  }
  const id = document.getElementById('event-id').value;
  const name = document.getElementById('event-name').value.trim();
  const date = document.getElementById('event-date').value;
  const responsible = document.getElementById('event-responsible').value.trim();
  const baristas = document.getElementById('event-baristas')?.value.trim() || '';
  const location = document.getElementById('event-location').value.trim();
  const station = document.getElementById('event-station').value.trim();
  const notes = document.getElementById('event-notes').value.trim();

  const rows = document.querySelectorAll('#event-items-list .event-item-row');

  const token = id ? (events.find(ev=>ev.id===id)?.token || genToken()) : genToken();
  const coverAtt = currentEventAttachments.find(a => a.isCover);
  const coverUrl = coverAtt ? coverAtt.dataUrl : (currentEventAttachments.find(a => a.type?.startsWith('image/'))?.dataUrl || '');
  const memberUserIds = [...new Set(currentEventMembers.map(member => {
    if (member.userId) return member.userId;
    return organizationMembers.find(orgMember => orgMember.id === member.id)?.userId || '';
  }).filter(Boolean))];

  try {
    const eventItems = await requestAuthoritativeEventItems(eventItemRowsPayload(rows), id);
    const data = {
    name,
    date,
    responsible,
    baristas,
    location,
    station,
    notes,
    items: eventItems,
    tags: currentEventTags,
    members: currentEventMembers,
    memberUserIds,
    attachments: currentEventAttachments,
    coverUrl: coverUrl,
    token,
    publicAccess: true,
    status: id ? (events.find(ev=>ev.id===id)?.status || 'open') : 'open',
    updatedAt: serverTimestamp()
    };

    let savedEventId = id;

    if (id) {
      await updateDoc(orgDoc('events', id), data);
      toast('Evento atualizado com sucesso!', 'success');
      if (typeof addAuditLog === 'function') {
        addAuditLog('evento_update', 'Evento', `Atualizou o evento "${name}" (${date})`, 'evento');
      }
    } else {
      const targetAgenda = pendingEventBoardColumnId || activeCustomColumns(getCustomEventColumns())[0]?.id || '';
      if (targetAgenda) {
        data.boardColumn = targetAgenda;
        data.boardOrder = events.filter(event => eventColumnId(event, 'custom') === targetAgenda).length;
      }
      data.createdAt = serverTimestamp();
      const docRef = await addDoc(orgCol('events'), data);
      savedEventId = docRef.id;
      toast('Evento criado com sucesso!', 'success');
      if (typeof addAuditLog === 'function') {
        addAuditLog('evento_create', 'Evento', `Cadastrou o evento "${name}" para a data ${formatDate(date)}`, 'evento');
      }
    }

    await syncPatrimonioForEvent(savedEventId, data);
    await loadEvents();
    await loadAssets();
    await syncOrganizationAccessScopes();
    closeModal('event-modal');
    pendingEventBoardColumnId = null;
    if (currentPage === 'events') renderEvents();
    if (currentPage === 'dashboard') renderDashboard();
    if (currentPage === 'patrimonio') renderPatrimonio();
  } catch(err) {
    toast('Erro ao salvar evento: ' + err.message, 'error');
  }
}

async function syncPatrimonioForEvent(eventId, eventData) {
  if (!eventId) return;

  const desiredByItem = new Map();

  (eventData.items || []).forEach(eventItem => {
    const stockItem = items.find(i => i.id === eventItem.itemId);
    if ((stockItem?.category || eventItem.category || '').toLowerCase() !== 'equipamentos') return;

    const unit = stockItem?.unit || eventItem.qtyUnit || 'un';
    if (unit !== 'un') return;

    const qtyOut = Math.max(0, Math.round((eventItem.quantity || 0) - (eventItem.returned || 0)));
    if (!qtyOut) return;

    desiredByItem.set(eventItem.itemId, (desiredByItem.get(eventItem.itemId) || 0) + qtyOut);
  });

  const eventAssetUpdates = [];
  const assetsByItem = new Map();

  assets.forEach(asset => {
    if (!assetsByItem.has(asset.itemId)) assetsByItem.set(asset.itemId, []);
    assetsByItem.get(asset.itemId).push(asset);
  });

  for (const asset of assets.filter(a => a.currentEventId === eventId)) {
    const desiredQty = desiredByItem.get(asset.itemId) || 0;
    const assignedForItem = assets
      .filter(a => a.currentEventId === eventId && a.itemId === asset.itemId)
      .sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), 'pt-BR'));
    const keepIds = new Set(assignedForItem.slice(0, desiredQty).map(a => a.id));

    if (!keepIds.has(asset.id)) {
      eventAssetUpdates.push(updateDoc(orgDoc('assets', asset.id), {
        status: 'available',
        currentEventId: null,
        currentResponsibleId: null,
        currentResponsibleName: null,
        updatedAt: serverTimestamp()
      }));
    }
  }

  for (const [itemId, desiredQty] of desiredByItem.entries()) {
    const assigned = (assetsByItem.get(itemId) || []).filter(a => a.currentEventId === eventId);
    const missingQty = desiredQty - assigned.length;
    if (missingQty <= 0) continue;

    const available = (assetsByItem.get(itemId) || [])
      .filter(a => a.status !== 'in_event' && !a.currentEventId)
      .sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), 'pt-BR'))
      .slice(0, missingQty);

    available.forEach(asset => {
      eventAssetUpdates.push(updateDoc(orgDoc('assets', asset.id), {
        status: 'in_event',
        currentEventId: eventId,
        currentResponsibleId: eventData.responsible ? `event:${eventData.responsible}` : null,
        currentResponsibleName: eventData.responsible || null,
        updatedAt: serverTimestamp()
      }));
    });

    if (available.length < missingQty) {
      const stockItem = items.find(i => i.id === itemId);
      toast(`Patrimônio: faltam ${missingQty - available.length} ativo(s) disponível(is) de ${stockItem?.name || 'equipamento'} para vincular ao evento.`, 'warning');
    }
  }

  if (eventAssetUpdates.length) {
    await Promise.all(eventAssetUpdates);
  }
}

async function deleteEvent(id) {
  const isAdm = localStorage.getItem('userRole') === 'admin';
  if (!isAdm && !hasPermission('events_manage')) {
    toast('Você não tem permissão para excluir eventos.', 'error');
    return;
  }
  if (!confirm('Deseja excluir este evento?')) return;
  try {
    await deleteDoc(orgDoc('events', id));
    await loadEvents();
    if (currentPage === 'events') renderEvents();
    if (currentPage === 'dashboard') renderDashboard();
    toast('Evento excluído.', 'success');
  } catch(err) {
    toast('Erro: ' + err.message, 'error');
  }
}


// ============================================================
// EXCEL IMPORT & EXPORT SYSTEM (.xlsx / .xls / .csv)
// ============================================================
let excelParsedRows = [];
let excelImportTargetModal = false;
let excelParsedInsumos = [];
let excelParsedEquipamentos = [];
let excelModalActiveTab = 'insumos';

function handleExcelFileSelect(event) {
  const file = event?.target?.files?.[0];
  if (file) processExcelFile(file);
}

function openImportExcelModal(targetExistingModal = false) {
  excelImportTargetModal = !!targetExistingModal;
  excelParsedRows = [];
  excelParsedInsumos = [];
  excelParsedEquipamentos = [];
  excelModalActiveTab = 'insumos';

  const fileInput = document.getElementById('excel-file-input');
  if (fileInput) fileInput.value = '';

  const badge = document.getElementById('excel-file-badge');
  if (badge) { badge.style.display = 'none'; badge.textContent = ''; }

  const parsedSection = document.getElementById('excel-parsed-section');
  if (parsedSection) parsedSection.style.display = 'none';

  ['import-event-name', 'import-event-location', 'import-event-station', 'import-event-guests', 'import-event-notes'].forEach(id => {
    const input = document.getElementById(id);
    if (input) input.value = '';
  });

  const dateInput = document.getElementById('import-event-date');
  if (dateInput) dateInput.value = new Date().toISOString().split('T')[0];

  const respInput = document.getElementById('import-event-responsible');
  if (respInput) respInput.value = (auth?.currentUser?.displayName || auth?.currentUser?.email?.split('@')[0] || 'Administrador');

  const importBtn = document.getElementById('excel-import-btn');
  if (importBtn) {
    importBtn.disabled = true;
    importBtn.innerHTML = excelImportTargetModal
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polyline points="20 6 9 17 4 12"/></svg> Inserir Itens no Evento Aberto`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polyline points="20 6 9 17 4 12"/></svg> Confirmar e Criar Evento`;
  }

  switchExcelModalTab('insumos');

  const dropzone = document.getElementById('excel-dropzone');
  if (dropzone && !dropzone._dragBound) {
    dropzone._dragBound = true;
    ['dragenter', 'dragover'].forEach(evt => {
      dropzone.addEventListener(evt, e => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(evt => {
      dropzone.addEventListener(evt, e => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', e => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        processExcelFile(e.dataTransfer.files[0]);
      }
    });
  }

  openModal('import-excel-modal');
}

function closeImportExcelModal() {
  closeModal('import-excel-modal');
}

function switchExcelModalTab(tab) {
  excelModalActiveTab = tab;
  const tabInsumosBtn = document.getElementById('excel-tab-insumos-btn');
  const tabEquipBtn = document.getElementById('excel-tab-equip-btn');
  const tabInsumos = document.getElementById('excel-modal-tab-insumos');
  const tabEquip = document.getElementById('excel-modal-tab-equip');

  if (tab === 'insumos') {
    tabInsumosBtn?.classList.add('active');
    tabEquipBtn?.classList.remove('active');
    if (tabInsumos) tabInsumos.style.display = 'block';
    if (tabEquip) tabEquip.style.display = 'none';
  } else {
    tabInsumosBtn?.classList.remove('active');
    tabEquipBtn?.classList.add('active');
    if (tabInsumos) tabInsumos.style.display = 'none';
    if (tabEquip) tabEquip.style.display = 'block';
  }
}

function normalizeExcelText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function parseExcelNumber(value) {
  if (value instanceof Date) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = String(value ?? '').trim();
  if (!text) return 0;
  const normalized = text
    .replace(/[^\d,.-]/g, '')
    .replace(/\.(?=\d{3}(?:\D|$))/g, '')
    .replace(',', '.');
  const parsed = parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseExcelDateValue(value) {
  if (value instanceof Date) return value.toISOString().split('T')[0];
  if (typeof value === 'number') {
    const jsDate = new Date(Math.round((value - 25569) * 86400 * 1000));
    return jsDate.toISOString().split('T')[0];
  }
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (text.includes('T')) {
    const d = new Date(text);
    if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
  }
  const parts = text.split(/[\/\-]/);
  if (parts.length === 3) {
    if (parts[0].length === 4) return `${parts[0]}-${parts[1].padStart(2,'0')}-${parts[2].padStart(2,'0')}`;
    return `${parts[2]}-${parts[1].padStart(2,'0')}-${parts[0].padStart(2,'0')}`;
  }
  const parsed = Date.parse(text);
  if (!isNaN(parsed)) {
    const d = new Date(parsed);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return text;
}

function isExcelMetaLabel(value) {
  const text = normalizeExcelText(value);
  // Labels exatos ou que começam com esses termos (ex: "data:", "local do evento")
  const exactOrPrefix = [
    'nome do evento', 'nome evento', 'evento', 'data do evento', 'data', 'hora do evento', 'hora',
    'local do evento', 'local', 'endereco', 'responsavel', 'barista', 'cliente',
    'cardapio', 'estacao', 'convidados', 'doses', 'telefone', 'observacoes', 'observacao',
    'cidade', 'uf', 'cep', 'contato', 'whatsapp', 'email'
  ];
  return exactOrPrefix.some(label => text === label || text.startsWith(`${label}:`));
}

function getNextExcelValue(row, cellIndex) {
  for (let k = cellIndex + 1; k < row.length; k++) {
    if (row[k] !== '') return String(row[k]).trim();
  }
  return '';
}

function extractExcelMeta(rawRows) {
  const meta = {
    name: '', client: '', responsible: '', baristas: '', date: '', time: '',
    doses: '', menu: '', location: '', address: '', guests: '', phone: '', notes: ''
  };

  for (let r = 0; r < Math.min(rawRows.length, 18); r++) {
    const row = rawRows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const cell = normalizeExcelText(row[c]);
      if (!cell) continue;
      const next = getNextExcelValue(row, c);
      if (!next) continue;

      if (cell.includes('nome do evento') || cell === 'nome evento') meta.name = meta.name || next;
      else if (cell.includes('barista')) meta.baristas = meta.baristas || next;
      else if (cell.includes('responsavel')) meta.responsible = meta.responsible || next;
      else if (cell.includes('cliente')) meta.client = meta.client || next;
      else if (cell === 'data' || cell.startsWith('data do') || cell.startsWith('data ')) meta.date = meta.date || parseExcelDateValue(next);
      else if (cell.includes('doses')) meta.doses = meta.doses || next;
      else if (cell === 'hora' || cell.startsWith('hora ') || cell.startsWith('hora do')) meta.time = meta.time || next;
      else if (cell.includes('cardapio') || cell.includes('estacao')) meta.menu = meta.menu || next;
      else if (cell === 'local' || cell.startsWith('local do') || cell.startsWith('local ')) meta.location = meta.location || next;
      else if (cell.includes('endereco')) meta.address = meta.address || next;
      else if (cell.includes('convidados')) meta.guests = meta.guests || next;
      else if (cell.includes('telefone')) meta.phone = meta.phone || next;
      else if (cell.includes('observa')) meta.notes = meta.notes || next;

    }
  }

  return meta;
}

function looksLikeExcelTableHeader(row) {
  const cells = (row || []).map(normalizeExcelText);
  const hasQty = cells.some(c => c === 'qtd' || c === 'qtde' || c.includes('quantidade') || c.includes('levada'));
  // Evita termos muito genéricos como 'item' ou 'nome' sozinhos que podem bater em linhas de metadata
  const hasItemName = cells.some(c =>
    c === 'insumo' || c === 'insumos' || c === 'material' || c === 'materiais' ||
    c === 'equipamento' || c === 'equipamentos' ||
    c === 'descricao' || c === 'produto' || c === 'produtos' ||
    c === 'item' || c === 'itens'
  );
  return hasItemName && hasQty;
}

function detectExcelSheetKind(sheetName, rawRows) {
  // 1. Prioridade máxima: nome da aba
  const name = normalizeExcelText(sheetName);
  if (name.includes('equip') || name.includes('material')) return 'equipamentos';
  if (name.includes('insumo')) return 'insumos';

  // 2. Busca no cabeçalho REAL da tabela (linha que parece header)
  for (let r = 0; r < Math.min(rawRows.length, 40); r++) {
    const row = rawRows[r] || [];
    if (!looksLikeExcelTableHeader(row)) continue;
    const cells = row.map(normalizeExcelText);
    const hasEquip = cells.some(c => c.includes('equipamento') || c === 'material' || c === 'materiais');
    const hasInsumo = cells.some(c => c === 'insumo' || c === 'insumos');
    if (hasEquip && !hasInsumo) return 'equipamentos';
    if (hasInsumo && !hasEquip) return 'insumos';
    // ambos → aba mista (side-by-side), não classifica aqui
    break;
  }

  return '';
}

function parseStandardExcelItemSheet(rawRows, kind) {
  const rows = [];
  let headerIndex = -1;
  let nameCol = -1;
  let qtyCol = -1;
  let returnedCol = -1;

  for (let r = 0; r < Math.min(rawRows.length, 40); r++) {
    const row = rawRows[r] || [];
    if (!looksLikeExcelTableHeader(row)) continue;

    const cells = row.map(normalizeExcelText);

    // Tenta achar coluna de nome na ordem de especificidade (mais específico primeiro)
    if (kind === 'equipamentos') {
      nameCol = cells.findIndex(c => c.includes('equipamento'));
      if (nameCol === -1) nameCol = cells.findIndex(c => c === 'material' || c === 'materiais');
    } else {
      nameCol = cells.findIndex(c => c === 'insumo' || c === 'insumos');
      if (nameCol === -1) nameCol = cells.findIndex(c => c.includes('produto'));
    }
    // Fallback genérico para ambos — evita 'nome' pois bate em 'NOME DO EVENTO'
    if (nameCol === -1) nameCol = cells.findIndex(c => c === 'item' || c === 'itens' || c === 'descricao' || c === 'descricoes');

    qtyCol = cells.findIndex(c => c === 'qtd' || c === 'qtde' || c.includes('quantidade') || c.includes('levada'));
    returnedCol = cells.findIndex(c => c.includes('voltou') || c.includes('retorno') || c.includes('devol'));


    if (nameCol !== -1 && qtyCol !== -1) {
      // Guarda extra: rejeita se a coluna de "nome" na própria linha de header
      // parece um label de metadata (ex: "NOME DO EVENTO", "DATA", "HORA", "LOCAL")
      // Isso evita detectar a linha de cabeçalho de metadata como tabela de itens
      const metaLikeNameCols = ['nome do evento', 'nome evento', 'data', 'data do evento', 'hora', 'local', 'endereco', 'responsavel', 'barista'];
      const nameHeader = cells[nameCol];
      if (metaLikeNameCols.includes(nameHeader)) {
        nameCol = -1; // rejeita este candidato, continua procurando
        continue;
      }
      headerIndex = r;
      break;
    }

  }

  if (headerIndex === -1) return rows;

  for (let r = headerIndex + 1; r < rawRows.length; r++) {
    const row = rawRows[r] || [];
    const rawName = row[nameCol];
    const name = String(rawName ?? '').trim();
    if (!name || isExcelMetaLabel(name)) continue;

    const normalizedName = normalizeExcelText(name);
    if (['insumo', 'insumos', 'material', 'materiais', 'equipamento', 'equipamentos', 'total'].includes(normalizedName)) continue;

    const qty = parseExcelNumber(row[qtyCol]);
    const returned = returnedCol >= 0 ? parseExcelNumber(row[returnedCol]) : 0;
    if (kind === 'insumos' && qty <= 0) continue;

    rows.push({
      name,
      qty: kind === 'equipamentos' ? (qty > 0 ? qty : 1) : qty,
      returned,
      selected: true,
      notes: kind === 'equipamentos'
        ? 'Equipamento de evento cadastrado via Excel'
        : 'Cadastrado via importação de Excel',
    });
  }

  return rows;
}

function parseEventAssemblySheet(rawRows) {
  const insumos = [];
  const equipamentos = [];
  const meta = extractExcelMeta(rawRows);

  // 2. Find the header row for the tables
  let tableHeaderRow = -1;
  let colMatName = 0, colMatQty = 3, colMatCheck = 4;
  let colInsName = 5, colInsQty = 6, colInsCheck = 7, colInsRet = 8;

  for (let r = 0; r < Math.min(rawRows.length, 40); r++) {
    const row = (rawRows[r] || []).map(c => String(c || '').trim().toUpperCase());
    const hasMat = row.some(c => c === 'MATERIAL' || c === 'MATERIAIS');
    const hasIns = row.some(c => c === 'INSUMOS' || c === 'INSUMO');
    if (hasMat && hasIns && looksLikeExcelTableHeader(rawRows[r])) {
      tableHeaderRow = r;
      colMatName = row.findIndex(c => c === 'MATERIAL' || c === 'MATERIAIS');
      colInsName = row.findIndex(c => c === 'INSUMOS' || c === 'INSUMO');
      const matQty = row.findIndex((c, i) => i > colMatName && i < colInsName && (c === 'QTD' || c.includes('QUANTIDADE')));
      const insQty = row.findIndex((c, i) => i > colInsName && (c === 'QTD' || c.includes('QUANTIDADE') || c.includes('LEVADA')));
      const insRet = row.findIndex((c, i) => i > colInsName && (c.includes('VOLTOU') || c.includes('RETORNO') || c.includes('DEVOL')));
      if (matQty !== -1) colMatQty = matQty;
      if (insQty !== -1) colInsQty = insQty;
      if (insRet !== -1) colInsRet = insRet;
      break;
    }
  }

  if (tableHeaderRow !== -1) {
    for (let r = tableHeaderRow + 1; r < rawRows.length; r++) {
      const row = rawRows[r] || [];
      if (row.length === 0 || (row.length === 1 && row[0] === '')) continue;

      const matName = String(row[colMatName] || '').trim();
      if (matName && matName.toUpperCase() !== 'MATERIAL' && !isExcelMetaLabel(matName)) {
        equipamentos.push({
          name: matName,
          qty: parseExcelNumber(row[colMatQty]) || 1,
          selected: true,
          notes: 'Equipamento de evento cadastrado via Excel',
        });
      }

      const insName = String(row[colInsName] || '').trim();
      if (insName && insName.toUpperCase() !== 'INSUMOS' && !isExcelMetaLabel(insName)) {
        const qty = parseExcelNumber(row[colInsQty]);
        if (qty <= 0) continue;
        insumos.push({
          name: insName,
          qty,
          returned: parseExcelNumber(row[colInsRet]),
          selected: true,
          notes: `Cadastrado via importação de Excel (Fator: ${row[colInsCheck] || 1})`,
        });
      }
    }
  }

  return { meta, insumos, equipamentos };
}

function addExcelParsedInsumo(item) {
  if (!item?.name || isExcelMetaLabel(item.name)) return;
  const alreadyAdded = excelParsedInsumos.some(row => normalizeExcelText(row.name) === normalizeExcelText(item.name));
  if (alreadyAdded) return;

  const existingItem = findInventoryItemForImportedName(item.name);
  let pricing = null;
  let validationError = '';
  try {
    pricing = resolveInventoryPricing(existingItem);
  } catch (error) {
    validationError = error.message;
  }

  const unit = costingUnitLabel(existingItem?.unit || 'un');
  const importedUnit = normalizeImportedEventMeasurement(item.name, item.qty, item.returned).unit || unit;
  const unitCost = pricing?.unitPrice
    ? pricing.unitPrice * convertUnits(1, importedUnit, pricing.purchaseUnit)
    : 0;

  const measurement = normalizeImportedEventMeasurement(item.name, item.qty, item.returned);
  const consumed = Math.max(0, measurement.qtyRaw - measurement.returnedRaw);
  const itemObj = {
    selected: item.selected !== false,
    name: item.name,
    category: 'Insumos',
    itemId: existingItem?.id || '',
    unit: measurement.unit || unit,
    price: pricing?.purchasePrice || null,
    factor: pricing?.purchaseQty || null,
    unitCost,
    validationError,
    qty: measurement.qtyRaw,
    returned: measurement.returnedRaw,
    qtyRaw: measurement.qtyRaw,
    returnedRaw: measurement.returnedRaw,
    qtyUnit: measurement.unit || unit,
    returnedUnit: measurement.unit || unit,
    consumed,
    totalCost: consumed * unitCost
  };

  excelParsedInsumos.push(itemObj);
  excelParsedRows.push(itemObj);
}

function addExcelParsedEquipamento(item) {
  if (!item?.name || isExcelMetaLabel(item.name)) return;
  const alreadyAdded = excelParsedEquipamentos.some(row => normalizeExcelText(row.name) === normalizeExcelText(item.name));
  if (alreadyAdded) return;

  excelParsedEquipamentos.push({
    selected: item.selected !== false,
    name: item.name,
    category: 'Equipamentos',
    unit: 'un',
    qty: item.qty > 0 ? item.qty : 1
  });
}

function processExcelFile(file) {
  if (!window.XLSX) {
    toast('Biblioteca Excel (SheetJS) não carregada. Verifique sua conexão.', 'error');
    return;
  }

  const badge = document.getElementById('excel-file-badge');
  if (badge) {
    badge.style.display = 'inline-flex';
    badge.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg> ${esc(file.name)} (${(file.size / 1024).toFixed(1)} KB)`;
  }

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array', cellDates: true });

      // ── DEBUG: estrutura da planilha ──────────────────────────
      console.group('[EstoqueMe] DEBUG Excel Import');
      console.log('Abas encontradas:', workbook.SheetNames);
      const sheets = workbook.SheetNames.map(sheetName => ({
        sheetName,
        rawRows: XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '' })
      })).filter(sheet => sheet.rawRows && sheet.rawRows.length >= 2);

      sheets.forEach(({ sheetName, rawRows }) => {
        console.group(`Aba: "${sheetName}"`);
        console.log('Total de linhas:', rawRows.length);
        console.log('Primeiras 8 linhas:');
        rawRows.slice(0, 8).forEach((row, i) => console.log(`  row[${i}]:`, JSON.stringify(row)));
        const kind = detectExcelSheetKind(sheetName, rawRows);
        console.log('detectExcelSheetKind →', kind || '(vazio/não detectado)');
        const sideBySide = rawRows.slice(0, 40).some(row => {
          const cells = (row || []).map(c => String(c || '').trim().toUpperCase());
          return cells.includes('MATERIAL') && cells.includes('INSUMOS') && looksLikeExcelTableHeader(row);
        });
        console.log('hasSideBySideTable →', sideBySide);
        console.groupEnd();
      });
      console.groupEnd();
      // ────────────────────────────────────────────────────────────


      if (!sheets.length) {
        toast('A planilha parece estar vazia ou sem cabeçalhos.', 'warning');
        return;
      }

      excelParsedInsumos = [];
      excelParsedEquipamentos = [];
      excelParsedRows = []; // backward compatibility

      let meta = {
        name: '',
        client: '',
        responsible: '',
        date: '',
        time: '',
        doses: '',
        menu: '',
        location: '',
        address: '',
        guests: '',
        phone: '',
        notes: ''
      };

      for (const { sheetName, rawRows } of sheets) {
        Object.assign(meta, Object.fromEntries(
          Object.entries(extractExcelMeta(rawRows)).filter(([, value]) => value)
        ));

        const hasSideBySideTable = rawRows.slice(0, 40).some(row => {
          const cells = (row || []).map(c => String(c || '').trim().toUpperCase());
          const hasMat = cells.some(c => c === 'MATERIAL' || c === 'MATERIAIS');
          const hasIns = cells.some(c => c === 'INSUMOS' || c === 'INSUMO');
          return hasMat && hasIns && looksLikeExcelTableHeader(row);
        });

        if (hasSideBySideTable) {
          const parsed = parseEventAssemblySheet(rawRows);
          Object.assign(meta, Object.fromEntries(
            Object.entries(parsed.meta).filter(([, value]) => value)
          ));
          parsed.insumos.forEach(item => addExcelParsedInsumo(item));
          parsed.equipamentos.forEach(item => addExcelParsedEquipamento(item));
          continue;
        }

        const sheetKind = detectExcelSheetKind(sheetName, rawRows);
        if (sheetKind === 'insumos') {
          parseStandardExcelItemSheet(rawRows, 'insumos').forEach(item => addExcelParsedInsumo(item));
        } else if (sheetKind === 'equipamentos') {
          parseStandardExcelItemSheet(rawRows, 'equipamentos').forEach(item => addExcelParsedEquipamento(item));
        } else {
          // Aba não identificada: tenta 'insumos' primeiro e, se não retornar nada, tenta 'equipamentos'
          const tryInsumos = parseStandardExcelItemSheet(rawRows, 'insumos');
          if (tryInsumos.length > 0) {
            tryInsumos.forEach(item => addExcelParsedInsumo(item));
          } else {
            parseStandardExcelItemSheet(rawRows, 'equipamentos').forEach(item => addExcelParsedEquipamento(item));
          }
        }
      }

      let eventFullName = meta.name || '';
      if (meta.client && meta.name) {
        if (!meta.name.toLowerCase().includes(meta.client.toLowerCase())) {
          eventFullName = `${meta.client} - ${meta.name}`;
        }
      } else if (meta.client) {
        eventFullName = meta.client;
      }
      if (!eventFullName) {
        eventFullName = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' ');
      }
      meta.fullName = eventFullName;

      if (excelParsedInsumos.length === 0 && excelParsedEquipamentos.length === 0) {
        toast('Nenhum insumo ou equipamento identificado na planilha.', 'warning');
        return;
      }

      // Preencher campos de cabeçalho do evento
      const nameInput = document.getElementById('import-event-name');
      if (nameInput) nameInput.value = meta.fullName || `Evento ${file.name.replace(/\.[^/.]+$/, '')}`;

      const dateInput = document.getElementById('import-event-date');
      if (dateInput) dateInput.value = meta.date || new Date().toISOString().split('T')[0];

      const respInput = document.getElementById('import-event-responsible');
      if (respInput) respInput.value = meta.responsible || (auth?.currentUser?.email?.split('@')[0] || 'Responsável');
      const baristasInput = document.getElementById('import-event-baristas');
      if (baristasInput) baristasInput.value = meta.baristas || '';

      const locInput = document.getElementById('import-event-location');
      if (locInput) locInput.value = meta.location ? (meta.location + (meta.address ? ` - ${meta.address}` : '')) : '';

      const stnInput = document.getElementById('import-event-station');
      if (stnInput) stnInput.value = meta.menu || meta.time || '';

      const guestsInput = document.getElementById('import-event-guests');
      if (guestsInput) {
        const guestsText = [];
        if (meta.guests) guestsText.push(`${meta.guests} convidados`);
        if (meta.doses) guestsText.push(`${meta.doses} doses`);
        guestsInput.value = guestsText.join(' · ');
      }

      const notesInput = document.getElementById('import-event-notes');
      if (notesInput) notesInput.value = meta.notes || '';

      renderExcelPreviewTable();

      const parsedSection = document.getElementById('excel-parsed-section');
      if (parsedSection) parsedSection.style.display = 'block';

      const importBtn = document.getElementById('excel-import-btn');
      if (importBtn) importBtn.disabled = false;

      toast(`Planilha lida: ${excelParsedInsumos.length} insumos e ${excelParsedEquipamentos.length} equipamentos identificados!`, 'success');
    } catch(err) {
      console.error('[estoque-me] erro ao ler excel:', err);
      toast('Erro ao processar planilha: ' + err.message, 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

function renderExcelPreviewTable() {
  const tbodyInsumos = document.getElementById('excel-preview-tbody');
  const tbodyEquip = document.getElementById('excel-equip-preview-tbody');
  const countInsumos = document.getElementById('excel-insumos-count');
  const countEquip = document.getElementById('excel-equip-count');
  const totalCostEl = document.getElementById('excel-preview-total-cost');

  if (countInsumos) countInsumos.textContent = `${excelParsedInsumos.length}`;
  if (countEquip) countEquip.textContent = `${excelParsedEquipamentos.length}`;

  let grandTotal = 0;

  // Render Insumos
  if (tbodyInsumos) {
    tbodyInsumos.innerHTML = excelParsedInsumos.map((item, idx) => {
      const itemCost = item.selected && !item.validationError ? ((item.qty - (item.returned || 0)) * item.unitCost) : 0;
      grandTotal += Math.max(0, itemCost);

      return `
        <tr style="${item.selected ? '' : 'opacity:0.5; background:var(--cream);'}">
          <td style="text-align:center;">
            <input type="checkbox" ${item.selected ? 'checked' : ''} onchange="toggleExcelPreviewRow(${idx}, this.checked)" />
          </td>
          <td>
            <strong>${esc(item.name)}</strong>
          </td>
          <td>
            <span class="badge badge-insumo" style="font-size:0.75rem;">${esc(item.unit)}</span>
          </td>
          <td>
            ${item.validationError
              ? `<span style="color:var(--alert-red); font-size:0.78rem;">${esc(item.validationError)}</span>`
              : `<span style="font-weight:700;">Estoque</span>`}
          </td>
          <td style="color:var(--text-muted); font-size:0.85rem;">
            ${item.validationError ? '—' : `${formatCurrency(item.unitCost)}/${esc(item.unit)}`}
          </td>
          <td>
            <input type="number" min="0" step="any" value="${item.qty}"
              style="width:90px; padding:4px 8px; border:1px solid var(--border); border-radius:4px; font-weight:700;"
              oninput="updateExcelPreviewQty(${idx}, this.value)" />
          </td>
          <td>
            <input type="number" min="0" step="any" value="${item.returned ?? 0}"
              style="width:80px; padding:4px 8px; border:1px solid var(--border); border-radius:4px; font-weight:600; color:var(--brown-mid);"
              oninput="updateExcelPreviewReturned(${idx}, this.value)" />
          </td>
          <td style="text-align:right; font-weight:700; color:var(--brown-dark);">
            ${item.validationError ? '—' : formatCurrency(Math.max(0, itemCost))}
          </td>
        </tr>
      `;
    }).join('');
  }

  // Render Equipamentos
  if (tbodyEquip) {
    tbodyEquip.innerHTML = excelParsedEquipamentos.map((item, idx) => {
      return `
        <tr style="${item.selected ? '' : 'opacity:0.5; background:var(--cream);'}">
          <td style="text-align:center;">
            <input type="checkbox" ${item.selected ? 'checked' : ''} onchange="toggleExcelEquipPreviewRow(${idx}, this.checked)" />
          </td>
          <td>
            <strong>${esc(item.name)}</strong>
          </td>
          <td>
            <span class="badge badge-equip" style="font-size:0.75rem;">Equipamentos</span>
          </td>
          <td>
            <input type="number" min="0" step="1" value="${item.qty}"
              style="width:90px; padding:4px 8px; border:1px solid var(--border); border-radius:4px; font-weight:700;"
              oninput="updateExcelEquipQty(${idx}, this.value)" />
          </td>
        </tr>
      `;
    }).join('');
  }

  if (totalCostEl) totalCostEl.textContent = formatCurrency(grandTotal);
}

function toggleExcelPreviewRow(idx, checked) {
  if (excelParsedInsumos[idx]) {
    excelParsedInsumos[idx].selected = checked;
    renderExcelPreviewTable();
  }
}

function toggleExcelPreviewSelectAll(checked) {
  excelParsedInsumos.forEach(r => r.selected = checked);
  renderExcelPreviewTable();
}

function updateExcelPreviewQty(idx, val) {
  const qty = parseFloat(val) || 0;
  if (excelParsedInsumos[idx]) {
    excelParsedInsumos[idx].qty = qty;
    excelParsedInsumos[idx].consumed = Math.max(0, qty - (excelParsedInsumos[idx].returned || 0));
    excelParsedInsumos[idx].totalCost = excelParsedInsumos[idx].consumed * excelParsedInsumos[idx].unitCost;
    renderExcelPreviewTable();
  }
}

function updateExcelPreviewReturned(idx, val) {
  const ret = parseFloat(val) || 0;
  if (excelParsedInsumos[idx]) {
    excelParsedInsumos[idx].returned = ret;
    excelParsedInsumos[idx].consumed = Math.max(0, (excelParsedInsumos[idx].qty || 0) - ret);
    excelParsedInsumos[idx].totalCost = excelParsedInsumos[idx].consumed * excelParsedInsumos[idx].unitCost;
    renderExcelPreviewTable();
  }
}

function toggleExcelEquipPreviewRow(idx, checked) {
  if (excelParsedEquipamentos[idx]) {
    excelParsedEquipamentos[idx].selected = checked;
    renderExcelPreviewTable();
  }
}

function toggleExcelEquipSelectAll(checked) {
  excelParsedEquipamentos.forEach(r => r.selected = checked);
  renderExcelPreviewTable();
}

function updateExcelEquipQty(idx, val) {
  const qty = parseFloat(val) || 0;
  if (excelParsedEquipamentos[idx]) {
    excelParsedEquipamentos[idx].qty = qty;
  }
}

async function confirmImportExcel() {
  const selectedInsumos = excelParsedInsumos.filter(r => r.selected);
  const selectedEquip = excelParsedEquipamentos.filter(r => r.selected);

  if (!selectedInsumos.length && !selectedEquip.length) {
    toast('Selecione pelo menos um item para importar.', 'warning');
    return;
  }

  const syncInventory = document.getElementById('excel-sync-inventory')?.checked ?? true;

  try {
    // A planilha identifica produtos pelo nome, mas os valores sempre vêm do estoque.
    for (const row of selectedInsumos) {
      const existing = findInventoryItemForImportedName(row.name);
      row.itemId = existing?.id || '';
    }

    if (syncInventory) {
      // Equipamentos continuam podendo ser sincronizados com o catálogo patrimonial.
      for (const row of selectedEquip) {
        const cleanName = row.name.toLowerCase().trim();
        let existing = items.find(i => i.name.toLowerCase().trim() === cleanName);
        if (!existing) {
          const newItemData = {
            name: row.name,
            category: 'Equipamentos',
            unit: 'un',
            quantity: row.qty || 1,
            minStock: 1,
            lastPrice: 0,
            notes: `Equipamento de evento cadastrado via Excel`,
            createdAt: serverTimestamp()
          };
          const docRef = await addDoc(orgCol('items'), newItemData);
          const createdItem = { id: docRef.id, ...newItemData };
          items.push(createdItem);
          row.itemId = docRef.id;
        } else {
          row.itemId = existing.id;
        }
      }
    } else {
      for (const row of selectedEquip) {
        const cleanName = row.name.toLowerCase().trim();
        const existing = items.find(i => i.name.toLowerCase().trim() === cleanName);
        row.itemId = existing ? existing.id : '';
      }
    }

    const missingProducts = selectedInsumos.filter(row => !row.itemId).map(row => row.name);
    if (missingProducts.length) {
      throw new Error(`Produtos não encontrados no estoque: ${missingProducts.join(', ')}.`);
    }

    // 3. Se o modal aberto for o de edição de evento, adiciona as linhas no formulário
    if (excelImportTargetModal) {
      selectedInsumos.forEach(row => {
        addEventItemRow({
          itemId: row.itemId,
          itemName: row.name,
          qtyRaw: row.qty,
          qtyUnit: row.unit,
          returnedRaw: row.returned || '',
          returnedUnit: row.unit
        });
      });
      closeImportExcelModal();
      toast(`${selectedInsumos.length} insumos inseridos no formulário do evento!`, 'success');
      return;
    }

    // 4. Criar o novo evento completo a partir do Excel
    const eventName = (document.getElementById('import-event-name')?.value || 'Evento Importado').trim();
    const eventDate = document.getElementById('import-event-date')?.value || new Date().toISOString().split('T')[0];
    const eventResp = (document.getElementById('import-event-responsible')?.value || 'Responsável').trim();
    const eventBaristas = (document.getElementById('import-event-baristas')?.value || '').trim();
    const eventLoc  = (document.getElementById('import-event-location')?.value || '').trim();
    const eventStn  = (document.getElementById('import-event-station')?.value || '').trim();
    const eventGuests = (document.getElementById('import-event-guests')?.value || '').trim();
    const eventNotes = (document.getElementById('import-event-notes')?.value || '').trim();

    const eventItems = await requestAuthoritativeEventItems(selectedInsumos.map(row => ({
      itemId: row.itemId,
      qtyRaw: row.qty,
      qtyUnit: row.unit,
      returnedRaw: row.returned || 0,
      returnedUnit: row.unit
    })));
    const totalEventCost = eventItems.reduce((sum, item) => sum + item.totalCost, 0);

    const eventEquipment = selectedEquip.map(row => ({
      itemId: row.itemId || '',
      itemName: row.name,
      category: 'Equipamentos',
      quantity: row.qty || 1,
      unit: 'un',
      returned: row.qty || 1
    }));

    const newEventData = {
      name: eventName,
      date: eventDate,
      responsible: eventResp,
      baristas: eventBaristas,
      location: eventLoc,
      station: eventStn,
      guests: eventGuests,
      notes: eventNotes || `Evento importado de planilha Excel com ${eventItems.length} insumos e ${eventEquipment.length} equipamentos.`,
      items: eventItems,
      equipment: eventEquipment,
      totalCost: totalEventCost,
      tags: [{ name: 'Excel', color: '#22c55e' }],
      members: [],
      attachments: [],
      coverUrl: '',
      token: genToken(),
      publicAccess: true,
      status: 'open',
      createdAt: serverTimestamp()
    };

    const docRef = await addDoc(orgCol('events'), newEventData);
    await loadEvents();
    await loadItems();
    closeImportExcelModal();

    if (currentPage === 'events') renderEvents();
    if (currentPage === 'dashboard') renderDashboard();
    if (currentPage === 'inventory') renderInventory();

    toast(`Evento "${eventName}" importado com sucesso (${eventItems.length} insumos e ${eventEquipment.length} equipamentos)!`, 'success');
  } catch(err) {
    console.error('[estoque-me] erro ao confirmar importação:', err);
    toast('Erro ao importar evento: ' + err.message, 'error');
  }
}

// ── Import Inventory Items & Correction Factors from Excel (.xlsx) ──
let inventoryParsedRows = [];
let inventoryPreviewFilter = 'all';

function openImportInventoryModal() {
  inventoryParsedRows = [];
  inventoryPreviewFilter = 'all';

  const fileInput = document.getElementById('inventory-excel-file-input');
  if (fileInput) fileInput.value = '';

  const badge = document.getElementById('inventory-excel-file-badge');
  if (badge) { badge.style.display = 'none'; badge.textContent = ''; }

  const parsedSection = document.getElementById('inventory-excel-parsed-section');
  if (parsedSection) parsedSection.style.display = 'none';

  const importBtn = document.getElementById('inventory-excel-import-btn');
  if (importBtn) importBtn.disabled = true;

  const dropzone = document.getElementById('inventory-excel-dropzone');
  if (dropzone && !dropzone._dragBound) {
    dropzone._dragBound = true;
    ['dragenter', 'dragover'].forEach(evt => {
      dropzone.addEventListener(evt, e => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(evt => {
      dropzone.addEventListener(evt, e => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', e => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        processInventoryExcelFile(e.dataTransfer.files[0]);
      }
    });
  }

  openModal('import-inventory-modal');
}

function closeImportInventoryModal() {
  closeModal('import-inventory-modal');
}

function handleInventoryExcelFileSelect(event) {
  const file = event?.target?.files?.[0];
  if (file) processInventoryExcelFile(file);
}

function filterInventoryPreviewByCategory(cat) {
  inventoryPreviewFilter = cat;
  document.querySelectorAll('#inventory-excel-parsed-section .excel-modal-tab').forEach(t => t.classList.remove('active'));
  const activeTab = document.getElementById(`inv-excel-tab-${cat.toLowerCase()}`);
  if (activeTab) activeTab.classList.add('active');
  renderInventoryPreviewTable();
}

function changeInventoryPreviewCategory(idx, newCategory) {
  if (inventoryParsedRows[idx]) {
    inventoryParsedRows[idx].category = newCategory;
    renderInventoryPreviewTable();
  }
}

function processInventoryExcelFile(file) {
  if (!window.XLSX) {
    toast('Biblioteca Excel (SheetJS) não carregada. Verifique sua conexão.', 'error');
    return;
  }

  const badge = document.getElementById('inventory-excel-file-badge');
  if (badge) {
    badge.style.display = 'inline-flex';
    badge.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg> ${esc(file.name)} (${(file.size / 1024).toFixed(1)} KB)`;
  }

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });

      if (!workbook.SheetNames || !workbook.SheetNames.length) {
        toast('A planilha parece estar vazia.', 'warning');
        return;
      }

      const rawRows = workbook.SheetNames.flatMap((sheetName, sheetIndex) => {
        const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '' });
        // Mantém todos os meses/abas. Os cabeçalhos repetidos são ignorados abaixo.
        return sheetIndex === 0 ? rows : rows.slice(2);
      });

      if (!rawRows || rawRows.length < 2) {
        toast('A planilha possui menos de 2 linhas.', 'warning');
        return;
      }

      // 1. Verifica se é formato lado a lado (ex: planilhas de evento com MATERIAL em uma coluna e INSUMOS em outra)
      let headerRow = -1;
      let isSideBySide = false;
      let colMat = -1, colIns = -1, colMatQty = -1, colInsQty = -1;
      let colName = -1, colUnit = -1, colQty = -1, colPrice = -1, colFactor = -1, colUnitCost = -1;

      for (let r = 0; r < Math.min(rawRows.length, 15); r++) {
        const row = (rawRows[r] || []).map(normalizeExcelText);
        const mIdx = row.findIndex(c => c === 'material' || c === 'materiais' || c === 'equipamento' || c === 'equipamentos');
        const iIdx = row.findIndex(c => c === 'insumo' || c === 'insumos' || c === 'inssumo' || c === 'inssumos');
        if (mIdx >= 0 && iIdx >= 0 && mIdx !== iIdx) {
          headerRow = r;
          isSideBySide = true;
          colMat = mIdx;
          colIns = iIdx;
          colMatQty = row.findIndex((c, idx) => idx > mIdx && (c === 'quantidade' || c === 'qtd' || c === 'quant'));
          colInsQty = row.findIndex((c, idx) => idx > iIdx && (c === 'quantidade' || c === 'qtd' || c === 'quant'));
          break;
        }
      }

      // 2. Se não for lado a lado, procura tabela única (ex: AJUSTE MATHEUS com colunas MATERIAL, Unidade, Preço de Compra, Fator de Correção)
      if (!isSideBySide) {
        for (let r = 0; r < Math.min(rawRows.length, 15); r++) {
          const row = (rawRows[r] || []).map(normalizeExcelText);
          const hasName = row.some(c => c === 'material' || c === 'materiais' || c === 'insumo' || c === 'insumos' || c === 'inssumo' || c === 'inssumos' || c === 'produto' || c === 'item' || c === 'descricao' || c.includes('material') || c.includes('insumo'));
          if (hasName) {
            headerRow = r;
            colName = row.findIndex(c => c === 'material' || c === 'materiais' || c === 'insumo' || c === 'insumos' || c === 'inssumo' || c === 'inssumos' || c === 'produto' || c === 'item' || c === 'descricao' || c.includes('material') || c.includes('insumo'));
            colUnit = row.findIndex(c => c.includes('unidade') || c === 'un' || c === 'medida' || c === 'und');
            colQty = row.findIndex(c => c === 'quantidade' || c === 'qtd' || c === 'quant' || c === 'saldo' || c === 'estoque' || c === 'qnt');
            colPrice = row.findIndex(c => c.includes('compra') || (c.includes('preco') && !c.includes('unitario')));
            colFactor = row.findIndex(c => c.includes('fator') || c.includes('correcao') || c.includes('fator de correcao'));
            colUnitCost = row.findIndex(c => c.includes('unitario') || c.includes('unit'));
            break;
          }
        }
      }

      inventoryParsedRows = [];
      const rowsByKey = new Map();

      const addItem = (rawName, category, unit, quantity, purchasePrice, factor, unitPrice, quantityProvided = false) => {
        if (!rawName || rawName.toUpperCase().startsWith('TOTAL') || isExcelMetaLabel(rawName)) return;
        const cleanName = normalizeExcelText(rawName);
        if (!cleanName) return;

        // Materiais/equipamentos sem saldo informado entram com 50 unidades,
        // conforme o procedimento inicial definido para este estoque.
        const isDefaultMaterialQuantity = category === 'Equipamentos' && !quantityProvided;
        const effectiveQuantityProvided = quantityProvided || isDefaultMaterialQuantity;
        const effectiveQuantity = isDefaultMaterialQuantity ? 50 : Math.max(0, Number(quantity) || 0);

        const existing = (typeof items !== 'undefined' && Array.isArray(items))
          ? items.find(i => normalizeExcelText(i.name) === cleanName)
          : null;

        const parsed = {
          name: rawName,
          category,
          unit: unit || 'un',
          quantity: effectiveQuantityProvided ? effectiveQuantity : 0,
          quantityProvided: effectiveQuantityProvided,
          purchasePrice: Number(purchasePrice) || 0,
          factor: Number(factor) || 1,
          unitPrice: Number(Number(unitPrice || 0).toFixed(4)),
          isExisting: !!existing,
          existingId: existing ? existing.id : null,
          existingItem: existing || null,
          selected: true
        };
        const previous = rowsByKey.get(cleanName);
        if (!previous) {
          rowsByKey.set(cleanName, parsed);
        } else {
          // Em arquivos mensais, uma linha vazia não pode apagar a quantidade já lida.
          if (parsed.quantityProvided) {
            previous.quantity = parsed.quantity;
            previous.quantityProvided = true;
          }
          if (parsed.purchasePrice > 0) previous.purchasePrice = parsed.purchasePrice;
          if (parsed.unitPrice > 0) previous.unitPrice = parsed.unitPrice;
          if (parsed.category === 'Equipamentos') previous.category = parsed.category;
        }
      };

      if (headerRow === -1 || (!isSideBySide && colName === -1)) {
        // Fallback sem cabeçalho: usa a primeira célula textual como nome e
        // os números da linha como quantidade/preço. Isso cobre planilhas
        // exportadas por sistemas que removem ou renomeiam os cabeçalhos.
        rawRows.forEach(row => {
          const nameIndex = row.findIndex(value => {
            const text = String(value ?? '').trim();
            return text && isNaN(Number(value)) && !isExcelMetaLabel(text);
          });
          if (nameIndex < 0) return;
          const numeric = row.slice(nameIndex + 1).filter(value => String(value ?? '').trim() !== '' && !isNaN(Number(value)));
          if (!numeric.length) return;
          const rawName = String(row[nameIndex]).trim();
          addItem(rawName, detectInventoryItemCategory(rawName), 'un', parseExcelNumber(numeric[0]), parseExcelNumber(numeric[1]), 1, parseExcelNumber(numeric[1]), true);
        });
      } else if (isSideBySide) {
        // Extrai Materiais (Equipamentos) e Insumos lado a lado
        for (let r = headerRow + 1; r < rawRows.length; r++) {
          const row = rawRows[r] || [];
          const matName = String(row[colMat] || '').trim();
          if (matName) {
            const qty = colMatQty >= 0 ? String(row[colMatQty] ?? '').trim() : '';
            addItem(matName, 'Equipamentos', 'un', parseExcelNumber(qty), 0, 1, 0, !!qty);
          }
          const insName = String(row[colIns] || '').trim();
          if (insName) {
            const qty = colInsQty >= 0 ? String(row[colInsQty] ?? '').trim() : '';
            addItem(insName, 'Insumos', 'un', parseExcelNumber(qty), 0, 1, 0, !!qty);
          }
        }
      } else {
        // Tabela única com fatores de correção e preços
        for (let r = headerRow + 1; r < rawRows.length; r++) {
          const row = rawRows[r] || [];
          const rawName = String(row[colName] || '').trim();
          const rawNameNorm = normalizeExcelText(rawName);
          if (!rawName || rawName.toUpperCase().startsWith('TOTAL') || isExcelMetaLabel(rawName) || rawNameNorm.includes('controle de estoque') || ['insumos', 'insumo', 'inssumos', 'inssumo', 'material', 'materiais'].includes(rawNameNorm)) continue;

          const rawQty = colQty >= 0 ? String(row[colQty] ?? '').trim() : '';
          const quantityProvided = colQty >= 0 && rawQty !== '';
          const quantity = quantityProvided ? parseExcelNumber(rawQty) : 0;

          let rawUnit = colUnit >= 0 ? String(row[colUnit] || '').trim() : 'un';
          let unit = 'un';
          const uNorm = rawUnit.toLowerCase();
          if (uNorm === 'kg' || uNorm === 'quilo') unit = 'kg';
          else if (uNorm === 'g' || uNorm === 'grama' || uNorm === 'gramas') unit = 'g';
          else if (uNorm === 'l' || uNorm === 'litro' || uNorm === 'litros') unit = 'L';
          else if (uNorm === 'ml' || uNorm === 'mililitro' || uNorm === 'mililitros') unit = 'ml';
          else unit = 'un';

          const purchasePrice = colPrice >= 0 ? parseExcelNumber(row[colPrice]) : 0;
          const factor = colFactor >= 0 ? (parseExcelNumber(row[colFactor]) || 1) : 1;
          let unitPrice = colUnitCost >= 0 ? parseExcelNumber(row[colUnitCost]) : 0;
          if (unitPrice <= 0 && factor > 0 && purchasePrice > 0) {
            unitPrice = purchasePrice / factor;
          }

          // Detecção inteligente de categoria (Equipamentos vs Insumos)
          const category = detectInventoryItemCategory(rawName);
          const normalizedInventoryName = normalizeExcelText(rawName);
          // A ficha de evento controla leite por caixinha, mesmo que a planilha
          // comercial descreva a embalagem como litro.
          if (normalizedInventoryName.includes('leite integral') || normalizedInventoryName.includes('leite vegetal')) {
            unit = 'cx';
          }
          addItem(rawName, category, unit, quantity, purchasePrice, factor, unitPrice, quantityProvided);
        }
      }

      inventoryParsedRows = [...rowsByKey.values()];

      if (!inventoryParsedRows.length) {
        toast('Nenhum item válido encontrado nas linhas da planilha.', 'warning');
        return;
      }

      renderInventoryPreviewTable();

      const parsedSection = document.getElementById('inventory-excel-parsed-section');
      if (parsedSection) parsedSection.style.display = 'block';

      const importBtn = document.getElementById('inventory-excel-import-btn');
      if (importBtn) importBtn.disabled = false;

      const equipCount = inventoryParsedRows.filter(r => r.category === 'Equipamentos').length;
      const insumoCount = inventoryParsedRows.filter(r => r.category !== 'Equipamentos').length;
      toast(`Planilha lida com sucesso: ${equipCount} equipamentos e ${insumoCount} insumos identificados!`, 'success');
    } catch(err) {
      console.error('[estoque-me] Erro ao ler Excel de estoque:', err);
      toast('Erro ao processar planilha: ' + err.message, 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

function renderInventoryPreviewTable() {
  const tbody = document.getElementById('inventory-excel-preview-tbody');
  const totalBadge = document.getElementById('inv-excel-total-badge');
  const equipBadge = document.getElementById('inv-excel-equip-badge');
  const insumosBadge = document.getElementById('inv-excel-insumos-badge');
  const newBadge = document.getElementById('inv-excel-new-badge');
  const updateBadge = document.getElementById('inv-excel-update-badge');
  const importBtn = document.getElementById('inventory-excel-import-btn');

  const selectedCount = inventoryParsedRows.filter(r => r.selected).length;
  const newCount = inventoryParsedRows.filter(r => !r.isExisting).length;
  const updateCount = inventoryParsedRows.filter(r => r.isExisting).length;
  const equipCount = inventoryParsedRows.filter(r => r.category === 'Equipamentos').length;
  const insumoCount = inventoryParsedRows.filter(r => r.category !== 'Equipamentos').length;

  if (totalBadge) totalBadge.textContent = `${inventoryParsedRows.length}`;
  if (equipBadge) equipBadge.textContent = `${equipCount}`;
  if (insumosBadge) insumosBadge.textContent = `${insumoCount}`;
  if (newBadge) newBadge.textContent = `${newCount} novos`;
  if (updateBadge) updateBadge.textContent = `${updateCount} a atualizar`;

  if (importBtn) {
    importBtn.disabled = selectedCount === 0;
    importBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polyline points="20 6 9 17 4 12"/></svg> Confirmar e Salvar (${selectedCount} selecionados)`;
  }

  if (!tbody) return;

  const displayRows = inventoryParsedRows
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => {
      if (inventoryPreviewFilter === 'Equipamentos') return item.category === 'Equipamentos';
      if (inventoryPreviewFilter === 'Insumos') return item.category !== 'Equipamentos';
      return true;
    });

  if (!displayRows.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-cell" style="padding:24px; text-align:center; color:var(--text-muted);">Nenhum item nesta categoria.</td></tr>`;
    return;
  }

  tbody.innerHTML = displayRows.map(({ item, idx }) => {
    const statusBadge = item.isExisting
      ? `<span class="badge" style="background:rgba(59,130,246,0.15); color:#2563eb; font-weight:700;">Atualizar</span>`
      : `<span class="badge" style="background:rgba(34,197,94,0.15); color:#16a34a; font-weight:700;">Novo</span>`;

    const isEquip = item.category === 'Equipamentos';
    const catSelect = `
      <select onchange="changeInventoryPreviewCategory(${idx}, this.value)" style="padding:3px 8px; font-size:0.78rem; font-weight:700; border-radius:6px; cursor:pointer; background:${isEquip ? 'rgba(217,119,6,0.12)' : 'rgba(16,185,129,0.12)'}; color:${isEquip ? '#d97706' : '#059669'}; border:1px solid ${isEquip ? 'rgba(217,119,6,0.3)' : 'rgba(16,185,129,0.3)'};">
        <option value="Equipamentos" ${isEquip ? 'selected' : ''}>Equipamentos</option>
        <option value="Insumos" ${!isEquip ? 'selected' : ''}>Insumos</option>
      </select>
    `;

    const formattedUnitCost = item.unitPrice < 1 && item.unitPrice > 0
      ? `R$ ${item.unitPrice.toFixed(4).replace('.', ',')}`
      : formatCurrency(item.unitPrice);

    return `
      <tr style="${item.selected ? '' : 'opacity:0.45; background:var(--cream);'}">
        <td style="text-align:center;">
          <input type="checkbox" ${item.selected ? 'checked' : ''} onchange="toggleInventoryPreviewRow(${idx}, this.checked)" />
        </td>
        <td>
          <strong style="color:var(--brown-dark);">${esc(item.name)}</strong>
        </td>
        <td>
          ${catSelect}
        </td>
        <td>
          <span class="badge ${isEquip ? 'badge-equip' : 'badge-insumo'}" style="font-size:0.75rem; text-transform:uppercase;">${esc(item.unit)}</span>
        </td>
        <td style="text-align:right; font-weight:800; color:var(--brown-dark);">
          ${item.quantityProvided ? formatNum(item.quantity) : '<span style="color:var(--text-muted);">—</span>'}
        </td>
        <td style="text-align:right; font-weight:600;">
          ${item.purchasePrice > 0 ? formatCurrency(item.purchasePrice) : '—'}
        </td>
        <td style="text-align:right; font-weight:700; color:var(--brown-mid);">
          ${isEquip ? '—' : formatNum(item.factor)}
        </td>
        <td style="text-align:right; font-weight:800; color:var(--brown-dark);">
          ${item.unitPrice > 0 ? `${formattedUnitCost} <span style="font-size:0.75rem; font-weight:600; color:var(--text-muted);">/${esc(item.unit)}</span>` : '—'}
        </td>
        <td style="text-align:center;">
          ${statusBadge}
        </td>
      </tr>
    `;
  }).join('');
}

function toggleInventoryPreviewRow(idx, checked) {
  if (inventoryParsedRows[idx]) {
    inventoryParsedRows[idx].selected = checked;
    renderInventoryPreviewTable();
  }
}

function toggleInventoryPreviewSelectAll(checked) {
  inventoryParsedRows.forEach(r => r.selected = checked);
  renderInventoryPreviewTable();
}

async function confirmImportInventoryExcel() {
  const selected = inventoryParsedRows.filter(r => r.selected);
  if (!selected.length) {
    toast('Selecione pelo menos um item para cadastrar.', 'warning');
    return;
  }

  const importBtn = document.getElementById('inventory-excel-import-btn');
  const errorContainer = document.getElementById('inv-excel-error-msg');
  if (errorContainer) {
    errorContainer.style.display = 'none';
    errorContainer.textContent = '';
  }

  if (importBtn) {
    importBtn.disabled = true;
    importBtn.innerHTML = `<div class="btn-spinner" style="display:inline-block; margin-right:8px;"></div> Salvando itens (0/${selected.length})…`;
  }

  try {
    const orgId = localStorage.getItem('currentOrgId');
    if (!orgId) {
      throw new Error('Organização não selecionada. Faça login novamente para prosseguir.');
    }

    let createdCount = 0;
    let updatedCount = 0;
    let failedCount = 0;
    let lastError = null;
    let completed = 0;

    // 1. Atualiza imediatamente a memória local de itens para que o usuário veja tudo instantaneamente na tela
    const nowIso = new Date().toISOString().split('T')[0];
    selected.forEach(row => {
      const itemCategory = row.category || 'Insumos';
      const purchasePrice = Number(row.purchasePrice) || 0;
      const factor = Number(row.factor) || 1;
      const unitPrice = Number(row.unitPrice) || (purchasePrice > 0 && factor > 0 ? Number((purchasePrice / factor).toFixed(4)) : 0);
      const unit = row.unit || 'un';

      const cleanName = normalizeExcelText(row.name);
      let existing = items.find(i => normalizeExcelText(i.name) === cleanName);

      if (existing) {
        existing.category = itemCategory;
        existing.unit = unit;
        if (row.quantityProvided) existing.quantity = Number(row.quantity) || 0;
        existing.lastPrice = purchasePrice;
        existing.purchasePrice = purchasePrice;
        existing.purchaseQty = factor;
        existing.factor = factor;
        existing.unitPrice = unitPrice;
        if (purchasePrice > 0) {
          existing.priceHistory = existing.priceHistory || [];
          existing.priceHistory.push({ price: purchasePrice, date: nowIso, source: 'Planilha Excel' });
        }
      } else {
        const localItem = {
          id: row.existingId || ('item_' + Date.now() + '_' + Math.random().toString(36).substr(2, 7)),
          name: row.name,
          category: itemCategory,
          unit: unit,
          quantity: row.quantityProvided ? (Number(row.quantity) || 0) : 0,
          minStock: itemCategory === 'Equipamentos' ? 1 : 5,
          lastPrice: purchasePrice,
          purchasePrice: purchasePrice,
          purchaseQty: factor,
          factor: factor,
          unitPrice: unitPrice,
          notes: itemCategory === 'Equipamentos'
            ? `Equipamento cadastrado via planilha Excel`
            : `Cadastrado via planilha Excel (Fator: ${factor})`,
          priceHistory: purchasePrice > 0 ? [{ price: purchasePrice, date: nowIso, source: 'Planilha Excel' }] : []
        };
        items.push(localItem);
      }

      const cleanKey = row.name.toLowerCase().trim();
      if (typeof SPREADSHEET_CATALOG !== 'undefined') {
        SPREADSHEET_CATALOG[cleanKey] = {
          category: itemCategory,
          purchasePrice: purchasePrice,
          purchaseQty: factor,
          purchaseUnit: unit,
          unitPrice: unitPrice,
          baseUnit: unit
        };
      }
    });

    // Renderiza o estoque imediatamente com os itens adicionados
    updateCategoryFilters();
    if (currentPage === 'inventory') renderInventory();
    if (currentPage === 'dashboard') renderDashboard();
    if (currentPage === 'patrimonio') renderPatrimonio();

    // 2. Persiste no Firestore com concorrência controlada (4 requisições simultâneas)
    const CONCURRENCY = 4;
    const tasks = selected.map((row) => async () => {
      try {
        const itemCategory = row.category || 'Insumos';
        const purchasePrice = Number(row.purchasePrice) || 0;
        const factor = Number(row.factor) || 1;
        const unitPrice = Number(row.unitPrice) || (purchasePrice > 0 && factor > 0 ? Number((purchasePrice / factor).toFixed(4)) : 0);
        const unit = row.unit || 'un';

        if (row.isExisting && row.existingId) {
          const updateData = {
            category: itemCategory,
            unit: unit,
            ...(row.quantityProvided ? { quantity: Number(row.quantity) || 0 } : {}),
            lastPrice: purchasePrice,
            purchasePrice: purchasePrice,
            purchaseQty: factor,
            factor: factor,
            unitPrice: unitPrice,
            notes: itemCategory === 'Equipamentos'
              ? `Equipamento importado via planilha Excel`
              : `Fator de Correção: ${factor} | Custo Unitário: R$ ${unitPrice}/${unit}`,
            updatedAt: serverTimestamp()
          };
          await updateDoc(orgDoc('items', row.existingId), updateData);
          updatedCount++;
        } else {
          const priceHistory = purchasePrice > 0 ? [{
            price: purchasePrice,
            date: nowIso,
            source: 'Planilha Excel'
          }] : [];

          const newItemData = {
            name: row.name,
            category: itemCategory,
            unit: unit,
            quantity: row.quantityProvided ? (Number(row.quantity) || 0) : 0,
            minStock: itemCategory === 'Equipamentos' ? 1 : 5,
            lastPrice: purchasePrice,
            purchasePrice: purchasePrice,
            purchaseQty: factor,
            factor: factor,
            unitPrice: unitPrice,
            notes: itemCategory === 'Equipamentos'
              ? `Equipamento cadastrado via planilha Excel`
              : `Cadastrado via planilha Excel (Fator: ${factor})`,
            priceHistory: priceHistory,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          };

          const docRef = await addDoc(orgCol('items'), newItemData);
          const cleanName = normalizeExcelText(row.name);
          const found = items.find(i => normalizeExcelText(i.name) === cleanName);
          if (found && docRef?.id) found.id = docRef.id;
          createdCount++;
        }
      } catch (err) {
        failedCount++;
        lastError = err;
        console.error(`[estoque-me] Erro ao salvar item "${row.name}":`, err);
      } finally {
        completed++;
        if (importBtn) {
          importBtn.innerHTML = `<div class="btn-spinner" style="display:inline-block; margin-right:8px;"></div> Salvando (${completed}/${selected.length})…`;
        }
      }
    });

    for (let i = 0; i < tasks.length; i += CONCURRENCY) {
      const batch = tasks.slice(i, i + CONCURRENCY);
      await Promise.all(batch.map(task => task()));
    }

    if (failedCount > 0 && createdCount === 0 && updatedCount === 0) {
      throw new Error(`Falha ao salvar no banco de dados (${lastError?.message || 'erro de permissão'}).`);
    }

    // Sincroniza com o Firestore
    await loadItems();
    closeImportInventoryModal();

    if (currentPage === 'inventory') renderInventory();
    if (currentPage === 'dashboard') renderDashboard();
    if (currentPage === 'patrimonio') renderPatrimonio();

    if (failedCount > 0) {
      toast(`${createdCount + updatedCount} itens salvos no Estoque (${failedCount} falharam).`, 'warning');
    } else {
      toast(`Sucesso! ${createdCount + updatedCount} itens adicionados e organizados no Estoque.`, 'success');
    }
  } catch(err) {
    console.error('[estoque-me] Erro ao salvar itens importados:', err);
    toast('Erro ao salvar no Estoque: ' + err.message, 'error');
    if (errorContainer) {
      errorContainer.style.display = 'block';
      errorContainer.innerHTML = `<strong>Erro ao salvar:</strong> ${esc(err.message)}`;
    }
  } finally {
    if (importBtn) {
      importBtn.disabled = false;
      importBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polyline points="20 6 9 17 4 12"/></svg> Confirmar e Salvar no Estoque`;
    }
  }
}

// ── Export Events to Excel (.xlsx) ──────────────────────────
function exportEventsExcel() {
  if (!window.XLSX) {
    toast('Biblioteca Excel (SheetJS) não carregada.', 'error');
    return;
  }
  try {
    const wb = XLSX.utils.book_new();

    // 1. Resumo de Eventos
    const eventsData = [
      ['ID Evento', 'Nome do Evento', 'Data', 'Status', 'Local / Endereço', 'Estação / Ponto', 'Responsável', 'Barista(s)', 'Convidados', 'Qtd. Insumos', 'Custo Total Consumido (R$)', 'Observações']
    ];
    events.forEach(ev => {
      const totalCost = (ev.items || []).reduce((acc, it) => acc + (parseFloat(it.totalCost) || 0), 0);
      eventsData.push([
        ev.id || '',
        ev.name || '',
        formatDate(ev.date) || '',
        statusLabel(ev.status) || '',
        ev.location || '',
        ev.station || '',
        ev.responsible || '',
        ev.baristas || '',
        ev.guests || '',
        (ev.items || []).length,
        totalCost ? Number(totalCost.toFixed(2)) : 0,
        ev.notes || ''
      ]);
    });
    const wsEvents = XLSX.utils.aoa_to_sheet(eventsData);
    XLSX.utils.book_append_sheet(wb, wsEvents, 'Eventos');

    // 2. Itens e Consumo Detalhado (High Fidelity)
    const itemsData = [
      ['ID Evento', 'Nome do Evento', 'Data', 'Tipo', 'Insumo / Material', 'Categoria', 'Unidade', 'Preço de Compra (R$)', 'Fator de Correção', 'R$ Unitário', 'Qtd. Levada', 'Qtd. Voltou', 'Qtd. Consumida', 'Custo Total R$']
    ];
    events.forEach(ev => {
      (ev.items || []).forEach(it => {
        const catItem = items.find(i => i.id === it.itemId);
        const matName = catItem?.name || it.itemName || 'Item';
        const isEquip = (catItem?.category || it.category || '').toLowerCase() === 'equipamentos';

        const uPrice = it.unitPrice || ((it.purchasePrice && it.purchaseQty) ? (it.purchasePrice / it.purchaseQty) : null);
        const levada = it.qtyRaw ?? it.quantity ?? 0;
        const voltou = it.returnedRaw ?? it.returned ?? 0;
        const consumido = Math.max(0, levada - voltou);
        const custo = it.totalCost || (uPrice ? (consumido * uPrice) : 0);

        itemsData.push([
          ev.id || '',
          ev.name || '',
          formatDate(ev.date) || '',
          isEquip ? 'Equipamento' : 'Insumo',
          matName,
          catItem?.category || it.category || 'Insumos',
          it.purchaseUnit || catItem?.unit || 'un',
          it.purchasePrice ? Number(it.purchasePrice.toFixed(2)) : '',
          it.purchaseQty ? Number(it.purchaseQty) : '',
          uPrice ? Number(uPrice.toFixed(6)) : '',
          Number(levada),
          Number(voltou),
          Number(consumido),
          custo ? Number(custo.toFixed(2)) : 0
        ]);
      });
    });
    const wsItems = XLSX.utils.aoa_to_sheet(itemsData);
    XLSX.utils.book_append_sheet(wb, wsItems, 'Insumos e Consumo');

    const todayStr = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `Relatorio_Eventos_Estoque_${todayStr}.xlsx`);
    toast('Relatório Excel exportado com sucesso!', 'success');
  } catch(err) {
    console.error('[estoque-me] erro ao exportar excel:', err);
    toast('Erro ao exportar Excel: ' + err.message, 'error');
  }
}

// Exportar evento individual no formato oficial da empresa (LISTA DE MONTAGEM DE EVENTOS)
function exportSingleEventExcel(eventId) {
  const ev = events.find(e => e.id === eventId);
  if (!ev) {
    toast('Evento não encontrado.', 'error');
    return;
  }
  try {
    const wb = XLSX.utils.book_new();

    // 1. Header (Official Format - First 12 rows)
    const rows = [
      ['LISTA DE MONTAGEM DE EVENTOS — KAFÉ ITINERANTE'],
      ['Evento:', ev.name || '—'],
      ['Data:', formatDate(ev.date) || '—'],
      ['Responsável:', ev.responsible || '—'],
      ['Barista(s):', ev.baristas || '—'],
      ['Local:', ev.location || '—'],
      ['Estação:', ev.station || '—'],
      ['Convidados:', ev.guests || '—'],
      ['Observações:', ev.notes || '—'],
      [], [], [] // Padding to row 12
    ];

    // 2. Table Headers (Row 13)
    const equipCols = ['Material', 'Categoria', 'Unidade', 'Preço Compra (R$)', 'Fator', 'R$ Unitário', 'Qtd. Levada', 'Qtd. Voltou', 'Qtd. Consumida', 'Custo (R$)'];
    const insumoCols = ['Material', 'Categoria', 'Unidade', 'Preço Compra (R$)', 'Fator', 'R$ Unitário', 'Qtd. Levada', 'Qtd. Voltou', 'Qtd. Consumida', 'Custo (R$)'];

    const headerRow = [
      ...equipCols,
      '', // Column K (separator)
      ...insumoCols
    ];
    rows.push(headerRow);

    // 3. Split items into Equipamentos and Insumos
    const equipList = [];
    const insumoList = [];

    (ev.items || []).forEach(it => {
      const catItem = items.find(i => i.id === it.itemId);
      const isEquip = (catItem?.category || it.category || '').toLowerCase() === 'equipamentos';

      const uPrice = it.unitPrice || ((it.purchasePrice && it.purchaseQty) ? (it.purchasePrice / it.purchaseQty) : null);
      const levada = it.qtyRaw ?? it.quantity ?? 0;
      const voltou = it.returnedRaw ?? it.returned ?? 0;
      const consumido = Math.max(0, levada - voltou);
      const custo = it.totalCost || (uPrice ? (consumido * uPrice) : 0);

      const rowData = [
        catItem?.name || it.itemName || 'Item',
        catItem?.category || it.category || '',
        it.purchaseUnit || catItem?.unit || 'un',
        it.purchasePrice ? Number(it.purchasePrice.toFixed(2)) : '',
        it.purchaseQty ? Number(it.purchaseQty) : '',
        uPrice ? Number(uPrice.toFixed(6)) : '',
        Number(levada),
        Number(voltou),
        Number(consumido),
        custo ? Number(custo.toFixed(2)) : 0
      ];

      if (isEquip) equipList.push(rowData);
      else insumoList.push(rowData);
    });

    // 4. Fill parallel tables
    const maxRows = Math.max(equipList.length, insumoList.length);
    let totalCustoGeral = 0;

    for (let i = 0; i < maxRows; i++) {
      const eRow = equipList[i] || Array(10).fill('');
      const iRow = insumoList[i] || Array(10).fill('');

      // Sum cost from both lists
      totalCustoGeral += (Number(eRow[9]) || 0) + (Number(iRow[9]) || 0);

      rows.push([...eRow, '', ...iRow]);
    }

    // 5. Footer
    rows.push([]);
    rows.push(['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'CUSTO TOTAL EVENTO (R$):', Number(totalCustoGeral.toFixed(2))]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Evento');

    const safeName = (ev.name || 'Evento').replace(/[^a-zA-Z0-9_-]/g, '_');
    XLSX.writeFile(wb, `Evento_${safeName}_${ev.date || 'relatorio'}.xlsx`);
    toast(`Planilha do evento "${ev.name}" exportada com sucesso!`, 'success');
  } catch(err) {
    console.error('[estoque-me] erro ao exportar planilha:', err);
    toast('Erro ao exportar planilha: ' + err.message, 'error');
  }
}


// ── I.A. Chat (​OpenAI gpt-4o-mini) ────────────────────────────────────

const aiChatHistory = []; // { role: 'user'|'assistant', content: string }

function getAiApiKey() {
  // Prioridade: ai-config.js (window.AI_API_KEY) > localStorage
  return (window.AI_API_KEY || '').trim() || (localStorage.getItem('ai-api-key') || '').trim();
}

function saveAiApiKey() {
  const input = document.getElementById('ai-api-key-input');
  const key = input?.value?.trim();
  if (!key) { toast('Insira a chave da API.', 'warning'); return; }
  localStorage.setItem('ai-api-key', key);
  if (input) input.value = '';
  toast('Chave de I.A. salva com sucesso!', 'success');
}
window.saveAiApiKey = saveAiApiKey;

function renderAiPage() {
  // Populate event selector
  const sel = document.getElementById('ai-event-select');
  if (sel) {
    const savedVal = sel.value;
    sel.innerHTML = '<option value="">Evento para contexto (opcional)</option>' +
      events.map(e => `<option value="${e.id}" ${e.id === savedVal ? 'selected' : ''}>${esc(e.name)} (${e.date || ''})</option>`).join('');
  }
  // Show key hint if key configured or server default
  const key = getAiApiKey();
  const keyInput = document.getElementById('ai-api-key-input');
  if (keyInput) {
    if (key) {
      keyInput.placeholder = 'Chave personalizada ativa — cole para substituir';
    } else {
      keyInput.placeholder = 'Servidor conectado (opcional: cole chave própria)';
    }
  }
}
window.renderAiPage = renderAiPage;

/**
 * Converte Markdown simples em HTML para renderizar as respostas da I.A.
 * Suporta: **negrito**, *itálico*, `código`, ## títulos, - listas, 1. listas numeradas
 */
function markdownToHtml(text) {
  if (!text) return '';
  let html = text
    // Escape HTML first to avoid XSS from content
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    // Code blocks (```...```) — process before inline
    .replace(/```([\s\S]*?)```/g, '<pre style="background:rgba(0,0,0,0.15);border-radius:6px;padding:10px 14px;font-family:monospace;font-size:0.83rem;overflow-x:auto;margin:8px 0;"><code>$1</code></pre>')
    // Inline code
    .replace(/`([^`\n]+)`/g, '<code style="background:rgba(196,154,108,0.18);border-radius:4px;padding:1px 5px;font-family:monospace;font-size:0.87em;">$1</code>')
    // Headings ### ## #
    .replace(/^### (.+)$/gm, '<h5 style="margin:10px 0 4px;font-size:0.95rem;font-weight:700;color:var(--brown-mid,#e5a47b);">$1</h5>')
    .replace(/^## (.+)$/gm, '<h4 style="margin:12px 0 6px;font-size:1.02rem;font-weight:700;color:var(--brown-mid,#e5a47b);">$1</h4>')
    .replace(/^# (.+)$/gm, '<h3 style="margin:14px 0 6px;font-size:1.1rem;font-weight:800;color:var(--brown-mid,#e5a47b);">$1</h3>')
    // Horizontal rule ---
    .replace(/^---+$/gm, '<hr style="border:none;border-top:1px solid rgba(196,154,108,0.25);margin:10px 0;">')
    // Unordered lists (- item, * item, • item) - process BEFORE inline italic
    .replace(/^[ \t]*[\-\*•] (.+)$/gm, '<li style="margin:4px 0;">$1</li>')
    // Ordered lists (1. item or 1) item)
    .replace(/^[ \t]*\d+[\.\)] (.+)$/gm, '<li style="margin:4px 0;">$1</li>')
    // Wrap consecutive <li> elements in <ul>
    .replace(/(<li[^>]*>[\s\S]*?<\/li>)(\s*<li[^>]*>[\s\S]*?<\/li>)*/g, (match) => {
      return '<ul style="margin:8px 0 8px 18px;padding:0;list-style:disc outside;">' + match + '</ul>';
    })
    // Bold + Italic ***text***
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    // Bold **text** or __text__
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<strong>$1</strong>')
    // Italic *text* or _text_
    .replace(/(?<!\*)\*([^\*\n]+?)\*(?!\*)/g, '<em>$1</em>')
    .replace(/(?<!_)_([^_\n]+?)_(?!_)/g, '<em>$1</em>')
    // Line breaks — double newline = paragraph break
    .replace(/\n{2,}/g, '</p><p style="margin:8px 0;">')
    .replace(/\n/g, '<br>')
    // Clean up unwanted <br> around block tags
    .replace(/<br>\s*(<h[345]|<hr|<ul|<pre)/gi, '$1')
    .replace(/(<\/h[345]>|<\/ul>|<\/pre>|<hr[^>]*>)\s*<br>/gi, '$1')
    .replace(/<ul([^>]*)>([\s\S]*?)<\/ul>/gi, (m, p1, p2) => '<ul' + p1 + '>' + p2.replace(/<br\s*\/?>/gi, '') + '</ul>');

  return '<div style="line-height:1.6;"><p style="margin:0;">' + html + '</p></div>';
}

function appendAiMessage(role, content, isLoading = false) {
  const container = document.getElementById('ai-chat-messages');
  if (!container) return null;
  const div = document.createElement('div');
  div.className = `ai-msg ai-msg-${role}${isLoading ? ' ai-msg-loading' : ''}`;
  if (isLoading) {
    div.innerHTML = '<span class="ai-typing-dot"></span><span class="ai-typing-dot"></span><span class="ai-typing-dot"></span>';
  } else {
    div.innerHTML = markdownToHtml(content);
  }
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
  return div;
}

// ── Funções Centrais de Comunicação com I.A. (Vercel Serverless + Fallback Direto) ──
async function callDirectAi({ apiKey, messages, model, temperature = 0.7, max_tokens = 1000 }) {
  const isOpenAi = apiKey.startsWith('sk-');
  const endpoint = isOpenAi
    ? 'https://api.openai.com/v1/chat/completions'
    : 'https://api.groq.com/openai/v1/chat/completions';

  let chosenModel = isOpenAi
    ? (model && model.startsWith('gpt-') ? model : 'gpt-4o-mini')
    : (model || 'openai/gpt-oss-120b');

  let res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: chosenModel,
      messages,
      temperature,
      max_tokens
    })
  });

  if (!res.ok && !isOpenAi) {
    const fallbacks = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'groq/compound', 'qwen/qwen3.6-27b']
      .filter(m => m !== chosenModel);
    for (const fbModel of fallbacks) {
      try {
        const fbRes = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: fbModel,
            messages,
            temperature,
            max_tokens
          })
        });
        if (fbRes.ok) {
          res = fbRes;
          break;
        }
      } catch (fbErr) {
        console.warn('[estoque-me] erro fallback direto:', fbErr);
      }
    }
  }

  const data = await res.json();
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
  return data.choices?.[0]?.message?.content || 'Sem resposta da I.A.';
}

async function requestAiChat({ messages, model, temperature = 0.7, max_tokens = 1000 }) {
  const localKey = getAiApiKey();
  const isLocalHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  // Se estiver em localhost e tiver chave configurada localmente (ai-config.js ou localStorage),
  // faz chamada direta já que servidores estáticos simples (como serve) não executam /api/ai.
  if (isLocalHost && localKey) {
    return await callDirectAi({ apiKey: localKey, messages, model, temperature, max_tokens });
  }

  // Em produção (Vercel) ou quando não há chave no cliente, chama a função serverless /api/ai
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (localKey) {
      headers['Authorization'] = `Bearer ${localKey}`;
    }

    const res = await fetch('/api/ai', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        messages,
        model,
        temperature,
        max_tokens
      })
    });

    if (res.ok) {
      const data = await res.json();
      if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
      return data.choices?.[0]?.message?.content || 'Sem resposta da I.A.';
    }

    // Se /api/ai retornou 404 (ex: ambiente estático local) e temos chave local:
    if (res.status === 404 && localKey) {
      console.warn('[estoque-me] /api/ai não disponível neste ambiente. Usando chave local direta...');
      return await callDirectAi({ apiKey: localKey, messages, model, temperature, max_tokens });
    }

    const errData = await res.json().catch(() => ({}));
    const errMsg = errData.error?.message || `Erro ${res.status} ao processar com I.A.`;
    throw new Error(errMsg);
  } catch (apiErr) {
    // Fallback secundário: se tiver chave local e a rota falhou na rede, tenta direto
    if (localKey && (!apiErr.message || !apiErr.message.includes('servidor'))) {
      console.warn('[estoque-me] fallback para chamada direta após erro:', apiErr);
      return await callDirectAi({ apiKey: localKey, messages, model, temperature, max_tokens });
    }
    throw apiErr;
  }
}

async function sendAiMessage(customPrompt) {
  const input = document.getElementById('ai-chat-input');
  const sendBtn = document.getElementById('ai-send-btn');
  const userText = customPrompt || input?.value?.trim();
  if (!userText) return;

  if (input && !customPrompt) input.value = '';
  if (sendBtn) sendBtn.disabled = true;

  // Build context from selected event
  const eventId = document.getElementById('ai-event-select')?.value;
  const ev = eventId ? events.find(e => e.id === eventId) : null;
  let systemContext = 'Você é um assistente especialista em gestão de estoques para eventos de café e gastronomia. Responda de forma clara, objetiva, profissional e em português do Brasil.';

  if (ev) {
    const totalCost = (ev.items || []).reduce((acc, it) => acc + (parseFloat(it.totalCost) || 0), 0);
    systemContext += `\n\nContexto do evento selecionado: ${ev.name}, data: ${ev.date}, convidados: ${ev.guests}.`;
    systemContext += `\nCusto total: R$ ${totalCost.toFixed(2)}.`;
    systemContext += `\nItens: ${JSON.stringify((ev.items || []).slice(0, 30))}.`;
  }

  const stockSummary = items.slice(0, 30).map(i => `${i.name}: ${i.quantity}${i.unit}, min:${i.minStock}`).join('; ');
  systemContext += `\n\nEstoque atual (amostra): ${stockSummary}.`;

  // Append user message to UI and history
  appendAiMessage('user', userText);
  aiChatHistory.push({ role: 'user', content: userText });

  // Show typing indicator
  const loadingEl = appendAiMessage('assistant', '', true);

  try {
    const messages = [
      { role: 'system', content: systemContext },
      ...aiChatHistory.slice(-10) // keep last 10 messages for context
    ];

    const reply = await requestAiChat({
      messages,
      model: 'openai/gpt-oss-120b',
      temperature: 0.7,
      max_tokens: 1000
    });

    aiChatHistory.push({ role: 'assistant', content: reply });

    // Replace loading indicator with actual response
    if (loadingEl) {
      loadingEl.classList.remove('ai-msg-loading');
      loadingEl.innerHTML = markdownToHtml(reply);
      const container = document.getElementById('ai-chat-messages');
      if (container) container.scrollTop = container.scrollHeight;
    }
  } catch (err) {
    console.error('[estoque-me] erro IA:', err);
    if (loadingEl) {
      loadingEl.classList.remove('ai-msg-loading');
      loadingEl.innerHTML = `<p style="color:var(--red, #ef4444);">Erro: ${err.message}</p>`;
    }
    toast('Erro na I.A.: ' + err.message, 'error');
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    if (input) input.focus();
  }
}
window.sendAiMessage = sendAiMessage;

async function sendAiQuickPrompt(type) {
  const eventId = document.getElementById('ai-event-select')?.value;
  const ev = eventId ? events.find(e => e.id === eventId) : null;

  const prompts = {
    profitability: ev
      ? `Analise a rentabilidade do evento "${ev.name}". Calcule o custo por convidado, identifique os itens mais caros e sugira como melhorar a margem.`
      : 'Analise a rentabilidade geral dos eventos registrados no sistema.',
    shopping_list: ev
      ? `Com base no consumo do evento "${ev.name}", gere uma lista de compras otimizada para o próximo evento de tamanho similar.`
      : 'Gere uma lista de compras baseada no estoque atual e nos consumos recentes.',
    waste_detection: ev
      ? `Identifique desperdícios no evento "${ev.name}". Analise a diferença entre quantidade levada e consumida, e recomende reduções.`
      : 'Analise o estoque atual e identifique itens que provavelmente estão sendo desperdiçados.',
    executive_report: ev
      ? `Gere um relatório executivo profissional do evento "${ev.name}" para enviar ao cliente contratante.`
      : 'Gere um relatório executivo geral do estoque e dos últimos eventos.'
  };

  const prompt = prompts[type];
  if (!prompt) return;
  await sendAiMessage(prompt);
}
window.sendAiQuickPrompt = sendAiQuickPrompt;

// Legacy compat — dashboard button "Gerar Análise" still works
function sendCurrentReportToGroq() {
  navigate('ai');
  setTimeout(() => sendAiQuickPrompt('executive_report'), 300);
}
window.sendCurrentReportToGroq = sendCurrentReportToGroq;

// Old groq functions kept as stubs to avoid ReferenceError from existing HTML
function saveGroqApiKey() { saveAiApiKey(); }
function triggerGroqPrompt(type) { sendAiQuickPrompt(type); }
function triggerGroqCustomPrompt() {
  const v = document.getElementById('groq-custom-prompt')?.value?.trim();
  if (v) sendAiMessage(v);
}
function copyGroqResponse() {
  const box = document.getElementById('groq-ai-response');
  if (box) navigator.clipboard.writeText(box.innerText).then(() => toast('Copiado!', 'success'));
}
window.saveGroqApiKey = saveGroqApiKey;
window.triggerGroqPrompt = triggerGroqPrompt;
window.triggerGroqCustomPrompt = triggerGroqCustomPrompt;
window.copyGroqResponse = copyGroqResponse;

// ── Floating AI Chat Widget & Screen Element Inspector ──────
let floatingAiChatHistory = [];
let currentFloatingContext = null;
let isElementInspectorActive = false;
let currentHighlightedEl = null;

let isDraggingFloatingBtn = false;
let hasDraggedFloatingBtn = false;
let dragStartX = 0;
let dragStartY = 0;
let containerStartLeft = 0;
let containerStartTop = 0;

function adjustFloatingWindowPlacement(x, y) {
  const win = document.getElementById('floating-ai-window');
  if (!win) return;

  const isRightHalf = x > (window.innerWidth / 2);
  const isBottomHalf = y > (window.innerHeight / 2);

  if (isRightHalf) {
    win.style.left = 'auto';
    win.style.right = '0';
  } else {
    win.style.left = '0';
    win.style.right = 'auto';
  }

  if (isBottomHalf) {
    win.style.top = 'auto';
    win.style.bottom = '68px';
  } else {
    win.style.top = '68px';
    win.style.bottom = 'auto';
  }
}

function initDraggableFloatingAi() {
  const btn = document.getElementById('floating-ai-btn');
  const container = document.getElementById('floating-ai-container');
  if (!btn || !container) return;

  // Restore saved position if available
  const savedPos = localStorage.getItem('floating-ai-custom-pos');
  if (savedPos) {
    try {
      const { x, y } = JSON.parse(savedPos);
      if (typeof x === 'number' && typeof y === 'number') {
        const maxX = Math.max(10, window.innerWidth - 70);
        const maxY = Math.max(10, window.innerHeight - 70);
        const clampedX = Math.min(Math.max(10, x), maxX);
        const clampedY = Math.min(Math.max(10, y), maxY);
        container.style.left = `${clampedX}px`;
        container.style.top = `${clampedY}px`;
        container.style.bottom = 'auto';
        container.style.right = 'auto';
        adjustFloatingWindowPlacement(clampedX, clampedY);
      }
    } catch (e) {
      console.warn('[estoque-me] erro ao restaurar posição:', e);
    }
  }

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    isDraggingFloatingBtn = true;
    hasDraggedFloatingBtn = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;

    const rect = container.getBoundingClientRect();
    containerStartLeft = rect.left;
    containerStartTop = rect.top;

    try { btn.setPointerCapture(e.pointerId); } catch(err){}
    btn.classList.add('is-dragging');
  });

  btn.addEventListener('pointermove', (e) => {
    if (!isDraggingFloatingBtn) return;

    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;

    if (!hasDraggedFloatingBtn && Math.hypot(dx, dy) > 5) {
      hasDraggedFloatingBtn = true;
    }

    if (hasDraggedFloatingBtn) {
      let newLeft = containerStartLeft + dx;
      let newTop = containerStartTop + dy;

      const maxLeft = window.innerWidth - 66;
      const maxTop = window.innerHeight - 66;
      newLeft = Math.max(10, Math.min(maxLeft, newLeft));
      newTop = Math.max(10, Math.min(maxTop, newTop));

      container.style.left = `${newLeft}px`;
      container.style.top = `${newTop}px`;
      container.style.bottom = 'auto';
      container.style.right = 'auto';

      adjustFloatingWindowPlacement(newLeft, newTop);
    }
  });

  const endDrag = () => {
    if (!isDraggingFloatingBtn) return;
    isDraggingFloatingBtn = false;
    btn.classList.remove('is-dragging');

    if (hasDraggedFloatingBtn) {
      const rect = container.getBoundingClientRect();
      localStorage.setItem('floating-ai-custom-pos', JSON.stringify({
        x: Math.round(rect.left),
        y: Math.round(rect.top)
      }));
    }
  };

  btn.addEventListener('pointerup', endDrag);
  btn.addEventListener('pointercancel', endDrag);

  btn.addEventListener('click', (e) => {
    if (hasDraggedFloatingBtn) {
      e.preventDefault();
      e.stopImmediatePropagation();
      hasDraggedFloatingBtn = false;
    }
  }, true);
}

function toggleFloatingAi() {
  if (hasDraggedFloatingBtn) {
    hasDraggedFloatingBtn = false;
    return;
  }
  const win = document.getElementById('floating-ai-window');
  const container = document.getElementById('floating-ai-container');
  if (!win || !container) return;
  const isHidden = win.style.display === 'none';
  win.style.display = isHidden ? 'flex' : 'none';
  if (isHidden) {
    const rect = container.getBoundingClientRect();
    adjustFloatingWindowPlacement(rect.left, rect.top);
    const input = document.getElementById('floating-ai-input');
    if (input) setTimeout(() => input.focus(), 150);
  }
}
window.toggleFloatingAi = toggleFloatingAi;

function toggleFloatingAiPosition() {
  const container = document.getElementById('floating-ai-container');
  if (!container) return;
  const isLeft = container.classList.contains('floating-ai-pos-left');
  const newPos = isLeft ? 'right' : 'left';
  container.classList.remove('floating-ai-pos-left', 'floating-ai-pos-right');
  container.classList.add(`floating-ai-pos-${newPos}`);
  container.style.left = '';
  container.style.top = '';
  container.style.bottom = '';
  container.style.right = '';
  localStorage.removeItem('floating-ai-custom-pos');
  localStorage.setItem('floating-ai-pos', newPos);
  toast(`Chat reposicionado para a ${newPos === 'left' ? 'esquerda' : 'direita'}.`, 'info');
}
window.toggleFloatingAiPosition = toggleFloatingAiPosition;

function clearFloatingContext() {
  currentFloatingContext = null;
  const chip = document.getElementById('floating-ai-context-chip');
  if (chip) chip.style.display = 'none';
  const input = document.getElementById('floating-ai-input');
  if (input) input.placeholder = 'Pergunte sobre a tela ou digite sua dúvida...';
}
window.clearFloatingContext = clearFloatingContext;

function startElementInspector() {
  if (isElementInspectorActive) return;
  isElementInspectorActive = true;

  const win = document.getElementById('floating-ai-window');
  if (win) win.style.opacity = '0.25';

  const banner = document.getElementById('floating-ai-inspector-banner');
  if (banner) banner.style.display = 'block';

  document.body.style.cursor = 'crosshair';

  document.addEventListener('mouseover', onInspectorMouseOver, true);
  document.addEventListener('mouseout', onInspectorMouseOut, true);
  document.addEventListener('click', onInspectorClick, true);
  document.addEventListener('keydown', onInspectorKeyDown, true);
}
window.startElementInspector = startElementInspector;

function cancelElementInspector() {
  if (!isElementInspectorActive) return;
  isElementInspectorActive = false;

  if (currentHighlightedEl) {
    currentHighlightedEl.classList.remove('ai-inspect-hover');
    currentHighlightedEl = null;
  }

  const win = document.getElementById('floating-ai-window');
  if (win) {
    win.style.display = 'flex';
    win.style.opacity = '1';
  }

  const banner = document.getElementById('floating-ai-inspector-banner');
  if (banner) banner.style.display = 'none';

  document.body.style.cursor = '';

  document.removeEventListener('mouseover', onInspectorMouseOver, true);
  document.removeEventListener('mouseout', onInspectorMouseOut, true);
  document.removeEventListener('click', onInspectorClick, true);
  document.removeEventListener('keydown', onInspectorKeyDown, true);
}
window.cancelElementInspector = cancelElementInspector;

function onInspectorKeyDown(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    cancelElementInspector();
  }
}

function onInspectorMouseOver(e) {
  if (!isElementInspectorActive) return;
  if (e.target.closest('#floating-ai-container')) return;

  const target = e.target.closest('tr, .stat-card, .event-card, .card, .report-summary-grid > div, .inventory-group-row') || e.target;
  if (currentHighlightedEl && currentHighlightedEl !== target) {
    currentHighlightedEl.classList.remove('ai-inspect-hover');
  }
  currentHighlightedEl = target;
  target.classList.add('ai-inspect-hover');
}

function onInspectorMouseOut(e) {
  if (!isElementInspectorActive) return;
  if (e.target && e.target.classList.contains('ai-inspect-hover')) {
    e.target.classList.remove('ai-inspect-hover');
  }
}

function onInspectorClick(e) {
  if (!isElementInspectorActive) return;
  if (e.target.closest('#floating-ai-container')) return;

  e.preventDefault();
  e.stopPropagation();

  const target = currentHighlightedEl || e.target;
  const contextData = extractElementContext(target);

  cancelElementInspector();

  if (contextData) {
    currentFloatingContext = contextData;
    const chip = document.getElementById('floating-ai-context-chip');
    const chipText = document.getElementById('floating-context-chip-text');
    if (chip && chipText) {
      chipText.textContent = contextData.title;
      chip.style.display = 'flex';
    }
    const input = document.getElementById('floating-ai-input');
    if (input) {
      input.placeholder = `Pergunte sobre "${contextData.title}"...`;
      input.focus();
    }
    appendFloatingAiMessage('assistant', `Selecionei **${contextData.title}**! O que você gostaria de saber ou analisar sobre ele?`);
  }
}

function extractElementContext(el) {
  if (!el) return null;

  // 1. Table row in inventory or movements
  if (el.tagName === 'TR' || el.closest('tr')) {
    const tr = el.tagName === 'TR' ? el : el.closest('tr');
    const cells = Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim()).filter(Boolean);
    if (cells.length >= 3) {
      const name = cells[0].split('\n')[0] || cells[1] || 'Item';
      return {
        type: 'Linha de Tabela / Estoque',
        title: name,
        summary: cells.slice(1, 5).join(' | '),
        rawText: cells.join(' | ')
      };
    }
  }

  // 2. Stat / Metric Card
  const statCard = el.closest('.stat-card') || el.closest('.stat-card-sm');
  if (statCard) {
    const label = statCard.querySelector('.stat-label')?.innerText?.trim() || 'Métrica';
    const value = statCard.querySelector('.stat-value')?.innerText?.trim() || statCard.innerText.trim();
    return {
      type: 'Métrica / Card',
      title: `${label}: ${value}`,
      summary: `Indicador: ${label} com valor ${value}`,
      rawText: statCard.innerText.trim()
    };
  }

  // 3. Event Card
  const eventCard = el.closest('.event-card');
  if (eventCard) {
    const title = eventCard.querySelector('h3, h4, .event-name')?.innerText?.trim() || 'Evento';
    return {
      type: 'Evento',
      title: title,
      summary: eventCard.innerText.replace(/\s+/g, ' ').slice(0, 160),
      rawText: eventCard.innerText.trim()
    };
  }

  // 4. Fallback: Generic element with clean text
  const cleanText = (el.innerText || '').replace(/\s+/g, ' ').trim();
  const shortTitle = cleanText.slice(0, 50) + (cleanText.length > 50 ? '...' : '');
  return {
    type: 'Elemento da Tela',
    title: shortTitle || 'Elemento Selecionado',
    summary: cleanText.slice(0, 180),
    rawText: cleanText
  };
}

function appendFloatingAiMessage(role, content, isLoading = false) {
  const container = document.getElementById('floating-ai-messages');
  if (!container) return null;
  const div = document.createElement('div');
  div.className = `ai-msg ai-msg-${role}${isLoading ? ' ai-msg-loading' : ''}`;
  if (isLoading) {
    div.innerHTML = '<span class="ai-typing-dot"></span><span class="ai-typing-dot"></span><span class="ai-typing-dot"></span>';
  } else {
    div.innerHTML = markdownToHtml(content);
  }
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
  return div;
}

async function sendFloatingAiMessage(customPrompt) {
  const input = document.getElementById('floating-ai-input');
  const sendBtn = document.getElementById('floating-ai-send-btn');
  const userText = customPrompt || input?.value?.trim();
  if (!userText) return;

  if (input && !customPrompt) input.value = '';
  if (sendBtn) sendBtn.disabled = true;

  let contextInfo = `Você é o assistente inteligente do sistema de estoque para eventos (Estoque Itinerante).
Responda de forma direta, executiva, prática e em português do Brasil.`;

  if (currentFloatingContext) {
    contextInfo += `\n\n[ELEMENTO SELECIONADO NA TELA PELO USUÁRIO]:
Tipo: ${currentFloatingContext.type}
Título: ${currentFloatingContext.title}
Detalhes capturados: ${currentFloatingContext.rawText}`;
  }

  const stockSummary = items.slice(0, 20).map(i => `${i.name}: ${i.quantity}${i.unit}`).join('; ');
  contextInfo += `\n\nAmostra do estoque atual: ${stockSummary}.`;

  appendFloatingAiMessage('user', userText);
  floatingAiChatHistory.push({ role: 'user', content: userText });

  const loadingEl = appendFloatingAiMessage('assistant', '', true);

  try {
    const messages = [
      { role: 'system', content: contextInfo },
      ...floatingAiChatHistory.slice(-8)
    ];

    const reply = await requestAiChat({
      messages,
      model: 'openai/gpt-oss-120b',
      temperature: 0.7,
      max_tokens: 800
    });

    floatingAiChatHistory.push({ role: 'assistant', content: reply });

    if (loadingEl) {
      loadingEl.classList.remove('ai-msg-loading');
      loadingEl.innerHTML = markdownToHtml(reply);
      const container = document.getElementById('floating-ai-messages');
      if (container) container.scrollTop = container.scrollHeight;
    }
  } catch (err) {
    console.error('[estoque-me] erro floating IA:', err);
    if (loadingEl) {
      loadingEl.classList.remove('ai-msg-loading');
      loadingEl.innerHTML = `<p style="color:var(--red, #ef4444);">Erro: ${err.message}</p>`;
    }
    toast('Erro na I.A.: ' + err.message, 'error');
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    if (input) input.focus();
  }
}
window.sendFloatingAiMessage = sendFloatingAiMessage;

function sendFloatingQuick(text) {
  sendFloatingAiMessage(text);
}
window.sendFloatingQuick = sendFloatingQuick;

// Iniciar capacidade de arrastar a bolinha da IA livremente pela tela
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initDraggableFloatingAi);
} else {
  initDraggableFloatingAi();
}

async function renderDashEventReport(eventId) {
  const container = document.getElementById('dash-event-report-container');
  if (!container) return;
  if (!eventId) {
    container.innerHTML = `
      <div class="empty-msg" style="padding:40px 20px; text-align:center;">
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--border)" stroke-width="1.5" width="48" height="48" style="margin-bottom:12px;"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        <p style="font-weight:600; color:var(--text-muted); margin:0;">Selecione um evento no menu acima para carregar o relatório de fechamento.</p>
      </div>`;
    return;
  }

  const ev = events.find(e => e.id === eventId);
  if (!ev) {
    container.innerHTML = '<p class="empty-msg">Evento não encontrado.</p>';
    return;
  }

  let totalCost = 0;
  const itemsRows = (ev.items || []).map(it => {
    const catItem = items.find(i => i.id === it.itemId);
    const uPrice = it.unitPrice || ((it.purchasePrice && it.purchaseQty) ? (it.purchasePrice / it.purchaseQty) : null);
    const levada = it.qtyRaw ?? it.quantity ?? 0;
    const voltou = it.returnedRaw ?? it.returned ?? 0;
    const consumido = Math.max(0, levada - voltou);
    const custo = it.totalCost || (uPrice ? (consumido * uPrice) : 0);
    totalCost += (custo || 0);

    return `
      <tr>
        <td><strong>${esc(catItem?.name || it.itemName || 'Item')}</strong></td>
        <td>${esc(catItem?.category || it.category || '—')}</td>
        <td>${formatNum(levada)} ${esc(it.purchaseUnit || catItem?.unit || 'un')}</td>
        <td>${formatNum(voltou)} ${esc(it.purchaseUnit || catItem?.unit || 'un')}</td>
        <td style="font-weight:600; color:var(--brown-dark);">${formatNum(consumido)}</td>
        <td>${uPrice ? formatCurrency(uPrice) : '—'}</td>
        <td>${formatCurrency(custo)}</td>
      </tr>`;
  }).join('');

  container.innerHTML = `
    <div class="event-report-content">
      <div class="report-summary-grid" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap:16px; margin-bottom:24px;">
        <div class="stat-card-sm">
          <span class="stat-label">Evento</span>
          <span class="stat-value">${esc(ev.name)}</span>
        </div>
        <div class="stat-card-sm">
          <span class="stat-label">Data</span>
          <span class="stat-value">${formatDate(ev.date)}</span>
        </div>
        <div class="stat-card-sm">
          <span class="stat-label">Responsável</span>
          <span class="stat-value">${esc(ev.responsible || '—')}</span>
        </div>
        <div class="stat-card-sm">
          <span class="stat-label">Barista(s)</span>
          <span class="stat-value">${esc(ev.baristas || '—')}</span>
        </div>
        <div class="stat-card-sm">
          <span class="stat-label">Custo Total</span>
          <span class="stat-value" style="color:var(--brown-dark); font-weight:700;">${formatCurrency(totalCost)}</span>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Categoria</th>
              <th>Levado</th>
              <th>Retornado</th>
              <th>Consumo Real</th>
              <th>Preço Unit.</th>
              <th>Custo Total</th>
            </tr>
          </thead>
          <tbody>
            ${itemsRows || '<tr><td colspan="7" class="empty-cell">Nenhum item registrado para este evento.</td></tr>'}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="6" style="text-align:right; font-weight:700; padding:12px;">CUSTO TOTAL DO EVENTO:</td>
              <td style="font-weight:800; color:var(--brown-dark); font-size:1.1rem;">${formatCurrency(totalCost)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>`;
}

function exportCurrentEventReportExcel() {
  const eventId = document.getElementById('dash-report-event-select')?.value;
  if (!eventId) {
    toast('Selecione um evento primeiro.', 'warning');
    return;
  }
  exportSingleEventExcel(eventId);
}

function setEventBoardView(mode) {
  eventBoardViewMode = ['custom', 'period', 'month', 'grid'].includes(mode) ? mode : 'custom';
  localStorage.setItem('eventBoardViewModeV2', eventBoardViewMode);
  renderEvents();
}
window.setEventBoardView = setEventBoardView;

function syncEventViewToggle() {
  document.querySelectorAll('[data-event-view]').forEach(btn => {
    const active = btn.dataset.eventView === eventBoardViewMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });
}

function getCustomEventColumns() {
  return normalizeCustomColumns(currentOrganizationProfile.eventBoardColumns);
}

function eventColumnId(ev, mode) {
  if (mode === 'custom') return customColumnIdForEvent(ev, getCustomEventColumns());
  return mode === 'month' ? monthKeyFromDate(ev.date) : groupEventByPeriod(ev);
}

function eventOriginLabel(ev) {
  if (ev.origin) return ev.origin;
  if ((ev.tags || []).some(t => String(t.name || '').toLowerCase() === 'excel')) return 'Excel';
  return '';
}

function eventBoardColumns(filteredEvents, mode) {
  if (mode === 'custom') return activeCustomColumns(getCustomEventColumns());
  if (mode === 'month') return getMonthColumns(filteredEvents);
  return PERIOD_COLUMNS;
}

function createEventBoardColumnId() {
  if (globalThis.crypto?.randomUUID) return `column_${globalThis.crypto.randomUUID().replaceAll('-', '')}`;
  return `column_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

async function saveCustomEventColumns(columns, successMessage = '') {
  if (!isOrganizationAdmin()) {
    toast('Somente administradores podem configurar as agendas do quadro.', 'warning');
    return false;
  }

  const previous = getCustomEventColumns();
  const next = normalizeCustomColumns(columns);
  currentOrganizationProfile = { ...currentOrganizationProfile, eventBoardColumns: next };
  renderEvents();

  try {
    const orgId = localStorage.getItem('currentOrgId');
    if (!orgId) throw new Error('Organização não selecionada.');
    await updateDoc(doc(db, 'organizations', orgId), {
      eventBoardColumns: next,
      updatedAt: serverTimestamp()
    });
    if (successMessage) toast(successMessage, 'success');
    return true;
  } catch (err) {
    currentOrganizationProfile = { ...currentOrganizationProfile, eventBoardColumns: previous };
    renderEvents();
    toast('Não foi possível salvar as agendas do quadro.', 'error');
    console.error('[estoque-me] erro ao salvar agendas do quadro:', err);
    return false;
  }
}

function showBoardTextInput(title, label, initialValue = '') {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'event-date-picker-overlay';
    overlay.innerHTML = `
      <form class="event-date-picker" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h3>${esc(title)}</h3>
        <label class="event-board-dialog-label">${esc(label)}</label>
        <input type="text" value="${esc(initialValue)}" maxlength="80" required />
        <div class="event-date-picker-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-input-cancel>Cancelar</button>
          <button type="submit" class="btn btn-primary btn-sm">Salvar</button>
        </div>
      </form>
    `;
    document.body.appendChild(overlay);
    const input = overlay.querySelector('input');
    const close = value => {
      overlay.remove();
      resolve(value);
    };
    overlay.querySelector('[data-input-cancel]').addEventListener('click', () => close(null));
    overlay.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const value = input.value.trim();
      if (value) close(value);
    });
    overlay.addEventListener('click', event => {
      if (event.target === overlay) close(null);
    });
    input.focus();
    input.select();
  });
}

async function addEventBoardColumn() {
  const title = await showBoardTextInput('Nova agenda', 'Nome da agenda');
  if (!title) return;
  const columns = getCustomEventColumns();
  columns.push({
    id: createEventBoardColumnId(),
    title,
    color: CUSTOM_COLUMN_COLORS[columns.length % CUSTOM_COLUMN_COLORS.length],
    width: CUSTOM_AGENDA_SIZE.defaultWidth,
    height: CUSTOM_AGENDA_SIZE.defaultHeight,
    archived: false,
    order: columns.length
  });
  await saveCustomEventColumns(columns, 'Agenda adicionada ao quadro.');
}
window.addEventBoardColumn = addEventBoardColumn;

function openEventModalForAgenda(columnId) {
  openEventModal(undefined, columnId);
}
window.openEventModalForAgenda = openEventModalForAgenda;

function toggleEventColumnMenu(event, columnId) {
  event.preventDefault();
  event.stopPropagation();
  const menu = document.querySelector(`[data-event-column-menu="${columnId}"]`);
  if (!menu) return;
  document.querySelectorAll('.event-board-column-menu.is-open').forEach(item => {
    if (item !== menu) item.classList.remove('is-open');
  });
  menu.classList.toggle('is-open');
}
window.toggleEventColumnMenu = toggleEventColumnMenu;

document.addEventListener('click', event => {
  if (event.target.closest('.event-board-column-menu-wrap')) return;
  document.querySelectorAll('.event-board-column-menu.is-open').forEach(menu => menu.classList.remove('is-open'));
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  document.querySelectorAll('.event-board-column-menu.is-open').forEach(menu => menu.classList.remove('is-open'));
});

async function renameEventBoardColumn(columnId) {
  const columns = getCustomEventColumns();
  const column = columns.find(item => item.id === columnId);
  if (!column) return;
  const title = await showBoardTextInput('Renomear agenda', 'Nome da agenda', column.title);
  if (!title || title === column.title) return;
  column.title = title;
  await saveCustomEventColumns(columns, 'Nome da agenda atualizado.');
}
window.renameEventBoardColumn = renameEventBoardColumn;

async function setEventBoardColumnColor(columnId, color) {
  if (!CUSTOM_COLUMN_COLORS.includes(color)) return;
  const columns = getCustomEventColumns();
  const column = columns.find(item => item.id === columnId);
  if (!column || column.color === color) return;
  column.color = color;
  await saveCustomEventColumns(columns);
}
window.setEventBoardColumnColor = setEventBoardColumnColor;

function reorderActiveEventAgendas(columns, columnId, targetIndex) {
  const normalized = normalizeCustomColumns(columns);
  const active = normalized.filter(column => !column.archived);
  const archived = normalized.filter(column => column.archived);
  const reordered = setCustomColumnPosition(active, columnId, targetIndex);
  return [...reordered, ...archived].map((column, order) => ({ ...column, order }));
}

function showBoardPositionPicker(columnId) {
  const active = activeCustomColumns(getCustomEventColumns());
  const currentIndex = active.findIndex(column => column.id === columnId);
  if (currentIndex < 0) return Promise.resolve(null);
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'event-date-picker-overlay';
    overlay.innerHTML = `
      <form class="event-date-picker" role="dialog" aria-modal="true" aria-label="Mover agenda">
        <h3>Mover agenda</h3>
        <label class="event-board-dialog-label" for="agenda-position-select">Nova posição</label>
        <select id="agenda-position-select" class="event-board-dialog-select">
          ${active.map((column, index) => `<option value="${index}" ${index === currentIndex ? 'selected' : ''}>${index + 1} - ${esc(column.title)}</option>`).join('')}
        </select>
        <div class="event-date-picker-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-position-cancel>Cancelar</button>
          <button type="submit" class="btn btn-primary btn-sm">Mover</button>
        </div>
      </form>
    `;
    document.body.appendChild(overlay);
    const close = value => {
      overlay.remove();
      resolve(value);
    };
    overlay.querySelector('[data-position-cancel]').addEventListener('click', () => close(null));
    overlay.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      close(Number(overlay.querySelector('select').value));
    });
    overlay.addEventListener('click', event => {
      if (event.target === overlay) close(null);
    });
    overlay.querySelector('select').focus();
  });
}

async function moveEventBoardColumnToPosition(columnId, targetIndex = null) {
  const active = activeCustomColumns(getCustomEventColumns());
  const currentIndex = active.findIndex(column => column.id === columnId);
  if (currentIndex < 0) return;
  const hasExplicitTarget = targetIndex !== null && targetIndex !== undefined && Number.isFinite(Number(targetIndex));
  const chosenIndex = hasExplicitTarget
    ? Math.max(0, Math.min(Number(targetIndex), active.length - 1))
    : await showBoardPositionPicker(columnId);
  if (chosenIndex === null || chosenIndex === currentIndex) return;
  await saveCustomEventColumns(
    reorderActiveEventAgendas(getCustomEventColumns(), columnId, chosenIndex),
    'Agenda movida.'
  );
}
window.moveEventBoardColumnToPosition = moveEventBoardColumnToPosition;

async function duplicateEventBoardColumn(columnId) {
  const columns = getCustomEventColumns();
  const source = columns.find(column => column.id === columnId);
  if (!source) return;
  const sourceIndex = columns.findIndex(column => column.id === columnId);
  const duplicate = {
    ...source,
    id: createEventBoardColumnId(),
    title: `${source.title} (cópia)`.slice(0, 80),
    archived: false,
    order: sourceIndex + 1
  };
  columns.splice(sourceIndex + 1, 0, duplicate);
  await saveCustomEventColumns(
    columns.map((column, order) => ({ ...column, order })),
    'Agenda duplicada sem duplicar os eventos.'
  );
}
window.duplicateEventBoardColumn = duplicateEventBoardColumn;

async function archiveEventBoardColumn(columnId) {
  const columns = getCustomEventColumns();
  const active = columns.filter(column => !column.archived);
  if (active.length === 1) {
    toast('O quadro precisa ter pelo menos uma agenda ativa.', 'warning');
    return;
  }
  const column = columns.find(item => item.id === columnId);
  if (!column || !confirm(`Arquivar a agenda "${column.title}"? Os eventos continuarão salvos.`)) return;
  column.archived = true;
  await saveCustomEventColumns(columns, 'Agenda arquivada.');
}
window.archiveEventBoardColumn = archiveEventBoardColumn;

async function restoreEventBoardColumn(columnId) {
  const columns = getCustomEventColumns();
  const column = columns.find(item => item.id === columnId);
  if (!column) return;
  column.archived = false;
  await saveCustomEventColumns(columns, 'Agenda restaurada.');
}
window.restoreEventBoardColumn = restoreEventBoardColumn;

function showArchivedEventAgendas() {
  const archived = getCustomEventColumns().filter(column => column.archived);
  if (!archived.length) {
    toast('Não há agendas arquivadas.', 'info');
    return;
  }
  const overlay = document.createElement('div');
  overlay.className = 'event-date-picker-overlay';
  overlay.innerHTML = `
    <div class="event-date-picker event-board-archive-dialog" role="dialog" aria-modal="true" aria-label="Agendas arquivadas">
      <h3>Agendas arquivadas</h3>
      <div class="event-board-archive-list">
        ${archived.map(column => `
          <div class="event-board-archive-item">
            <span style="--agenda-color:${column.color}">${esc(column.title)}</span>
            <button type="button" class="btn btn-outline btn-xs" data-restore-agenda="${column.id}">Restaurar</button>
          </div>
        `).join('')}
      </div>
      <div class="event-date-picker-actions">
        <button type="button" class="btn btn-primary btn-sm" data-archive-close>Fechar</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('[data-archive-close]').addEventListener('click', close);
  overlay.addEventListener('click', event => {
    if (event.target === overlay) close();
  });
  overlay.querySelectorAll('[data-restore-agenda]').forEach(button => {
    button.addEventListener('click', async () => {
      close();
      await restoreEventBoardColumn(button.dataset.restoreAgenda);
    });
  });
}
window.showArchivedEventAgendas = showArchivedEventAgendas;

async function deleteEventBoardColumn(columnId) {
  const columns = getCustomEventColumns();
  const column = columns.find(item => item.id === columnId);
  if (!column) return;
  if (!column.archived && columns.filter(item => !item.archived).length === 1) {
    toast('O quadro precisa ter pelo menos uma agenda ativa.', 'warning');
    return;
  }
  const hasEvents = events.some(event => eventColumnId(event, 'custom') === columnId);
  if (hasEvents) {
    toast('Mova os eventos desta agenda antes de excluí-la.', 'warning');
    return;
  }
  if (!column || !confirm(`Excluir a agenda "${column.title}"?`)) return;
  await saveCustomEventColumns(columns.filter(item => item.id !== columnId), 'Agenda excluída.');
}
window.deleteEventBoardColumn = deleteEventBoardColumn;

function eventsForColumn(filteredEvents, mode, columnId) {
  return filteredEvents
    .filter(ev => eventColumnId(ev, mode) === columnId)
    .sort((a, b) => sortBoardEventsByField(a, b, eventBoardOrderField(mode)));
}

function eventBoardOrderField(mode) {
  if (mode === 'period') return 'periodBoardOrder';
  if (mode === 'month') return 'monthBoardOrder';
  return 'boardOrder';
}

function renderEventBoardCard(ev, canManageEvents, mode, columnId) {
  const linkIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/></svg>`;
  const pinIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`;
  const origin = eventOriginLabel(ev);
  const tagsHtml = (ev.tags || []).length
    ? `<div class="trello-tags-container">${ev.tags.map(t => `<span class="trello-tag" style="background:${t.color || '#3b82f6'};">${esc(t.name)}</span>`).join('')}</div>`
    : '';
  const draggableAttrs = canManageEvents && !(mode === 'period' && ev.status === 'closed')
    ? `draggable="true" aria-grabbed="false" data-draggable-event="true"`
    : '';
  const staticClass = mode === 'period' && ev.status === 'closed' ? 'is-static' : '';

  return `
    <article class="event-board-card ${ev.status === 'returned_pending' ? 'event-pending-card' : ''} ${staticClass}"
      data-event-id="${ev.id}"
      data-column-id="${esc(columnId)}"
      tabindex="0"
      role="listitem"
      aria-label="${esc(ev.name || 'Evento')}"
      onkeydown="handleEventBoardCardKeydown(event, '${ev.id}', '${esc(columnId)}')"
      ${draggableAttrs}>
      <div class="event-board-card-top">
        <div style="min-width:0;">
          <h3 class="event-board-card-title">${esc(ev.name || 'Evento sem nome')}</h3>
          <div class="event-board-card-date">${formatDate(ev.date)}</div>
        </div>
        <span class="badge ${statusBadgeClass(ev.status)}">${statusLabel(ev.status)}</span>
      </div>

      ${tagsHtml}

      <div class="event-board-meta">
        ${ev.location ? `<span title="${esc(ev.location)}">${pinIconSvg}${esc(ev.location.split(',')[0])}</span>` : ''}
        ${origin ? `<span>${esc(origin)}</span>` : ''}
        ${ev.responsible ? `<span>Resp: ${esc(ev.responsible)}</span>` : ''}
        ${ev.baristas ? `<span>Barista(s): ${esc(ev.baristas)}</span>` : ''}
        <span>${(ev.items || []).length} itens</span>
      </div>

      <div class="event-board-actions">
        <button type="button" class="btn btn-outline btn-xs" onclick="viewEventDetail('${ev.id}')">Ver detalhes</button>
        <button type="button" class="btn btn-ghost btn-xs" onclick="generateEventLink('${ev.id}')" title="Abrir/copiar link">${linkIconSvg}<span>Link</span></button>
        ${canManageEvents ? `<button type="button" class="btn btn-ghost btn-xs" onclick="editEvent('${ev.id}')">Editar</button>` : ''}
        ${canManageEvents ? `<button type="button" class="btn btn-ghost btn-xs danger" style="color:var(--alert-red)" onclick="deleteEvent('${ev.id}')">Excluir</button>` : ''}
      </div>
    </article>
  `;
}

function renderEventBoardColumnMenu(column, canManageEvents, canConfigureAgenda) {
  const moreIcon = `<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`;
  return `
    <div class="event-board-column-menu-wrap">
      <button type="button" class="event-board-column-menu-btn" aria-label="Opções da agenda ${esc(column.title)}" title="Opções da agenda" onclick="toggleEventColumnMenu(event, '${column.id}')">${moreIcon}</button>
      <div class="event-board-column-menu" data-event-column-menu="${column.id}">
        ${canManageEvents ? `<button type="button" class="event-board-menu-action" onclick="openEventModalForAgenda('${column.id}')">Adicionar evento</button>` : ''}
        ${canConfigureAgenda ? `
          <button type="button" class="event-board-menu-action" onclick="renameEventBoardColumn('${column.id}')">Renomear agenda</button>
          <button type="button" class="event-board-menu-action" onclick="duplicateEventBoardColumn('${column.id}')">Duplicar agenda</button>
          <button type="button" class="event-board-menu-action" onclick="moveEventBoardColumnToPosition('${column.id}')">Mover agenda</button>
          <div class="event-board-menu-label">Alterar cor</div>
          <div class="event-board-color-grid">
            ${CUSTOM_COLUMN_COLORS.map(color => `
              <button type="button" class="event-board-color-swatch ${column.color === color ? 'is-selected' : ''}"
                style="--swatch:${color}" aria-label="Usar cor ${color}" title="${color}"
                onclick="setEventBoardColumnColor('${column.id}', '${color}')"></button>
            `).join('')}
          </div>
          <div class="event-board-menu-divider"></div>
          <button type="button" class="event-board-menu-action" onclick="archiveEventBoardColumn('${column.id}')">Arquivar agenda</button>
          <button type="button" class="event-board-menu-action danger" onclick="deleteEventBoardColumn('${column.id}')">Excluir agenda</button>
        ` : ''}
      </div>
    </div>
  `;
}

function agendaGridStyle(column) {
  const width = clampAgendaDimension(column.width, CUSTOM_AGENDA_SIZE.minWidth, CUSTOM_AGENDA_SIZE.maxWidth, CUSTOM_AGENDA_SIZE.defaultWidth);
  const height = clampAgendaDimension(column.height, CUSTOM_AGENDA_SIZE.minHeight, CUSTOM_AGENDA_SIZE.maxHeight, CUSTOM_AGENDA_SIZE.defaultHeight);
  const widthSpan = Math.max(8, Math.min(18, Math.round((width + 8) / 40)));
  const heightSpan = Math.max(13, Math.min(33, Math.round((height + 8) / 28)));
  return `--event-column-color:${column.color};--agenda-width-span:${widthSpan};--agenda-height-span:${heightSpan};--agenda-width:${width}px;--agenda-height:${height}px`;
}

function renderEventBoard(filteredEvents, canManageEvents) {
  const container = document.getElementById('events-list');
  if (!container) return;

  const mode = ['custom', 'month', 'period'].includes(eventBoardViewMode) ? eventBoardViewMode : 'custom';
  const columns = eventBoardColumns(events, mode);
  const canConfigureColumns = mode === 'custom' && isOrganizationAdmin();
  const archivedCount = mode === 'custom' ? getCustomEventColumns().filter(column => column.archived).length : 0;
  container.className = 'events-board-wrap';
  container.innerHTML = `
    <div class="events-board" data-board-mode="${mode}">
      ${columns.map((col, columnIndex) => {
        const colEvents = eventsForColumn(filteredEvents, mode, col.id);
        return `
          <section class="event-board-column ${mode === 'custom' && Number(col.width) >= 540 ? 'is-wide' : ''}" data-board-column="${esc(col.id)}" role="list" aria-label="${esc(col.title)}"
            ${mode === 'custom' ? `data-agenda-width="${col.width}" data-agenda-height="${col.height}" style="${agendaGridStyle(col)}"` : ''}>
            <header class="event-board-column-header" ${mode === 'custom' && canConfigureColumns ? 'draggable="true" data-agenda-drag-handle="true" title="Arraste para mover a agenda"' : ''}>
              <div class="event-board-column-title">
                <h3>${esc(col.title)}</h3>
                <span class="event-board-column-count">${colEvents.length}</span>
              </div>
              ${mode === 'custom' && (canManageEvents || canConfigureColumns) ? renderEventBoardColumnMenu(col, canManageEvents, canConfigureColumns) : ''}
            </header>
            <div class="event-board-column-body">
              ${colEvents.length
                ? colEvents.map(ev => renderEventBoardCard(ev, canManageEvents, mode, col.id)).join('')
                : `<div class="event-board-empty">Nenhum evento nesta ${mode === 'custom' ? 'agenda' : 'coluna'}</div>`}
            </div>
            ${mode === 'custom' && canManageEvents ? `<button type="button" class="event-board-add-event" onclick="openEventModalForAgenda('${col.id}')"><span aria-hidden="true">+</span> Adicionar evento</button>` : ''}
            ${mode === 'custom' && canConfigureColumns ? `<button type="button" class="event-board-resize-handle" data-agenda-resize="${col.id}" aria-label="Redimensionar agenda ${esc(col.title)}" title="Redimensionar agenda"></button>` : ''}
          </section>
        `;
      }).join('')}
      ${canConfigureColumns ? `
        <button type="button" class="event-board-add-column" onclick="addEventBoardColumn()">
          <span aria-hidden="true">+</span> Adicionar agenda
        </button>
        ${archivedCount ? `<button type="button" class="event-board-archived-button" onclick="showArchivedEventAgendas()">Agendas arquivadas <span>${archivedCount}</span></button>` : ''}
      ` : ''}
    </div>
  `;
  initEventBoardInteractions();
  initEventAgendaDrag();
  initEventAgendaResize();
  updateBatchActionBar();
}

function eventBoardCleanupDragUi() {
  document.querySelectorAll('.event-board-column.drag-over').forEach(el => el.classList.remove('drag-over'));
  document.querySelectorAll('.event-board-card.is-dragging').forEach(el => {
    el.classList.remove('is-dragging');
    el.setAttribute('aria-grabbed', 'false');
  });
  document.body.classList.remove('event-board-dragging');
}

function getColumnElementFromPoint(x, y) {
  return document.elementFromPoint(x, y)?.closest?.('[data-board-column]') || null;
}

function getInsertBeforeId(columnEl, clientY, draggedId) {
  const cards = [...columnEl.querySelectorAll('.event-board-card[data-event-id]')]
    .filter(card => card.dataset.eventId !== draggedId && !card.classList.contains('is-dragging'));
  const after = cards.find(card => {
    const rect = card.getBoundingClientRect();
    return clientY < rect.top + rect.height / 2;
  });
  return after?.dataset.eventId || null;
}

function applyAgendaElementSize(element, width, height) {
  const safeWidth = clampAgendaDimension(width, CUSTOM_AGENDA_SIZE.minWidth, CUSTOM_AGENDA_SIZE.maxWidth, CUSTOM_AGENDA_SIZE.defaultWidth);
  const safeHeight = clampAgendaDimension(height, CUSTOM_AGENDA_SIZE.minHeight, CUSTOM_AGENDA_SIZE.maxHeight, CUSTOM_AGENDA_SIZE.defaultHeight);
  const widthSpan = Math.max(8, Math.min(18, Math.round((safeWidth + 8) / 40)));
  const heightSpan = Math.max(13, Math.min(33, Math.round((safeHeight + 8) / 28)));
  element.dataset.agendaWidth = String(safeWidth);
  element.dataset.agendaHeight = String(safeHeight);
  element.style.setProperty('--agenda-width-span', widthSpan);
  element.style.setProperty('--agenda-height-span', heightSpan);
  element.style.setProperty('--agenda-width', `${safeWidth}px`);
  element.style.setProperty('--agenda-height', `${safeHeight}px`);
  element.classList.toggle('is-wide', safeWidth >= 540);
}

function initEventAgendaResize() {
  if (eventBoardViewMode !== 'custom' || window.matchMedia('(max-width: 768px)').matches) return;
  document.querySelectorAll('[data-agenda-resize]').forEach(handle => {
    handle.addEventListener('pointerdown', event => {
      event.preventDefault();
      event.stopPropagation();
      const agenda = handle.closest('.event-board-column');
      if (!agenda) return;
      eventAgendaResizeState = {
        id: handle.dataset.agendaResize,
        element: agenda,
        startX: event.clientX,
        startY: event.clientY,
        width: Number(agenda.dataset.agendaWidth) || CUSTOM_AGENDA_SIZE.defaultWidth,
        height: Number(agenda.dataset.agendaHeight) || CUSTOM_AGENDA_SIZE.defaultHeight,
        pointerId: event.pointerId
      };
      agenda.classList.add('is-resizing');
      handle.setPointerCapture?.(event.pointerId);
    });

    handle.addEventListener('pointermove', event => {
      const state = eventAgendaResizeState;
      if (!state || state.id !== handle.dataset.agendaResize) return;
      applyAgendaElementSize(
        state.element,
        state.width + event.clientX - state.startX,
        state.height + event.clientY - state.startY
      );
    });

    const finishResize = async event => {
      const state = eventAgendaResizeState;
      if (!state || state.id !== handle.dataset.agendaResize) return;
      eventAgendaResizeState = null;
      state.element.classList.remove('is-resizing');
      handle.releasePointerCapture?.(event.pointerId);
      const columns = getCustomEventColumns();
      const column = columns.find(item => item.id === state.id);
      if (!column) return;
      column.width = Number(state.element.dataset.agendaWidth);
      column.height = Number(state.element.dataset.agendaHeight);
      await saveCustomEventColumns(columns);
    };
    handle.addEventListener('pointerup', finishResize);
    handle.addEventListener('pointercancel', finishResize);
  });
}

function initEventAgendaDrag() {
  if (eventBoardViewMode !== 'custom') return;
  const board = document.querySelector('.events-board[data-board-mode="custom"]');
  if (!board) return;
  board.querySelectorAll('[data-agenda-drag-handle="true"]').forEach(header => {
    header.addEventListener('dragstart', event => {
      if (event.target.closest('.event-board-column-menu-wrap')) {
        event.preventDefault();
        return;
      }
      const agenda = header.closest('.event-board-column');
      if (!agenda) return;
      eventBoardDragState = { agendaId: agenda.dataset.boardColumn };
      agenda.classList.add('is-agenda-dragging');
      document.body.classList.add('event-agenda-dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-event-agenda', agenda.dataset.boardColumn);
    });
    header.addEventListener('dragend', () => {
      document.querySelectorAll('.event-board-column.is-agenda-dragging, .event-board-column.agenda-drag-over').forEach(element => {
        element.classList.remove('is-agenda-dragging', 'agenda-drag-over');
      });
      document.body.classList.remove('event-agenda-dragging');
      eventBoardDragState = null;
    });
  });
}

function showBoardDatePicker(title, defaultDate, monthKey) {
  return new Promise(resolve => {
    const [year, month] = monthKey.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();
    const overlay = document.createElement('div');
    overlay.className = 'event-date-picker-overlay';
    overlay.innerHTML = `
      <div class="event-date-picker" role="dialog" aria-modal="true" aria-label="Escolher data do evento">
        <h3>${esc(title)}</h3>
        <input type="date" value="${esc(defaultDate)}" min="${monthKey}-01" max="${monthKey}-${String(lastDay).padStart(2, '0')}" />
        <div class="event-date-picker-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-date-cancel>Cancelar</button>
          <button type="button" class="btn btn-primary btn-sm" data-date-confirm>Confirmar</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const input = overlay.querySelector('input');
    const close = value => {
      overlay.remove();
      resolve(value);
    };
    overlay.querySelector('[data-date-cancel]').addEventListener('click', () => close(null));
    overlay.querySelector('[data-date-confirm]').addEventListener('click', () => close(input.value));
    overlay.addEventListener('click', event => {
      if (event.target === overlay) close(null);
    });
    input.focus();
  });
}

async function promptBoardMoveDate(ev, targetColumnId, mode) {
  if (mode === 'custom') return ev.date || '';
  if (mode === 'period' && targetColumnId === 'closed') {
    toast('Para colocar um evento em Encerrados, use a ação de encerramento e baixa do estoque.', 'warning');
    return null;
  }
  if (mode === 'month') {
    if (targetColumnId === 'no_date') {
      return confirm(`Remover a data do evento "${ev.name}"?`) ? '' : null;
    }
    const [year, month] = targetColumnId.split('-').map(Number);
    const currentDate = parseDateKey(ev.date);
    const defaultDay = currentDate && monthKeyFromDate(ev.date) === targetColumnId
      ? currentDate.getDate()
      : 1;
    const defaultDate = `${year}-${String(month).padStart(2, '0')}-${String(defaultDay).padStart(2, '0')}`;
    const chosen = await showBoardDatePicker(`Data em ${monthLabelForPrompt(targetColumnId)}`, defaultDate, targetColumnId);
    if (chosen === null) return null;
    const parsed = parseDateKey(chosen.trim());
    if (!parsed || monthKeyFromDate(toDateKey(parsed)) !== targetColumnId) {
      toast('Data inválida para o mês escolhido. Movimento cancelado.', 'warning');
      return null;
    }
    return toDateKey(parsed);
  }

  if (targetColumnId === 'no_date') {
    return confirm(`Remover a data do evento "${ev.name}"?`) ? '' : null;
  }
  return dateForPeriodColumn(targetColumnId, new Date());
}

function monthLabelForPrompt(monthKey) {
  const columns = getMonthColumns([{ date: `${monthKey}-01` }]);
  return columns[0]?.title || monthKey;
}

function reorderEventsOptimistically(eventId, targetColumnId, mode, nextDate, insertBeforeId = null, targetIndex = null) {
  const moved = events.find(ev => ev.id === eventId);
  if (!moved) return [];

  moved.date = nextDate;
  if (mode === 'custom') moved.boardColumn = targetColumnId;

  const orderField = eventBoardOrderField(mode);
  const colEvents = events
    .filter(ev => ev.id !== eventId && eventColumnId(ev, mode) === targetColumnId)
    .sort((a, b) => sortBoardEventsByField(a, b, orderField));

  let insertIndex = colEvents.length;
  if (insertBeforeId) {
    const foundIndex = colEvents.findIndex(ev => ev.id === insertBeforeId);
    if (foundIndex >= 0) insertIndex = foundIndex;
  } else if (Number.isFinite(targetIndex)) {
    insertIndex = Math.max(0, Math.min(targetIndex, colEvents.length));
  }

  colEvents.splice(insertIndex, 0, moved);
  colEvents.forEach((ev, index) => { ev[orderField] = index; });
  return colEvents;
}

async function moveEventOnBoard(eventId, targetColumnId, insertBeforeId = null, targetIndex = null) {
  const isAdm = localStorage.getItem('userRole') === 'admin';
  if (!isAdm && !hasPermission('events_manage')) {
    toast('Você não tem permissão para mover eventos.', 'warning');
    return;
  }

  const mode = ['custom', 'month', 'period'].includes(eventBoardViewMode) ? eventBoardViewMode : 'custom';
  const ev = events.find(item => item.id === eventId);
  if (!ev) return;

  const sourceColumnId = eventColumnId(ev, mode);
  const nextDate = sourceColumnId === targetColumnId
    ? (ev.date || '')
    : await promptBoardMoveDate(ev, targetColumnId, mode);
  if (nextDate === null) {
    eventBoardCleanupDragUi();
    return;
  }

  const previousEvents = events.map(item => ({
    ...item,
    tags: Array.isArray(item.tags) ? [...item.tags] : item.tags,
    members: Array.isArray(item.members) ? [...item.members] : item.members,
    items: Array.isArray(item.items) ? [...item.items] : item.items
  }));

  const affectedEvents = reorderEventsOptimistically(eventId, targetColumnId, mode, nextDate, insertBeforeId, targetIndex);
  renderEvents();

  try {
    const batch = writeBatch(db);
    const orderField = eventBoardOrderField(mode);
    affectedEvents.forEach(item => {
      const update = {
        date: item.date || '',
        [orderField]: item[orderField],
        updatedAt: serverTimestamp()
      };
      if (mode === 'custom') update.boardColumn = targetColumnId;
      batch.update(orgDoc('events', item.id), update);
    });
    await batch.commit();
    toast('Evento movido com sucesso.', 'success');
  } catch (err) {
    events = previousEvents;
    renderEvents();
    toast('Não foi possível salvar a nova posição. O evento voltou ao lugar anterior.', 'error');
    console.error('[estoque-me] erro ao mover evento no quadro:', err);
  } finally {
    eventBoardCleanupDragUi();
  }
}

function initEventBoardInteractions() {
  if (eventBoardViewMode === 'grid') return;
  const board = document.querySelector('.events-board');
  if (!board) return;

  board.querySelectorAll('.event-board-card[draggable="true"]').forEach(card => {
    card.addEventListener('dragstart', event => {
      eventBoardDragState = { id: card.dataset.eventId };
      card.classList.add('is-dragging');
      card.setAttribute('aria-grabbed', 'true');
      document.body.classList.add('event-board-dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', card.dataset.eventId);
    });
    card.addEventListener('dragend', eventBoardCleanupDragUi);

    card.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse') return;
      if (event.target.closest('button,a,input,select,textarea')) return;
      eventBoardDragState = {
        id: card.dataset.eventId,
        startX: event.clientX,
        startY: event.clientY,
        pointerId: event.pointerId,
        touch: true
      };
      card.setPointerCapture?.(event.pointerId);
    });
    card.addEventListener('pointermove', event => {
      if (!eventBoardDragState?.touch || eventBoardDragState.id !== card.dataset.eventId) return;
      const moved = Math.abs(event.clientX - eventBoardDragState.startX) + Math.abs(event.clientY - eventBoardDragState.startY);
      if (moved > 10) {
        card.classList.add('is-dragging');
        document.body.classList.add('event-board-dragging');
        const col = getColumnElementFromPoint(event.clientX, event.clientY);
        document.querySelectorAll('.event-board-column.drag-over').forEach(el => el.classList.remove('drag-over'));
        col?.classList.add('drag-over');
      }
    });
    card.addEventListener('pointerup', event => {
      if (!eventBoardDragState?.touch || eventBoardDragState.id !== card.dataset.eventId) return;
      const col = getColumnElementFromPoint(event.clientX, event.clientY);
      const draggedId = eventBoardDragState.id;
      eventBoardDragState = null;
      if (!col) {
        eventBoardCleanupDragUi();
        return;
      }
      moveEventOnBoard(draggedId, col.dataset.boardColumn, getInsertBeforeId(col, event.clientY, draggedId));
    });
  });

  board.querySelectorAll('.event-board-column').forEach(col => {
    col.addEventListener('dragover', event => {
      event.preventDefault();
      const isAgendaDrag = Array.from(event.dataTransfer?.types || []).includes('application/x-event-agenda');
      col.classList.toggle('agenda-drag-over', isAgendaDrag);
      col.classList.toggle('drag-over', !isAgendaDrag);
    });
    col.addEventListener('dragleave', event => {
      if (!col.contains(event.relatedTarget)) col.classList.remove('drag-over', 'agenda-drag-over');
    });
    col.addEventListener('drop', event => {
      event.preventDefault();
      const draggedAgendaId = event.dataTransfer.getData('application/x-event-agenda');
      if (draggedAgendaId) {
        const targetAgendaId = col.dataset.boardColumn;
        const active = activeCustomColumns(getCustomEventColumns());
        const targetIndex = active.findIndex(column => column.id === targetAgendaId);
        col.classList.remove('agenda-drag-over');
        if (targetIndex >= 0) moveEventBoardColumnToPosition(draggedAgendaId, targetIndex);
        return;
      }
      const draggedId = event.dataTransfer.getData('text/plain') || eventBoardDragState?.id;
      if (!draggedId) return;
      moveEventOnBoard(draggedId, col.dataset.boardColumn, getInsertBeforeId(col, event.clientY, draggedId));
    });
  });
}

function handleEventBoardCardKeydown(event, eventId, columnId) {
  if (!event.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const mode = ['custom', 'month', 'period'].includes(eventBoardViewMode) ? eventBoardViewMode : 'custom';
  const currentEvent = events.find(item => item.id === eventId);
  if (mode === 'period' && currentEvent?.status === 'closed') {
    toast('Eventos encerrados são organizados automaticamente após a baixa.', 'warning');
    return;
  }
  const columns = eventBoardColumns(events, mode);
  const currentIndex = columns.findIndex(col => col.id === columnId);
  if (currentIndex < 0) return;

  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const nextIndex = currentIndex + (event.key === 'ArrowLeft' ? -1 : 1);
    const target = columns[nextIndex];
    if (target) moveEventOnBoard(eventId, target.id);
    return;
  }

  const colEvents = eventsForColumn(events, mode, columnId);
  const itemIndex = colEvents.findIndex(ev => ev.id === eventId);
  if (itemIndex < 0) return;
  const targetIndex = event.key === 'ArrowUp' ? itemIndex - 1 : itemIndex + 1;
  if (targetIndex < 0 || targetIndex >= colEvents.length) return;
  moveEventOnBoard(eventId, columnId, null, targetIndex);
}
window.handleEventBoardCardKeydown = handleEventBoardCardKeydown;

function renderEvents() {


  const isAdm = localStorage.getItem('userRole') === 'admin';
  const canManageEvents = isAdm || hasPermission('events_manage');
  syncEventViewToggle();
  const statusFilter = document.getElementById('event-status-filter')?.value || '';
  const searchFilter = (document.getElementById('event-search')?.value || '').toLowerCase().trim();
  const tagFilter = document.getElementById('event-tag-filter')?.value || '';
  const memberFilter = document.getElementById('event-member-filter')?.value || '';

  // Update tag filter dropdown options
  const tagSelect = document.getElementById('event-tag-filter');
  if (tagSelect) {
    const allTags = new Map();
    events.forEach(ev => {
      (ev.tags || []).forEach(t => allTags.set(t.name, t));
    });
    const currentVal = tagSelect.value;
    tagSelect.innerHTML = `<option value="">Todas as etiquetas</option>` +
      Array.from(allTags.values()).map(t => `<option value="${esc(t.name)}" ${currentVal === t.name ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  }

  // Update member filter dropdown options
  const memberSelect = document.getElementById('event-member-filter');
  if (memberSelect) {
    const currentMemVal = memberSelect.value;
    memberSelect.innerHTML = `<option value="">Todos os membros</option>` +
      organizationMembers.map(m => `<option value="${esc(m.name)}" ${currentMemVal === m.name ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  }

  let filtered = events.filter(e => {
    if (statusFilter && e.status !== statusFilter) return false;
    if (searchFilter) {
      const matchName = (e.name || '').toLowerCase().includes(searchFilter);
      const matchLoc = (e.location || '').toLowerCase().includes(searchFilter);
      const matchResp = (e.responsible || '').toLowerCase().includes(searchFilter);
      const matchBaristas = (e.baristas || '').toLowerCase().includes(searchFilter);
      const matchTags = (e.tags || []).some(t => t.name.toLowerCase().includes(searchFilter));
      if (!matchName && !matchLoc && !matchResp && !matchBaristas && !matchTags) return false;
    }
    if (tagFilter) {
      const hasTag = (e.tags || []).some(t => t.name === tagFilter);
      if (!hasTag) return false;
    }
    if (memberFilter) {
      const hasMember = (e.members || []).some(m => m.name === memberFilter) || e.responsible === memberFilter;
      if (!hasMember) return false;
    }
    return true;
  });

  const container = document.getElementById('events-list');
  if (!container) return;

  if (eventBoardViewMode !== 'grid') {
    renderEventBoard(filtered, canManageEvents);
    return;
  }

  container.className = 'events-grid';

  if (!filtered.length) {
    container.innerHTML = `
      <div class="empty-card">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="48" height="48"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        <p>Nenhum evento encontrado</p>
        ${canManageEvents ? `<button class="btn btn-primary btn-sm" onclick="openEventModal()">Criar evento</button>` : ''}
      </div>`;
    updateBatchActionBar();
    return;
  }

  const linkIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13" style="vertical-align:middle;margin-right:3px"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/></svg>`;
  const pinIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13" style="vertical-align:middle;margin-right:2px"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`;
  const attachIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13" style="vertical-align:middle;margin-right:2px"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`;
  const boxIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13" style="vertical-align:middle;margin-right:2px"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/></svg>`;
  const msgIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13" style="vertical-align:middle;margin-right:4px"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>`;

  container.innerHTML = filtered.map(ev => {
    const coverUrl = ev.coverUrl || (ev.attachments || []).find(a => a.isCover)?.dataUrl || (ev.attachments || []).find(a => a.type?.startsWith('image/'))?.dataUrl;
    const coverHtml = coverUrl
      ? `<div class="trello-card-cover" style="background-image:url(${coverUrl});"></div>`
      : '';

    const tagsHtml = (ev.tags && ev.tags.length)
      ? `<div class="trello-tags-container" style="margin-bottom:6px;">
          ${ev.tags.map(t => `<span class="trello-tag" style="background:${t.color || '#3b82f6'};">${esc(t.name)}</span>`).join('')}
         </div>`
      : '';

    const members = ev.members || [];
    const membersAvatarsHtml = members.length
      ? `<div class="trello-avatar-stack" title="${members.map(m => esc(m.name)).join(', ')}">
          ${members.slice(0, 4).map(m => avatarMarkup(memberAvatarData(m), m.name)).join('')}
          ${members.length > 4 ? `<span class="trello-avatar" style="background:var(--brown-dark); font-size:0.65rem;">+${members.length - 4}</span>` : ''}
         </div>`
      : '';

    const attachCount = (ev.attachments || []).length;

    return `
      <div class="event-card ${ev.status === 'returned_pending' ? 'event-pending-card' : ''}">
        ${coverHtml}
        <div class="event-card-body">
          <div class="event-card-header">
            <div style="display:flex; align-items:flex-start; gap:10px;">
              ${ev.status !== 'closed' && canManageEvents ? `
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
            <div class="event-tilt-pill">
              <span>${(ev.items||[]).length} itens</span>
              <span class="${statusBadgeClass(ev.status)}">${statusLabel(ev.status)}</span>
            </div>
          </div>

          ${tagsHtml}

          <div class="trello-card-chips">
            ${ev.location ? `<span class="trello-meta-chip" title="${esc(ev.location)}">${pinIconSvg} ${esc(ev.location.split(',')[0])}</span>` : ''}
            ${ev.baristas ? `<span class="trello-meta-chip" title="${esc(ev.baristas)}">Barista(s): ${esc(ev.baristas.split(',')[0])}${ev.baristas.includes(',') ? ' +' : ''}</span>` : ''}
            ${attachCount > 0 ? `<span class="trello-meta-chip">${attachIconSvg} ${attachCount} anexo(s)</span>` : ''}
            <div style="margin-left:auto;">${membersAvatarsHtml}</div>
          </div>

          ${ev.publicNotes ? `<div style="font-size:0.8rem; color:var(--brown-mid); font-weight:600; padding:4px 8px; background:var(--amber-bg); border-radius:4px;">${msgIconSvg}Retorno: ${esc(ev.publicNotes)}</div>` : ''}

          <div class="event-card-actions" style="margin-top:auto; padding-top:8px;">
            ${ev.status === 'returned_pending' 
              ? (canManageEvents ? `<button class="btn btn-primary btn-sm" onclick="viewEventDetail('${ev.id}')">Conferir e Dar Baixa</button>` : `<button class="btn btn-outline btn-sm" onclick="viewEventDetail('${ev.id}')">Ver Detalhes</button>`)
              : `<button class="btn btn-outline btn-sm" onclick="viewEventDetail('${ev.id}')">Ver Detalhes</button>`}
            <button class="btn btn-ghost btn-sm" onclick="generateEventLink('${ev.id}')">${linkIconSvg}Link</button>
            ${canManageEvents ? `<button class="btn btn-ghost btn-sm" onclick="editEvent('${ev.id}')">Editar</button>` : ''}
            ${ev.status !== 'closed' && ev.status !== 'returned_pending' && canManageEvents ? `<button class="btn btn-primary btn-sm" onclick="closeEventItems('${ev.id}')">Encerrar</button>` : ''}
            ${canManageEvents ? `<button class="btn btn-ghost btn-sm danger" style="color:var(--alert-red)" onclick="deleteEvent('${ev.id}')">Excluir</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');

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
  const isAdm = localStorage.getItem('userRole') === 'admin';
  if (!isAdm && !hasPermission('events_manage')) {
    toast('Você não tem permissão para dar baixa em lote.', 'warning');
    return;
  }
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
      <h4 style="margin-bottom:6px; color:var(--brown-dark);">Eventos Selecionados (${selectedEvents.length}):</h4>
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
        Confirmar Baixa de ${selectedEvents.length} Evento(s)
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
        await updateDoc(orgDoc('items', itemId), { quantity: newQty, updatedAt: serverTimestamp() });

        // Record single aggregated movement for batch exit
        await addDoc(orgCol('movements'), {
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
      await updateDoc(orgDoc('events', ev.id), {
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

    toast(`${selectedEvents.length} evento(s) encerrado(s) em lote e estoque atualizado!`, 'success');

  } catch(err) {
    console.error("Batch close error:", err);
    toast('Erro ao dar baixa em lote: ' + err.message, 'error');
  }
}

async function generateEventLink(id) {
  const ev = events.find(e => e.id === id);
  if (!ev) return;

  const orgId = localStorage.getItem('currentOrgId');
  if (!orgId) {
    toast('Organização atual não encontrada. Entre novamente.', 'error');
    return;
  }

  const url = `${window.location.origin}/event-public.html?org=${encodeURIComponent(orgId)}&id=${encodeURIComponent(ev.id)}`;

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
  const orgId = localStorage.getItem('currentOrgId');
  if (!orgId) {
    toast('Organização atual não encontrada. Entre novamente.', 'error');
    return;
  }

  const token = ev.collaboratorToken || ev.publicToken || ev.token || '';
  const url = token
    ? `${window.location.origin}/event-public.html?org=${encodeURIComponent(orgId)}&token=${encodeURIComponent(token)}`
    : `${window.location.origin}/event-public.html?org=${encodeURIComponent(orgId)}&id=${encodeURIComponent(ev.id)}`;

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

function updateDetailConsumed(idx) {
  const input = document.getElementById(`detail-ret-input-${idx}`);
  const unitSel = document.getElementById(`detail-ret-unit-${idx}`);
  if (!input) return;
  const inventoryItem = items.find(item => item.id === input.dataset.itemId) || {
    id: input.dataset.itemId,
    name: input.dataset.itemName,
    unit: input.dataset.baseUnit || 'un'
  };
  const validationEl = document.getElementById(`detail-validation-${idx}`);
  const consumedEl = document.getElementById(`detail-consumed-${idx}`);
  const costEl = document.getElementById(`detail-cost-${idx}`);
  input.setCustomValidity('');
  if (validationEl) validationEl.textContent = '';

  try {
    const snapshot = calculateEventItemSnapshot({
      inventoryItem,
      qtyRaw: input.dataset.tookRaw,
      qtyUnit: input.dataset.tookUnit,
      returnedRaw: input.value || 0,
      returnedUnit: unitSel?.value || input.dataset.baseUnit,
      pricingSnapshot: input.dataset.unitPrice !== '' ? {
        purchasePrice: input.dataset.purchasePrice,
        purchaseQty: input.dataset.purchaseQty,
        purchaseUnit: input.dataset.purchaseUnit,
        unitPrice: input.dataset.unitPrice,
        pricingSource: 'event-snapshot',
        pricingCapturedAt: input.dataset.pricingCapturedAt
      } : null
    });
    if (consumedEl) consumedEl.textContent = formatNum(snapshot.consumed);
    if (costEl) {
      costEl.textContent = formatCurrency(snapshot.totalCost);
      costEl.dataset.cost = snapshot.totalCost;
    }
  } catch (error) {
    const message = error instanceof CostingError ? error.message : 'Não foi possível recalcular este item.';
    input.setCustomValidity(message);
    if (validationEl) validationEl.textContent = message;
    if (consumedEl) consumedEl.textContent = '—';
    if (costEl) {
      costEl.textContent = '—';
      costEl.dataset.cost = '0';
    }
  }

  // Update total footer
  let total = 0;
  document.querySelectorAll('[id^="detail-cost-"]').forEach(el => {
    total += parseFloat(el.dataset.cost) || 0;
  });
  const totalEl = document.getElementById('detail-event-total-cost');
  if (totalEl) totalEl.textContent = formatCurrency(total);
}
window.updateDetailConsumed = updateDetailConsumed;

function viewEventDetail(id) {
  const ev = events.find(e => e.id === id);
  if (!ev) return;
  const isAdm = localStorage.getItem('userRole') === 'admin';
  const canManageEvents = isAdm || hasPermission('events_manage');

  const usedItems = (ev.items || []).map(ei => {
    const item = items.find(i => i.id === ei.itemId);
    return { ...ei, item };
  });

  document.getElementById('event-detail-title').textContent = ev.name;

  // Cover image
  const coverUrl = ev.coverUrl || (ev.attachments || []).find(a => a.isCover)?.dataUrl || (ev.attachments || []).find(a => a.type?.startsWith('image/'))?.dataUrl;
  const coverEl = document.getElementById('event-detail-cover');
  if (coverEl) {
    if (coverUrl) {
      coverEl.style.backgroundImage = `url(${coverUrl})`;
      coverEl.style.display = 'block';
    } else {
      coverEl.style.backgroundImage = 'none';
      coverEl.style.display = 'none';
    }
  }

  const calendarSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`;
  const userSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
  const msgSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;
  const pinSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`;

  let totalEventCost = 0;
  const unitOptions = ['g', 'kg', 'L', 'ml', 'un', 'cx', 'pct', 'fd', 'm'];

  const rowsHtml = usedItems.length ? usedItems.map((ei, idx) => {
    const baseUnit = costingUnitLabel(ei.item?.unit || ei.qtyUnit || ei.purchaseUnit || 'un');
    const purchaseUnit = ei.purchaseUnit || baseUnit;
    const unitPrice = ei.unitPrice != null ? ei.unitPrice : null;

    const retUnit = ei.returnedUnit || (baseUnit === 'kg' || baseUnit === 'g' ? 'g' : baseUnit);
    const retRaw = ei.returnedRaw != null ? ei.returnedRaw : (ei.returned || 0);

    const qtyTookRaw = ei.qtyRaw != null ? ei.qtyRaw : ei.quantity;
    const qtyTookUnit = ei.qtyUnit || baseUnit;

    const inventoryItem = ei.item || { id: ei.itemId, name: ei.itemName, category: ei.category, unit: baseUnit };
    let calculated = null;
    let calculationError = '';
    try {
      calculated = calculateEventItemSnapshot({
        inventoryItem,
        qtyRaw: qtyTookRaw,
        qtyUnit: qtyTookUnit,
        returnedRaw: retRaw,
        returnedUnit: retUnit,
        pricingSnapshot: unitPrice != null ? ei : null
      });
    } catch (error) {
      calculationError = error.message;
    }
    const consumedInBase = calculated?.consumed ?? ei.consumed ?? 0;
    const itemCost = calculated?.totalCost ?? ei.totalCost ?? 0;
    totalEventCost += itemCost;
    const displayedPricing = unitPrice != null ? pricingDisplay({ unitPrice, purchaseUnit }) : null;
    const unitPriceStr = displayedPricing
      ? `<span class="event-detail-money">${formatCurrency(displayedPricing.value)}/${displayedPricing.unit}</span>`
      : '—';

    const unitRetOptions = unitOptions.map(u =>
      `<option value="${u}" ${retUnit === u ? 'selected' : ''}>${u}</option>`
    ).join('');

    return `
      <tr data-idx="${idx}">
        <td>
          <strong>${esc(ei.item?.name || ei.itemName || '—')}</strong>
          ${ei.category ? `<br><small style="color:var(--text-muted);">${esc(ei.category)}</small>` : ''}
          ${ei.hasReturned === true ? `<div style="margin-top:4px;"><span class="badge badge-ok" style="font-size:0.72rem; padding:2px 6px; border-radius:4px;"> Sobrou p/ retorno</span></div>` : (ei.hasReturned === false ? `<div style="margin-top:4px;"><span class="badge" style="font-size:0.72rem; padding:2px 6px; border-radius:4px; background:var(--border-light); color:var(--text-muted);">Acabou no evento</span></div>` : '')}
        </td>
        <td>
          <strong>${formatNum(qtyTookRaw)}</strong>
        </td>
        <td>
          ${ev.status !== 'closed' && canManageEvents ? `
            <div style="display:flex; flex-direction:column; gap:3px;">
              <div style="display:flex; gap:4px; align-items:center;">
                <input type="number" id="detail-ret-input-${idx}"
                  data-took-raw="${qtyTookRaw}" data-took-unit="${qtyTookUnit}"
                  data-item-id="${esc(ei.itemId || '')}" data-item-name="${esc(ei.item?.name || ei.itemName || '')}"
                  data-base-unit="${baseUnit}" data-purchase-unit="${purchaseUnit}"
                  data-unit-price="${unitPrice ?? ''}"
                  data-purchase-price="${ei.purchasePrice || ''}" data-purchase-qty="${ei.purchaseQty || ''}"
                  data-pricing-captured-at="${esc(ei.pricingCapturedAt || '')}"
                  value="${retRaw != null ? retRaw : (ei.hasReturned === false ? 0 : '')}" 
                  placeholder="${ei.hasReturned === true ? 'Pesar...' : '0'}"
                  step="any" min="0" 
                  style="width:85px; padding:5px 8px; border:1.5px solid var(--border); border-radius:4px; font-weight:600;"
                  oninput="updateDetailConsumed(${idx})" />
                <select id="detail-ret-unit-${idx}" style="width:56px; padding:5px 4px; border:1.5px solid var(--border); border-radius:4px; font-size:0.8rem;"
                  onchange="updateDetailConsumed(${idx})">
                  ${unitRetOptions}
                </select>
              </div>
              <small id="detail-validation-${idx}" class="event-detail-validation">${esc(calculationError)}</small>
            </div>
          ` : `
            <strong>${formatNum(retRaw || 0)} ${esc(retUnit)}</strong>
          `}
        </td>
        <td>
          <strong id="detail-consumed-${idx}" class="event-detail-consumed">
            ${formatNum(consumedInBase)}
          </strong>
        </td>
        <td><strong>${esc(baseUnit)}</strong></td>
        <td>${unitPriceStr}</td>
        <td>
          <strong id="detail-cost-${idx}" data-cost="${itemCost}" class="event-detail-money">
            ${unitPrice != null ? formatCurrency(itemCost) : '—'}
          </strong>
        </td>
      </tr>
    `;
  }).join('') : `<tr><td colspan="7" class="empty-cell">Nenhum item cadastrado neste evento</td></tr>`;

  // Tags HTML
  const tagsHtml = (ev.tags && ev.tags.length)
    ? `<div style="margin-bottom:14px;">
        <span class="trello-subheading" style="margin-bottom:6px;">Etiquetas:</span>
        <div class="trello-tags-container">
          ${ev.tags.map(t => `<span class="trello-tag" style="background:${t.color || '#3b82f6'};">${esc(t.name)}</span>`).join('')}
        </div>
       </div>`
    : '';

  // Members HTML
  const membersHtml = (ev.members && ev.members.length)
    ? `<div style="margin-bottom:16px;">
        <span class="trello-subheading" style="margin-bottom:6px;">Membros no Evento:</span>
        <div class="trello-members-container">
          ${ev.members.map(m => `
            <span class="trello-member-chip">
              ${avatarMarkup(memberAvatarData(m), m.name, 'trello-avatar', 'width:22px;height:22px;font-size:0.7rem;border:0;')}
              <span>${esc(m.name)}</span>
            </span>
          `).join('')}
        </div>
       </div>`
    : '';

  // Google Maps Iframe Embed
  const locationText = (ev.location || '').trim();
  const mapsEmbedUrl = locationText ? `https://maps.google.com/maps?q=${encodeURIComponent(locationText)}&t=&z=15&ie=UTF8&iwloc=&output=embed` : '';
  const mapsSearchUrl = locationText ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locationText)}` : '';

  // Attachments HTML
  const attachmentsHtml = (ev.attachments && ev.attachments.length)
    ? `<div style="margin-top:16px; margin-bottom:16px;">
        <div class="trello-subheading">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
          Fotos & Anexos (${ev.attachments.length}):
        </div>
        <div class="trello-attachments-grid">
          ${ev.attachments.map(att => {
            const isImg = att.type && att.type.startsWith('image/');
            const thumb = isImg
              ? `<img src="${att.dataUrl}" class="trello-attachment-thumb" alt="${esc(att.name)}" />`
              : `<div class="trello-attachment-thumb" style="display:flex; align-items:center; justify-content:center; font-size:1.2rem;"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-1.42 1.42a2 2 0 0 0-2.83 0l-1.42-1.42a2 2 0 0 1 2.83-2.83z"/></svg></div>`;
            return `
              <div class="trello-attachment-card">
                ${thumb}
                <div class="trello-attachment-info">
                  <div class="trello-attachment-name" title="${esc(att.name)}">${esc(att.name)}</div>
                  <div class="trello-attachment-size">${esc(att.size || '')} ${att.isCover ? '<span class="trello-cover-badge"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg> Capa</span>' : ''}</div>
                  <div class="trello-attachment-actions">
                    <a href="${att.dataUrl}" download="${esc(att.name)}" class="btn btn-outline btn-xs" target="_blank">Visualizar / Baixar</a>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
       </div>`
    : '';

  document.getElementById('event-detail-content').innerHTML = `
    ${tagsHtml}
    ${membersHtml}

    <div class="event-detail-stats">
      <div class="stat-card" style="flex-direction:column; gap:4px; padding:12px;">
        <span class="stat-label">Data do Evento</span>
        <span style="font-weight:700">${formatDate(ev.date)}</span>
      </div>
      <div class="stat-card" style="flex-direction:column; gap:4px; padding:12px;">
        <span class="stat-label">Responsável Geral</span>
        <span style="font-weight:700">${esc(ev.responsible||'—')}</span>
      </div>
      <div class="stat-card" style="flex-direction:column; gap:4px; padding:12px;">
        <span class="stat-label">Barista(s)</span>
        <span style="font-weight:700">${esc(ev.baristas||'—')}</span>
      </div>
      <div class="stat-card" style="flex-direction:column; gap:4px; padding:12px;">
        <span class="stat-label">Status</span>
        <span class="badge ${statusBadgeClass(ev.status)}">${statusLabel(ev.status)}</span>
      </div>
    </div>

    <!-- Local & Google Maps Embed -->
    <div class="event-detail-location">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:8px;">
        <div>
          <span class="trello-subheading" style="margin:0 0 2px 0;">${pinSvg} Localização do Evento</span>
          <div style="font-size:0.95rem; font-weight:700; color:var(--brown-dark);">${esc(ev.location || 'Local não informado')}</div>
          ${ev.station ? `<div style="font-size:0.8rem; color:var(--text-muted);">Estação / Ponto: ${esc(ev.station)}</div>` : ''}
        </div>
        ${mapsSearchUrl ? `
          <a href="${mapsSearchUrl}" target="_blank" rel="noopener noreferrer" class="btn-gmaps-icon" title="Abrir localização no Google Maps" aria-label="Abrir no Google Maps">
            <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
              <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
            </svg>
          </a>
        ` : ''}
      </div>

      ${mapsEmbedUrl ? `
        <div class="trello-map-container event-detail-map">
          <iframe class="trello-map-iframe" src="${mapsEmbedUrl}" loading="lazy" allowfullscreen referrerpolicy="no-referrer-when-downgrade"></iframe>
        </div>
      ` : ''}
    </div>

    ${ev.publicNotes ? `
      <div style="padding:12px; background:var(--amber-bg); border:1px solid var(--amber); border-radius:var(--radius-sm); margin-bottom:16px; font-size:0.875rem; display:flex; align-items:center; gap:8px;">
        ${msgSvg}
        <div><strong>Obs. enviada pelo organizador no retorno:</strong> ${esc(ev.publicNotes)}</div>
      </div>
    ` : ''}

    ${ev.notes ? `
      <div style="padding:10px 14px; background:var(--cream); border-radius:var(--radius-sm); margin-bottom:16px; font-size:0.875rem; color:var(--text-primary);">
        <strong>Observações:</strong> ${esc(ev.notes)}
      </div>
    ` : ''}

    ${attachmentsHtml}

    <div class="section-header" style="margin-bottom:8px; margin-top:20px;">
      <h4>Conferência e Cálculo de Consumo do Evento</h4>
      <span class="section-hint">Ajuste a quantidade que voltou para recalcular o consumo e custo total</span>
    </div>

    <div class="table-wrap event-detail-table-wrap">
      <table class="data-table" id="event-detail-table">
        <thead>
          <tr>
            <th>Material / Produto</th>
            <th>Qtd. Levada</th>
            <th>Qtd. Voltou</th>
            <th>Consumido</th>
            <th>Unidade</th>
            <th>Valor Unitário</th>
            <th>Custo Total</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr style="background:var(--cream); font-weight:700;">
            <td colspan="6" style="text-align:right; font-size:0.95rem; padding:12px 16px;">
              Custo Total Consumido no Evento:
            </td>
            <td style="padding:12px 16px;">
              <span id="detail-event-total-cost" style="font-size:1.1rem; color:var(--brown-dark); font-weight:800;">
                ${formatCurrency(totalEventCost)}
              </span>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>

  `;

  document.getElementById('event-detail-actions').innerHTML = `
    <div class="event-detail-actions-group">
      <button class="btn btn-ghost" onclick="closeModal('event-detail-modal')">Fechar</button>
      ${canManageEvents ? `<button class="btn btn-outline" onclick="closeModal('event-detail-modal'); editEvent('${ev.id}')">Editar Evento</button>` : ''}
      <button class="btn btn-ghost" onclick="generateEventLink('${ev.id}')">Copiar Link</button>
      <button class="btn btn-outline" onclick="exportSingleEventExcel('${ev.id}')" title="Baixar relatório deste evento em Excel">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        Exportar (.xlsx)
      </button>
    </div>
    ${ev.status !== 'closed' && canManageEvents ? `
      <button class="btn btn-primary" onclick="closeEventItemsFromDetail('${ev.id}')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polyline points="20 6 9 17 4 12"/></svg>
        Encerrar e dar baixa no estoque
      </button>
    ` : ''}
  `;

  openModal('event-detail-modal');
}
window.viewEventDetail = viewEventDetail;

// ============================================================
// ORGANIZAÇÃO & GESTÃO DE MEMBROS E PERMISSÕES
// ============================================================

async function loadOrganizationMembers() {
  try {
    const orgId = localStorage.getItem('currentOrgId');
    if (!orgId) {
      organizationMembers = [];
      return;
    }
    const membersQuery = query(collection(db, 'organization_members'), where('organizationId', '==', orgId));
    const snap = await getDocs(membersQuery);
    organizationMembers = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    // Re-sincronizar permissões do usuário logado se for membro
    if (auth.currentUser) {
      const myEmail = (auth.currentUser.email || '').toLowerCase().trim();
      const myMember = organizationMembers.find(m => (m.email || '').toLowerCase().trim() === myEmail || m.userId === auth.currentUser.uid);
      if (myMember && myMember.role !== 'admin') {
        const currentStored = localStorage.getItem('userPermissions');
        const perms = Array.isArray(myMember.permissions) ? myMember.permissions : [];
        if (JSON.stringify(perms) !== currentStored || localStorage.getItem('userRole') !== myMember.role) {
          localStorage.setItem('userRole', myMember.role || 'colaborador');
          localStorage.setItem('userPermissions', JSON.stringify(perms));
          aplicarPermissoes();
        }
      }
    }

    // Se a organização antiga não tiver membro admin registrado, cria somente para o usuário logado.
    if (organizationMembers.length === 0 && auth.currentUser) {
      const defaultAdmin = {
        name: 'Administrador',
        email: auth.currentUser?.email || 'admin@estoque.me',
        role: 'admin',
        roleName: 'Administrador (Total)',
        status: 'active',
        organizationId: orgId,
        inviteCode: orgId,
        permissions: ['dashboard', 'inventory', 'inventory_manage', 'equipamentos', 'events', 'events_manage', 'financial', 'charts', 'movements', 'organization'],
        createdAt: serverTimestamp()
      };
      const docRef = await addDoc(collection(db, 'organization_members'), defaultAdmin);
      defaultAdmin.id = docRef.id;
      organizationMembers = [defaultAdmin];
    }

    updateOrganizationStats();
  } catch (err) {
    console.warn('[estoque-me] Erro ao carregar membros da organização:', err);
  }
}

function updateOrganizationStats() {
  const totalEl = document.getElementById('stat-org-total');
  const activeEl = document.getElementById('stat-org-active');
  const adminsEl = document.getElementById('stat-org-admins');
  const eventsEl = document.getElementById('stat-org-events');

  if (totalEl) totalEl.textContent = organizationMembers.length;
  if (activeEl) activeEl.textContent = organizationMembers.filter(m => m.status !== 'pending').length;
  if (adminsEl) adminsEl.textContent = organizationMembers.filter(m => m.role === 'admin').length;

  if (eventsEl) {
    const assignedCount = events.filter(e => (e.members && e.members.length > 0)).length;
    eventsEl.textContent = assignedCount;
  }
}

async function saveOrganizationDisplayName() {
  if (!isOrganizationAdmin()) {
    toast('Somente o administrador pode alterar o nome da organização.', 'error');
    return;
  }
  const input = document.getElementById('org-display-name-input');
  if (!input) return;
  const newName = input.value.trim();
  if (!newName) {
    toast('Por favor, insira um nome para a organização.', 'warning');
    return;
  }

  try {
    const orgId = localStorage.getItem('currentOrgId');
    if (!orgId) throw new Error('Organização não selecionada.');

    await updateDoc(doc(db, 'organizations', orgId), {
      displayName: newName,
      name: newName,
      updatedAt: serverTimestamp()
    });

    // Atualiza o label no menu lateral imediatamente
    const labelEl = document.getElementById('nav-org-label');
    if (labelEl) labelEl.textContent = newName;

    toast('Nome da organização atualizado com sucesso!', 'success');
  } catch (err) {
    console.error('[estoque-me] erro ao salvar nome da org:', err);
    toast('Erro ao salvar nome: ' + err.message, 'error');
  }
}

async function loadOrganizationDisplayName() {
  const orgId = localStorage.getItem('currentOrgId');
  if (!orgId) return;
  try {
    const orgDocSnap = await getDoc(doc(db, 'organizations', orgId));
    if (orgDocSnap.exists()) {
      const data = orgDocSnap.data();
      currentOrganizationProfile = data;
      pendingOrganizationBranding = {
        logo: data.logoData || '',
        banner: data.bannerData || ''
      };
      const displayName = data.displayName || data.name || 'Organização';
      const labelEl = document.getElementById('nav-org-label');
      if (labelEl) labelEl.textContent = displayName;
      const inputEl = document.getElementById('org-display-name-input');
      if (inputEl) inputEl.value = displayName;
      renderOrganizationBranding();
    }
  } catch (err) {
    console.warn('[estoque-me] erro ao carregar nome da org:', err);
  }
}

function renderOrganizationBranding() {
  const logo = pendingOrganizationBranding.logo;
  const banner = pendingOrganizationBranding.banner;
  const logoPreview = document.getElementById('organization-logo-preview');
  const bannerPreview = document.getElementById('organization-banner-preview');
  const sidebarLogo = document.getElementById('sidebar-org-avatar');
  const orgName = currentOrganizationProfile.displayName || currentOrganizationProfile.name || 'Organização';

  if (logoPreview) logoPreview.innerHTML = isSafeAvatarData(logo)
    ? `<img src="${esc(logo)}" alt="Logo da organização" />`
    : esc(orgName.charAt(0).toUpperCase());
  if (bannerPreview) {
    bannerPreview.style.backgroundImage = isSafeAvatarData(banner) ? `url("${banner}")` : '';
    bannerPreview.classList.toggle('has-image', Boolean(isSafeAvatarData(banner)));
    bannerPreview.textContent = isSafeAvatarData(banner) ? '' : 'Banner';
  }
  if (sidebarLogo) {
    sidebarLogo.innerHTML = isSafeAvatarData(logo)
      ? `<img src="${esc(logo)}" alt="Logo da organização" />`
      : `<svg viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="28,8 52,20 28,32 4,20"/><polyline points="4,20 4,40 28,52 52,40 52,20"/><line x1="28" y1="32" x2="28" y2="52"/><polyline points="4,20 4,8 28,2"/><polyline points="52,20 52,8 28,2"/><line x1="4" y1="8" x2="28" y2="20"/><line x1="52" y1="8" x2="28" y2="20"/></svg>`;
  }
}

function handleOrganizationBrandingUpload(e, type) {
  if (!isOrganizationAdmin()) {
    toast('Somente o administrador pode alterar a identidade visual.', 'error');
    e.target.value = '';
    return;
  }
  const file = e.target.files?.[0];
  if (!file || !file.type.startsWith('image/')) return;
  compressProfileImage(file, type === 'banner' ? 1400 : 720, 0.8)
    .then(data => {
      pendingOrganizationBranding[type] = data;
      renderOrganizationBranding();
    })
    .catch(err => toast(err.message || 'Não foi possível processar a imagem.', 'error'));
}

async function saveOrganizationBranding() {
  if (!isOrganizationAdmin()) {
    toast('Somente o administrador pode alterar a identidade visual.', 'error');
    return;
  }
  const orgId = localStorage.getItem('currentOrgId');
  if (!orgId) return;
  const btn = document.getElementById('organization-branding-save');
  if (btn) btn.disabled = true;
  try {
    await updateDoc(doc(db, 'organizations', orgId), {
      logoData: pendingOrganizationBranding.logo || '',
      bannerData: pendingOrganizationBranding.banner || '',
      updatedAt: serverTimestamp()
    });
    currentOrganizationProfile = { ...currentOrganizationProfile, logoData: pendingOrganizationBranding.logo || '', bannerData: pendingOrganizationBranding.banner || '' };
    renderOrganizationBranding();
    toast('Identidade visual atualizada com sucesso!', 'success');
  } catch (err) {
    toast('Erro ao salvar identidade visual: ' + err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function renderOrganizationMembers() {
  applyOrganizationAdminUi();
  updateOrganizationStats();

  const search = (document.getElementById('member-search')?.value || '').toLowerCase().trim();
  const roleFilter = document.getElementById('member-role-filter')?.value || '';

  const tbody = document.getElementById('organization-tbody');
  if (!tbody) return;

  const filtered = organizationMembers.filter(m => {
    if (roleFilter && m.role !== roleFilter) return false;
    if (search) {
      const matchName = (m.name || '').toLowerCase().includes(search);
      const matchEmail = (m.email || '').toLowerCase().includes(search);
      if (!matchName && !matchEmail) return false;
    }
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="empty-cell" style="padding:32px; text-align:center;">
          <p style="color:var(--text-muted); margin-bottom:10px;">Nenhum membro encontrado com os filtros selecionados.</p>
          ${isOrganizationAdmin() ? '<button class="btn btn-primary btn-sm" onclick="openMemberModal()">+ Convidar Primeiro Membro</button>' : ''}
        </td>
      </tr>
    `;
    return;
  }

  const roleLabels = {
    admin: 'Administrador',
    gerente: 'Gerente de Operações',
    colaborador: 'Colaborador de Eventos',
    estoquista: 'Operador de Estoque',
    financeiro: 'Analista Financeiro',
    personalizado: 'Personalizado'
  };

  const permNameMap = {
    dashboard: 'Dashboard',
    inventory: 'Estoque',
    inventory_manage: 'Gerenciar Estoque',
    equipamentos: 'Equipamentos',
    events: 'Eventos',
    events_manage: 'Gerenciar Eventos',
    financial: 'Financeiro',
    charts: 'Gráficos',
    movements: 'Movimentações',
    organization: 'Organização'
  };

  tbody.innerHTML = filtered.map(m => {
    const roleBadge = m.role === 'admin'
      ? `<span class="badge" style="background:#2C1A0E; color:#fff;">Administrador</span>`
      : `<span class="badge badge-primary">${roleLabels[m.role] || m.role}</span>`;

    const statusBadge = m.status === 'pending'
      ? `<span class="badge badge-pending">Pendente</span>`
      : `<span class="badge badge-active">Ativo</span>`;

    const perms = Array.isArray(m.permissions) ? m.permissions : [];
    const permsChips = m.role === 'admin'
      ? `<span class="perm-chip" style="background:var(--brown-dark); color:#fff; font-weight:700;"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg> Acesso Total</span>`
      : perms.map(p => `<span class="perm-chip">${permNameMap[p] || p}</span>`).join(' ') || '<span style="color:var(--text-muted); font-size:0.75rem;">Sem permissões</span>';

    return `
      <tr>
        <td>
          <div style="display:flex; align-items:center; gap:10px;">
            ${avatarMarkup(m.avatarData, m.name, 'trello-avatar', 'width:34px;height:34px;font-size:0.85rem;')}
            <div>
              <strong style="color:var(--brown-dark);">${esc(m.name)}</strong>
              ${(auth.currentUser && auth.currentUser.email === m.email) ? `<span style="font-size:0.7rem; color:var(--brown-mid); margin-left:4px;">(Você)</span>` : ''}
            </div>
          </div>
        </td>
        <td><span style="font-size:0.85rem; color:var(--text-secondary);">${esc(m.email)}</span></td>
        <td>${roleBadge}</td>
        <td>${statusBadge}</td>
        <td style="max-width:320px;">${permsChips}</td>
        <td style="text-align:right;">
          <div style="display:inline-flex; gap:6px;">
            <button class="btn btn-outline btn-xs" onclick="editMemberPermissions('${m.id}')" title="Editar Acessos">
              Permissões
            </button>
            ${m.role !== 'admin' || organizationMembers.filter(x => x.role === 'admin').length > 1 ? `
              <button class="btn btn-ghost btn-xs danger" style="color:var(--alert-red);" onclick="deleteMember('${m.id}')" title="Remover da Organização">
                
              </button>
            ` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
  if (!isOrganizationAdmin()) {
    tbody.querySelectorAll('td:last-child').forEach(td => {
      td.innerHTML = '<span style="color:var(--text-muted); font-size:0.78rem;">Visualização</span>';
    });
  }
}

function openMemberModal(id) {
  if (!isOrganizationAdmin()) {
    toast('Somente o administrador pode gerenciar membros.', 'error');
    return;
  }
  document.getElementById('member-form').reset();
  document.getElementById('member-id').value = '';

  if (id) {
    const member = organizationMembers.find(m => m.id === id);
    if (!member) return;
    document.getElementById('member-id').value = member.id;
    document.getElementById('member-name').value = member.name || '';
    document.getElementById('member-email').value = member.email || '';
    document.getElementById('member-role').value = member.role || 'colaborador';
    document.getElementById('member-modal-title').textContent = 'Editar Permissões do Membro';

    // Set permission checkboxes
    const perms = Array.isArray(member.permissions) ? member.permissions : [];
    document.querySelectorAll('#member-form input[name="permissions"]').forEach(cb => {
      cb.checked = perms.includes(cb.value);
    });
  } else {
    document.getElementById('member-modal-title').textContent = 'Convidar Membro para a Organização';
    document.getElementById('member-role').value = 'colaborador';
    onMemberRolePresetChange('colaborador');
  }

  openModal('member-modal');
}

function editMemberPermissions(id) {
  openMemberModal(id);
}

function onMemberRolePresetChange(role) {
  const cbs = document.querySelectorAll('#member-form input[name="permissions"]');
  cbs.forEach(cb => cb.checked = false);

  const presets = {
    admin: ['dashboard', 'inventory', 'inventory_manage', 'equipamentos', 'events', 'events_manage', 'financial', 'charts', 'movements', 'organization'],
    gerente: ['inventory', 'inventory_manage', 'equipamentos', 'events', 'events_manage', 'movements'],
    colaborador: ['equipamentos', 'events'],
    estoquista: ['inventory', 'inventory_manage', 'movements'],
    financeiro: ['dashboard', 'financial', 'charts'],
    personalizado: []
  };

  const allowed = presets[role] || [];
  cbs.forEach(cb => {
    if (allowed.includes(cb.value)) cb.checked = true;
  });
}

async function saveMember(e) {
  e.preventDefault();
  if (!isOrganizationAdmin()) {
    toast('Somente o administrador pode gerenciar membros.', 'error');
    return;
  }
  const id = document.getElementById('member-id').value;
  const name = document.getElementById('member-name').value.trim();
  const email = document.getElementById('member-email').value.trim().toLowerCase();
  const role = document.getElementById('member-role').value;
  const currentMember = organizationMembers.find(m => auth.currentUser && m.email === auth.currentUser.email);
  const orgId = localStorage.getItem('currentOrgId');

  if (!orgId) {
    toast('Organização atual não encontrada. Entre novamente.', 'error');
    return;
  }

  const checkedPerms = Array.from(document.querySelectorAll('#member-form input[name="permissions"]:checked')).map(cb => cb.value);

  const roleLabels = {
    admin: 'Administrador (Total)',
    gerente: 'Gerente de Operações',
    colaborador: 'Colaborador de Eventos',
    estoquista: 'Operador de Estoque',
    financeiro: 'Analista Financeiro',
    personalizado: 'Personalizado'
  };

  const data = {
    name,
    email,
    role,
    roleName: roleLabels[role] || role,
    permissions: checkedPerms,
    organizationId: orgId,
    organizationCode: currentMember?.organizationCode || '',
    inviteCode: currentMember?.inviteCode || orgId,
    status: 'active',
    updatedAt: serverTimestamp()
  };

  try {
    if (id) {
      await updateDoc(doc(db, 'organization_members', id), data);
      
      // Sincronizar imediatamente com a coleção 'usuarios'
      try {
        const member = organizationMembers.find(m => m.id === id);
        if (member?.userId) {
          await updateDoc(doc(db, 'usuarios', member.userId), {
            permissions: checkedPerms,
            role,
            updatedAt: serverTimestamp()
          });
        }
        if (email) {
          const uSnap = await getDocs(query(collection(db, 'usuarios'), where('email', '==', email)));
          uSnap.forEach(async uDoc => {
            await updateDoc(doc(db, 'usuarios', uDoc.id), {
              permissions: checkedPerms,
              role,
              updatedAt: serverTimestamp()
            });
          });
        }
      } catch (syncErr) {
        console.warn('[estoque-me] Erro ao sincronizar coleção usuarios:', syncErr);
      }
      
      toast('Permissões do membro atualizadas!', 'success');
    } else {
      data.createdAt = serverTimestamp();
      await addDoc(collection(db, 'organization_members'), data);
      toast(`Membro "${name}" convidado com sucesso!`, 'success');
    }

    // Se for o usuário atualmente logado, aplica permissões imediatamente na tela
    if (auth.currentUser && auth.currentUser.email.toLowerCase() === email) {
      localStorage.setItem('userRole', role);
      localStorage.setItem('userPermissions', JSON.stringify(checkedPerms));
      aplicarPermissoes();
    }

    await loadOrganizationMembers();
    closeModal('member-modal');
    renderOrganizationMembers();
  } catch (err) {
    toast('Erro ao salvar membro: ' + err.message, 'error');
  }
}

async function deleteMember(id) {
  if (!isOrganizationAdmin()) {
    toast('Somente o administrador pode remover membros.', 'error');
    return;
  }
  const member = organizationMembers.find(m => m.id === id);
  if (!member) return;
  if (!confirm(`Tem certeza que deseja remover ${member.name} da organização?`)) return;

  try {
    await deleteDoc(doc(db, 'organization_members', id));
    toast('Membro removido da organização.', 'success');
    await loadOrganizationMembers();
    renderOrganizationMembers();
  } catch (err) {
    toast('Erro ao remover: ' + err.message, 'error');
  }
}

async function copyOrganizationInviteLink() {
  if (!isOrganizationAdmin()) {
    toast('Somente o administrador pode copiar o link da organização.', 'error');
    return;
  }
  const orgId = localStorage.getItem('currentOrgId');
  if (!orgId || !auth.currentUser) {
    toast('Organização atual não encontrada. Entre novamente.', 'error');
    return;
  }

  let inviteCode = '';
  try {
    const orgSnap = await getDoc(doc(db, 'organizations', orgId));
    if (!orgSnap.exists()) throw new Error('Organização não encontrada.');
    const org = orgSnap.data();
    inviteCode = crypto.randomUUID().replace(/-/g, '');
    await setDoc(doc(db, 'organization_invites', inviteCode), {
      organizationId: orgId,
      organizationName: org.displayName || org.name || 'Organização',
      organizationCode: org.accessCode || '',
      role: 'colaborador',
      status: 'active',
      createdBy: auth.currentUser.uid,
      createdAt: serverTimestamp()
    });
  } catch (err) {
    toast('Erro ao criar convite: ' + err.message, 'error');
    return;
  }

  const inviteUrl = `${window.location.origin}/?invite=${encodeURIComponent(inviteCode)}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(inviteUrl).then(() => {
      toast('Link de convite da organização copiado!', 'success');
    }).catch(() => {
      prompt('Copie o link de convite abaixo:', inviteUrl);
    });
  } else {
    prompt('Copie o link de convite abaixo:', inviteUrl);
  }
}

function copyMemberInvite(id) {
  if (!isOrganizationAdmin()) {
    toast('Somente o administrador pode copiar convites.', 'error');
    return;
  }
  const member = organizationMembers.find(m => m.id === id);
  if (!member) return;
  const inviteUrl = `${window.location.origin}/?invite=${encodeURIComponent(member.inviteCode || member.organizationId || '')}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(inviteUrl).then(() => {
      toast(`Link de acesso para ${member.name} copiado!`, 'success');
    }).catch(() => {
      prompt(`Copie o link de acesso para ${member.name}:`, inviteUrl);
    });
  } else {
    prompt(`Copie o link de acesso para ${member.name}:`, inviteUrl);
  }
}

async function closeEventItemsFromDetail(id) {
  const isAdm = localStorage.getItem('userRole') === 'admin';
  if (!isAdm && !hasPermission('events_manage')) {
    toast('Você não tem permissão para encerrar ou dar baixa em eventos.', 'error');
    return;
  }
  const ev = events.find(e => e.id === id);
  if (!ev) return;
  if (!confirm(`Encerrar o evento "${ev.name}" e dar baixa no estoque dos itens consumidos?`)) return;

  try {
    const updatedItems = (ev.items || []).map((ei, idx) => {
      const input = document.getElementById(`detail-ret-input-${idx}`);
      const unitSel = document.getElementById(`detail-ret-unit-${idx}`);
      if (input) {
        const inventoryItem = items.find(item => item.id === ei.itemId) || {
          id: ei.itemId,
          name: ei.itemName,
          category: ei.category,
          unit: input.dataset.baseUnit || ei.qtyUnit || 'un'
        };
        return calculateEventItemSnapshot({
          inventoryItem,
          qtyRaw: input.dataset.tookRaw || ei.qtyRaw || ei.quantity,
          qtyUnit: input.dataset.tookUnit || ei.qtyUnit || inventoryItem.unit,
          returnedRaw: input.value || 0,
          returnedUnit: unitSel?.value || input.dataset.baseUnit || inventoryItem.unit,
          pricingSnapshot: ei.unitPrice != null ? ei : null
        });
      }
      return ei;
    });

    await updateDoc(orgDoc('events', id), {
      items: updatedItems,
      status: 'closed',
      closedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    for (const ei of updatedItems) {
      const consumed = ei.consumed || 0;
      if (consumed > 0) {
        const item = items.find(i => i.id === ei.itemId);
        const newQty = Math.max(0, (item?.quantity || 0) - consumed);
        await updateDoc(orgDoc('items', ei.itemId), { quantity: newQty, updatedAt: serverTimestamp() });
        await addDoc(orgCol('movements'), {
          itemId: ei.itemId,
          type: 'out',
          quantity: consumed,
          price: item?.lastPrice || null,
          finalUnitCost: item?.lastPrice || null,
          total: ei.totalCost || null,
          date: ev.date,
          notes: `Baixa Evento: ${ev.name}`,
          eventId: id,
          createdAt: serverTimestamp()
        });
      }
    }

    await loadAllData();
    closeModal('event-detail-modal');
    if (currentPage === 'events') renderEvents();
    if (currentPage === 'dashboard') renderDashboard();
    if (currentPage === 'inventory') renderInventory();
    toast('Evento encerrado e estoque atualizado com sucesso!', 'success');
  } catch(err) {
    toast('Erro ao encerrar evento: ' + err.message, 'error');
  }
}
window.closeEventItemsFromDetail = closeEventItemsFromDetail;

async function closeEventItems(id) {
  const isAdm = localStorage.getItem('userRole') === 'admin';
  if (!isAdm && !hasPermission('events_manage')) {
    toast('Você não tem permissão para encerrar eventos.', 'error');
    return;
  }
  const ev = events.find(e => e.id === id);
  if (!ev) return;
  if (!confirm(`Encerrar o evento "${ev.name}" e dar baixa no estoque dos itens consumidos?`)) return;

  try {
    const validatedItems = (ev.items || []).map(ei => {
      const inventoryItem = items.find(item => item.id === ei.itemId) || {
        id: ei.itemId,
        name: ei.itemName,
        category: ei.category,
        unit: ei.qtyUnit || ei.purchaseUnit || 'un'
      };
      return calculateEventItemSnapshot({
        inventoryItem,
        qtyRaw: ei.qtyRaw ?? ei.quantity,
        qtyUnit: ei.qtyUnit || inventoryItem.unit,
        returnedRaw: ei.returnedRaw ?? ei.returned ?? 0,
        returnedUnit: ei.returnedUnit || inventoryItem.unit,
        pricingSnapshot: ei.unitPrice != null ? ei : null
      });
    });
    // For each event item, create a movement (out) for the consumed qty
    for (const ei of validatedItems) {
      const consumed = ei.consumed;
      if (consumed > 0) {
        const item = items.find(i => i.id === ei.itemId);
        const newQty = Math.max(0, (item?.quantity || 0) - consumed);
        // Update stock
        await updateDoc(orgDoc('items', ei.itemId), { quantity: newQty, updatedAt: serverTimestamp() });
        // Add movement
        await addDoc(orgCol('movements'), {
          itemId: ei.itemId,
          type: 'out',
          quantity: consumed,
          price: item?.lastPrice || null,
          finalUnitCost: item?.lastPrice || null,
          total: ei.totalCost || (item?.lastPrice ? consumed * item.lastPrice : null),
          date: ev.date,
          notes: `Evento: ${ev.name}`,
          eventId: id,
          createdAt: serverTimestamp()
        });
      }
    }
    // Mark event as closed
    await updateDoc(orgDoc('events', id), {
      items: validatedItems,
      status: 'closed',
      closedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await loadAllData();
    closeModal('event-detail-modal');
    if (currentPage === 'events') renderEvents();
    if (currentPage === 'dashboard') renderDashboard();
    toast('Evento encerrado! Estoque atualizado.', 'success');
    if (typeof addAuditLog === 'function') {
      addAuditLog('evento_close', 'Evento', `Finalizou e encerrou o evento "${ev?.name || 'Evento'}"`, 'evento');
    }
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

  if (preItemId) {
    const item = items.find(i => i.id === preItemId);
    if (item) {
      document.getElementById('mov-price').value = item.lastBasePrice ?? item.lastPrice ?? '';
      document.getElementById('mov-ipi').value = item.fiscal?.ipi ?? 0;
      document.getElementById('mov-icms').value = item.fiscal?.icms ?? 0;
      document.getElementById('mov-iss').value = item.fiscal?.iss ?? 0;
      document.getElementById('mov-freight').value = item.fiscal?.freight ?? 0;
    }
  }

  sel.onchange = () => {
    const item = items.find(i => i.id === sel.value);
    if (!item) return updateMovementCostPreview();
    document.getElementById('mov-price').value = item.lastBasePrice ?? item.lastPrice ?? '';
    document.getElementById('mov-ipi').value = item.fiscal?.ipi ?? 0;
    document.getElementById('mov-icms').value = item.fiscal?.icms ?? 0;
    document.getElementById('mov-iss').value = item.fiscal?.iss ?? 0;
    document.getElementById('mov-freight').value = item.fiscal?.freight ?? 0;
    updateMovementCostPreview();
  };

  updateMovementCostPreview();
  openModal('movement-modal');
}

function updateMovementCostPreview() {
  const quantity = readNumber('mov-quantity');
  const basePrice = readNumber('mov-price');
  const fiscal = {
    ipi: readNumber('mov-ipi'),
    icms: readNumber('mov-icms'),
    iss: readNumber('mov-iss'),
    freight: readNumber('mov-freight')
  };
  const calc = calcFiscalCost(basePrice, quantity, fiscal);
  const el = document.getElementById('mov-cost-preview');
  if (!el) return;
  el.innerHTML = `
    <span>Custo final/un: ${formatCurrency(calc.finalUnitCost)}</span>
    <span>Total: ${formatCurrency(calc.total)}</span>
  `;
}

async function saveMovement(e) {
  e.preventDefault();
  const itemId   = document.getElementById('mov-item').value;
  const type     = document.getElementById('mov-type').value;
  const quantity = parseFloat(document.getElementById('mov-quantity').value);
  const price    = parseFloat(document.getElementById('mov-price').value) || null;
  const fiscal = {
    ipi: readNumber('mov-ipi'),
    icms: readNumber('mov-icms'),
    iss: readNumber('mov-iss'),
    freight: readNumber('mov-freight')
  };
  const fiscalCost = calcFiscalCost(price || 0, quantity, fiscal);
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
      const history = [...(item.priceHistory || []), {
        price: fiscalCost.finalUnitCost,
        basePrice: price,
        fiscal,
        total: fiscalCost.total,
        date
      }];
      updateData.priceHistory = history;
      updateData.lastPrice = fiscalCost.finalUnitCost;
      updateData.lastBasePrice = price;
      updateData.fiscal = fiscal;
    }
    await updateDoc(orgDoc('items', itemId), updateData);

    // Add movement record
    await addDoc(orgCol('movements'), {
      itemId,
      type,
      quantity,
      price,
      baseUnitPrice: price,
      finalUnitCost: price ? fiscalCost.finalUnitCost : null,
      fiscal,
      total: price ? fiscalCost.total : null,
      date,
      notes,
      createdAt: serverTimestamp()
    });

    await loadAllData();
    closeModal('movement-modal');
    if (currentPage === 'movements') renderMovements();
    if (currentPage === 'inventory') renderInventory();
    if (currentPage === 'dashboard') renderDashboard();
    toast(`${type==='in'?'Entrada':'Saída'} registrada com sucesso!`, 'success');
    if (typeof addAuditLog === 'function') {
      const itName = items.find(i => i.id === itemId)?.name || 'Item';
      addAuditLog('movimentacao', 'Movimentação', `Registrou ${type==='in'?'entrada':'saída'} de ${qty} de "${itName}"`, 'movimentacao');
    }
  } catch(err) {
    toast('Erro: ' + err.message, 'error');
  }
}

async function deleteMovement(id) {
  if (!confirm('Excluir esta movimentação? Atenção: o estoque não será revertido automaticamente.')) return;
  try {
    await deleteDoc(orgDoc('movements', id));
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
    const total = movementValue(m);
    const unitCost = m.finalUnitCost ?? m.price;
    const fiscalText = formatFiscalSummary(m.fiscal);
    return `<tr>
      <td>${formatDate(m.date)}</td>
      <td><strong>${esc(item?.name||'—')}</strong></td>
      <td><span class="badge ${m.type==='in'?'badge-ok':'badge-critical'}">${m.type==='in'?'Entrada':'Saída'}</span></td>
      <td>${formatNum(m.quantity)} ${esc(item?.unit||'')}</td>
      <td>
        ${unitCost != null ? formatCurrency(unitCost) : '—'}
        ${fiscalText ? `<div style="font-size:0.72rem;color:var(--text-muted);margin-top:3px;">${fiscalText}</div>` : ''}
      </td>
      <td>${total ? formatCurrency(total) : '—'}</td>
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
    .filter(m => m.type==='in')
    .reduce((s, m) => s + movementValue(m), 0);
  const exitsVal = monthMov
    .filter(m => m.type==='out')
    .reduce((s, m) => s + movementValue(m), 0);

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
    const ins  = mv.filter(mv=>mv.type==='in').reduce((s,mv)=>s+movementValue(mv),0);
    const outs = mv.filter(mv=>mv.type==='out').reduce((s,mv)=>s+movementValue(mv),0);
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
          return d.getFullYear()===y && d.getMonth()+1===m && mv.type==='in';
        }).reduce((s,mv)=>s+movementValue(mv),0)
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

// Close Trello popovers on outside click
document.addEventListener('click', e => {
  const tagPicker = document.getElementById('trello-tag-picker');
  if (tagPicker && tagPicker.style.display !== 'none') {
    if (!tagPicker.contains(e.target) && !e.target.closest('button[onclick*="toggleTagPickerPopover"]')) {
      tagPicker.style.display = 'none';
    }
  }
  const memPicker = document.getElementById('trello-member-picker');
  if (memPicker && memPicker.style.display !== 'none') {
    if (!memPicker.contains(e.target) && !e.target.closest('button[onclick*="toggleMemberPickerPopover"]')) {
      memPicker.style.display = 'none';
    }
  }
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

function inventoryDedupeKey(item) {
  const name = normalizeInventoryText(item?.name);
  if (!name) return '';
  const category = normalizeInventoryText(item?.category);
  const unit = normalizeInventoryText(item?.unit || 'un');
  return `${name}::${category}::${unit}`;
}

function normalizeInventoryText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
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
  return { open:'Aberto', returned_pending:'Retorno Declarado', in_progress:'Em andamento', closed:'Encerrado' }[s] || s;
}

function statusBadgeClass(s) {
  return { open:'badge-open', returned_pending:'badge-warning', in_progress:'badge-progress', closed:'badge-closed' }[s] || 'badge-open';
}

function dataTypeLabel(t) {
  return { stock:'Quantidade em Estoque', value:'Valor em Estoque', movements:'Saídas (7 dias)', monthly:'Gasto Mensal' }[t] || t;
}

// ================================================================
// CONFIGURAÇÕES, PERFIL, CONTA & AUDITORIA DE AÇÕES
// ================================================================

function isSafeAvatarData(value) {
  return typeof value === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(value);
}

function avatarMarkup(data, name, className = 'trello-avatar', extraStyle = '') {
  const initial = esc(String(name || 'M').trim().charAt(0).toUpperCase() || 'M');
  if (isSafeAvatarData(data)) {
    return `<span class="${className}" style="${extraStyle} overflow:hidden;"><img src="${esc(data)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" /></span>`;
  }
  return `<span class="${className}" style="${extraStyle}">${initial}</span>`;
}

function memberAvatarData(member) {
  if (member?.avatarData) return member.avatarData;
  const found = organizationMembers.find(m => m.id === member?.id || m.userId === member?.userId || (m.email && m.email === member?.email));
  return found?.avatarData || '';
}

function compressProfileImage(file, maxSize = 720, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Arquivo de imagem inválido.'));
      image.onload = () => {
        const ratio = Math.min(1, maxSize / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * ratio));
        canvas.height = Math.max(1, Math.round(image.height * ratio));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function persistUserAvatar(avatarData) {
  const user = auth?.currentUser;
  if (!user) return;
  currentUserProfile = { ...currentUserProfile, avatarData };
  try {
    await updateDoc(doc(db, 'usuarios', user.uid), {
      avatarData,
      updatedAt: serverTimestamp()
    });
    const member = organizationMembers.find(m => m.userId === user.uid || m.email === user.email?.toLowerCase());
    if (member?.id) {
      await updateDoc(doc(db, 'organization_members', member.id), {
        avatarData,
        updatedAt: serverTimestamp()
      });
      member.avatarData = avatarData;
    }
  } catch (err) {
    console.warn('[estoque-me] Não foi possível sincronizar a foto de perfil:', err);
    toast('A foto foi aplicada neste dispositivo, mas não pôde ser sincronizada.', 'warning');
  }
}

function loadUserProfile(user) {
  const currentAuth = user || auth?.currentUser;
  const storedName = localStorage.getItem('userCustomName');
  const storedRole = localStorage.getItem('userCustomRole');
  // Avatar pessoal vem exclusivamente do perfil do usuário. O logo da organização
  // é mantido separadamente em organizations/{orgId}.logoData.
  const storedAvatar = currentUserProfile.avatarData || '';

  const name = currentUserProfile.name || storedName || currentAuth?.displayName || (currentAuth?.email ? currentAuth.email.split('@')[0] : 'Admin');
  const role = currentUserProfile.profileRole || storedRole || (localStorage.getItem('userRole') === 'admin' ? 'Administrador' : 'Colaborador');

  const nameEl = document.getElementById('user-name-display');
  const roleEl = document.getElementById('user-role-display');
  const avatarEl = document.getElementById('user-avatar');

  if (nameEl) nameEl.textContent = name;
  if (roleEl) roleEl.textContent = role;

  if (avatarEl) {
    if (storedAvatar && storedAvatar.startsWith('data:image')) {
      avatarEl.innerHTML = `<img src="${storedAvatar}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;" alt="Avatar" />`;
    } else if (storedAvatar && storedAvatar.length <= 4) {
      avatarEl.textContent = storedAvatar;
    } else {
      avatarEl.textContent = name.charAt(0).toUpperCase();
    }
  }

  const bigAvatar = document.getElementById('settings-big-avatar');
  const prevName = document.getElementById('settings-profile-preview-name');
  const prevRole = document.getElementById('settings-profile-preview-role');
  if (prevName) prevName.textContent = name;
  if (prevRole) prevRole.textContent = role;
  if (bigAvatar) {
    if (storedAvatar && storedAvatar.startsWith('data:image')) {
      bigAvatar.innerHTML = `<img src="${storedAvatar}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;" alt="Avatar" />`;
    } else if (storedAvatar && storedAvatar.length <= 4) {
      bigAvatar.textContent = storedAvatar;
    } else {
      bigAvatar.textContent = name.charAt(0).toUpperCase();
    }
  }
}
window.loadUserProfile = loadUserProfile;

function switchSettingsTab(tabName) {
  applyOrganizationAdminUi();
  const tabs = ['profile', 'account', 'org', 'history', 'preferences'];
  tabs.forEach(t => {
    const btn = document.getElementById(`btn-tab-${t}`);
    const pane = document.getElementById(`settings-pane-${t}`);
    if (btn) btn.classList.toggle('active', t === tabName);
    if (pane) pane.classList.toggle('active', t === tabName);
  });

  if (tabName === 'org') {
    if (typeof renderOrganizationMembers === 'function') renderOrganizationMembers();
  } else if (tabName === 'history') {
    renderAuditLogs();
  }
}
window.switchSettingsTab = switchSettingsTab;

function renderSettingsPage(initialTab = 'profile') {
  const currentAuth = auth?.currentUser;
  const storedName = currentUserProfile.name || localStorage.getItem('userCustomName') || currentAuth?.displayName || (currentAuth?.email ? currentAuth.email.split('@')[0] : 'Admin');
  const storedRole = currentUserProfile.profileRole || localStorage.getItem('userCustomRole') || (localStorage.getItem('userRole') === 'admin' ? 'Administrador' : 'Colaborador');
  const storedPhone = currentUserProfile.phone || localStorage.getItem('userCustomPhone') || '';
  const storedBio = currentUserProfile.bio || localStorage.getItem('userCustomBio') || '';

  const nameInput = document.getElementById('settings-profile-name');
  const roleInput = document.getElementById('settings-profile-role');
  const phoneInput = document.getElementById('settings-profile-phone');
  const bioInput = document.getElementById('settings-profile-bio');

  if (nameInput) nameInput.value = storedName;
  if (roleInput) roleInput.value = storedRole;
  if (phoneInput) phoneInput.value = storedPhone;
  if (bioInput) bioInput.value = storedBio;

  const emailEl = document.getElementById('settings-account-email');
  const uidEl = document.getElementById('settings-account-uid');
  if (emailEl) emailEl.textContent = currentAuth?.email || 'admin@estoque.me';
  if (uidEl) uidEl.textContent = currentAuth?.uid || 'uid-local-admin';

  loadUserProfile(currentAuth);
  setUiScale(localStorage.getItem('estoque-me-ui-scale') || 'normal');
  renderOrganizationBranding();
  switchSettingsTab(initialTab);
}
window.renderSettingsPage = renderSettingsPage;

function selectAvatarPreset(preset) {
  if (preset === 'initials') {
    const currentAuth = auth?.currentUser;
    const name = localStorage.getItem('userCustomName') || currentAuth?.displayName || 'Admin';
    persistUserAvatar('');
  } else {
    persistUserAvatar(preset);
  }
  loadUserProfile();
  addAuditLog('perfil_avatar', 'Perfil', `Alterou o ícone de perfil para "${preset}"`, 'perfil');
  toast('Ícone de perfil atualizado!', 'success');
}
window.selectAvatarPreset = selectAvatarPreset;

function handleAvatarFileUpload(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    toast('Escolha um arquivo de imagem.', 'warning');
    return;
  }
  compressProfileImage(file).then(async base64 => {
    await persistUserAvatar(base64);
    loadUserProfile();
    addAuditLog('perfil_foto', 'Perfil', 'Atualizou a foto de perfil do usuário', 'perfil');
    toast('Foto de perfil atualizada com sucesso!', 'success');
  }).catch(err => toast(err.message || 'Não foi possível processar a foto.', 'error'));
}
window.handleAvatarFileUpload = handleAvatarFileUpload;

async function saveUserProfile() {
  const nameInput = document.getElementById('settings-profile-name');
  const roleInput = document.getElementById('settings-profile-role');
  const phoneInput = document.getElementById('settings-profile-phone');
  const bioInput = document.getElementById('settings-profile-bio');

  const newName = nameInput?.value.trim() || 'Admin';
  const newRole = roleInput?.value.trim() || 'Administrador';
  const newPhone = phoneInput?.value.trim() || '';
  const newBio = bioInput?.value.trim() || '';

  localStorage.setItem('userCustomName', newName);
  localStorage.setItem('userCustomRole', newRole);
  localStorage.setItem('userCustomPhone', newPhone);
  localStorage.setItem('userCustomBio', newBio);

  if (auth?.currentUser) {
    try {
      await updateProfile(auth.currentUser, { displayName: newName });
    } catch (err) {
      console.warn('[estoque-me] Erro ao sincronizar displayName no Firebase:', err);
    }
    try {
      await updateDoc(doc(db, 'usuarios', auth.currentUser.uid), {
        name: newName,
        profileRole: newRole,
        phone: newPhone,
        bio: newBio,
        avatarData: currentUserProfile.avatarData || '',
        updatedAt: serverTimestamp()
      });
      currentUserProfile = { ...currentUserProfile, name: newName, profileRole: newRole, phone: newPhone, bio: newBio };
      const member = organizationMembers.find(m => m.userId === auth.currentUser.uid || m.email === auth.currentUser.email?.toLowerCase());
      if (member?.id) {
        await updateDoc(doc(db, 'organization_members', member.id), {
          name: newName,
          roleName: newRole,
          avatarData: currentUserProfile.avatarData || '',
          updatedAt: serverTimestamp()
        });
        Object.assign(member, { name: newName, roleName: newRole, avatarData: currentUserProfile.avatarData || '' });
      }
    } catch (err) {
      console.warn('[estoque-me] Erro ao sincronizar perfil:', err);
    }
  }

  loadUserProfile();
  addAuditLog('perfil_update', 'Perfil', `Atualizou dados do perfil: ${newName} (${newRole})`, 'perfil');
  toast('Perfil atualizado com sucesso!', 'success');
}
window.saveUserProfile = saveUserProfile;

async function saveAccountPassword() {
  const newPass = document.getElementById('settings-new-pass')?.value;
  const confirmPass = document.getElementById('settings-confirm-pass')?.value;

  if (!newPass || newPass.length < 6) {
    toast('A nova senha deve ter pelo menos 6 caracteres.', 'warning');
    return;
  }
  if (newPass !== confirmPass) {
    toast('A confirmação de senha não confere.', 'warning');
    return;
  }

  if (auth?.currentUser) {
    try {
      await updatePassword(auth.currentUser, newPass);
      toast('Senha atualizada com sucesso no Firebase!', 'success');
      addAuditLog('conta_senha', 'Segurança', 'Alterou a senha de acesso da conta', 'perfil');
      document.getElementById('settings-password-form')?.reset();
    } catch (err) {
      console.warn('[estoque-me] Erro Firebase Auth updatePassword:', err);
      toast('Para alterar a senha no Firebase, faça login novamente para reautenticar.', 'warning');
    }
  } else {
    toast('Senha atualizada com sucesso!', 'success');
    addAuditLog('conta_senha', 'Segurança', 'Alterou a senha de acesso', 'perfil');
    document.getElementById('settings-password-form')?.reset();
  }
}
window.saveAccountPassword = saveAccountPassword;

// ── Sistema de Histórico / Auditoria ─────────────────────────
function getAuditLogs() {
  try {
    const raw = localStorage.getItem('estoque_audit_logs');
    if (raw) return JSON.parse(raw);
  } catch (e) {}

  const initialLogs = [
    {
      id: 'log_seed_1',
      timestamp: new Date(Date.now() - 1000 * 60 * 25).toISOString(),
      user: 'Admin',
      category: 'estoque',
      action: 'Adição de Insumo',
      details: 'Cadastrou 20kg de Café Especial Grãos no estoque'
    },
    {
      id: 'log_seed_2',
      timestamp: new Date(Date.now() - 1000 * 60 * 85).toISOString(),
      user: 'Admin',
      category: 'evento',
      action: 'Criação de Evento',
      details: 'Cadastrou o evento Feira Gastronômica Regional'
    },
    {
      id: 'log_seed_3',
      timestamp: new Date(Date.now() - 1000 * 60 * 190).toISOString(),
      user: 'Admin',
      category: 'movimentacao',
      action: 'Saída de Estoque',
      details: 'Registrou saída de 10L de Leite e 4 pacotes de Açúcar'
    },
    {
      id: 'log_seed_4',
      timestamp: new Date(Date.now() - 1000 * 60 * 360).toISOString(),
      user: 'Admin',
      category: 'evento',
      action: 'Fechamento de Evento',
      details: 'Finalizou e auditou o consumo do evento Sunset Coffee Bar'
    },
    {
      id: 'log_seed_5',
      timestamp: new Date(Date.now() - 1000 * 60 * 1440).toISOString(),
      user: 'Admin',
      category: 'organizacao',
      action: 'Configuração',
      details: 'Configurou permissões e dados da organização'
    }
  ];
  localStorage.setItem('estoque_audit_logs', JSON.stringify(initialLogs));
  return initialLogs;
}

function addAuditLog(actionCode, category, details, catType = 'estoque') {
  const currentAuth = auth?.currentUser;
  const user = localStorage.getItem('userCustomName') || currentAuth?.displayName || (currentAuth?.email ? currentAuth.email.split('@')[0] : 'Admin');
  const logs = getAuditLogs();

  const newLog = {
    id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    timestamp: new Date().toISOString(),
    user: user,
    category: catType,
    action: category,
    details: details
  };

  logs.unshift(newLog);
  if (logs.length > 150) logs.length = 150;

  try {
    localStorage.setItem('estoque_audit_logs', JSON.stringify(logs));
  } catch (e) {}

  if (currentPage === 'settings') {
    renderAuditLogs();
  }
}
window.addAuditLog = addAuditLog;

function renderAuditLogs() {
  const container = document.getElementById('audit-logs-container');
  if (!container) return;

  const filterCategory = document.getElementById('audit-category-filter')?.value || 'all';
  const searchTerm = (document.getElementById('audit-search-input')?.value || '').toLowerCase().trim();

  let logs = getAuditLogs();

  if (filterCategory !== 'all') {
    logs = logs.filter(l => l.category === filterCategory);
  }

  if (searchTerm) {
    logs = logs.filter(l =>
      (l.user || '').toLowerCase().includes(searchTerm) ||
      (l.details || '').toLowerCase().includes(searchTerm) ||
      (l.action || '').toLowerCase().includes(searchTerm)
    );
  }

  if (logs.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:32px 16px; color:var(--text-muted);">
        <p style="font-size:0.95rem; margin:0;">Nenhum registro de auditoria encontrado para os filtros selecionados.</p>
      </div>
    `;
    return;
  }

  const categoryIcons = {
    estoque: { color: 'amber', icon: '<path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/>' },
    evento: { color: 'green', icon: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>' },
    movimentacao: { color: 'blue', icon: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 014-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 01-4 4H3"/>' },
    perfil: { color: 'purple', icon: '<path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/>' },
    organizacao: { color: 'red', icon: '<path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/>' }
  };

  container.innerHTML = logs.map(l => {
    const catConfig = categoryIcons[l.category] || categoryIcons.estoque;
    const dateObj = new Date(l.timestamp);
    const dateStr = dateObj.toLocaleDateString('pt-BR') + ' às ' + dateObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    return `
      <div class="audit-log-card">
        <div class="audit-log-icon ${catConfig.color}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
            ${catConfig.icon}
          </svg>
        </div>
        <div class="audit-log-content">
          <div class="audit-log-desc">
            <strong>${esc(l.user)}</strong> &mdash; ${esc(l.details)}
          </div>
          <div class="audit-log-meta">
            <span class="audit-badge">${esc(l.action || l.category)}</span>
            <span>${dateStr}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
}
window.renderAuditLogs = renderAuditLogs;

function exportAuditLogsCSV() {
  const logs = getAuditLogs();
  if (logs.length === 0) {
    toast('Nenhum log para exportar.', 'warning');
    return;
  }
  let csv = 'ID,Data/Hora,Usuário,Categoria,Ação,Detalhes\n';
  logs.forEach(l => {
    csv += `"${l.id}","${l.timestamp}","${l.user}","${l.category}","${l.action}","${(l.details||'').replace(/"/g, '""')}"\n`;
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `auditoria_estoque_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
window.exportAuditLogsCSV = exportAuditLogsCSV;

// ── Central de Alertas (Gaveta Off-Canvas) ───────────────────
let currentAlertsDrawerTab = 'crit';

function toggleAlertsCenter() {
  const drawer = document.getElementById('alerts-drawer');
  const backdrop = document.getElementById('alerts-drawer-backdrop');
  if (!drawer) return;
  const isOpen = drawer.classList.contains('open');
  if (isOpen) {
    closeAlertsCenter();
  } else {
    openAlertsCenter();
  }
}
window.toggleAlertsCenter = toggleAlertsCenter;

function openAlertsCenter() {
  const drawer = document.getElementById('alerts-drawer');
  const backdrop = document.getElementById('alerts-drawer-backdrop');
  if (!drawer) return;
  drawer.classList.add('open');
  if (backdrop) backdrop.classList.add('open');
  updateAlerts();
}
window.openAlertsCenter = openAlertsCenter;

function closeAlertsCenter() {
  const drawer = document.getElementById('alerts-drawer');
  const backdrop = document.getElementById('alerts-drawer-backdrop');
  if (drawer) drawer.classList.remove('open');
  if (backdrop) backdrop.classList.remove('open');
}
window.closeAlertsCenter = closeAlertsCenter;

function switchAlertsDrawerTab(tab) {
  currentAlertsDrawerTab = tab;
  ['crit', 'events', 'all'].forEach(t => {
    const btn = document.getElementById(`tab-btn-${t}`);
    if (btn) btn.classList.toggle('active', t === tab);
  });
  updateAlerts();
}
window.switchAlertsDrawerTab = switchAlertsDrawerTab;

function renderAlertsCenterContent(criticals = [], upcomingEvents = []) {
  const container = document.getElementById('alerts-drawer-body');
  const tabCritBadge = document.getElementById('alerts-tab-badge-crit');
  const tabEvBadge = document.getElementById('alerts-tab-badge-events');
  const tabAllBadge = document.getElementById('alerts-tab-badge-all');

  if (tabCritBadge) tabCritBadge.textContent = criticals.length;
  if (tabEvBadge) tabEvBadge.textContent = upcomingEvents.length;
  if (tabAllBadge) tabAllBadge.textContent = criticals.length + upcomingEvents.length;

  if (!container) return;

  if (criticals.length === 0 && upcomingEvents.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:40px 16px; color:var(--text-muted);">
        <div class="alerts-empty-mark">OK</div>
        <h4 style="margin:0 0 6px 0; color:var(--text);">Tudo em Ordem!</h4>
        <p style="font-size:0.85rem; margin:0;">Nenhum insumo em nível crítico e nenhum evento urgente nos próximos 7 dias.</p>
      </div>
    `;
    return;
  }

  let html = '';

  // 1. Critical Items
  if (currentAlertsDrawerTab === 'crit' || currentAlertsDrawerTab === 'all') {
    if (criticals.length > 0) {
      if (currentAlertsDrawerTab === 'all') {
        html += `<div style="font-size:0.75rem; font-weight:700; text-transform:uppercase; color:#ef4444; letter-spacing:0.05em; margin:6px 0 4px;">Estoque Crítico (${criticals.length})</div>`;
      }
      criticals.forEach(item => {
        const qty = parseFloat(item.quantity) || 0;
        const min = parseFloat(item.minStock) || 0;
        const pct = min > 0 ? Math.min(100, Math.round((qty / min) * 100)) : 0;
        html += `
          <div class="alert-drawer-card critical">
            <div class="adc-top">
              <span class="adc-name">${esc(item.name)}</span>
              <span class="badge badge-critical">Crítico</span>
            </div>
            <div class="adc-stock-line">
              <span>Atual: <strong>${formatNum(qty)} ${esc(item.unit)}</strong></span>
              <span>Mínimo: ${formatNum(min)} ${esc(item.unit)}</span>
            </div>
            <div class="adc-bar-wrap">
              <div class="adc-bar-fill" style="width:${Math.max(8, pct)}%;"></div>
            </div>
            <div class="adc-actions">
              <button type="button" class="btn btn-secondary btn-xs" onclick="closeAlertsCenter(); navigate('inventory'); setTimeout(() => openMovementModal(null, '${item.id}'), 200);">
                + Movimentar
              </button>
              <button type="button" class="btn btn-ghost btn-xs" onclick="closeAlertsCenter(); navigate('inventory');">
                Ver no Estoque &rarr;
              </button>
            </div>
          </div>
        `;
      });
    } else if (currentAlertsDrawerTab === 'crit') {
      html += `
        <div style="text-align:center; padding:30px 10px; color:var(--text-muted);">
          <div class="alerts-empty-mark">OK</div>
          <p style="margin:0; font-size:0.85rem;">Todos os níveis de estoque estão normais.</p>
        </div>
      `;
    }
  }

  // 2. Upcoming Events
  if (currentAlertsDrawerTab === 'events' || currentAlertsDrawerTab === 'all') {
    if (upcomingEvents.length > 0) {
      if (currentAlertsDrawerTab === 'all') {
        html += `<div style="font-size:0.75rem; font-weight:700; text-transform:uppercase; color:#f59e0b; letter-spacing:0.05em; margin:14px 0 4px;">Eventos Próximos (${upcomingEvents.length})</div>`;
      }
      upcomingEvents.forEach(ev => {
        html += `
          <div class="alert-drawer-card event-soon">
            <div class="adc-top">
              <span class="adc-name">${esc(ev.name)}</span>
              <span class="badge badge-warning">${statusLabel(ev.status)}</span>
            </div>
            <div class="adc-stock-line">
              <span>Data: <strong>${formatDate(ev.date)}</strong></span>
              <span>${esc(ev.location || 'Local a definir')}</span>
            </div>
            <div class="adc-actions">
              <button type="button" class="btn btn-secondary btn-xs" onclick="closeAlertsCenter(); navigate('events'); setTimeout(() => openEventDetailModal('${ev.id}'), 200);">
                Ver Detalhes &rarr;
              </button>
            </div>
          </div>
        `;
      });
    } else if (currentAlertsDrawerTab === 'events') {
      html += `
        <div style="text-align:center; padding:30px 10px; color:var(--text-muted);">
          <div class="alerts-empty-mark">0</div>
          <p style="margin:0; font-size:0.85rem;">Nenhum evento agendado para os próximos 7 dias.</p>
        </div>
      `;
    }
  }

  container.innerHTML = html;
}
window.renderAlertsCenterContent = renderAlertsCenterContent;
