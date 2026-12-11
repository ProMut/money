'use strict';

const LEGACY_KEY = 'money.dashboard.v1';
const DEBT_CATEGORY = 'Debt payments';
const POCKET_CATEGORY = 'Business from my pocket';
const MAX_TEXT = 60;
const ENTRY_TYPES = ['expense', 'income', 'saving'];
const PENDING_KINDS = ['income', 'slow', 'cash', 'bill', 'debt', 'goal', 'cap'];

const CURRENCIES = {
  KWD: { symbol: 'KD', decimals: 3, name: 'Kuwaiti dinar' },
  USD: { symbol: '$', decimals: 2, name: 'US dollar' },
  SAR: { symbol: 'SAR', decimals: 2, name: 'Saudi riyal' },
  AED: { symbol: 'AED', decimals: 2, name: 'UAE dirham' },
  EUR: { symbol: '€', decimals: 2, name: 'Euro' },
  GBP: { symbol: '£', decimals: 2, name: 'British pound' },
};

const DEFAULT_CATEGORIES = [
  'Housing', 'Groceries', 'Dining out', 'Transport', 'Shopping',
  'Bills & subscriptions', 'Health', 'Family', 'Travel', DEBT_CATEGORY, 'Other',
];
const DEFAULT_SOURCES = ['Salary', 'Commissions and deals', 'Client work', 'Business income', 'Other income'];

const pad = (n) => String(n).padStart(2, '0');
const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => toDateStr(new Date());
const monthKey = (dateStr) => dateStr.slice(0, 7);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function shiftMonth(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function shiftDay(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return toDateStr(new Date(y, m - 1, d + delta));
}

function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/*
 * profile: the owner's sign-up answers (see onboarding.js)
 * cash: spendable money at a known moment; entries dated after cash.date move it
 * goals: [{ id, name, target, saved, due: 'YYYY-MM' }]
 * pending: numbers the owner skipped at sign-up and still has to add (see pending.js)
 * ai: { key, model, chat: [{ role, content }] }
 */
function emptyState(currency = 'KWD') {
  return {
    version: 2,
    currency,
    profile: null,
    categories: [...DEFAULT_CATEGORIES],
    sources: [...DEFAULT_SOURCES],
    transactions: [],
    accounts: [],
    debts: [],
    bills: [],
    limits: {},
    goals: [],
    cash: { amount: 0, date: '2000-01-01' },
    rules: {},
    pending: [],
    review: null,
    lastImport: null,
    ai: { key: '', model: '', chat: [] },
  };
}

/* ---------- Validation ---------- */

const isText = (v) => typeof v === 'string' && v.length <= 200;
const isAmount = (v) => typeof v === 'number' && Number.isFinite(v);
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isMonth = (v) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const isPlain = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

function isValidState(s) {
  if (!isPlain(s) || !CURRENCIES[s.currency]) return false;
  const lists = ['categories', 'sources', 'transactions', 'accounts', 'debts', 'bills', 'goals'];
  if (!lists.every((k) => Array.isArray(s[k]))) return false;
  if (!s.categories.every(isText) || !s.sources.every(isText)) return false;
  const checks = [
    s.transactions.every((t) => isPlain(t) && isText(t.id) && isText(t.category) && isText(t.note || '')
      && ENTRY_TYPES.includes(t.type) && isAmount(t.amount) && t.amount >= 0 && isDate(t.date)),
    s.accounts.every((a) => isPlain(a) && isText(a.id) && isText(a.name) && isAmount(a.balance)),
    s.debts.every((d) => isPlain(d) && isText(d.id) && isText(d.name) && isText(d.lender || '')
      && isAmount(d.original) && isAmount(d.remaining) && isAmount(d.monthly)),
    s.bills.every((b) => isPlain(b) && isText(b.id) && isText(b.name) && isText(b.category)
      && isAmount(b.amount) && b.amount >= 0 && (b.day === null || (Number.isInteger(b.day) && b.day >= 1 && b.day <= 31))),
    s.goals.every((g) => isPlain(g) && isText(g.id) && isText(g.name) && isAmount(g.target) && g.target > 0
      && isAmount(g.saved) && isMonth(g.due)),
    isPlain(s.limits) && Object.values(s.limits).every((v) => isAmount(v) && v >= 0),
    isPlain(s.rules) && Object.values(s.rules).every(isText),
    isPlain(s.cash) && isAmount(s.cash.amount) && isDate(s.cash.date),
    s.review == null || (isPlain(s.review) && Array.isArray(s.review.entries) && Array.isArray(s.review.picks) && Array.isArray(s.review.touched) && isPlain(s.review.lists)),
    s.pending === undefined || (Array.isArray(s.pending) && s.pending.every((p) => isPlain(p) && isText(p.id) && PENDING_KINDS.includes(p.kind))),
    s.profile === null || isPlain(s.profile),
    isPlain(s.ai) && typeof s.ai.key === 'string' && Array.isArray(s.ai.chat),
  ];
  return checks.every(Boolean);
}

/* Fills in anything a newer version added, so older saved data keeps working. */
function normalizeState(saved) {
  const base = emptyState(saved && CURRENCIES[saved.currency] ? saved.currency : 'KWD');
  return { ...base, ...saved, ai: { ...base.ai, ...((saved && saved.ai) || {}) } };
}
