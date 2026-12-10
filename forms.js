'use strict';

/* Pop-up forms. They read and save through the global App object (see app.js). */

const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
let fieldCounter = 0;

const sheetEl = () => document.getElementById('sheet');

function parseAmount(text) {
  const value = Number(String(text).replace(/,/g, '').trim());
  if (!Number.isFinite(value) || String(text).trim() === '') return NaN;
  const factor = 10 ** App.currency().decimals;
  return Math.round(value * factor) / factor;
}

function buildField(field) {
  if (field.type === 'segmented') {
    const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': field.label },
      field.options.map((o) => h('label', {},
        h('input', { type: 'radio', name: field.name, value: o.value, checked: o.value === field.value }),
        h('span', {}, o.label))));
    return { row: group, read: () => group.querySelector('input:checked').value };
  }

  const label = h('span', { class: 'field-label' }, field.label);
  if (field.type === 'choice') return buildChoiceField(field, label);
  const isAmount = field.type === 'amount';
  if (isAmount && field.big) return buildPadField(field);
  const listId = field.list ? `list-${field.name}-${++fieldCounter}` : null;
  const datalist = listId ? h('datalist', { id: listId }) : null;
  const input = h('input', {
    name: field.name,
    type: isAmount ? 'text' : field.type,
    inputmode: isAmount ? 'decimal' : null,
    class: field.big ? 'big' : null,
    value: field.value ?? '',
    placeholder: field.placeholder,
    maxlength: field.type === 'text' ? MAX_TEXT : null,
    list: listId,
    autocomplete: 'off',
    autofocus: field.autofocus,
  });
  const setList = (items) => {
    if (datalist) datalist.replaceChildren(...items.map((item) => h('option', { value: item })));
  };
  if (field.list) setList(field.list);
  return {
    row: h('label', { class: `field${field.big ? ' is-big' : ''}` }, label, input, datalist),
    read: () => input.value.trim(),
    setLabel: (text) => { label.textContent = text; },
    setList,
  };
}

/* The one main amount on a form: a big number and the app's own keypad (see onboarding.js). */
function buildPadField(field) {
  const holder = { value: field.value === '' || field.value == null ? '' : String(field.value) };
  const money = { currency: App.state.currency };
  const display = moneyField(money, holder, 'value', field.label);
  const pad = keypad(money);
  const row = h('div', { class: 'field is-pad' }, display, pad);
  pad.addEventListener('click', () => row.dispatchEvent(new Event('input', { bubbles: true })));
  return { row, read: () => holder.value, setLabel: (text) => { display.setAttribute('aria-label', text); } };
}

/* Tappable category pills, plus a box to type a new one. */
function buildChoiceField(field, label) {
  const grid = h('div', { class: 'choices', role: 'radiogroup', 'aria-label': field.label });
  const custom = h('input', { type: 'text', placeholder: 'Or type a new one', maxlength: MAX_TEXT, 'aria-label': 'New name', autocomplete: 'off' });
  const setOptions = (names, selected, type) => {
    grid.replaceChildren(...names.map((name) => h('label', { class: 'choice' },
      h('input', { type: 'radio', name: field.name, value: name, checked: name === selected }),
      h('span', { class: 'choice-face' }, App.glyph(type, name), name))));
    custom.value = selected && !names.includes(selected) ? selected : '';
  };
  custom.addEventListener('input', () => {
    if (custom.value.trim()) grid.querySelectorAll('input').forEach((radio) => { radio.checked = false; });
  });
  grid.addEventListener('change', () => { custom.value = ''; });
  return {
    row: h('div', { class: 'field' }, label, grid, custom),
    read: () => custom.value.trim() || (grid.querySelector('input:checked') || { value: '' }).value,
    setLabel: (text) => { label.textContent = text; },
    setOptions,
  };
}

