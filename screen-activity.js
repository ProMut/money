'use strict';

/* Activity: every entry, by day. */

function dayLabel(dateStr) {
  if (dateStr === todayStr()) return 'Today';
  if (dateStr === shiftDay(todayStr(), -1)) return 'Yesterday';
  return parseDate(dateStr).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

function visibleEntries() {
  const query = view.query.trim().toLowerCase();
  return entriesIn(view.month)
    .filter((t) => view.filter === 'all' || t.type === view.filter)
    .filter((t) => !view.category || (t.type === 'expense' && t.category === view.category))
    .filter((t) => !query || `${t.category} ${t.note || ''}`.toLowerCase().includes(query))
    .sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);
}

function entryCell(t) {
  const isIncome = t.type === 'income';
  const isSaving = t.type === 'saving';
  return h('button', { class: 'cell', onclick: () => (isSaving ? openSavingEntry(t) : openTx(t)), 'aria-label': `Edit ${t.category} ${money(t.amount)}` },
    glyph(t.type, t.category),
    h('span', { class: 'cell-body' },
      h('p', { class: 'cell-title' }, t.category),
      (t.note || isSaving) && h('p', { class: 'cell-sub' }, isSaving ? 'Moved to goal' : t.note)),
    h('span', { class: `cell-value${isIncome ? ' pos' : ''}` }, (isIncome ? '+' : '') + money(t.amount)));
}

function fillActivity(listEl) {
  const entries = visibleEntries();
  if (!entries.length) {
    listEl.replaceChildren(h('div', { class: 'card gap' }, h('p', { class: 'empty' }, 'Nothing here yet. Upload a statement or press + to add an entry.')));
    return;
  }
  const days = new Map();
  for (const t of entries) days.set(t.date, [...(days.get(t.date) || []), t]);
  listEl.replaceChildren(...[...days].flatMap(([date, list]) => {
    const spent = sumOf(list, 'expense');
    return [
      h('p', { class: 'day' }, h('span', {}, dayLabel(date)), spent > 0 && h('span', {}, money(spent))),
      h('div', { class: 'group' }, list.map(entryCell)),
    ];
  }));
}

SCREENS.activity = function activityScreen() {
  const listEl = h('div', {});
  const filters = [['all', 'All'], ['expense', 'Spending'], ['income', 'Income']];
  fillActivity(listEl);
  return [
    navBar('Activity'),
    monthBar(),
    h('div', { class: 'search-wrap' },
      icon('search', 18),
      h('input', { class: 'search', type: 'search', placeholder: 'Search', 'aria-label': 'Search entries', value: view.query,
        oninput: (event) => { view.query = event.target.value; fillActivity(listEl); } })),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Show' }, filters.map(([value, label]) => h('button', {
      'aria-pressed': String(view.filter === value),
      onclick: () => go({ filter: value }),
    }, label))),
    view.category && h('button', { class: 'chip', onclick: () => go({ category: null }),
      'aria-label': `Stop showing only ${view.category}` }, view.category, ' ✕'),
    listEl,
  ];
};
