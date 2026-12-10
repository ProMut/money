'use strict';

/*
 * Numbers the owner skipped at sign-up ("I don't have this now").
 * They are kept apart from the real data, so a skipped number is never counted as zero.
 * Each one waits on the Today screen until it is added or removed.
 *
 * item: { id, kind: 'income' | 'slow' | 'cash' | 'bill' | 'debt' | 'goal' | 'cap', name?, category?, monthly?, due? }
 */

const pendingOf = (state) => (state && state.pending) || [];
const hasPending = (kinds) => pendingOf(App.state).some((p) => kinds.includes(p.kind));
const withoutPending = (state, test) => pendingOf(state).filter((p) => !test(p));

function pendingLabel(p) {
  if (p.kind === 'income') return 'Income in a normal month';
  if (p.kind === 'slow') return 'Income in a slow month';
  if (p.kind === 'cash') return 'What you can spend right now';
  if (p.kind === 'bill') return `${p.name}: amount`;
  if (p.kind === 'debt') return `${p.name}: owed`;
  if (p.kind === 'goal') return `${p.name}: target`;
  return `Monthly cap for ${p.category}`;
}

function pendingHint(p) {
  if (p.kind === 'income' || p.kind === 'slow') return 'Your monthly plan needs it';
  if (p.kind === 'cash') return 'Safe to spend needs it';
  if (p.kind === 'cap') return 'No limit until you set one';
  return 'Not counted until you add it';
}

function openPendingIncome(p) {
  const isSlow = p.kind === 'slow';
  openForm({
    title: pendingLabel(p),
    note: isSlow ? 'What comes in when business is quiet. Zero is allowed.' : 'A rough number is fine. You can change it later in Settings.',
    fields: [{ name: 'amount', type: 'amount', label: `Amount (${App.currency().symbol})`, value: '', big: true, placeholder: '0', autofocus: true }],
    onSubmit: (v) => {
      const amount = parseAmount(v.amount);
      const state = App.state;
      const profile = state.profile;
      const isFixed = profile.incomeType === 'fixed';
      const slowIsKnown = !isFixed && !hasPending(['slow']);
      if (isSlow) {
        if (!(amount >= 0)) return 'Enter a number. Zero is allowed.';
        if (!hasPending(['income']) && amount > profile.normalIncome) return 'A slow month cannot be more than a normal one.';
      } else {
        if (!(amount > 0)) return 'Enter what a normal month brings in.';
        if (slowIsKnown && profile.lowIncome > amount) return 'A normal month cannot be less than a slow one.';
      }
      const changes = isSlow ? { lowIncome: amount } : { normalIncome: amount, ...(isFixed ? { lowIncome: amount } : {}) };
      App.commit({ ...state, profile: { ...profile, ...changes }, pending: withoutPending(state, (x) => x.id === p.id) });
      toast('Added');
      return null;
    },
  });
}

function openPendingCap(p) {
  const drop = () => App.commit({ ...App.state, pending: withoutPending(App.state, (x) => x.id === p.id) });
  openForm({
    title: 'Monthly cap',
    note: `The most you will spend on ${p.category} in a month. Go over it and the app tells you to stop.`,
    fields: [{ name: 'amount', type: 'amount', label: `${p.category} (${App.currency().symbol})`, value: '', big: true, placeholder: '0', autofocus: true }],
    onSubmit: (v) => {
      const amount = parseAmount(v.amount);
      if (!(amount > 0)) return 'Enter the cap.';
      const state = App.state;
      App.commit({ ...state, limits: { ...state.limits, [p.category]: amount }, pending: withoutPending(state, (x) => x.id === p.id) });
      toast('Cap set');
      return null;
    },
    onDelete: drop,
    deleteLabel: 'No cap for now',
  });
}

function openPending(p) {
  if (p.kind === 'income' || p.kind === 'slow') openPendingIncome(p);
  else if (p.kind === 'cash') openCash();
  else if (p.kind === 'bill') openBill(null, false, p);
  else if (p.kind === 'debt') openDebt(null, p);
  else if (p.kind === 'goal') openGoal(null, p);
  else openPendingCap(p);
}

function pendingSection() {
  const list = pendingOf(App.state);
  if (!list.length) return null;
  return [
    sectionHead('Numbers to add', `${list.length} left`),
    h('div', { class: 'group' }, list.map((p) => h('button', { class: 'cell', onclick: () => openPending(p), 'aria-label': `Add ${pendingLabel(p)}` },
      h('span', { class: 'glyph ink' }, icon('plus', 20)),
      h('span', { class: 'cell-body' },
        h('p', { class: 'cell-title' }, pendingLabel(p)),
        h('p', { class: 'cell-sub' }, pendingHint(p))),
      h('span', { class: 'chev' }, icon('chevron', 18))))),
  ];
}
