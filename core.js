'use strict';

/* Shared state, formatting and the pieces every screen uses. */

const MONTHS_SHOWN = 6;
const MS_PER_DAY = 86400000;
const TABS = [
  { id: 'today', label: 'Today', icon: 'pie' },
  { id: 'activity', label: 'Activity', icon: 'list' },
  { id: 'plan', label: 'Plan', icon: 'target' },
  { id: 'advisor', label: 'Advisor', icon: 'chat' },
];

let state = null;
let paintedTab = null;
const hashTab = window.location.hash.slice(1);
const view = {
  tab: TABS.some((t) => t.id === hashTab) ? hashTab : 'today',
  month: monthKey(todayStr()),
  filter: 'all',
  query: '',
  category: null,
};
const appEl = document.getElementById('app');

/* ---------- Formatting ---------- */

const currency = () => CURRENCIES[state ? state.currency : 'KWD'];
const formatNumber = (n, decimals) => Math.abs(n).toLocaleString('en-US', {
  minimumFractionDigits: decimals, maximumFractionDigits: decimals,
});
const money = (n) => `${n < 0 ? '−' : ''}${currency().symbol} ${formatNumber(n, currency().decimals)}`;
function moneyRound(n) {
  const rounded = Math.round(n);
  return `${rounded < 0 ? '−' : ''}${currency().symbol} ${formatNumber(rounded, 0)}`;
}
const roundMoney = (n) => {
  const factor = 10 ** currency().decimals;
  return Math.round(n * factor) / factor;
};
const parseDate = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const monthName = (key, style = 'long') => parseDate(`${key}-01`).toLocaleDateString('en-GB', { month: style });
const monthTitle = (key) => parseDate(`${key}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const monthShortTitle = (key) => `${monthName(key, 'short')} ${key.slice(0, 4)}`;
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
  if (type === 'saving') return 'var(--pos)';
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
  const saved = sumOf(list, 'saving');
  const isCurrent = key === currentMonth();
  const days = isCurrent ? new Date().getDate() : daysInMonth(key);
  return { key, list, income, spent, saved, net: income - spent, isCurrent, days };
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

function planFor(m) {
  const nowKey = currentMonth();
  const commitments = monthCommitments({ bills: state.bills, debts: state.debts, goals: state.goals, monthEntries: m.list, nowKey });
  const daysLeft = daysInMonth(nowKey) - new Date().getDate() + 1;
  return { commitments, daysLeft, ...safeToSpend(cashAvailable(state.cash, state.transactions), commitments, daysLeft) };
}

function limitsOver(m) {
  return breakdown(m.list, 'expense')
    .filter((part) => state.limits[part.name] != null && part.amount > state.limits[part.name])
    .map((part) => ({ name: part.name, over: part.amount - state.limits[part.name] }));
}

function staleDays() {
  const dates = state.transactions.map((t) => t.date);
  if (state.lastImport) dates.push(state.lastImport.date);
  if (!dates.length) return null;
  const latest = dates.reduce((max, d) => (d > max ? d : max));
  return Math.max(0, Math.round((parseDate(todayStr()) - parseDate(latest)) / MS_PER_DAY));
}

function guidanceFor(m, plan) {
  /* Without the spendable amount every figure below would be made up, so ask for it instead. */
  if (hasPending(['cash'])) {
    return { level: 'info', title: 'Add what you can spend right now', detail: 'Safe to spend cannot be worked out without it. It is under Numbers to add.', steps: [] };
  }
  const today = todayStr();
  const dayOfMonth = new Date().getDate();
  const fixedCostIds = new Set(plan.commitments.map((c) => c.paidBy).filter(Boolean));
  const isEveryday = (t) => t.type === 'expense' && t.date === today && !fixedCostIds.has(t.id) && !t.billId && !t.debtId;
  return guidance({
    profile: state.profile,
    fmt: moneyRound,
    dayOfMonth,
    daysLeft: plan.daysLeft,
    nextMonthName: monthName(shiftMonth(currentMonth(), 1)),
    plan,
    todaySpent: state.transactions.reduce((total, t) => (isEveryday(t) ? total + t.amount : total), 0),
    incomeThisMonth: m.income,
    owedTotal: state.debts.reduce((total, d) => total + d.remaining, 0),
    limitsOver: limitsOver(m),
    overdue: plan.commitments.filter((c) => c.kind === 'bill' && c.day != null && !c.isPaid && Math.min(c.day, daysInMonth(m.key)) < dayOfMonth),
    staleDays: staleDays(),
  });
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
    view.month !== currentMonth() && h('button', { class: 'pill soft', onclick: () => go({ month: currentMonth(), category: null }) }, 'This month'));
}

const sectionHead = (title, aside) => h('div', { class: 'section' }, h('h2', {}, title), aside && h('span', {}, aside));

const addCell = (label, onclick) => h('button', { class: 'cell action plain', onclick },
  h('span', { class: 'cell-body' }, h('p', { class: 'cell-title' }, label)),
  icon('plus', 20));

function tabBar() {
  return h('nav', { class: 'tabbar', 'aria-label': 'Sections' },
    h('div', { class: 'tabs' }, TABS.map((tab) => h('button', {
      class: 'tab',
      'aria-current': view.tab === tab.id ? 'page' : null,
      onclick: () => go({ tab: tab.id }),
    }, icon(tab.icon, 23), tab.label))),
    h('button', { class: 'fab', 'aria-label': 'Add entry', onclick: () => openTx() }, icon('plus', 26)));
}

/* ---------- Paint and save ---------- */

const SCREENS = {};

function render() {
  if (!state || !state.profile) return;
  const isNewTab = paintedTab !== view.tab;
  appEl.className = `shell tab-${view.tab}`;
  appEl.replaceChildren(
    h('main', { class: isNewTab ? 'screen' : '' }, SCREENS[view.tab]()),
    tabBar());
  if (isNewTab) {
    if (paintedTab) window.scrollTo({ top: 0 });
    window.history.replaceState(null, '', `#${view.tab}`);
    paintedTab = view.tab;
  }
  if (view.tab === 'advisor') afterAdvisorPaint();
}

function commit(next, { silent = false } = {}) {
  state = next;
  Vault.save(state).then((isSaved) => {
    if (!isSaved) toast('Could not save. Storage is full or blocked.');
  });
  if (!silent) render();
}

const App = {
  get state() { return state; },
  set state(next) { state = next; },
  view,
  commit,
  currency,
  money,
  glyph,
};