function openForm({ title, note, fields, submitLabel = 'Save', onSubmit, onDelete, deleteLabel = 'Delete', onChange, extra }) {
  const sheet = sheetEl();
  padFields = [];
  padActive = null;
  const refs = Object.fromEntries(fields.map((f) => [f.name, buildField(f)]));
  const values = () => Object.fromEntries(fields.map((f) => [f.name, refs[f.name].read()]));
  const error = h('p', { class: 'form-error', role: 'alert' });
  const close = () => sheet.close();

  const form = h('form', {
    novalidate: true,
    onsubmit: (event) => {
      event.preventDefault();
      const problem = onSubmit(values());
      if (problem) { error.textContent = problem; return; }
      close();
    },
    oninput: () => {
      error.textContent = '';
      if (onChange) onChange(values(), refs);
    },
    onkeydown: (event) => {
      if (!padFields.length || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.metaKey || event.ctrlKey) return;
      const key = event.key === 'Backspace' ? 'del' : event.key;
      if (PAD_KEYS.includes(key)) { event.preventDefault(); padPress(key, { currency: App.state.currency }); form.dispatchEvent(new Event('input')); }
    },
  },
  h('div', { class: 'grabber' }),
  h('h2', { class: 'sheet-title' }, title),
  note && h('p', { class: 'sheet-note' }, note),
  fields.map((f) => refs[f.name].row),
  error,
  h('div', { class: 'sheet-actions' },
    h('button', { type: 'button', class: 'btn quiet', onclick: close }, 'Cancel'),
    h('button', { type: 'submit', class: 'btn primary' }, submitLabel)),
  extra && h('button', { type: 'button', class: 'btn quiet wide', onclick: () => { extra.onClick(); close(); } }, extra.label),
  onDelete && h('button', { type: 'button', class: 'btn danger wide', onclick: () => { onDelete(); close(); } }, deleteLabel));

  sheet.replaceChildren(form);
  if (onChange) onChange(values(), refs);
  sheet.showModal();
}

/* ---------- Money in / money out ---------- */

function openTx(existing) {
  const editing = Boolean(existing);
  const tx = existing || { type: 'expense', amount: '', category: '', note: '', date: todayStr() };
  let shownType = null;

  openForm({
    title: editing ? 'Edit entry' : 'New entry',
    submitLabel: editing ? 'Save' : 'Add',
    fields: [
      { name: 'type', type: 'segmented', label: 'Type', value: tx.type,
        options: [{ value: 'expense', label: 'Spending' }, { value: 'income', label: 'Income' }] },
      { name: 'amount', type: 'amount', label: `Amount (${App.currency().symbol})`, value: tx.amount, big: true, placeholder: '0', autofocus: true },
      { name: 'category', type: 'choice', label: 'Category', value: tx.category },
      { name: 'note', type: 'text', label: 'Note (optional)', value: tx.note || '' },
      { name: 'date', type: 'date', label: 'Date', value: tx.date },
    ],
    onChange: (v, refs) => {
      if (v.type === shownType) return;
      shownType = v.type;
      const isIncome = v.type === 'income';
      refs.category.setLabel(isIncome ? 'Where from' : 'Category');
      refs.category.setOptions(isIncome ? App.state.sources : App.state.categories, v.type === tx.type ? tx.category : '', v.type);
    },
    onSubmit: (v) => {
      const amount = parseAmount(v.amount);
      if (!(amount > 0)) return 'Enter an amount above zero.';
      if (!v.category) return v.type === 'income' ? 'Say where the money came from.' : 'Pick a category.';
      if (!isDate(v.date)) return 'Pick a date.';

      const state = App.state;
      const listKey = v.type === 'income' ? 'sources' : 'categories';
      const known = state[listKey].find((name) => name.toLowerCase() === v.category.toLowerCase());
      const entry = { ...tx, id: tx.id || uid(), type: v.type, amount, category: known || v.category, note: v.note, date: v.date };
      const isCorrection = editing && tx.importKey && (tx.category !== entry.category || tx.type !== entry.type);
      App.view.month = monthKey(v.date);
      App.commit({
        ...state,
        rules: isCorrection
          ? { ...state.rules, [normalizeDesc(tx.note || '')]: `${v.type === 'income' ? 'i' : 'e'}:${entry.category}` }
          : state.rules,
        [listKey]: known ? state[listKey] : [...state[listKey], v.category],
        transactions: editing
          ? state.transactions.map((t) => (t.id === tx.id ? entry : t))
          : [...state.transactions, entry],
      });
      return null;
    },
    onDelete: editing ? () => {
      App.commit({ ...App.state, transactions: App.state.transactions.filter((t) => t.id !== tx.id) });
      toast('Entry deleted');
    } : null,
  });
}

