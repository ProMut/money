'use strict';

/* Reads bank statement rows into entries. No screen code here, so it can be tested on its own. */

const HEADER_SCAN_ROWS = 40;
const EXCEL_SERIAL_MIN = 20000;
const EXCEL_SERIAL_MAX = 80000;
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);
const DAY_MS = 86400000;
const MONEY_TOLERANCE = 0.006;
const DESC_LIMIT = 60;
const LINE_Y_TOLERANCE = 2.5;

const HEADER_WORDS = [
  ['date', ['date', 'التاريخ', 'تاريخ']],
  ['balance', ['balance', 'الرصيد']],
  ['debit', ['debit', 'withdraw', 'paid out', 'money out', 'مدين', 'سحب']],
  ['credit', ['credit', 'deposit', 'paid in', 'money in', 'دائن', 'ايداع', 'إيداع']],
  ['amount', ['amount', 'المبلغ']],
  ['desc', ['description', 'details', 'narration', 'narrative', 'particulars', 'transaction', 'remarks', 'البيان', 'الوصف', 'التفاصيل']],
];
const SKIP_LINE = /opening balance|closing balance|beginning balance|ending balance|previous balance|new balance|balance forward|brought forward|carried forward|\btotals?\b|الرصيد الختامي|الرصيد السابق|الرصيد الافتتاحي/i;
const LEADING_DATE = /^\s*(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-/.]\d{1,2}(?:[-/.]\d{2,4})?|\d{1,2}[-\s][A-Za-z]{3,9}(?:[-\s,]+\d{2,4})?)(?=\s|$)\s*/;
const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const CURRENCY_CODE = '(?:KWD|KD|USD|SAR|AED|EUR|GBP|د\\.?ك|\\$|£|€)';
const MONEY_TOKEN = new RegExp(`^(?:${CURRENCY_CODE}\\s*)?[-(]?\\d[\\d,]*\\.\\d{2,3}\\)?-?(?:\\s*${CURRENCY_CODE})?(?:\\s?(?:CR|DR))?$`, 'i');
const LONE_CURRENCY = new RegExp(`^${CURRENCY_CODE}$`, 'i');
const OPENING_BALANCE = /(?:opening balance|balance brought forward|brought forward|الرصيد الافتتاحي|رصيد افتتاحي)[^\d-]*(-?[\d,]+\.\d{2,3})/i;
const INCOME_WORDS = /salary|payroll|deposit|refund|transfer from|incoming|راتب|ايداع|إيداع/i;

const CATEGORY_HINTS = [
  [/talabat|deliveroo|carriage|restaurant|cafe|coffee|starbucks|mcdonald|\bkfc\b|burger|pizza|bakery|bakehouse|shawarma/, 'Dining out'],
  [/sultan|lulu|carrefour|co-?op|jamiya|supermarket|grocer|saveco|monoprix|city centre/, 'Groceries'],
  [/\bknpc\b|\boula\b|\balfa\b|fuel|petrol|careem|\buber\b|taxi|parking|garage/, 'Transport'],
  [/\bzain\b|ooredoo|\bstc\b|netflix|spotify|apple\.com|icloud|google|electric|internet|subscription|shahid|\bosn\b/, 'Bills & subscriptions'],
  [/pharmacy|clinic|hospital|dental|medical|boots/, 'Health'],
  [/airways|airline|hotel|booking\.com|airbnb|jazeera/, 'Travel'],
  [/amazon|\bnoon\b|\bzara\b|h&m|ikea|xcite|eureka|\bmall\b|\bstore\b|shein/, 'Shopping'],
  [/\brent\b|landlord/, 'Housing'],
  [/loan|instal?lment|card payment/, 'Debt payments'],
];

const pad2 = (n) => String(n).padStart(2, '0');
const westernDigits = (text) => text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const cleanText = (value) => westernDigits(String(value ?? '')).replace(/\s+/g, ' ').trim();

