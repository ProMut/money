'use strict';

const STORAGE_KEY = 'money.dashboard.v1';
const CORRUPT_BACKUP_KEY = 'money.dashboard.corrupt-backup';
const DEBT_CATEGORY = 'Debt payments';
const MAX_TEXT = 60;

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
const DEFAULT_SOURCES = ['Salary', 'Real estate commissions', 'Client work', 'Other income'];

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

function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

function emptyState(currency = 'KWD') {
  return {
    currency,
    isSample: false,
    categories: [...DEFAULT_CATEGORIES],
    sources: [...DEFAULT_SOURCES],
    transactions: [],
    accounts: [],
    debts: [],
    rules: {},
    lastImport: null,
    bills: [],
    limits: {},
  };
}

/* ---------- Sample data (shown on first open only) ---------- */

function seededRandom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleMonth(key, isCurrent, index, rand) {
  const lastDay = isCurrent ? new Date().getDate() : daysInMonth(key);
  const quarter = (min, max) => Math.round((min + rand() * (max - min)) * 4) / 4;
  const rows = [];
  const add = (day, type, category, amount, note) => {
    if (day <= lastDay && amount > 0) {
      rows.push({ id: uid(), type, category, amount, note, date: `${key}-${pad(day)}` });
    }
  };
  const commissions = [0, 650, 0, 900, 420, 780];

  add(1, 'income', 'Salary', 1450, 'Monthly salary');
  add(12, 'income', 'Real estate commissions', commissions[index % commissions.length], 'Deal closed');
  add(5, 'income', 'Client work', Math.round(quarter(350, 600) / 5) * 5, 'Retainer');

  add(1, 'expense', 'Housing', 450, 'Rent');
  add(3, 'expense', 'Bills & subscriptions', 38.5, 'Phone and internet');
  add(9, 'expense', 'Bills & subscriptions', 4.99, 'Streaming');
  add(15, 'expense', 'Bills & subscriptions', quarter(18, 26), 'Electricity and water');
  add(20, 'expense', 'Family', 60, 'Family');
  add(27, 'expense', DEBT_CATEGORY, 185, 'Car loan payment');
  add(27, 'expense', DEBT_CATEGORY, 120, 'Credit card payment');
  if (index === 2) add(18, 'expense', 'Travel', 320, 'Weekend trip');
  if (index % 2 === 1) add(11, 'expense', 'Health', quarter(12, 35), 'Pharmacy');

  for (let day = 2; day <= 30; day += 5) add(day, 'expense', 'Groceries', quarter(18, 46), 'Supermarket');
  for (let day = 4; day <= 30; day += 8) add(day, 'expense', 'Transport', quarter(7, 9.5), 'Fuel');
  for (let day = 1; day <= 30; day += 2) {
    add(day, 'expense', 'Dining out', quarter(2.5, 13), rand() > 0.5 ? 'Lunch' : 'Coffee');
  }
  add(8, 'expense', 'Shopping', quarter(15, 90), 'Clothes');
  add(22, 'expense', 'Shopping', quarter(10, 60), 'Online order');
  return rows;
}

function sampleState() {
  const rand = seededRandom(20261208);
  const current = monthKey(todayStr());
  const months = [-5, -4, -3, -2, -1, 0].map((delta) => shiftMonth(current, delta));
  const transactions = months.flatMap((key, i) => sampleMonth(key, key === current, i, rand));
  return {
    ...emptyState(),
    isSample: true,
    transactions,
    accounts: [
      { id: uid(), name: 'Main account', balance: 2315.4 },
      { id: uid(), name: 'Savings', balance: 4800 },
      { id: uid(), name: 'Cash', balance: 120 },
    ],
    bills: [
      { id: uid(), name: 'Rent', amount: 450, day: 1, category: 'Housing' },
      { id: uid(), name: 'Phone and internet', amount: 38.5, day: 3, category: 'Bills & subscriptions' },
      { id: uid(), name: 'Streaming', amount: 4.99, day: 9, category: 'Bills & subscriptions' },
      { id: uid(), name: 'Electricity and water', amount: 22, day: 15, category: 'Bills & subscriptions' },
      { id: uid(), name: 'Family', amount: 60, day: 20, category: 'Family' },
    ],
    limits: { 'Dining out': 120, Groceries: 180, Shopping: 150, Transport: 40 },
    debts: [
      { id: uid(), name: 'Car loan', lender: 'Bank', original: 6500, remaining: 3870, monthly: 185 },
      { id: uid(), name: 'Credit card', lender: 'Bank', original: 1200, remaining: 640, monthly: 120 },
      { id: uid(), name: 'Family loan', lender: 'Family', original: 2000, remaining: 1250, monthly: 100 },
    ],
  };
}

/* ---------- Validation and storage ---------- */

const isText = (v) => typeof v === 'string' && v.length <= 200;
const isAmount = (v) => typeof v === 'number' && Number.isFinite(v);
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function isValidState(s) {
  if (!s || typeof s !== 'object') return false;
  const lists = ['categories', 'sources', 'transactions', 'accounts', 'debts'];
  if (!lists.every((k) => Array.isArray(s[k]))) return false;
  if (!CURRENCIES[s.currency]) return false;
  if (!s.categories.every(isText) || !s.sources.every(isText)) return false;
  const txOk = s.transactions.every((t) => t && isText(t.id) && isText(t.category) && isText(t.note || '')
    && (t.type === 'expense' || t.type === 'income') && isAmount(t.amount) && t.amount >= 0 && isDate(t.date));
  const accountsOk = s.accounts.every((a) => a && isText(a.id) && isText(a.name) && isAmount(a.balance));
  const debtsOk = s.debts.every((d) => d && isText(d.id) && isText(d.name) && isText(d.lender || '')
    && isAmount(d.original) && isAmount(d.remaining) && isAmount(d.monthly));
  const rulesOk = s.rules == null || (typeof s.rules === 'object' && Object.values(s.rules).every(isText));
  const billsOk = s.bills == null || (Array.isArray(s.bills) && s.bills.every((b) => b && isText(b.id) && isText(b.name)
    && isText(b.category) && isAmount(b.amount) && b.amount >= 0 && Number.isInteger(b.day) && b.day >= 1 && b.day <= 31));
  const limitsOk = s.limits == null || (typeof s.limits === 'object' && Object.values(s.limits).every((v) => isAmount(v) && v >= 0));
  return txOk && accountsOk && debtsOk && rulesOk && billsOk && limitsOk;
}

function loadState() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return sampleState();
    const parsed = JSON.parse(raw);
    if (isValidState(parsed)) return { ...emptyState(parsed.currency), ...parsed };
    throw new Error('Saved data has an unexpected shape');
  } catch (err) {
    console.error('Could not load saved data:', err);
    try {
      if (raw) localStorage.setItem(CORRUPT_BACKUP_KEY, raw);
    } catch (backupErr) {
      console.error('Could not keep a copy of the unreadable data:', backupErr);
    }
    return sampleState();
  }
}

function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    console.error('Could not save:', err);
    return false;
  }
}