/* ---------- Accounts ---------- */

function openAccount(existing) {
  const account = existing || { name: '', balance: '' };
  openForm({
    title: existing ? 'Update balance' : 'New account',
    note: 'Type what the account holds today. Update it whenever you check your bank.',
    fields: [
      { name: 'name', type: 'text', label: 'Name', value: account.name, placeholder: 'Main account' },
      { name: 'balance', type: 'amount', label: `Balance (${App.currency().symbol})`, value: account.balance, big: true, placeholder: '0', autofocus: true },
    ],
    onSubmit: (v) => {
      const balance = parseAmount(v.balance);
      if (!v.name) return 'Give the account a name.';
      if (Number.isNaN(balance)) return 'Enter the balance as a number.';
      const state = App.state;
      const next = { id: account.id || uid(), name: v.name, balance };
      App.commit({
        ...state,
        accounts: existing ? state.accounts.map((a) => (a.id === account.id ? next : a)) : [...state.accounts, next],
      });
      return null;
    },
    onDelete: existing ? () => {
      App.commit({ ...App.state, accounts: App.state.accounts.filter((a) => a.id !== account.id) });
    } : null,
    deleteLabel: 'Remove',
  });
}

/* ---------- Debts ---------- */

/* `draft` is a debt skipped at sign-up (see pending.js): its name is known, the amount is not. */
function openDebt(existing, draft) {
  const debt = existing || { name: draft ? draft.name : '', lender: '', original: '', remaining: '', monthly: draft && draft.monthly ? draft.monthly : '' };
  const dropDraft = (state) => (draft ? withoutPending(state, (p) => p.id === draft.id) : pendingOf(state));
  const symbol = App.currency().symbol;
  openForm({
    title: existing ? 'Edit debt' : 'New debt',
    fields: [
      { name: 'name', type: 'text', label: 'What is it', value: debt.name, placeholder: 'Car loan', autofocus: !existing && !draft },
      { name: 'lender', type: 'text', label: 'Owed to (optional)', value: debt.lender || '' },
      { name: 'remaining', type: 'amount', label: `Still owed (${symbol})`, value: debt.remaining, placeholder: '0', autofocus: Boolean(draft) },
      { name: 'original', type: 'amount', label: `Started at (${symbol})`, value: debt.original, placeholder: '0' },
      { name: 'monthly', type: 'amount', label: `Monthly payment (${symbol})`, value: debt.monthly, placeholder: '0' },
    ],
    onSubmit: (v) => {
      const remaining = parseAmount(v.remaining);
      const startedAt = v.original === '' ? remaining : parseAmount(v.original);
      const monthly = v.monthly === '' ? 0 : parseAmount(v.monthly);
      if (!v.name) return 'Give the debt a name.';
      if (!(remaining >= 0)) return 'Enter how much is still owed.';
      if (!(startedAt >= 0) || !(monthly >= 0)) return 'Amounts must be numbers, zero or above.';
      const state = App.state;
      const next = { id: debt.id || uid(), name: v.name, lender: v.lender, remaining, original: Math.max(startedAt, remaining), monthly };
      App.commit({
        ...state,
        debts: existing ? state.debts.map((d) => (d.id === debt.id ? next : d)) : [...state.debts, next],
        pending: dropDraft(state),
      });
      return null;
    },
    onDelete: existing ? () => {
      App.commit({ ...App.state, debts: App.state.debts.filter((d) => d.id !== debt.id) });
    } : draft ? () => App.commit({ ...App.state, pending: dropDraft(App.state) }) : null,
    deleteLabel: draft ? 'I do not owe this' : 'Remove',
  });
}

