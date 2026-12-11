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
const NEW_CHOICE = 'new';
const CATEGORY_NAME_LIMIT = 24;

/*
 * The review page. Each entry has a category picker. Changing one also changes the other
 * entries from the same merchant, a new category can be typed in right here, and the AI
 * advisor can guess all of them when the owner asks it to.
 * `lists` holds the categories as they stand on this page, including ones added here.
 *
 * Nothing on this page is lost by leaving it: every choice is saved (encrypted, like the rest)
 * as `state.review`, and the page reopens as it was until the entries are added or discarded.
 * `saved` is such an earlier, unfinished review.
 */
function openStatementReview(fileName, entries, skipped, closing, check = {}, saved = null) {
  const sheet = document.getElementById('sheet');
  const state = App.state;
  const lists = saved ? saved.lists : { categories: [...state.categories], sources: [...state.sources] };
  const picks = saved ? [...saved.picks] : entries.map((e) => (e.isTwin ? SKIP : choiceValue(e.type, e.category)));
  const touched = saved ? [...saved.touched] : entries.map(() => false);
  /* The owner's own words for a one-off entry, e.g. what an "Other" payment was. */
  const notes = saved && saved.notes ? [...saved.notes] : entries.map(() => '');
  const saveReview = () => App.commit({ ...App.state, review: {
    fileName, skipped, closing, picks, touched, lists, notes,
    check: { checked: check.checked || 0, mismatched: check.mismatched || 0 },
    entries: entries.map(({ date, desc, amount, type, category, isTwin, importKey }) => ({ date, desc, amount, type, category, isTwin, importKey })),
  } }, { silent: true });
  const submit = h('button', { type: 'submit', class: 'btn primary' });
  const refreshCount = () => {
    const count = picks.filter((p) => p !== SKIP).length;
    submit.textContent = count ? `Add ${count}` : 'Nothing to add';
    submit.disabled = !count;
  };
  const sameMerchant = (i) => entries.map((e, j) => j).filter((j) => j !== i && !entries[j].isTwin && entries[j].type === entries[i].type
    && normalizeDesc(entries[j].desc) === normalizeDesc(entries[i].desc));

  const rows = entries.map((entry, i) => {
    const shownDate = parseDate(entry.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    /* Bank lines read "UTap KNET POS @SHOP": the shop is what the owner recognises, so it leads. */
    const at = entry.desc.lastIndexOf('@');
    const place = at >= 0 && entry.desc.slice(at + 1).trim() ? entry.desc.slice(at + 1).trim() : entry.desc;
    const how = at > 0 ? entry.desc.slice(0, at).trim() : '';
    const slot = h('div', { class: 'review-pick' });
    const noteSlot = h('div', { class: 'review-note' });
    const row = h('div', { class: `review-row${entry.isTwin ? ' is-skipped' : ''}` },
      h('div', { class: 'review-top' },
        h('div', { class: 'cell-body' },
          h('p', { class: 'cell-title review-name' }, place),
          h('p', { class: 'cell-sub' }, [shownDate, how, entry.isTwin && 'looks like one you added by hand'].filter(Boolean).join(' · '))),
        h('span', { class: `cell-value${entry.type === 'income' ? ' pos' : ''}` }, (entry.type === 'income' ? '+' : '') + App.money(entry.amount))),
      slot, noteSlot);
    return { row, slot, noteSlot };
  });

  function setPick(i, value) {
    picks[i] = value;
    rows[i].row.classList.toggle('is-skipped', value === SKIP);
  }

  /* The owner picked for one entry: entries from the same merchant they have not set themselves follow it. */
  /*
   * The owner picked for one entry. Only that entry changes: the same place can mean different
   * things on different days. If other entries from that place differ, a button offers to match them.
   */
  let offer = null;
  function pickByHand(i, value) {
    touched[i] = true;
    setPick(i, value);
    const others = value === SKIP ? [] : sameMerchant(i).filter((j) => picks[j] !== value);
    offer = others.length ? { from: i, value, others } : null;
    paintPickers();
    refreshCount();
    saveReview();
  }

  function applyOffer() {
    offer.others.forEach((j) => { touched[j] = true; setPick(j, offer.value); });
    offer = null;
    paintPickers();
    refreshCount();
    saveReview();
  }

  function askNewCategory(i) {
    const isIncome = entries[i].type === 'income';
    const input = h('input', { type: 'text', maxlength: CATEGORY_NAME_LIMIT, placeholder: isIncome ? 'New income source' : 'New category', 'aria-label': isIncome ? 'New income source name' : 'New category name', enterkeyhint: 'done' });
    const save = () => {
      const name = input.value.trim();
      if (!name) { paintPickers(); return; }
      const list = isIncome ? lists.sources : lists.categories;
      const existing = list.find((c) => c.toLowerCase() === name.toLowerCase());
      if (!existing) list.splice(isIncome ? list.length : Math.max(list.indexOf('Other'), 0), 0, name);
      pickByHand(i, choiceValue(entries[i].type, existing || name));
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); save(); }
      if (event.key === 'Escape') { event.preventDefault(); paintPickers(); }
    });
    rows[i].slot.replaceChildren(h('div', { class: 'review-new' }, input,
      h('button', { type: 'button', class: 'pill', onclick: save }, 'Add'),
      h('button', { type: 'button', class: 'pill soft', onclick: () => paintPickers() }, 'Cancel')));
    input.focus();
  }

  function picker(i) {
    const option = (value, label) => h('option', { value, selected: value === picks[i] }, label);
    const select = h('select', { 'aria-label': `Category for ${entries[i].desc}`, onchange: () => {
      if (select.value === NEW_CHOICE) askNewCategory(i); else pickByHand(i, select.value);
    } },
    h('optgroup', { label: 'Spending' }, lists.categories.map((name) => option(`e:${name}`, name))),
    h('optgroup', { label: 'Income' }, lists.sources.map((name) => option(`i:${name}`, name))),
    option(NEW_CHOICE, entries[i].type === 'income' ? '＋ New income source…' : '＋ New category…'),
    option(SKIP, 'Skip this one'));
    return select;
  }

  /* "Other" always asks what it was; any other entry can take a note too. */
  function noteField(i, shouldFocus) {
    const input = h('input', { type: 'text', maxlength: MAX_TEXT, value: notes[i], placeholder: 'What was this? (optional)', 'aria-label': `Note for ${entries[i].desc}`, enterkeyhint: 'done',
      oninput: () => { notes[i] = input.value; }, onchange: saveReview,
      onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } } });
    if (shouldFocus) setTimeout(() => input.focus(), 0);
    return input;
  }

  function paintNote(i, shouldFocus = false) {
    const { noteSlot } = rows[i];
    if (picks[i] === SKIP) { noteSlot.replaceChildren(); return; }
    const isOpen = notes[i] !== '' || picks[i].slice(2) === 'Other' || shouldFocus;
    const match = offer && offer.from === i && h('button', { type: 'button', class: 'pill review-match', onclick: applyOffer },
      `Set the other ${offer.others.length} from here to ${offer.value.slice(2)} too`);
    noteSlot.replaceChildren(...[match, isOpen ? noteField(i, shouldFocus)
      : h('button', { type: 'button', class: 'link-quiet review-note-add', onclick: () => paintNote(i, true) }, 'Add a note')].filter(Boolean));
  }

  function paintPickers() { rows.forEach(({ slot }, i) => { slot.replaceChildren(picker(i)); paintNote(i); }); }

  /* Ask the AI. It only fills entries the owner has not set by hand. */
  const hasKey = Boolean(state.ai.key);
  const guessButton = h('button', { type: 'button', class: 'btn quiet review-guess', onclick: async () => {
    guessButton.disabled = true;
    guessButton.textContent = 'Guessing…';
    try {
      const guesses = await aiGuessCategories(entries.filter((e) => !e.isTwin), lists.categories, lists.sources);
      let changed = 0;
      entries.forEach((entry, i) => {
        const name = guesses.get(`${entry.type}|${entry.desc}`);
        if (!name || touched[i] || entry.isTwin) return;
        const list = entry.type === 'income' ? lists.sources : lists.categories;
        if (!list.includes(name)) list.splice(Math.max(list.indexOf('Other'), 0), 0, name);
        const value = choiceValue(entry.type, name);
        if (picks[i] !== value) changed += 1;
        setPick(i, value);
      });
      paintPickers();
      refreshCount();
      saveReview();
      toast(changed ? `${changed} ${changed === 1 ? 'category' : 'categories'} changed. Check them before adding.` : 'The AI agreed with the categories already set.');
      guessButton.textContent = 'Guess again with AI';
    } catch (err) {
      console.error('Could not guess categories:', err);
      toast(err && err.message ? err.message : 'The AI could not guess these. Try again.');
      guessButton.textContent = 'Guess the categories with AI';
    }
    guessButton.disabled = false;
  } }, 'Guess the categories with AI');

  const balanceSelect = closing != null ? h('select', { name: 'cash' },
    h('option', { value: '' }, 'Leave my spendable money as it is'),
    h('option', { value: 'set', selected: state.profile.cashFromStatement === true }, `Yes, I now have ${App.money(closing)} to spend`)) : null;

  const skippedNote = skipped ? ` ${skipped} already added, left out.` : '';
  sheet.replaceChildren(h('form', {
    onsubmit: (event) => {
      event.preventDefault();
      /* Keep a new category only if an entry ends up using it. */
      const kept = {
        categories: lists.categories.filter((c) => state.categories.includes(c) || picks.includes(`e:${c}`)),
        sources: lists.sources.filter((c) => state.sources.includes(c) || picks.includes(`i:${c}`)),
      };
      addStatementEntries(entries, picks, balanceSelect ? balanceSelect.value : '', closing, kept, notes);
      sheet.close();
    },
  },
  h('div', { class: 'grabber' }),
  h('h2', { class: 'sheet-title' }, `${entries.length} new ${entries.length === 1 ? 'entry' : 'entries'}`),
  h('p', { class: 'sheet-note' }, `From ${fileName}.${skippedNote} Check the categories, then add.`),
  check.checked > 0 && h('p', { class: check.mismatched ? 'ob-warning' : 'check-ok' }, check.mismatched
    ? `${check.mismatched} of ${check.checked} entries do not add up with the statement's own balance. Check those amounts before adding.`
    : `Checked against the statement's running balance: all ${check.checked} entries add up.`),
  hasKey
    ? [guessButton, h('p', { class: 'privacy' }, 'This sends only the descriptions of these entries to Anthropic. No amounts, dates or balances.')]
    : h('p', { class: 'privacy' }, 'Turn on the AI advisor in the Advisor tab and it can guess these categories for you.'),
  h('div', { class: 'group' }, rows.map(({ row }) => row)),
  balanceSelect && h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Is the closing balance all your spendable money?'), balanceSelect),
  h('p', { class: 'privacy' }, 'The statement is read on this device. The file itself is not uploaded anywhere.'),
  h('div', { class: 'sheet-actions' },
    h('button', { type: 'button', class: 'btn quiet', onclick: () => { sheet.close(); toast('Kept. It is waiting on the Today screen.'); } }, 'Later'),
    submit),
  h('button', { type: 'button', class: 'link-quiet review-discard', onclick: () => {
    if (!window.confirm('Discard this statement and the categories you picked?')) return;
    sheet.close();
    App.commit({ ...App.state, review: null });
  } }, 'Discard this statement')));
  paintPickers();
  refreshCount();
  saveReview();
  render();
  sheet.showModal();
  sheet.scrollTop = 0;
}

