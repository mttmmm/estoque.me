export const PERIOD_COLUMNS = [
  { id: 'today', title: 'Hoje' },
  { id: 'tomorrow', title: 'Amanhã' },
  { id: 'this_week', title: 'Esta semana' },
  { id: 'next_week', title: 'Próxima semana' },
  { id: 'later', title: 'Mais tarde' },
  { id: 'no_date', title: 'Sem data' },
  { id: 'closed', title: 'Encerrados' }
];

export const CUSTOM_COLUMN_COLORS = [
  '#C48F65',
  '#4F8A70',
  '#C4A33F',
  '#6F68A8',
  '#B65C5C',
  '#3F7F9B',
  '#8A6A55',
  '#68717A',
  '#B06F91',
  '#568B8B'
];

export const CUSTOM_AGENDA_SIZE = {
  minWidth: 280,
  maxWidth: 720,
  minHeight: 360,
  maxHeight: 900,
  defaultWidth: 320,
  defaultHeight: 560
};

export const DEFAULT_CUSTOM_COLUMNS = [
  {
    id: 'events',
    title: 'Eventos',
    color: CUSTOM_COLUMN_COLORS[0],
    width: CUSTOM_AGENDA_SIZE.defaultWidth,
    height: CUSTOM_AGENDA_SIZE.defaultHeight,
    archived: false,
    order: 0
  }
];

export function clampAgendaDimension(value, min, max, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, Math.round(numeric)));
}

export function normalizeCustomColumns(columns) {
  const normalized = (Array.isArray(columns) ? columns : [])
    .filter(column => column && typeof column.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(column.id))
    .map((column, index) => ({
      id: column.id,
      title: String(column.title || 'Sem título').trim().slice(0, 80) || 'Sem título',
      color: CUSTOM_COLUMN_COLORS.includes(column.color) ? column.color : CUSTOM_COLUMN_COLORS[0],
      width: clampAgendaDimension(
        column.width,
        CUSTOM_AGENDA_SIZE.minWidth,
        CUSTOM_AGENDA_SIZE.maxWidth,
        CUSTOM_AGENDA_SIZE.defaultWidth
      ),
      height: clampAgendaDimension(
        column.height,
        CUSTOM_AGENDA_SIZE.minHeight,
        CUSTOM_AGENDA_SIZE.maxHeight,
        CUSTOM_AGENDA_SIZE.defaultHeight
      ),
      archived: column.archived === true,
      order: Number.isFinite(Number(column.order)) ? Number(column.order) : index
    }))
    .sort((a, b) => a.order - b.order)
    .map((column, index) => ({ ...column, order: index }));

  return normalized.length ? normalized : DEFAULT_CUSTOM_COLUMNS.map(column => ({ ...column }));
}

export function customColumnIdForEvent(event, columns) {
  const normalized = normalizeCustomColumns(columns);
  return normalized.some(column => column.id === event?.boardColumn)
    ? event.boardColumn
    : (normalized.find(column => !column.archived) || normalized[0]).id;
}

export function activeCustomColumns(columns) {
  return normalizeCustomColumns(columns).filter(column => !column.archived);
}

export function setCustomColumnPosition(columns, columnId, targetIndex) {
  const normalized = normalizeCustomColumns(columns);
  const currentIndex = normalized.findIndex(column => column.id === columnId);
  if (currentIndex < 0) return normalized;
  const [column] = normalized.splice(currentIndex, 1);
  const nextIndex = Math.max(0, Math.min(Number(targetIndex) || 0, normalized.length));
  normalized.splice(nextIndex, 0, column);
  return normalized.map((item, order) => ({ ...item, order }));
}

export function moveCustomColumn(columns, columnId, direction) {
  const normalized = normalizeCustomColumns(columns);
  const index = normalized.findIndex(column => column.id === columnId);
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= normalized.length) return normalized;
  return setCustomColumnPosition(normalized, columnId, targetIndex);
}

export function toDateKey(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDateKey(value) {
  if (!value || typeof value !== 'string') return null;
  const parts = value.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function addDays(date, amount) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + amount);
  return d;
}

export function startOfWeek(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + offset);
  return d;
}

export function endOfWeek(date) {
  return addDays(startOfWeek(date), 6);
}

export function groupEventByPeriod(event, now = new Date()) {
  if (event?.status === 'closed') return 'closed';
  const eventDate = parseDateKey(event?.date);
  if (!eventDate) return 'no_date';

  const today = parseDateKey(toDateKey(now));
  const tomorrow = addDays(today, 1);
  const thisWeekEnd = addDays(today, 7);
  const nextWeekStart = addDays(today, 8);
  const nextWeekEnd = addDays(today, 14);

  const eventKey = toDateKey(eventDate);
  if (eventKey === toDateKey(today)) return 'today';
  if (eventKey === toDateKey(tomorrow)) return 'tomorrow';
  if (eventDate > tomorrow && eventDate <= thisWeekEnd) return 'this_week';
  if (eventDate >= nextWeekStart && eventDate <= nextWeekEnd) return 'next_week';
  return 'later';
}

export function monthKeyFromDate(value) {
  const date = parseDateKey(value);
  if (!date) return 'no_date';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(monthKey, locale = 'pt-BR') {
  if (monthKey === 'no_date') return 'Sem data';
  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(year, month - 1, 1);
  const label = date.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function getMonthColumns(events, locale = 'pt-BR') {
  const keys = [...new Set((events || []).map(ev => monthKeyFromDate(ev.date)).filter(key => key !== 'no_date'))];
  keys.sort();
  const cols = keys.map(key => ({ id: key, title: monthLabel(key, locale) }));
  if ((events || []).some(ev => !parseDateKey(ev.date))) cols.push({ id: 'no_date', title: 'Sem data' });
  return cols.length ? cols : [{ id: monthKeyFromDate(toDateKey(new Date())), title: monthLabel(monthKeyFromDate(toDateKey(new Date())), locale) }];
}

export function dateForPeriodColumn(columnId, now = new Date()) {
  const today = parseDateKey(toDateKey(now));
  if (columnId === 'today') return toDateKey(today);
  if (columnId === 'tomorrow') return toDateKey(addDays(today, 1));
  if (columnId === 'this_week') return toDateKey(addDays(today, 2));
  if (columnId === 'next_week') return toDateKey(addDays(today, 8));
  if (columnId === 'later') return toDateKey(addDays(today, 15));
  if (columnId === 'no_date') return '';
  if (columnId === 'closed') return null;
  return null;
}

export function sortBoardEventsByField(a, b, orderField = 'boardOrder') {
  const orderA = Number.isFinite(Number(a?.[orderField])) ? Number(a[orderField]) : Number.MAX_SAFE_INTEGER;
  const orderB = Number.isFinite(Number(b?.[orderField])) ? Number(b[orderField]) : Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) return orderA - orderB;
  const dateCompare = String(a?.date || '').localeCompare(String(b?.date || ''));
  if (dateCompare) return dateCompare;
  return String(a?.name || '').localeCompare(String(b?.name || ''), 'pt-BR');
}

export function sortBoardEvents(a, b) {
  return sortBoardEventsByField(a, b, 'boardOrder');
}