function openPayment(debt) {
  const suggested = Math.min(debt.monthly || debt.remaining, debt.remaining);
  openForm({
    title: `Pay ${debt.name}`,
    note: `${App.money(debt.remaining)} still owed. The payment is also logged as spending.`,
    submitLabel: 'Record payment',
    fields: [
      { name: 'amount', type: 'amount', label: `Amount (${App.currency().symbol})`, value: suggested, big: true, autofocus: true },
      { name: 'date', type: 'date', label: 'Date', value: todayStr() },
    ],
    onSubmit: (v) => {
      const amount = parseAmount(v.amount);
      if (!(amount > 0)) return 'Enter an amount above zero.';
      if (amount > debt.remaining) return `That is more than what is left (${App.money(debt.remaining)}).`;
      if (!isDate(v.date)) return 'Pick a date.';
      const state = App.state;
      const factor = 10 ** App.currency().decimals;
      const remaining = Math.round((debt.remaining - amount) * factor) / factor;
      const entry = { id: uid(), type: 'expense', amount, category: DEBT_CATEGORY, note: `${debt.name} payment`, date: v.date, debtId: debt.id };
      App.commit({
        ...state,
        categories: state.categories.includes(DEBT_CATEGORY) ? state.categories : [...state.categories, DEBT_CATEGORY],
        debts: state.debts.map((d) => (d.id === debt.id ? { ...d, remaining } : d)),
        transactions: [...state.transactions, entry],
      });
      toast(remaining === 0 ? `${debt.name} is cleared` : 'Payment recorded');
      return null;
    },
  });
}

/* ---------- Bills and limits ---------- */

function payBill(bill) {
  const state = App.state;
  const entry = { id: uid(), type: 'expense', amount: bill.amount, category: bill.category, note: bill.name, date: todayStr(), billId: bill.id };
  App.commit({ ...state, transactions: [...state.transactions, entry] });
  toast(`${bill.name} marked as paid`);
}

/* `draft` is a bill skipped at sign-up (see pending.js): its name is known, the amount is not. */
function openBill(existing, isPaid, draft) {
  const bill = existing || { name: draft ? draft.name : '', amount: '', day: '', category: draft ? draft.category : 'Bills & subscriptions' };
  const dropDraft = (state) => (draft ? withoutPending(state, (p) => p.id === draft.id) : pendingOf(state));
  openForm({
    title: existing ? 'Edit bill' : 'New monthly bill',
    note: existing || draft ? null : 'Rent, subscriptions, savings: anything that comes out every month.',
    fields: [
      { name: 'name', type: 'text', label: 'What is it', value: bill.name, placeholder: 'Rent', autofocus: !existing && !draft },
      { name: 'amount', type: 'amount', label: `Amount each month (${App.currency().symbol})`, value: bill.amount, placeholder: '0', autofocus: Boolean(draft) },
      { name: 'day', type: 'number', label: 'Day of the month it is due (optional)', value: bill.day ?? '', placeholder: 'Any day' },
      { name: 'category', type: 'choice', label: 'Category', value: bill.category },
    ],
    onChange: (v, refs) => {
      if (refs.category.isReady) return;
      refs.category.isReady = true;
      refs.category.setOptions(App.state.categories, bill.category, 'expense');
    },
    onSubmit: (v) => {
      const amount = parseAmount(v.amount);
      const day = v.day === '' ? null : Number(v.day);
      if (!v.name) return 'Give the bill a name.';
      if (!(amount > 0)) return 'Enter an amount above zero.';
      if (day !== null && (!Number.isInteger(day) || day < 1 || day > 31)) return 'The day must be between 1 and 31, or left empty.';
      if (!v.category) return 'Pick a category.';
      const state = App.state;
      const known = state.categories.find((name) => name.toLowerCase() === v.category.toLowerCase());
      const next = { id: bill.id || uid(), name: v.name, amount, day, category: known || v.category };
      App.commit({
        ...state,
        categories: known ? state.categories : [...state.categories, v.category],
        bills: existing ? state.bills.map((b) => (b.id === bill.id ? next : b)) : [...state.bills, next],
        pending: dropDraft(state),
      });
      return null;
    },
    extra: existing && !isPaid ? { label: 'Mark as paid today', onClick: () => payBill(bill) } : null,
    onDelete: existing ? () => {
      App.commit({ ...App.state, bills: App.state.bills.filter((b) => b.id !== bill.id) });
    } : draft ? () => App.commit({ ...App.state, pending: dropDraft(App.state) }) : null,
    deleteLabel: draft ? 'I do not pay this' : 'Remove',
  });
}

