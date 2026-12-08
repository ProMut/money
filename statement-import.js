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
  const book = window.XLSX.read(buffer, { type: 'array' });
  return book.SheetNames.flatMap((name) => window.XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true, defval: '' }));
}

async function readStatement(file) {
  const name = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return entriesFromPdfLines(await pdfItems(buffer));
  if (name.endsWith('.csv') || file.type === 'text/csv') return rowsToEntries(parseCsv(new TextDecoder('utf-8').decode(buffer)));
  return rowsToEntries(await sheetRows(buffer));
}

async function handleStatement(file) {
  if (file.size > MAX_STATEMENT_BYTES) { toast('That file is too large for a statement.'); return; }
  toast('Reading your statement…');
  let result = null;
  try {
    result = await readStatement(file);
  } catch (err) {
    console.error('Could not read statement:', err);
    const isLocked = err && err.name === 'PasswordException';
    toast(isLocked ? 'That PDF is locked with a password. Export it without one.' : 'Could not read that file.');
    return;
  }
  if (!result.entries.length) { toast('No entries found in that file.'); return; }

  const state = App.state;
  const existing = new Set((state.isSample ? [] : state.transactions).map((t) => t.importKey).filter(Boolean));
  const { fresh, skipped } = withImportKeys(result.entries, existing);
  if (!fresh.length) { toast(`Nothing new. All ${skipped} entries were already added.`); return; }
  const guessed = fresh.map((entry) => ({ ...entry, ...guessCategory(entry, state.rules, state.categories, state.sources) }));
  openStatementReview(file.name, guessed, skipped, result.closing);
}

const choiceValue = (type, category) => `${type === 'income' ? 'i' : 'e'}:${category}`;

function categorySelect(entry, onPick) {
  const state = App.state;
  const current = choiceValue(entry.type, entry.category);
  const option = (value, label) => h('option', { value, selected: value === current }, label);
  const select = h('select', { 'aria-label': `Category for ${entry.desc}`, onchange: () => onPick(select.value) },
    h('optgroup', { label: 'Spending' }, state.categories.map((name) => option(`e:${name}`, name))),
    h('optgroup', { label: 'Income' }, state.sources.map((name) => option(`i:${name}`, name))),
    h('option', { value: SKIP }, 'Skip this one'));
  return select;
}

function openStatementReview(fileName, entries, skipped, closing) {
  const sheet = document.getElementById('sheet');
  const state = App.state;
  const picks = entries.map((e) => choiceValue(e.type, e.category));
  const submit = h('button', { type: 'submit', class: 'btn primary' });
  const refreshCount = () => {
    const count = picks.filter((p) => p !== SKIP).length;
    submit.textContent = count ? `Add ${count}` : 'Nothing to add';
    submit.disabled = !count;
  };

  const rows = entries.map((entry, i) => {
    const row = h('div', { class: 'review-row' });
    const shownDate = parseDate(entry.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    row.append(
      h('div', { class: 'review-top' },
        h('div', { class: 'cell-body' },
          h('p', { class: 'cell-title' }, entry.desc),
          h('p', { class: 'cell-sub' }, shownDate)),
        h('span', { class: `cell-value${entry.type === 'income' ? ' pos' : ''}` }, (entry.type === 'income' ? '+' : '') + App.money(entry.amount))),
      categorySelect(entry, (value) => {
        picks[i] = value;
        row.classList.toggle('is-skipped', value === SKIP);
        refreshCount();
      }));
    return row;
  });

  const canSetBalance = closing != null && !state.isSample && state.accounts.length > 0;
  const balanceSelect = canSetBalance ? h('select', { name: 'account' },
    h('option', { value: '' }, 'Leave balances as they are'),
    state.accounts.map((a) => h('option', { value: a.id }, `Set ${a.name} to ${App.money(closing)}`))) : null;

  const skippedNote = skipped ? ` ${skipped} already added, left out.` : '';
  const sampleNote = state.isSample ? ' The sample numbers will be cleared.' : '';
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
  h('div', { class: 'group' }, rows),
  balanceSelect && h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Closing balance on the statement'), balanceSelect),
  h('p', { class: 'privacy' }, 'Read on this device. The file is not uploaded anywhere.'),
  h('div', { class: 'sheet-actions' },
    h('button', { type: 'button', class: 'btn quiet', onclick: () => sheet.close() }, 'Cancel'),
    submit)));
  refreshCount();
  sheet.showModal();
  sheet.scrollTop = 0;
}

function addStatementEntries(entries, picks, accountId, closing) {
  const base = App.state.isSample ? emptyState(App.state.currency) : App.state;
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
  Object.assign(App.view, { tab: 'activity', month: monthKey(latest), filter: 'all', category: null, query: '' });
  App.commit({
    ...base,
    rules: learned,
    transactions: [...base.transactions, ...added],
    accounts: accountId ? base.accounts.map((a) => (a.id === accountId ? { ...a, balance: closing } : a)) : base.accounts,
    lastImport: { date: todayStr(), count: added.length },
  });
  toast(`${added.length} ${added.length === 1 ? 'entry' : 'entries'} added`);
}