/* Reopens a review that was left unfinished. */
function resumeStatementReview() {
  const r = App.state.review;
  if (!r || !r.entries.length) return;
  openStatementReview(r.fileName, r.entries, r.skipped, r.closing, r.check, r);
}

function addStatementEntries(entries, picks, cashChoice, closing, lists, notes = []) {
  const base = App.state;
  const learned = { ...(base.rules || {}) };
  /* A place is only remembered when all its entries got the same category. Mixed places are guessed fresh each time. */
  const byPlace = new Map();
  entries.forEach((entry, i) => {
    if (picks[i] === SKIP) return;
    const place = normalizeDesc(entry.desc);
    byPlace.set(place, (byPlace.get(place) || new Set()).add(picks[i]));
  });
  const added = [];
  entries.forEach((entry, i) => {
    const pick = picks[i];
    if (pick === SKIP) return;
    const place = normalizeDesc(entry.desc);
    if (byPlace.get(place).size > 1) delete learned[place];
    else if (pick !== choiceValue(entry.type, entry.category)) learned[place] = pick;
    added.push({
      id: uid(),
      type: pick.startsWith('i:') ? 'income' : 'expense',
      amount: entry.amount,
      category: pick.slice(2),
      note: ((notes[i] || '').trim() || entry.desc).slice(0, MAX_TEXT),
      bank: entry.desc,
      date: entry.date,
      importKey: entry.importKey,
    });
  });
  if (!added.length) { App.commit({ ...base, review: null }); return; }

  const latest = added.reduce((max, t) => (t.date > max ? t.date : max), added[0].date);
  const lastOnStatement = entries.reduce((max, e) => (e.date > max ? e.date : max), entries[0].date);
  Object.assign(App.view, { tab: 'activity', month: monthKey(latest), filter: 'all', category: null, query: '' });
  App.commit({
    ...base,
    categories: lists ? lists.categories : base.categories,
    sources: lists ? lists.sources : base.sources,
    rules: learned,
    transactions: [...base.transactions, ...added],
    cash: cashChoice === 'set' ? { amount: closing, date: lastOnStatement } : base.cash,
    pending: cashChoice === 'set' ? withoutPending(base, (p) => p.kind === 'cash') : pendingOf(base),
    profile: { ...base.profile, cashFromStatement: cashChoice === 'set' },
    lastImport: { date: todayStr(), count: added.length },
    review: null,
  });
  toast(`${added.length} ${added.length === 1 ? 'entry' : 'entries'} added`);
}
