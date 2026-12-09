'use strict';

/*
 * The money rules.
 * Safe to spend = money you have now, minus bills, debt payments and goal money still due this month.
 */

const MATCH_SHARE = 0.02;
const MATCH_FLOOR = 0.01;
const DEBT_PAYMENT_CATEGORY = 'Debt payments';
const GOAL_CATEGORY = 'Goals';

const amountsMatch = (a, b) => Math.abs(a - b) <= Math.max(b * MATCH_SHARE, MATCH_FLOOR);

/* Months from nowKey to dueKey, counting both ends. Never less than 1. */
function monthsLeft(dueKey, nowKey) {
  const [y1, m1] = nowKey.split('-').map(Number);
  const [y2, m2] = dueKey.split('-').map(Number);
  return Math.max(1, (y2 - y1) * 12 + (m2 - m1) + 1);
}

/* How much a goal needs this month to finish on time, and how much of that is still unpaid. */
function goalNeed(goal, nowKey, paidThisMonth) {
  const savedBefore = goal.saved - paidThisMonth;
  const gap = Math.max(0, goal.target - savedBefore);
  const perMonth = gap / monthsLeft(goal.due, nowKey);
  return { perMonth, remaining: Math.max(0, perMonth - paidThisMonth), isDone: goal.saved >= goal.target };
}

/* Money available now: the last known amount, moved by every entry dated after it.
   Entries marked isBeforeCash were already paid when that amount was given, so they do not move it. */
function cashAvailable(cash, transactions) {
  return transactions.reduce((total, t) => {
    if (t.date <= cash.date || t.isBeforeCash) return total;
    return t.type === 'income' ? total + t.amount : total - t.amount;
  }, cash.amount);
}

/*
 * Lists this month's fixed costs and marks the ones already paid.
 * A bill or debt counts as paid when an expense is linked to it, or when an unlinked
 * expense in the same category has the same amount (so statement uploads tick them off).
 * paidBy is the id of the entry that paid it, so fixed costs are not counted as everyday spending.
 */
function monthCommitments({ bills, debts, goals, monthEntries, nowKey }) {
  const pool = monthEntries.filter((t) => t.type === 'expense');
  const take = (test) => {
    const index = pool.findIndex(test);
    return index < 0 ? null : pool.splice(index, 1)[0];
  };
  const isFree = (t) => !t.billId && !t.debtId;

  const fromBills = [...bills].sort((a, b) => (a.day ?? 32) - (b.day ?? 32)).map((bill) => {
    const payment = take((t) => t.billId === bill.id)
      || take((t) => isFree(t) && t.category === bill.category && amountsMatch(t.amount, bill.amount));
    return {
      kind: 'bill', id: bill.id, name: bill.name, amount: bill.amount, day: bill.day, category: bill.category,
      isPaid: Boolean(payment), paidBy: payment ? payment.id : null,
    };
  });

  const fromDebts = debts.filter((d) => d.monthly > 0).map((debt) => {
    const payment = take((t) => t.debtId === debt.id)
      || take((t) => isFree(t) && t.category === DEBT_PAYMENT_CATEGORY && amountsMatch(t.amount, debt.monthly));
    const isPaid = Boolean(payment);
    return {
      kind: 'debt', id: debt.id, name: debt.name, amount: Math.min(debt.monthly, isPaid ? debt.monthly : debt.remaining),
      day: null, category: DEBT_PAYMENT_CATEGORY, isPaid, paidBy: payment ? payment.id : null, isCleared: debt.remaining <= 0,
    };
  }).filter((c) => c.isPaid || !c.isCleared);

  const fromGoals = goals.map((goal) => {
    const paid = monthEntries.reduce((total, t) => (t.type === 'saving' && t.goalId === goal.id ? total + t.amount : total), 0);
    const need = goalNeed(goal, nowKey, paid);
    const isPaid = need.remaining < MATCH_FLOOR;
    return {
      kind: 'goal', id: goal.id, name: goal.name, amount: isPaid ? paid : need.remaining,
      day: null, category: GOAL_CATEGORY, isPaid, isHidden: need.isDone && paid === 0,
    };
  }).filter((c) => !c.isHidden);

  return [...fromBills, ...fromDebts, ...fromGoals];
}

function safeToSpend(available, commitments, daysLeft) {
  const upcoming = commitments.reduce((total, c) => (c.isPaid ? total : total + c.amount), 0);
  const safe = available - upcoming;
  return { available, upcoming, safe, perDay: daysLeft > 0 ? safe / daysLeft : safe };
}

if (typeof module !== 'undefined') {
  module.exports = { monthCommitments, safeToSpend, amountsMatch, monthsLeft, goalNeed, cashAvailable };
}