function openLimits() {
  const state = App.state;
  const symbol = App.currency().symbol;
  openForm({
    title: 'Monthly limits',
    note: 'The most you want to spend in a month. Leave a box empty for no limit.',
    fields: state.categories.filter((name) => name !== DEBT_CATEGORY).map((name, i) => (
      { name: `limit-${i}`, key: name, type: 'amount', label: `${name} (${symbol})`, value: state.limits[name] ?? '', placeholder: 'No limit' })),
    onSubmit: (v) => {
      const names = state.categories.filter((name) => name !== DEBT_CATEGORY);
      const limits = {};
      for (let i = 0; i < names.length; i += 1) {
        const text = v[`limit-${i}`];
        if (text === '') continue;
        const amount = parseAmount(text);
        if (!(amount > 0)) return `${names[i]}: enter a number above zero, or leave it empty.`;
        limits[names[i]] = amount;
      }
      App.commit({ ...App.state, limits, pending: withoutPending(App.state, (p) => p.kind === 'cap' && limits[p.category] != null) });
      return null;
    },
  });
}

/* ---------- Goals ---------- */

const MONTH_HINT = 'Year and month, like 2027-12';

/* `draft` is a goal skipped at sign-up (see pending.js): its name and date are known, the amount is not. */
function openGoal(existing, draft) {
  const goal = existing || { name: draft ? draft.name : '', target: '', saved: 0, due: draft && isMonth(draft.due) ? draft.due : shiftMonth(monthKey(todayStr()), 11) };
  const dropDraft = (state) => (draft ? withoutPending(state, (p) => p.id === draft.id) : pendingOf(state));
  const symbol = App.currency().symbol;
  /* A skipped safety cushion is sized from the monthly bills, once none of them is still missing. */
  const monthlyCosts = App.state.bills.reduce((total, b) => total + b.amount, 0) + App.state.debts.reduce((total, d) => total + d.monthly, 0);
  const canSizeCushion = Boolean(draft && draft.cushionMonths) && !hasPending(['bill', 'debt']) && monthlyCosts > 0;
  if (canSizeCushion) goal.target = Math.round(draft.cushionMonths * monthlyCosts);
  openForm({
    title: existing ? 'Edit goal' : 'New goal',
    note: canSizeCushion ? `${draft.cushionMonths} ${draft.cushionMonths === 1 ? 'month' : 'months'} of your bills and debt payments is ${App.money(goal.target)}. Change it if you want a different amount.`
      : existing || draft ? null : 'Name it, price it, date it. The app works out what to move each month.',
    fields: [
      { name: 'name', type: 'text', label: 'What is it for', value: goal.name, placeholder: 'Safety cushion', autofocus: !existing && !draft },
      { name: 'target', type: 'amount', label: `How much (${symbol})`, value: goal.target, placeholder: '0', autofocus: Boolean(draft) },
      { name: 'due', type: 'month', label: 'Reach it by', value: goal.due, placeholder: MONTH_HINT },
      { name: 'saved', type: 'amount', label: `Already put aside (${symbol})`, value: goal.saved, placeholder: '0' },
    ],
    onSubmit: (v) => {
      const target = parseAmount(v.target);
      const saved = v.saved === '' ? 0 : parseAmount(v.saved);
      if (!v.name) return 'Give the goal a name.';
      if (!(target > 0)) return 'Enter how much the goal needs.';
      if (!isMonth(v.due)) return `Pick the month to reach it by. ${MONTH_HINT}.`;
      if (!(saved >= 0)) return 'Already put aside must be zero or more.';
      const state = App.state;
      const next = { id: goal.id || uid(), name: v.name, target, saved, due: v.due };
      App.commit({ ...state, goals: existing ? state.goals.map((g) => (g.id === goal.id ? next : g)) : [...state.goals, next], pending: dropDraft(state) });
      return null;
    },
    onDelete: !existing ? (draft ? () => App.commit({ ...App.state, pending: dropDraft(App.state) }) : null) : () => {
      const state = App.state;
      App.commit({
        ...state,
        goals: state.goals.filter((g) => g.id !== goal.id),
        transactions: state.transactions.map((t) => (t.goalId === goal.id ? { ...t, goalId: null } : t)),
      });
    },
    deleteLabel: draft ? 'I do not want this goal' : 'Remove goal',
  });
}