function buildDate(year, month, day) {
  const fullYear = year < 100 ? 2000 + year : year;
  if (fullYear < 2000 || fullYear > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(fullYear, month - 1, day));
  if (check.getUTCMonth() !== month - 1) return null;
  return `${fullYear}-${pad2(month)}-${pad2(day)}`;
}

const NO_STYLE = { monthFirst: false, year: null };
const FUTURE_SLACK_DAYS = 45;
const monthIndex = (word) => MONTH_NAMES.indexOf(word.slice(0, 3).toLowerCase()) + 1;

/* a and b are the two numbers as written. Day first unless this statement is known to be month first,
   or the numbers themselves make it obvious (a 13th month does not exist). */
function numericDate(a, b, year, style) {
  const isMonthFirst = style.monthFirst ? !(a > 12 && b <= 12) : (b > 12 && a <= 12);
  return isMonthFirst ? buildDate(year, a, b) : buildDate(year, b, a);
}

/* A date written with its year. isAnchored: only at the very start of the text. */
function fullDate(text, style, isAnchored) {
  const at = isAnchored ? '^' : '';
  let m = text.match(new RegExp(`${at}(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})`));
  if (m) return buildDate(+m[1], +m[2], +m[3]);
  m = text.match(new RegExp(`${at}(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})(?!\\d)`));
  if (m) return numericDate(+m[1], +m[2], +m[3], style);
  m = text.match(new RegExp(`${at}(\\d{1,2})[-/\\s]([A-Za-z]{3,9})[-/\\s,]+(\\d{4}|\\d{2})(?!\\d)`));
  if (m && monthIndex(m[2])) return buildDate(+m[3], monthIndex(m[2]), +m[1]);
  m = text.match(new RegExp(`${at}([A-Za-z]{3,9})\\s+(\\d{1,2}),?\\s+(\\d{4})`));
  if (m && monthIndex(m[1])) return buildDate(+m[3], monthIndex(m[1]), +m[2]);
  return null;
}

/* A date written without its year ("09/01", "3 Dec"), only at the start. The year comes from the statement. */
function shortDate(text, style) {
  if (!style.year) return null;
  let date = null;
  let m = text.match(/^(\d{1,2})[-/](\d{1,2})(?![-/.\d])/);
  if (m) date = numericDate(+m[1], +m[2], style.year, style);
  if (!date && (m = text.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})(?![A-Za-z])/)) && monthIndex(m[2])) date = buildDate(style.year, monthIndex(m[2]), +m[1]);
  if (!date && (m = text.match(/^([A-Za-z]{3,9})\s+(\d{1,2})(?!\d)/)) && monthIndex(m[1])) date = buildDate(style.year, monthIndex(m[1]), +m[2]);
  if (!date) return null;
  /* December rows on a January statement belong to the year before. */
  const limit = Date.now() + FUTURE_SLACK_DAYS * DAY_MS;
  return Date.parse(date) > limit ? `${Number(date.slice(0, 4)) - 1}${date.slice(4)}` : date;
}

/* Kuwaiti statements put the day first, so 03/04/2026 is 3 April. */
function parseDateText(raw, style = NO_STYLE) {
  const text = cleanText(raw);
  return fullDate(text, style, true) || shortDate(text, style) || fullDate(text, style, false);
}

/* Works out how one statement writes its dates: day first or month first, and the year short dates belong to. */
function detectDateStyle(dateTexts, allText) {
  let dayFirstProof = 0;
  let monthFirstProof = 0;
  for (const raw of dateTexts) {
    const m = cleanText(raw).match(/^(\d{1,2})[-/.](\d{1,2})(?!\d)/);
    if (m && +m[1] > 12) dayFirstProof += 1;
    else if (m && +m[2] > 12) monthFirstProof += 1;
  }
  const dated = fullDate(cleanText(allText), NO_STYLE, false);
  const bare = cleanText(allText).match(/(?<![\d.,])(20\d{2})(?![\d.,]\d)/);
  return {
    monthFirst: monthFirstProof > 0 && dayFirstProof === 0,
    year: dated ? Number(dated.slice(0, 4)) : bare ? Number(bare[1]) : new Date().getFullYear(),
  };
}

