'use strict';

/* Upload a bank statement: pick file -> read it on the phone -> review -> add. Nothing leaves the device. */

const VENDOR = { pdf: 'vendor/pdf.min.js', pdfWorker: 'vendor/pdf.worker.min.js', xlsx: 'vendor/xlsx.full.min.js' };
const MAX_STATEMENT_BYTES = 15 * 1024 * 1024;
const STATEMENT_TYPES = '.pdf,.csv,.xls,.xlsx,application/pdf,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const SKIP = 'skip';

function startStatementUpload() {
  const input = h('input', { type: 'file', accept: STATEMENT_TYPES, hidden: true, 'aria-hidden': 'true', id: 'statement-file' });
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.remove();
    if (file) handleStatement(file);
  });
  input.addEventListener('cancel', () => input.remove());
  document.body.append(input);
  input.click();
}

async function pdfItems(buffer) {
  await loadScript(VENDOR.pdf);
  const pdfjs = window.pdfjsLib;
  pdfjs.GlobalWorkerOptions.workerSrc = VENDOR.pdfWorker;
  const doc = await pdfjs.getDocument({ data: buffer, isEvalSupported: false }).promise;
  const items = [];
  for (let pageNo = 1; pageNo <= doc.numPages; pageNo += 1) {
    const page = await doc.getPage(pageNo);
    const content = await page.getTextContent();
    for (const item of content.items) {
      const text = (item.str || '').trim();
      if (text) items.push({ page: pageNo, text, x: item.transform[4], y: item.transform[5], w: item.width });
    }
  }
  return items;
}

async function sheetRows(buffer) {
  await loadScript(VENDOR.xlsx);
  /* raw: keep dates exactly as the bank wrote them, so day-first dates are not misread as month-first. */
  const book = window.XLSX.read(buffer, { type: 'array', raw: true });
  return book.SheetNames.flatMap((name) => window.XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true, defval: '' }));
}

/* Returns the entries the built-in reader found, plus the plain text in case the AI has to read it instead. */
async function readStatement(file) {
  const name = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const items = await pdfItems(buffer);
    const text = groupIntoLines(items).map((line) => line.map((item) => item.text).join('  ')).join('\n');
    return { ...entriesFromPdfLines(items), text };
  }
  const rows = name.endsWith('.csv') || file.type === 'text/csv'
    ? parseCsv(new TextDecoder('utf-8').decode(buffer))
    : await sheetRows(buffer);
  return { ...rowsToEntries(rows), text: rows.map((row) => row.join(' | ')).join('\n') };
}

/* When the built-in reader finds nothing, offer the AI as a second reader. The owner must agree first. */
async function readWithAi(result) {
  if (!App.state.ai.key || !result.text.trim()) return result;
  const isAllowed = window.confirm('The app could not read this statement by itself. Let your AI advisor read it? The text of the statement will be sent to Anthropic.');
  if (!isAllowed) return result;
  toast('The AI is reading your statement…');
  const entries = await aiReadStatement(result.text);
  const withBalance = entries.filter((e) => e.balance != null);
  const isAscending = entries.length > 1 && entries[0].date <= entries[entries.length - 1].date;
  const closing = withBalance.length ? (isAscending ? withBalance[withBalance.length - 1] : withBalance[0]).balance : null;
  return { entries, closing, text: result.text };
}

async function handleStatement(file) {
  if (file.size > MAX_STATEMENT_BYTES) { toast('That file is too large for a statement.'); return; }
  toast('Reading your statement…');
  let result = null;
  try {
    result = await readStatement(file);
    if (!result.entries.length) result = await readWithAi(result);
  } catch (err) {
    console.error('Could not read statement:', err);
    const isLocked = err && err.name === 'PasswordException';
    toast(isLocked ? 'That PDF is locked with a password. Export it without one.' : (err && err.message && /AI|key|internet/i.test(err.message) ? err.message : 'Could not read that file.'));
    return;
  }
  if (!result.entries.length) {
    toast(App.state.ai.key ? 'No entries found in that file.' : 'Could not read this statement. Turn on the AI advisor and it can read it for you.');
    return;
  }

  const state = App.state;
  const existing = new Set(state.transactions.map((t) => t.importKey).filter(Boolean));
  const { fresh, skipped } = withImportKeys(result.entries, existing);
  if (!fresh.length) { toast(`Nothing new. All ${skipped} entries were already added.`); return; }
  const byHand = state.transactions.filter((t) => !t.importKey && t.type !== 'saving');
  const guessed = fresh.map((entry) => {
    const twin = byHand.findIndex((t) => t.date === entry.date && amountsMatch(t.amount, entry.amount));
    if (twin >= 0) byHand.splice(twin, 1);
    return { ...entry, ...guessCategory(entry, state.rules, state.categories, state.sources), isTwin: twin >= 0 };
  });
  openStatementReview(file.name, guessed, skipped, result.closing, result);
}

const choiceValue = (type, category) => `${type === 'income' ? 'i' : 'e'}:${category}`;