/* Moving money into a goal takes it out of spendable money and is not counted as spending. */
function openGoalMoney(goal, suggested) {
  openForm({
    title: `Add to ${goal.name}`,
    note: `${App.money(goal.saved)} of ${App.money(goal.target)} so far. This comes out of your spendable money.`,
    submitLabel: 'Move it',
    fields: [
      { name: 'amount', type: 'amount', label: `Amount (${App.currency().symbol})`, value: suggested ? Math.ceil(suggested) : '', big: true, placeholder: '0', autofocus: true },
      { name: 'date', type: 'date', label: 'Date', value: todayStr() },
    ],
    onSubmit: (v) => {
      const amount = parseAmount(v.amount);
      if (!(amount > 0)) return 'Enter an amount above zero.';
      if (!isDate(v.date)) return 'Pick a date.';
      const state = App.state;
      const entry = { id: uid(), type: 'saving', amount, category: goal.name, note: '', date: v.date, goalId: goal.id };
      App.commit({
        ...state,
        goals: state.goals.map((g) => (g.id === goal.id ? { ...g, saved: g.saved + amount } : g)),
        transactions: [...state.transactions, entry],
      });
      toast(`${App.money(amount)} moved to ${goal.name}`);
      return null;
    },
  });
}

function openSavingEntry(entry) {
  const undo = () => {
    const state = App.state;
    App.commit({
      ...state,
      goals: state.goals.map((g) => (g.id === entry.goalId ? { ...g, saved: Math.max(0, g.saved - entry.amount) } : g)),
      transactions: state.transactions.filter((t) => t.id !== entry.id),
    });
    toast('Moved back to spendable money');
  };
  openForm({
    title: entry.category,
    note: `${App.money(entry.amount)} moved to this goal. Undo it to put the money back into spendable money.`,
    submitLabel: 'Keep it',
    fields: [],
    onSubmit: () => null,
    onDelete: undo,
    deleteLabel: 'Undo this move',
  });
}

function openDebtTarget() {
  const profile = App.state.profile;
  openForm({
    title: 'Debt-free by',
    note: 'Pick the month you want every debt cleared. Leave it empty for no target.',
    fields: [{ name: 'due', type: 'month', label: 'Month', value: profile.debtFreeBy || '', placeholder: MONTH_HINT }],
    onSubmit: (v) => {
      if (v.due !== '' && !isMonth(v.due)) return `${MONTH_HINT}.`;
      App.commit({ ...App.state, profile: { ...profile, debtFreeBy: v.due || null } });
      return null;
    },
  });
}

/* Correct spendable money to what is really in the bank right now. */
function openCash() {
  openForm({
    title: 'Spendable money',
    note: 'What you can spend right now: your everyday account plus cash. Not savings. Entries you add from today will move it.',
    fields: [{ name: 'amount', type: 'amount', label: `Right now (${App.currency().symbol})`, value: '', big: true, placeholder: '0', autofocus: true }],
    onSubmit: (v) => {
      const amount = parseAmount(v.amount);
      if (Number.isNaN(amount)) return 'Enter the amount as a number.';
      const wasMissing = hasPending(['cash']);
      App.commit({ ...App.state, cash: { amount, date: todayStr() }, pending: withoutPending(App.state, (p) => p.kind === 'cash') });
      toast(wasMissing ? 'Spendable money added' : 'Spendable money corrected');
      return null;
    },
  });
}

/* ---------- Settings and backup ---------- */