function parseDateCell(value, style = NO_STYLE) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return buildDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }
  if (typeof value === 'number' && value > EXCEL_SERIAL_MIN && value < EXCEL_SERIAL_MAX) {
    const d = new Date(EXCEL_EPOCH_UTC + Math.floor(value) * DAY_MS);
    return buildDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  return parseDateText(value, style);
}

/* Returns { value, marker } where value is signed and marker is 'CR', 'DR' or null. */
function parseMoney(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? { value: raw, marker: null } : null;
  const text = cleanText(raw);
  const digits = text.replace(/[^\d.]/g, '');
  if (!digits || !/\d/.test(digits)) return null;
  const amount = parseFloat(digits);
  if (!Number.isFinite(amount)) return null;
  const marker = /\bCR\b/i.test(text) ? 'CR' : /\bDR\b/i.test(text) ? 'DR' : null;
  const isNegative = /^\(.*\)$/.test(text) || /^[^\d]*-/.test(text) || /\d-\s*$/.test(text);
  return { value: isNegative ? -amount : amount, marker };
}

function parseCsv(text) {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim()) || '';
  const delimiter = [',', ';', '\t'].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ',');
  const rows = [];
  let row = [];
  let cell = '';
  let isQuoted = false;
  const source = text.replace(/^﻿/, '');
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (isQuoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') isQuoted = false;
      else cell += ch;
    } else if (ch === '"') isQuoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function mapHeader(row) {
  const map = {};
  row.forEach((cellValue, index) => {
    const cell = cleanText(cellValue).toLowerCase();
    if (!cell || cell.length > 40) return;
    const match = HEADER_WORDS.find(([, words]) => words.some((word) => cell.includes(word)));
    if (match && map[match[0]] == null) map[match[0]] = index;
  });
  return map;
}

function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, HEADER_SCAN_ROWS); i += 1) {
    const map = mapHeader(rows[i]);
    if (map.date != null && (map.amount != null || map.debit != null || map.credit != null)) return { index: i, map };
  }
  return null;
}

/* When the file has a running balance, the balance tells us for sure if money came in or went out. */
const nearMoney = (a, b) => Math.abs(a - b) < MONEY_TOLERANCE;
const balanceGap = (entry, other) => (other && entry.balance != null && other.balance != null ? entry.balance - other.balance : null);
function fitsBalance(entry, other) {
  const gap = balanceGap(entry, other);
  return gap != null && nearMoney(Math.abs(gap), entry.amount);
}

/* -1 when the statement runs oldest first (compare with the row above), +1 when newest first. */
function balanceStep(entries) {
  const fitsPrev = entries.filter((e, i) => fitsBalance(e, entries[i - 1])).length;
  const fitsNext = entries.filter((e, i) => fitsBalance(e, entries[i + 1])).length;
  return fitsPrev >= fitsNext ? -1 : 1;
}

function typesFromBalance(entries, opening, step) {
  return entries.map((entry, i) => {
    /* The oldest entry has no earlier row to compare with, so it is compared with the opening balance. */
    const other = entries[i + step] || (opening != null ? { balance: opening } : null);
    if (!fitsBalance(entry, other)) return entry;
    return { ...entry, type: balanceGap(entry, other) < 0 ? 'expense' : 'income' };
  });
}

/* Counts entries that can be checked against the statement's own running balance, and those that do not add up. */
function reconcile(entries, step) {
  let checked = 0;
  let mismatched = 0;
  entries.forEach((entry, i) => {
    const other = entries[i + step];
    if (balanceGap(entry, other) == null) return;
    checked += 1;
    const expected = other.balance + (entry.type === 'income' ? entry.amount : -entry.amount);
    if (!nearMoney(entry.balance, expected)) mismatched += 1;
  });
  return { checked, mismatched };
}

