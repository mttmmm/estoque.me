import assert from 'node:assert/strict';
import {
  activeCustomColumns,
  clampAgendaDimension,
  CUSTOM_AGENDA_SIZE,
  customColumnIdForEvent,
  dateForPeriodColumn,
  getMonthColumns,
  groupEventByPeriod,
  moveCustomColumn,
  monthKeyFromDate,
  normalizeCustomColumns,
  parseDateKey,
  setCustomColumnPosition,
  sortBoardEvents,
  sortBoardEventsByField,
  toDateKey
} from '../event-board-utils.js';

const now = new Date(2026, 8, 20); // 2026-09-20

assert.equal(toDateKey(now), '2026-09-20');
assert.equal(toDateKey(parseDateKey('2026-09-21')), '2026-09-21');

assert.equal(groupEventByPeriod({ date: '2026-09-20' }, now), 'today');
assert.equal(groupEventByPeriod({ date: '2026-09-21' }, now), 'tomorrow');
assert.equal(groupEventByPeriod({ date: '2026-09-23' }, now), 'this_week');
assert.equal(groupEventByPeriod({ date: '2026-09-28' }, now), 'next_week');
assert.equal(groupEventByPeriod({ date: '2026-10-15' }, now), 'later');
assert.equal(groupEventByPeriod({ date: '' }, now), 'no_date');
assert.equal(groupEventByPeriod({ date: '2026-01-01', status: 'closed' }, now), 'closed');
assert.equal(groupEventByPeriod({ date: '', status: 'closed' }, now), 'closed');

assert.equal(dateForPeriodColumn('today', now), '2026-09-20');
assert.equal(dateForPeriodColumn('tomorrow', now), '2026-09-21');
assert.equal(dateForPeriodColumn('no_date', now), '');
assert.equal(dateForPeriodColumn('closed', now), null);

assert.equal(monthKeyFromDate('2026-08-15'), '2026-08');
assert.deepEqual(
  getMonthColumns([
    { date: '2026-10-01' },
    { date: '2026-08-01' },
    { date: '2026-09-01' },
    { date: '' }
  ]).map(col => col.id),
  ['2026-08', '2026-09', '2026-10', 'no_date']
);

const ordered = [
  { name: 'B', date: '2026-09-20', boardOrder: 2 },
  { name: 'A', date: '2026-09-20', boardOrder: 1 },
  { name: 'C', date: '2026-09-19' }
].sort(sortBoardEvents);
assert.deepEqual(ordered.map(ev => ev.name), ['A', 'B', 'C']);
assert.deepEqual(
  [
    { name: 'Primeiro no período', periodBoardOrder: 0 },
    { name: 'Primeiro no quadro', boardOrder: 0, periodBoardOrder: 1 }
  ].sort((a, b) => sortBoardEventsByField(a, b, 'periodBoardOrder')).map(event => event.name),
  ['Primeiro no período', 'Primeiro no quadro']
);

const customColumns = normalizeCustomColumns([
  { id: 'minas', title: 'Agenda Minas Gerais', color: '#4F8A70', order: 1 },
  { id: 'brasilia', title: 'Brasília', color: '#C4A33F', order: 0 }
]);
assert.deepEqual(customColumns.map(column => column.id), ['brasilia', 'minas']);
assert.equal(customColumnIdForEvent({ boardColumn: 'minas' }, customColumns), 'minas');
assert.equal(customColumnIdForEvent({ boardColumn: 'missing' }, customColumns), 'brasilia');
assert.deepEqual(moveCustomColumn(customColumns, 'minas', -1).map(column => column.id), ['minas', 'brasilia']);
assert.equal(customColumns[0].width, CUSTOM_AGENDA_SIZE.defaultWidth);
assert.equal(customColumns[0].height, CUSTOM_AGENDA_SIZE.defaultHeight);
assert.equal(clampAgendaDimension(100, 280, 720, 320), 280);
assert.equal(clampAgendaDimension(900, 280, 720, 320), 720);

const archivedColumns = normalizeCustomColumns([
  { id: 'active', title: 'Ativa', archived: false, order: 0 },
  { id: 'archived', title: 'Arquivada', archived: true, order: 1 }
]);
assert.deepEqual(activeCustomColumns(archivedColumns).map(column => column.id), ['active']);
assert.equal(customColumnIdForEvent({ boardColumn: 'archived' }, archivedColumns), 'archived');
assert.deepEqual(
  setCustomColumnPosition([...customColumns, { id: 'goias', title: 'Goiás', order: 2 }], 'goias', 0).map(column => column.id),
  ['goias', 'brasilia', 'minas']
);

console.log('event-board-utils tests passed');
