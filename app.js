'use strict';

const MONTHS_SHOWN = 6;
const TABS = [
  { id: 'summary', label: 'Summary', icon: 'pie' },
  { id: 'activity', label: 'Activity', icon: 'list' },
  { id: 'worth', label: 'Net worth', icon: 'bank' },
];

let state = loadState();
let paintedTab = null;
const hashTab = window.location.hash.slice(1);
const view = {
  tab: TABS.some((t) => t.id === hashTab) ? hashTab : 'summary',
  month: monthKey(todayStr()),
  filter: 'all',
  query: '',
  category: null,
};
const appEl = document.getElementById('app');

/* ---------- Formatting ---------- */

const currency = () => CURRENCIES[state.currency];
const formatNumber = (n, decimals) => Math.abs(n).toLocaleString('en-US', {
  minimumFractionDigits: decimals, maximumFractionDigits: decimals,
});
const money = (n) => `${n < 0 ? '−' : ''}${currency().symbol} ${formatNumber(n, currency().decimals)}`;
function moneyRound(n) {
  const rounded = Math.round(n);
  return `${rounded < 0 ? '−' : ''}${currency().symbol} ${formatNumber(rounded, 0)}`;
}
const parseDate = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const monthName = (key, style = 'long') => parseDate(`${key}-01`).toLocaleDateString('en-GB', { month: style });
const monthTitle = (key) => parseDate(`${key}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const currentMonth = () => monthKey(todayStr());

function figure(n) {
  const [whole, cents] = formatNumber(n, currency().decimals).split('.');
  return h('p', { class: `figure${n < 0 ? ' is-neg' : ''}`, 'aria-label': money(n) },
    h('span', { class: 'unit' }, (n < 0 ? '−' : '') + currency().symbol),
    whole,
    cents && h('span', { class: 'cents' }, `.${cents}`));
}

/* ---------- Numbers ---------- */

const entriesIn = (key) => state.transactions.filter((t) => t.date.startsWith(key));
const sumOf = (list, type) => list.reduce((total, t) => (t.type === type ? total + t.amount : total), 0);

function breakdown(list, type) {
  const totals = new Map();
  for (const t of list) {
    if (t.type === type) totals.set(t.category, (totals.get(t.category) || 0) + t.amount);
  }
  return [...totals].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
}

function colorFor(type, name) {
  if (type === 'income') {
    const i = state.sources.indexOf(name);
    return `var(--s${i < 0 ? 4 : Math.min(i, 4)})`;
  }
  const i = state.categories.indexOf(name);
  return `var(--c${i < 0 ? 10 : i % 11})`;
}

const glyph = (type, name) => h('span', { class: 'glyph', style: `background:${colorFor(type, name)}` }, icon(iconNameFor(type, name), 20));

function metrics(key) {
  const list = entriesIn(key);
  const income = sumOf(list, 'income');
  const spent = sumOf(list, 'expense');
  const isCurrent = key === currentMonth();
  const days = isCurrent ? new Date().getDate() : daysInMonth(key);
  return { key, list, income, spent, net: income - spent, isCurrent, days };
}

/* Spending added up day by day: [day 1 total, day 1+2 total, ...] */
function runningSpend(m, upToDay) {
  const perDay = new Array(upToDay).fill(0);
  for (const t of m.list) {
    const day = Number(t.date.slice(8));
    if (t.type === 'expense' && day <= upToDay) perDay[day - 1] += t.amount;
  }
  let total = 0;
  return perDay.map((amount) => { total += amount; return total; });
}

/* ---------- Shared pieces ---------- */

function go(changes) {
  Object.assign(view, changes);
  render();
}

function navBar(title) {
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return h('header', { class: 'nav' },
    h('div', {},
      h('p', { class: 'nav-date' }, today),
      h('h1', { class: 'nav-title' }, title)),
    h('div', { class: 'nav-actions' },
      h('button', { class: 'circle', 'aria-label': 'Upload statement', onclick: startStatementUpload }, icon('upload')),
      h('button', { class: 'circle', 'aria-label': 'Settings', onclick: openSettings }, icon('dots'))));
}

function monthBar() {
  return h('div', { class: 'monthbar' },
    h('nav', { class: 'month-pick', 'aria-label': 'Choose month' },
      h('button', { 'aria-label': 'Previous month', onclick: () => go({ month: shiftMonth(view.month, -1), category: null }) }, icon('back', 18)),
      h('span', { class: 'month-name', 'aria-live': 'polite' }, monthTitle(view.month)),
      h('button', { 'aria-label': 'Next month', disabled: view.month >= currentMonth(),
        onclick: () => go({ month: shiftMonth(view.month, 1), category: null }) }, icon('chevron', 18))),
    view.month !== currentMonth() && h('button', { class: 'pill soft', onclick: () => go({ month: currentMonth(), category: null }) }, 'Today'));
}

const sectionHead = (title, aside) => h('div', { class: 'section' }, h('h2', {}, title), aside && h('span', {}, aside));

function tabBar() {
  return h('nav', { class: 'tabbar', 'aria-label': 'Sections' },
    h('div', { class: 'tabs' }, TABS.map((tab) => h('button', {
      class: 'tab',
      'aria-current': view.tab === tab.id ? 'page' : null,
      onclick: () => go({ tab: tab.id }),
    }, icon(tab.icon, 23), tab.label))),
    h('button', { class: 'fab', 'aria-label': 'Add entry', onclick: () => openTx() }, icon('plus', 26)));
}

/* ---------- Summary ---------- */

function insight(m) {
  if (!m.list.length) return h('p', { class: 'insight' }, 'Nothing here yet. Upload a statement or press + to add an entry.');
  const perDay = m.spent / m.days;
  const prev = metrics(shiftMonth(m.key, -1));
  const prevPerDay = prev.spent / prev.days;
  const parts = [m.isCurrent ? 'You spend about ' : 'You spent about ', h('b', {}, moneyRound(perDay)), ' a day'];
  const change = prevPerDay > 0 ? Math.round((perDay / prevPerDay - 1) * 100) : 0;
  if (change !== 0) {
    parts.push(', ', h('b', {}, `${Math.abs(change)}% ${change < 0 ? 'less' : 'more'}`), ` than in ${monthName(prev.key)}`);
  }
  parts.push('.');
  return h('p', { class: 'insight' }, parts);
}

const stat = (label, value, tone = '') => h('div', {},
  h('p', { class: 'stat-label' }, label),
  h('p', { class: `stat-value ${tone}` }, value));

function planFor(m) {
  const commitments = monthCommitments(state.bills, state.debts, m.list.filter((t) => t.type === 'expense'));
  const daysLeft = daysInMonth(m.key) - new Date().getDate() + 1;
  return { commitments, daysLeft, ...safeToSpend(m.income, m.spent, commitments, daysLeft) };
}

function safeInsight(plan) {
  const days = `${plan.daysLeft} ${plan.daysLeft === 1 ? 'day' : 'days'}`;
  if (plan.safe < 0) {
    return h('p', { class: 'insight' }, 'You are ', h('b', {}, `${moneyRound(-plan.safe)} over`),
      plan.upcoming > 0 ? ` once the ${moneyRound(plan.upcoming)} still to pay is counted.` : ' this month.');
  }
  return h('p', { class: 'insight' }, 'About ', h('b', {}, `${moneyRound(plan.perDay)} a day`), ` for the next ${days}`,
    plan.upcoming > 0 ? [', after keeping ', h('b', {}, moneyRound(plan.upcoming)), ' aside for bills.'] : '.');
}

function heroCard(m, plan) {
  const prev = metrics(shiftMonth(m.key, -1));
  const slots = Math.max(daysInMonth(m.key), daysInMonth(prev.key));
  const savedRate = m.income > 0 ? Math.round((m.net / m.income) * 100) : null;
  const hasChart = m.spent > 0 || prev.spent > 0;
  return h('section', { class: 'card hero', 'aria-labelledby': 'hero-title' },
    h('h2', { class: 'label', id: 'hero-title' }, plan ? 'Safe to spend' : `Left over in ${monthName(m.key)}`),
    figure(plan ? plan.safe : m.net),
    plan && m.list.length ? safeInsight(plan) : insight(m),
    hasChart && [
      paceChart([
        { values: runningSpend(m, m.days), className: 'now' },
        { values: runningSpend(prev, daysInMonth(prev.key)), className: 'before' },
      ], slots, `Spending so far in ${monthName(m.key)} compared with ${monthName(prev.key)}`),
      h('div', { class: 'pace-key' },
        h('span', {}, h('i', {}), `Spent in ${monthName(m.key)}`),
        h('span', {}, h('i', { class: 'before' }), monthName(prev.key))),
    ],
    h('div', { class: 'stats' },
      stat('Income', moneyRound(m.income)),
      stat('Spent', moneyRound(m.spent)),
      plan ? stat('Still to pay', moneyRound(plan.upcoming))
        : stat('Saved', savedRate == null ? '—' : `${savedRate}%`, savedRate > 0 ? 'pos' : '')));
}

/* ---------- Coming up ---------- */

function dueText(c) {
  if (c.day == null) return 'Debt payment';
  const day = Math.min(c.day, daysInMonth(currentMonth()));
  const gap = day - new Date().getDate();
  if (gap < 0) return 'Overdue';
  if (gap === 0) return 'Due today';
  if (gap === 1) return 'Due tomorrow';
  return `Due ${day} ${monthName(currentMonth(), 'short')}`;
}

function commitmentCell(c) {
  const open = () => {
    if (c.kind === 'bill') openBill(state.bills.find((b) => b.id === c.id), c.isPaid);
    else openPayment(state.debts.find((d) => d.id === c.id));
  };
  const isLate = !c.isPaid && dueText(c) === 'Overdue';
  return h('button', { class: `cell${c.isPaid ? ' is-done' : ''}`, onclick: c.kind === 'debt' && c.isPaid ? null : open,
    'aria-label': `${c.name}, ${money(c.amount)}, ${c.isPaid ? 'paid' : dueText(c)}` },
    glyph('expense', c.category),
    h('span', { class: 'cell-body' },
      h('p', { class: 'cell-title' }, c.name),
      h('p', { class: `cell-sub${isLate ? ' late' : ''}` }, c.isPaid ? 'Paid' : dueText(c))),
    h('span', { class: 'cell-value' }, money(c.amount)),
    c.isPaid ? h('span', { class: 'tick' }, icon('check', 18)) : h('span', { class: 'chev' }, icon('chevron', 18)));
}

function comingUp(plan) {
  const sorted = [...plan.commitments].sort((a, b) => Number(a.isPaid) - Number(b.isPaid));
  return [
    sectionHead('Coming up', plan.upcoming > 0 ? `${moneyRound(plan.upcoming)} to pay` : plan.commitments.length ? 'All paid' : null),
    h('div', { class: 'group' },
      sorted.map(commitmentCell),
      addCell('Add a monthly bill', () => openBill())),
  ];
}

function uploadCell() {
  const last = state.lastImport;
  const when = last && last.date === todayStr() ? 'today' : last ? parseDate(last.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null;
  return h('div', { class: 'group gap' },
    h('button', { class: 'cell action', onclick: startStatementUpload },
      h('span', { class: 'glyph ink' }, icon('upload', 20)),
      h('span', { class: 'cell-body' },
        h('p', { class: 'cell-title' }, 'Upload statement'),
        h('p', { class: 'cell-sub' }, when ? `Last upload ${when} · ${last.count} added` : 'PDF, Excel or CSV from your bank')),
      h('span', { class: 'chev' }, icon('chevron', 18))));
}

function shareCell(type, part, total, biggest, onPick) {
  const limit = type === 'expense' ? state.limits[part.name] : null;
  const isOver = limit != null && part.amount > limit;
  const share = total > 0 ? `${Math.round((part.amount / total) * 100)}%` : '0%';
  const aside = limit == null ? share : isOver ? `${moneyRound(part.amount - limit)} over` : `of ${formatNumber(limit, 0)}`;
  const inner = [
    glyph(type, part.name),
    h('span', { class: 'cell-body' },
      h('p', { class: 'cell-title' }, part.name),
      progressBar(limit != null ? part.amount / limit : part.amount / biggest, `slim${isOver ? ' over' : ''}`)),
    h('span', { class: 'cell-value' }, moneyRound(part.amount), h('small', { class: isOver ? 'late' : '' }, aside)),
  ];
  if (!onPick) return h('div', { class: 'cell' }, inner);
  return h('button', { class: 'cell', 'aria-label': `${part.name}, ${moneyRound(part.amount)}. Show entries`, onclick: () => onPick(part.name) },
    inner, h('span', { class: 'chev' }, icon('chevron', 18)));
}

function shareGroup(m, type, total, emptyText, onPick) {
  const spentParts = breakdown(m.list, type);
  const untouched = type === 'expense'
    ? Object.keys(state.limits).filter((name) => !spentParts.some((p) => p.name === name)).map((name) => ({ name, amount: 0 }))
    : [];
  const parts = [...spentParts, ...untouched];
  const limitsCell = type === 'expense' ? addCell(Object.keys(state.limits).length ? 'Change monthly limits' : 'Set monthly limits', openLimits) : null;
  if (!parts.length) return h('div', { class: 'group' }, h('div', { class: 'cell plain' }, h('p', { class: 'empty' }, emptyText)), limitsCell);
  const biggest = Math.max(parts[0].amount, 1);
  return h('div', { class: 'group' }, parts.map((part) => shareCell(type, part, total, biggest, onPick)), limitsCell);
}

function monthsCard() {
  const now = currentMonth();
  const end = view.month >= shiftMonth(now, -(MONTHS_SHOWN - 1)) ? now : view.month;
  const months = Array.from({ length: MONTHS_SHOWN }, (_, i) => metrics(shiftMonth(end, i - MONTHS_SHOWN + 1)));
  const peak = Math.max(1, ...months.flatMap((m) => [m.income, m.spent]));
  return h('div', { class: 'card' },
    h('div', { class: 'legend' },
      h('span', {}, h('i', { style: 'background:var(--pos)' }), 'Money in'),
      h('span', {}, h('i', { style: 'background:var(--ink)' }), 'Money out')),
    h('div', { class: 'bars' }, months.map((m) => h('button', {
      class: `bar-col${m.key === view.month ? ' is-current' : ''}`,
      'aria-label': `${monthTitle(m.key)}: in ${moneyRound(m.income)}, out ${moneyRound(m.spent)}`,
      onclick: () => { go({ month: m.key, category: null }); window.scrollTo({ top: 0 }); },
    },
    h('span', { class: 'bar-pair' },
      h('span', { class: 'bar in', style: `height:${(m.income / peak) * 100}%` }),
      h('span', { class: 'bar out', style: `height:${(m.spent / peak) * 100}%` })),
    h('span', { class: 'bar-label' }, monthName(m.key, 'short'))))));
}

function sampleBanner() {
  return h('aside', { class: 'card banner' },
    h('p', {}, h('strong', {}, 'Sample numbers'), 'Made up, to show the look.'),
    h('button', { class: 'pill', onclick: startFresh }, 'Start mine'));
}

function summaryScreen() {
  const m = metrics(view.month);
  const showCategory = (name) => { go({ tab: 'activity', category: name, filter: 'all', query: '' }); };
  const plan = m.isCurrent ? planFor(m) : null;
  return [
    navBar('Summary'),
    monthBar(),
    state.isSample && sampleBanner(),
    heroCard(m, plan),
    uploadCell(),
    plan && comingUp(plan),
    sectionHead('Spending', moneyRound(m.spent)),
    shareGroup(m, 'expense', m.spent, 'No spending this month.', showCategory),
    sectionHead('Income', moneyRound(m.income)),
    shareGroup(m, 'income', m.income, 'No income this month.'),
    sectionHead('Six months'),
    monthsCard(),
  ];
}

/* ---------- Activity ---------- */

function dayLabel(dateStr) {
  if (dateStr === todayStr()) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (dateStr === toDateStr(yesterday)) return 'Yesterday';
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
  return h('button', { class: 'cell', onclick: () => openTx(t), 'aria-label': `Edit ${t.category} ${money(t.amount)}` },
    glyph(t.type, t.category),
    h('span', { class: 'cell-body' },
      h('p', { class: 'cell-title' }, t.category),
      t.note && h('p', { class: 'cell-sub' }, t.note)),
    h('span', { class: `cell-value${isIncome ? ' pos' : ''}` }, (isIncome ? '+' : '') + money(t.amount)));
}

function fillActivity(listEl) {
  const entries = visibleEntries();
  if (!entries.length) {
    listEl.replaceChildren(h('div', { class: 'card gap' }, h('p', { class: 'empty' }, 'Nothing to show here.')));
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

function activityScreen() {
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
}

/* ---------- Net worth ---------- */

function payoffText(debt) {
  if (debt.remaining <= 0) return 'Cleared';
  if (!(debt.monthly > 0)) return 'No monthly payment set';
  const monthsLeft = Math.ceil(debt.remaining / debt.monthly);
  const clearKey = shiftMonth(currentMonth(), monthsLeft);
  return `${moneyRound(debt.monthly)} a month · clear by ${monthName(clearKey, 'short')} ${clearKey.slice(0, 4)}`;
}

function debtBlock(debt) {
  const paid = debt.original > 0 ? 1 - debt.remaining / debt.original : 1;
  return h('div', { class: 'debt' },
    h('div', { class: 'debt-top' },
      h('div', { class: 'cell-body' },
        h('p', { class: 'cell-title' }, debt.name),
        debt.lender && h('p', { class: 'cell-sub' }, debt.lender)),
      h('span', { class: 'cell-value' }, money(debt.remaining))),
    progressBar(paid, 'slim good'),
    h('div', { class: 'debt-foot' },
      h('p', {}, `${Math.round(paid * 100)}% paid · ${payoffText(debt)}`),
      h('div', { class: 'debt-buttons' },
        h('button', { class: 'pill soft', onclick: () => openDebt(debt), 'aria-label': `Edit ${debt.name}` }, 'Edit'),
        debt.remaining > 0 && h('button', { class: 'pill', onclick: () => openPayment(debt), 'aria-label': `Pay ${debt.name}` }, 'Pay'))));
}

const addCell = (label, onclick) => h('button', { class: 'cell action plain', onclick },
  h('span', { class: 'cell-body' }, h('p', { class: 'cell-title' }, label)),
  icon('plus', 20));

function worthScreen() {
  const held = state.accounts.reduce((total, a) => total + a.balance, 0);
  const owed = state.debts.reduce((total, d) => total + d.remaining, 0);
  const monthly = state.debts.reduce((total, d) => (d.remaining > 0 ? total + d.monthly : total), 0);
  return [
    navBar('Net worth'),
    h('section', { class: 'card worth gap', 'aria-labelledby': 'worth-title' },
      h('h2', { class: 'label', id: 'worth-title' }, 'What you have, minus what you owe'),
      figure(held - owed),
      h('p', { class: 'worth-split' }, `${moneyRound(held)} held · ${moneyRound(owed)} owed`)),
    sectionHead('Accounts', moneyRound(held)),
    h('div', { class: 'group' },
      state.accounts.map((a) => h('button', { class: 'cell', onclick: () => openAccount(a), 'aria-label': `Update ${a.name}` },
        h('span', { class: 'glyph ink' }, icon('bank', 20)),
        h('span', { class: 'cell-body' }, h('p', { class: 'cell-title' }, a.name)),
        h('span', { class: `cell-value${a.balance < 0 ? ' neg' : ''}` }, money(a.balance)),
        h('span', { class: 'chev' }, icon('chevron', 18)))),
      addCell('Add account', () => openAccount())),
    sectionHead('Debts', monthly > 0 ? `${moneyRound(monthly)} a month` : null),
    h('div', { class: 'group' },
      state.debts.map(debtBlock),
      addCell('Add debt', () => openDebt())),
  ];
}

/* ---------- Paint and save ---------- */

const SCREENS = { summary: summaryScreen, activity: activityScreen, worth: worthScreen };

function render() {
  const isNewTab = paintedTab !== view.tab;
  appEl.replaceChildren(
    h('main', { class: isNewTab ? 'screen' : '' }, SCREENS[view.tab]()),
    tabBar());
  if (isNewTab) {
    if (paintedTab) window.scrollTo({ top: 0 });
    window.history.replaceState(null, '', `#${view.tab}`);
    paintedTab = view.tab;
  }
}

function commit(next) {
  state = next;
  if (!saveState(state)) toast('Could not save. Storage is full or blocked.');
  render();
}

const App = {
  get state() { return state; },
  view,
  commit,
  currency,
  money,
  glyph,
};

document.addEventListener('keydown', (event) => {
  const isTyping = /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName);
  if (event.key.toLowerCase() !== 'n' || isTyping || event.metaKey || event.ctrlKey || event.altKey) return;
  if (document.getElementById('sheet').open) return;
  event.preventDefault();
  openTx();
});
document.getElementById('sheet').addEventListener('click', (event) => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});

render();