function openingBalanceIn(text) {
  const found = String(text).match(OPENING_BALANCE);
  return found ? parseMoney(found[1]).value : null;
}

function finishEntries(rawEntries, opening = null) {
  const hasDirection = rawEntries.some((e) => e.isSure);
  const guess = (e) => (INCOME_WORDS.test(e.desc) || hasDirection ? 'income' : 'expense');
  const step = balanceStep(rawEntries);
  const typed = typesFromBalance(rawEntries.map((e) => ({ ...e, type: e.type || guess(e) })), opening, step);
  const entries = typed.map(({ isSure, ...entry }) => entry);
  const withBalance = entries.filter((e) => e.balance != null);
  let closing = null;
  if (withBalance.length) {
    const isAscending = entries[0].date <= entries[entries.length - 1].date;
    closing = (isAscending ? withBalance[withBalance.length - 1] : withBalance[0]).balance;
  }
  return { entries, closing, ...reconcile(entries, step) };
}

function rowsToEntries(rows) {
  const header = findHeader(rows);
  if (!header) return { entries: [], closing: null };
  const { map } = header;
  const opening = rows.map((row) => openingBalanceIn(row.join(' '))).find((value) => value != null) ?? null;
  const body = rows.slice(header.index + 1);
  const style = detectDateStyle(body.map((row) => (typeof row[map.date] === 'string' ? row[map.date] : '')), rows.map((row) => row.join(' ')).join(' '));
  const raw = [];
  for (const row of rows.slice(header.index + 1)) {
    const date = parseDateCell(row[map.date], style);
    if (!date) continue;
    const debit = map.debit != null ? parseMoney(row[map.debit]) : null;
    const credit = map.credit != null ? parseMoney(row[map.credit]) : null;
    const single = map.amount != null ? parseMoney(row[map.amount]) : null;
    let amount = null;
    let type = null;
    let isSure = false;
    if (debit && debit.value !== 0) { amount = Math.abs(debit.value); type = 'expense'; isSure = true; }
    else if (credit && credit.value !== 0) { amount = Math.abs(credit.value); type = 'income'; isSure = true; }
    else if (single && single.value !== 0) {
      amount = Math.abs(single.value);
      if (single.marker) { type = single.marker === 'CR' ? 'income' : 'expense'; isSure = true; }
      else if (single.value < 0) { type = 'expense'; isSure = true; }
    }
    if (amount == null) continue;
    const desc = cleanText(map.desc != null ? row[map.desc] : '').slice(0, DESC_LIMIT) || 'Statement entry';
    if (SKIP_LINE.test(desc)) continue;
    const balance = map.balance != null ? parseMoney(row[map.balance]) : null;
    raw.push({ date, desc, amount, type, isSure, balance: balance ? balance.value : null });
  }
  return finishEntries(raw, opening);
}

/* ---------- PDF: text pieces with positions -> lines -> entries ---------- */

function groupIntoLines(items) {
  const sorted = [...items].sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const lines = [];
  for (const item of sorted) {
    const last = lines[lines.length - 1];
    if (last && last.page === item.page && Math.abs(last.y - item.y) <= LINE_Y_TOLERANCE) last.items.push(item);
    else lines.push({ page: item.page, y: item.y, items: [item] });
  }
  return lines.map((line) => [...line.items].sort((a, b) => a.x - b.x));
}

const centreOf = (item) => item.x + (item.w || 0) / 2;

function pdfColumns(line) {
  const find = (role) => {
    const words = HEADER_WORDS.find(([name]) => name === role)[1];
    const hit = line.find((item) => words.some((word) => item.text.toLowerCase().includes(word)));
    return hit ? centreOf(hit) : null;
  };
  const debit = find('debit');
  const credit = find('credit');
  return debit != null && credit != null ? { debit, credit } : null;
}

