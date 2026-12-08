'use strict';

/* Safe to spend: income this month, minus what is spent, minus bills and debt payments still to come. */

const MATCH_SHARE = 0.02;
const MATCH_FLOOR = 0.01;
const DEBT_PAYMENT_CATEGORY = 'Debt payments';

const amountsMatch = (a, b) => Math.abs(a - b) <= Math.max(b * MATCH_SHARE, MATCH_FLOOR);

/*
 * Lists this month's fixed costs and marks the ones already paid.
 * A cost counts as paid when an expense is linked to it, or when an unlinked
 * expense in the same category has the same amount (so statement uploads tick bills off).
 */
function monthCommitments(bills, debts, monthExpenses) {
  const pool = [...monthExpenses];
  const take = (test) => {
    const index = pool.findIndex(test);
    if (index < 0) return false;
    pool.splice(index, 1);
    return true;
  };
  const isFree = (t) => !t.billId && !t.debtId;

  const fromBills = [...bills].sort((a, b) => a.day - b.day).map((bill) => ({
    kind: 'bill', id: bill.id, name: bill.name, amount: bill.amount, day: bill.day, category: bill.category,
    isPaid: take((t) => t.billId === bill.id)
      || take((t) => isFree(t) && t.category === bill.category && amountsMatch(t.amount, bill.amount)),
  }));
  const fromDebts = debts.filter((d) => d.monthly > 0).map((debt) => {
    const isPaid = take((t) => t.debtId === debt.id)
      || take((t) => isFree(t) && t.category === DEBT_PAYMENT_CATEGORY && amountsMatch(t.amount, debt.monthly));
    return {
      kind: 'debt', id: debt.id, name: debt.name, amount: Math.min(debt.monthly, isPaid ? debt.monthly : debt.remaining),
      day: null, category: DEBT_PAYMENT_CATEGORY, isPaid, isCleared: debt.remaining <= 0,
    };
  }).filter((c) => c.isPaid || !c.isCleared);
  return [...fromBills, ...fromDebts];
}

function safeToSpend(income, spent, commitments, daysLeft) {
  const upcoming = commitments.reduce((total, c) => (c.isPaid ? total : total + c.amount), 0);
  const safe = income - spent - upcoming;
  return { upcoming, safe, perDay: daysLeft > 0 ? safe / daysLeft : safe };
}

if (typeof module !== 'undefined') module.exports = { monthCommitments, safeToSpend, amountsMatch };