function categorySelect(entry, onPick) {
  const state = App.state;
  const current = entry.isTwin ? SKIP : choiceValue(entry.type, entry.category);
  const option = (value, label) => h('option', { value, selected: value === current }, label);
  const select = h('select', { 'aria-label': `Category for ${entry.desc}`, onchange: () => onPick(select.value) },
    h('optgroup', { label: 'Spending' }, state.categories.map((name) => option(`e:${name}`, name))),
    h('optgroup', { label: 'Income' }, state.sources.map((name) => option(`i:${name}`, name))),
    option(SKIP, 'Skip this one'));
  return select;
}

function openStatementReview(fileName, entries, skipped, closing, check = {}) {
  const sheet = document.getElementById('sheet');
  const state = App.state;
  const picks = entries.map((e) => (e.isTwin ? SKIP : choiceValue(e.type, e.category)));
  const submit = h('button', { type: 'submit', class: 'btn primary' });
  const refreshCount = () => {
    const count = picks.filter((p) => p !== SKIP).length;
    submit.textContent = count ? `Add ${count}` : 'Nothing to add';
    submit.disabled = !count;
  };

  const rows = entries.map((entry, i) => {
    const row = h('div', { class: `review-row${entry.isTwin ? ' is-skipped' : ''}` });
    const shownDate = parseDate(entry.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    row.append(
      h('div', { class: 'review-top' },
        h('div', { class: 'cell-body' },
          h('p', { class: 'cell-title' }, entry.desc),
          h('p', { class: 'cell-sub' }, entry.isTwin ? `${shownDate} · looks like one you added by hand` : shownDate)),
        h('span', { class: `cell-value${entry.type === 'income' ? ' pos' : ''}` }, (entry.type === 'income' ? '+' : '') + App.money(entry.amount))),
      categorySelect(entry, (value) => {
        picks[i] = value;
        row.classList.toggle('is-skipped', value === SKIP);
        refreshCount();
      }));
    return row;
  });

  const balanceSelect = closing != null ? h('select', { name: 'cash' },
    h('option', { value: '' }, 'Leave my spendable money as it is'),
    h('option', { value: 'set', selected: state.profile.cashFromStatement === true }, `Yes, I now have ${App.money(closing)} to spend`)) : null;

  const skippedNote = skipped ? ` ${skipped} already added, left out.` : '';
  const sampleNote = '';
  sheet.replaceChildren(h('form', {
    onsubmit: (event) => {
      event.preventDefault();
      addStatementEntries(entries, picks, balanceSelect ? balanceSelect.value : '', closing);
      sheet.close();
    },
  },
  h('div', { class: 'grabber' }),
  h('h2', { class: 'sheet-title' }, `${entries.length} new ${entries.length === 1 ? 'entry' : 'entries'}`),
  h('p', { class: 'sheet-note' }, `From ${fileName}.${skippedNote}${sampleNote} Check the categories, then add.`),
  check.checked > 0 && h('p', { class: check.mismatched ? 'ob-warning' : 'check-ok' }, check.mismatched
    ? `${check.mismatched} of ${check.checked} entries do not add up with the statement's own balance. Check those amounts before adding.`
    : `Checked against the statement's running balance: all ${check.checked} entries add up.`),
  h('div', { class: 'group' }, rows),
  balanceSelect && h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Is the closing balance all your spendable money?'), balanceSelect),
  h('p', { class: 'privacy' }, 'Read on this device. The file itself is not uploaded anywhere.'),
  h('div', { class: 'sheet-actions' },
    h('button', { type: 'button', class: 'btn quiet', onclick: () => sheet.close() }, 'Cancel'),
    submit)));
  refreshCount();
  sheet.showModal();
  sheet.scrollTop = 0;
}

function addStatementEntries(entries, picks, cashChoice, closing) {
  const base = App.state;
  const learned = { ...(base.rules || {}) };
  const added = [];
  entries.forEach((entry, i) => {
    const pick = picks[i];
    if (pick === SKIP) return;
    if (pick !== choiceValue(entry.type, entry.category)) learned[normalizeDesc(entry.desc)] = pick;
    added.push({
      id: uid(),
      type: pick.startsWith('i:') ? 'income' : 'expense',
      amount: entry.amount,
      category: pick.slice(2),
      note: entry.desc,
      date: entry.date,
      importKey: entry.importKey,
    });
  });
  if (!added.length) return;

  const latest = added.reduce((max, t) => (t.date > max ? t.date : max), added[0].date);
  const lastOnStatement = entries.reduce((max, e) => (e.date > max ? e.date : max), entries[0].date);
  Object.assign(App.view, { tab: 'activity', month: monthKey(latest), filter: 'all', category: null, query: '' });
  App.commit({
    ...base,
    rules: learned,
    transactions: [...base.transactions, ...added],
    cash: cashChoice === 'set' ? { amount: closing, date: lastOnStatement } : base.cash,
    pending: cashChoice === 'set' ? withoutPending(base, (p) => p.kind === 'cash') : pendingOf(base),
    profile: { ...base.profile, cashFromStatement: cashChoice === 'set' },
    lastImport: { date: todayStr(), count: added.length },
  });
  toast(`${added.length} ${added.length === 1 ? 'entry' : 'entries'} added`);
}