function entriesFromPdfLines(items) {
  const raw = [];
  let columns = null;
  let opening = null;
  const lines = groupIntoLines(items);
  const lineTexts = lines.map((line) => line.map((item) => item.text).join(' '));
  const style = detectDateStyle(lineTexts, lineTexts.join(' '));
  for (const line of lines) {
    const text = line.map((item) => item.text).join(' ');
    if (opening == null) opening = openingBalanceIn(westernDigits(text));
    columns = pdfColumns(line) || columns;
    const date = parseDateText(text.slice(0, 40), style);
    const numbers = line.filter((item) => MONEY_TOKEN.test(westernDigits(item.text)));
    if (!date || !numbers.length || SKIP_LINE.test(text)) continue;

    const hasBalance = numbers.length >= 2;
    const balance = hasBalance ? parseMoney(numbers[numbers.length - 1].text).value : null;
    const candidates = hasBalance ? numbers.slice(0, -1) : numbers;
    const picked = candidates.find((item) => parseMoney(item.text).value !== 0) || candidates[0];
    const money = parseMoney(picked.text);
    if (!money || money.value === 0) continue;

    let type = null;
    let isSure = false;
    if (money.marker) { type = money.marker === 'CR' ? 'income' : 'expense'; isSure = true; }
    else if (money.value < 0) { type = 'expense'; isSure = true; }
    else if (columns) {
      const at = centreOf(picked);
      type = Math.abs(at - columns.debit) <= Math.abs(at - columns.credit) ? 'expense' : 'income';
      isSure = true;
    }
    const desc = line
      .filter((item) => !numbers.includes(item) && !LONE_CURRENCY.test(item.text))
      .map((item) => item.text).join(' ').replace(/\s+/g, ' ')
      .replace(LEADING_DATE, '').replace(LEADING_DATE, '').trim().slice(0, DESC_LIMIT) || 'Statement entry';
    raw.push({ date, desc, amount: Math.abs(money.value), type, isSure, balance });
  }
  return finishEntries(raw, opening);
}

/* ---------- Sorting entries into categories ---------- */

const normalizeDesc = (desc) => cleanText(desc).toLowerCase().replace(/[\d\W_]+/g, ' ').trim().slice(0, 40);

/* rules: { "normalised description": "e:Category" | "i:Source" } learned from the owner's own corrections. */
function guessCategory(entry, rules, categories, sources) {
  const learned = rules ? rules[normalizeDesc(entry.desc)] : null;
  if (typeof learned === 'string') {
    const type = learned.startsWith('i:') ? 'income' : 'expense';
    const name = learned.slice(2);
    if ((type === 'income' ? sources : categories).includes(name)) return { type, category: name };
  }
  const text = entry.desc.toLowerCase();
  if (entry.type === 'income') {
    const salary = sources.find((s) => /salary/i.test(s));
    if (salary && /salary|payroll|راتب/.test(text)) return { type: 'income', category: salary };
    return { type: 'income', category: sources.includes('Other income') ? 'Other income' : sources[sources.length - 1] };
  }
  const hint = CATEGORY_HINTS.find(([pattern, name]) => pattern.test(text) && categories.includes(name));
  return { type: 'expense', category: hint ? hint[1] : (categories.includes('Other') ? 'Other' : categories[categories.length - 1]) };
}

function withImportKeys(entries, existingKeys) {
  const counts = new Map();
  const fresh = [];
  let skipped = 0;
  for (const entry of entries) {
    const base = `${entry.date}|${entry.amount}|${normalizeDesc(entry.desc)}`;
    const nth = (counts.get(base) || 0) + 1;
    counts.set(base, nth);
    const importKey = `${base}#${nth}`;
    if (existingKeys.has(importKey)) skipped += 1;
    else fresh.push({ ...entry, importKey });
  }
  return { fresh, skipped };
}

if (typeof module !== 'undefined') {
  module.exports = {
    parseDateText, parseDateCell, detectDateStyle, parseMoney, parseCsv, rowsToEntries, entriesFromPdfLines,
    normalizeDesc, guessCategory, withImportKeys,
  };
}