function exportBackup() {
  const blob = new Blob([Vault.exportText()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: `bilyo-backup-${todayStr()}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  toast('Backup saved. It opens only with your passcode.');
}

function importBackup(fileInput) {
  const file = fileInput.files[0];
  if (!file) return;
  if (file.size > MAX_BACKUP_BYTES) { toast('That file is too large to be a backup.'); return; }
  const reader = new FileReader();
  reader.onerror = () => toast('Could not read that file.');
  reader.onload = async () => {
    const passcode = window.prompt('Passcode this backup was saved with:');
    if (!passcode) return;
    if (!window.confirm('Replace everything here with this backup?')) return;
    const restored = await Vault.restore(String(reader.result), passcode);
    if (!restored) { toast('Wrong passcode, or not a bilyo backup.'); return; }
    App.state = restored;
    sheetEl().close();
    render();
    toast('Backup restored');
  };
  reader.readAsText(file);
}

function eraseEverything() {
  if (!window.confirm('Erase everything on this device and start again? This cannot be undone.')) return;
  Vault.erase();
  window.location.reload();
}

function openProfile() {
  const profile = App.state.profile;
  const symbol = App.currency().symbol;
  openForm({
    title: 'Your answers',
    fields: [
      { name: 'name', type: 'text', label: 'First name', value: profile.name || '' },
      { name: 'strictness', type: 'segmented', label: 'How hard to push', value: profile.strictness,
        options: Object.entries(STRICTNESS).map(([value, rule]) => ({ value, label: rule.label })) },
      { name: 'normalIncome', type: 'amount', label: `Income in a normal month (${symbol})`, value: profile.normalIncome || '' },
      { name: 'lowIncome', type: 'amount', label: `Income in a slow month (${symbol})`, value: profile.lowIncome || '' },
      { name: 'islamic', type: 'segmented', label: 'Islamic finance rules', value: profile.islamic === false ? 'no' : 'yes',
        options: [{ value: 'yes', label: 'Islamic rules on' }, { value: 'no', label: 'Off' }] },
    ],
    onSubmit: (v) => {
      const normalIncome = v.normalIncome === '' ? 0 : parseAmount(v.normalIncome);
      const lowIncome = v.lowIncome === '' ? 0 : parseAmount(v.lowIncome);
      if (!(normalIncome >= 0) || !(lowIncome >= 0)) return 'Income must be a number.';
      const isNowKnown = (p) => (p.kind === 'income' && normalIncome > 0) || (p.kind === 'slow' && lowIncome > 0);
      App.commit({ ...App.state, profile: { ...profile, name: v.name, strictness: v.strictness, normalIncome, lowIncome, islamic: v.islamic === 'yes' }, pending: withoutPending(App.state, isNowKnown) });
      return null;
    },
  });
}

function removeAiKey() {
  if (!window.confirm('Turn off the AI advisor and remove the key from this device?')) return;
  App.commit({ ...App.state, ai: { key: '', model: '', chat: [] } });
  sheetEl().close();
}

function openSettings() {
  const sheet = sheetEl();
  const select = h('select', { name: 'currency', onchange: () => App.commit({ ...App.state, currency: select.value }) },
    Object.entries(CURRENCIES).map(([code, c]) =>
      h('option', { value: code, selected: code === App.state.currency }, `${c.name} (${c.symbol})`)));
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: () => importBackup(fileInput) });
  const button = (label, onclick, tone = 'quiet') => h('button', { type: 'button', class: `btn ${tone} wide`, onclick }, label);

  sheet.replaceChildren(h('form', { onsubmit: (event) => { event.preventDefault(); sheet.close(); } },
    h('div', { class: 'grabber' }),
    h('h2', { class: 'sheet-title' }, 'Settings'),
    h('p', { class: 'sheet-note' }, 'Your numbers are saved encrypted on this device and open only with your passcode.'),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Currency'), select),
    h('div', { class: 'stack-buttons' },
      button('Change my answers', () => { sheet.close(); openProfile(); }),
      button('Lock now', () => window.location.reload()),
      button('Save a backup', exportBackup),
      button('Restore a backup', () => fileInput.click()),
      App.state.ai.key && button('Turn off AI advisor', removeAiKey),
      button('Erase everything', eraseEverything, 'danger'),
      fileInput),
    h('button', { type: 'submit', class: 'btn primary wide' }, 'Done')));
  sheet.showModal();
}
