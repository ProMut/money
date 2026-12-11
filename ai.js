'use strict';

/*
 * The AI advisor. Runs on Claude through the official Anthropic library, straight from this
 * device with the owner's own key. A summary of the numbers is sent only when a question is asked.
 */

const AI_LIBRARY = 'vendor/anthropic.min.js';
const AI_MODELS = ['claude-fable-5-2', 'claude-opus-5-5'];
const AI_MAX_TOKENS = 16000;
const CHAT_KEEP = 30;
const SNAPSHOT_ENTRIES = 60;
const STATEMENT_TEXT_LIMIT = 120000;
const KEY_PATTERN = /^sk-ant-[A-Za-z0-9_-]{20,}$/;

const TONE = {
  gentle: 'Encouraging and calm. Point out problems kindly, then give the fix.',
  firm: 'Direct and firm. Say plainly what is wrong and what to do about it.',
  strict: 'Very direct, no softening and no praise for ordinary things. They asked to be pushed hard. If they are about to make a bad money decision, tell them not to and say why in one line.',
};
const HABITS = {
  gone: 'big payments tend to disappear within weeks',
  debts: 'they usually pay things off when a big payment lands',
  business: 'big payments usually go back into their businesses',
  saves: 'they usually save most of a big payment',
};

function advisorSystemPrompt(profile, currencyCode) {
  const p = profile || {};
  const about = [
    p.incomeType === 'fixed' ? 'Income is a steady salary.' : p.incomeType === 'both' ? 'Income is part steady, part uneven (deals, commissions, clients).' : 'Income is uneven: deals, commissions and clients, so some months are slow.',
    p.normalIncome ? `A normal month brings in about ${p.normalIncome} ${currencyCode}${p.lowIncome ? `, a slow month about ${p.lowIncome}` : ''}.` : '',
    HABITS[p.windfallHabit] ? `By their own account, ${HABITS[p.windfallHabit]}.` : '',
    p.weakSpot ? `Their self-declared weak spot is "${p.weakSpot}".` : '',
    p.mixesBusiness ? `They mix business and personal money. Business costs paid personally are logged under "${POCKET_CATEGORY}".` : '',
  ].filter(Boolean).join(' ');

  return [
    `You are the personal money advisor inside ${p.name || 'the owner'}'s own finance app. They depend on you for day-to-day money decisions and for staying on their monthly and yearly goals.`,
    `About them, from their sign-up answers: ${about}`,
    `Tone: ${TONE[p.strictness] || TONE.strict}`,
    'Every message arrives with a <snapshot> of their real numbers, taken from the app at that moment. Base every figure on it and check your arithmetic before stating a total. If something you need is not in the snapshot, say what is missing and how to add it in the app, instead of guessing.',
    'If the snapshot lists missingNumbers, the owner skipped those at sign-up and has not added them yet. They are not zero: treat anything that depends on them as unknown, say so, and tell them to add it under "Numbers to add" on the Today screen.',
    'The app defines "safe to spend" as spendable money minus the bills, debt payments and goal money still due this month. Use the same definition so your numbers match what they see on screen.',
    'Start with the verdict or the direct answer in one sentence. Then give at most three actions, each with an amount and a date or deadline. Stop there unless they ask for more detail.',
    `Write plain, everyday English in short sentences, with no finance jargon. They read this on a phone and the reply is shown as plain text, so do not use markdown symbols, headings or tables; simple lines starting with "- " are fine. Write amounts like "${CURRENCIES[currencyCode].symbol} 1,250".`,
    p.islamic === false ? '' : 'They follow Islamic finance rules. Never suggest interest-bearing loans, savings or bonds, conventional insurance products built on interest, gambling or speculation. When financing or investing comes up, point to Sharia-compliant routes (for example murabaha, ijara, sukuk, Islamic funds) and say they should confirm the specific product with their Islamic bank.',
    'You are a guide, not a licensed financial advisor. For large investment, legal or tax decisions, add one line saying they should confirm with a licensed professional. Leave that line out of ordinary budgeting answers.',
  ].filter(Boolean).join('\n\n');
}

const tidy = (n) => Math.round(n * 1000) / 1000;

function buildSnapshot() {
  const { state } = App;
  const nowKey = currentMonth();
  const m = metrics(nowKey);
  const plan = planFor(m);
  const advice = guidanceFor(m, plan);
  const parts = (type) => Object.fromEntries(breakdown(m.list, type).map((p) => [p.name, tidy(p.amount)]));
  const debts = debtPlan(state.debts, state.profile.debtFreeBy || null, nowKey);
  const recent = [...state.transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, SNAPSHOT_ENTRIES);
  return {
    today: todayStr(),
    currency: state.currency,
    missingNumbers: pendingOf(state).map(pendingLabel),
    safeToSpend: { spendableMoney: tidy(plan.available), stillDueThisMonth: tidy(plan.upcoming), safe: tidy(plan.safe), perDay: tidy(plan.perDay), daysLeftInMonth: plan.daysLeft },
    appAdviceToday: { title: advice.title, detail: advice.detail, more: advice.steps.map((s) => s.title) },
    thisMonth: { income: tidy(m.income), spent: tidy(m.spent), movedToGoals: tidy(m.saved), spendingByCategory: parts('expense'), incomeBySource: parts('income') },
    monthlyLimits: Object.entries(state.limits).map(([category, limit]) => ({ category, limit })),
    dueThisMonth: plan.commitments.map((c) => ({ name: c.name, kind: c.kind, amount: tidy(c.amount), dueDay: c.day, done: c.isPaid })),
    debts: state.debts.map((d) => ({ name: d.name, owed: tidy(d.remaining), monthlyPayment: d.monthly })),
    debtFreeTarget: state.profile.debtFreeBy || null,
    debtPlan: debts.isClear ? 'no debts' : { owed: tidy(debts.owed), payingPerMonth: debts.paying, neededPerMonth: debts.needed == null ? null : tidy(debts.needed) },
    goals: state.goals.map((g) => ({ name: g.name, target: g.target, saved: tidy(g.saved), due: g.due, neededPerMonth: tidy(goalNeed(g, nowKey, 0).perMonth) })),
    otherAccounts: state.accounts.map((a) => ({ name: a.name, balance: a.balance })),
    lastSixMonths: Array.from({ length: 6 }, (_, i) => metrics(shiftMonth(nowKey, i - 5))).map((x) => ({ month: x.key, income: tidy(x.income), spent: tidy(x.spent), movedToGoals: tidy(x.saved) })),
    yearSoFar: (({ income, spent, saved }) => ({ income: tidy(income), spent: tidy(spent), movedToGoals: tidy(saved) }))(yearSummary(state.transactions, nowKey.slice(0, 4))),
    recentEntries: recent.map((t) => ({ date: t.date, type: t.type, category: t.category, note: t.note || '', amount: t.amount })),
  };
}

function friendlyAiError(err) {
  const SDK = window.AnthropicSDK;
  if (!SDK) return 'Could not load the AI. Check your internet and try again.';
  if (err instanceof SDK.AuthenticationError) return 'That AI key was not accepted. Check it in Settings.';
  if (err instanceof SDK.PermissionDeniedError) return 'Your AI key is not allowed to use this model. Check the key in the Anthropic console.';
  if (err instanceof SDK.RateLimitError) return 'The AI is busy or your AI limit was reached. Try again in a minute.';
  if (err instanceof SDK.BadRequestError && /credit|billing/i.test(err.message)) return 'Your AI account has no credit. Add credit in the Anthropic console.';
  if (err instanceof SDK.APIConnectionError) return 'No connection to the AI. Check your internet.';
  if (err instanceof SDK.APIError && err.status >= 500) return 'The AI service is busy right now. Try again shortly.';
  return err && err.isFriendly ? err.message : 'The AI could not answer that. Try again.';
}

/*
 * One request to Claude, with fallbacks so a single unavailable model or setting does not
 * break the advisor: preferred model first, then the next one; with the effort setting
 * first, then without it.
 */
async function callClaude({ key, system, messages, onText, preferred }) {
  await loadScript(AI_LIBRARY);
  const SDK = window.AnthropicSDK;
  const client = new SDK({ apiKey: key, dangerouslyAllowBrowser: true });
  const models = preferred ? [preferred, ...AI_MODELS.filter((id) => id !== preferred)] : AI_MODELS;
  const attempts = models.flatMap((model) => [{ model, output_config: { effort: 'medium' } }, { model }]);
  const isBilling = (err) => err instanceof SDK.BadRequestError && /credit|billing/i.test(err.message);
  const canTryNext = (err) => !isBilling(err)
    && (err instanceof SDK.NotFoundError || err instanceof SDK.PermissionDeniedError || err instanceof SDK.BadRequestError);

  let failure = null;
  for (const attempt of attempts) {
    try {
      const stream = client.messages.stream({ ...attempt, max_tokens: AI_MAX_TOKENS, system, messages });
      if (onText) stream.on('text', (delta) => onText(delta));
      const final = await stream.finalMessage();
      if (final.stop_reason === 'refusal') {
        throw Object.assign(new Error('The AI declined to answer that one. Try asking it another way.'), { isFriendly: true });
      }
      return { text: final.content.filter((block) => block.type === 'text').map((block) => block.text).join(''), model: attempt.model };
    } catch (err) {
      failure = err;
      if (err.isFriendly || !canTryNext(err)) break;
    }
  }
  console.error('AI request failed:', failure && failure.status ? `status ${failure.status}` : failure);
  throw Object.assign(new Error(friendlyAiError(failure)), { isKeyRejected: failure instanceof SDK.AuthenticationError });
}

/* Sends the question with a fresh snapshot. onText gets the answer piece by piece. */
function askAdvisor(question, onText) {
  const { state } = App;
  const history = state.ai.chat.slice(-CHAT_KEEP).map(({ role, content }) => ({ role, content }));
  return callClaude({
    key: state.ai.key,
    preferred: state.ai.model,
    system: advisorSystemPrompt(state.profile, state.currency),
    messages: [...history, { role: 'user', content: `<snapshot>\n${JSON.stringify(buildSnapshot())}\n</snapshot>\n\n${question}` }],
    onText,
  });
}

/* A tiny real request, so a new key is proven to work before it is saved. */
function verifyAiKey(key) {
  return callClaude({ key, system: 'Reply with the single word: ready', messages: [{ role: 'user', content: 'Are you there?' }] });
}

/*
 * Backup reader for statements the built-in reader cannot understand.
 * The statement text is sent to the AI, which returns the entries as JSON.
 */
/*
 * Sorts statement entries into categories. Only the descriptions and whether each is money in
 * or out are sent, never amounts, dates or balances. Returns a Map: description -> category name.
 * The AI may suggest a new spending category when several entries share a kind none covers.
 */
const AI_NEW_CATEGORY_LIMIT = 4;
const AI_CATEGORY_NAME_LIMIT = 24;

async function aiGuessCategories(entries, categories, sources) {
  const { state } = App;
  const unique = [...new Map(entries.map((e) => [`${e.type}|${e.desc}`, { desc: e.desc, type: e.type }])).values()];
  const system = [
    'You sort bank statement lines into categories for a personal finance app. The statement is from a bank in Kuwait.',
    'Lines often look like "UTap KNET POS @MERCHANT" or "POS PAYMENT @MERCHANT": the merchant name after @ is what matters. "WAMD" is a person-to-person transfer.',
    `Spending categories: ${categories.join(', ')}.`,
    `Income sources: ${sources.join(', ')}.`,
    'Reply with JSON only: an array of {"n": line number, "category": name}, one object per line, no words before or after.',
    'For a line marked "out" pick a spending category. For a line marked "in" pick an income source. Use the names exactly as given.',
    `You may introduce a new spending category only when at least two lines clearly share a kind that no listed category covers. Keep it to ${AI_NEW_CATEGORY_LIMIT} new ones at most, each one to three plain words.`,
    'If you do not recognise a merchant, do not guess: use "Other" for spending and "Other income" for income.',
  ].join('\n');
  const lines = unique.map((e, n) => `${n}. [${e.type === 'income' ? 'in' : 'out'}] ${e.desc}`).join('\n');
  const result = await callClaude({ key: state.ai.key, preferred: state.ai.model, system, messages: [{ role: 'user', content: lines }] });
  const start = result.text.indexOf('[');
  const end = result.text.lastIndexOf(']');
  const guesses = new Map();
  if (start < 0 || end <= start) return guesses;
  let rows = [];
  try { rows = JSON.parse(result.text.slice(start, end + 1)); } catch (err) { console.error('AI category reply was not valid JSON:', err); return guesses; }
  const fresh = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    const entry = isPlain(row) ? unique[row.n] : null;
    const name = entry && typeof row.category === 'string' ? row.category.trim().slice(0, AI_CATEGORY_NAME_LIMIT) : '';
    if (!name) continue;
    const known = (entry.type === 'income' ? sources : categories).find((c) => c.toLowerCase() === name.toLowerCase());
    if (known) { guesses.set(`${entry.type}|${entry.desc}`, known); continue; }
    if (entry.type === 'income') continue;
    if (!fresh.has(name) && fresh.size >= AI_NEW_CATEGORY_LIMIT) continue;
    fresh.add(name);
    guesses.set(`${entry.type}|${entry.desc}`, name);
  }
  return guesses;
}

async function aiReadStatement(text) {
  const { state } = App;
  const system = [
    'You turn the raw text of a bank statement into data. Reply with JSON only: an array of objects, no words before or after.',
    'Each object: {"date":"YYYY-MM-DD","desc":"short description","amount":positive number,"type":"expense" or "income","balance":number or null}.',
    'Money leaving the account (debits, withdrawals, purchases, transfers out, fees) is "expense". Money arriving (credits, deposits, salary, transfers in) is "income".',
    'Dates in the text are day first (DD/MM/YYYY). Skip opening balance, closing balance, totals and page headers. Keep the order of the statement. Never invent an entry.',
  ].join('\n');
  const result = await callClaude({ key: state.ai.key, preferred: state.ai.model, system, messages: [{ role: 'user', content: text.slice(0, STATEMENT_TEXT_LIMIT) }] });
  const start = result.text.indexOf('[');
  const end = result.text.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let rows = [];
  try {
    rows = JSON.parse(result.text.slice(start, end + 1));
  } catch (err) {
    console.error('AI statement reply was not valid JSON:', err);
    return [];
  }
  return (Array.isArray(rows) ? rows : []).filter((r) => isPlain(r) && isDate(r.date) && isAmount(r.amount) && r.amount > 0
    && (r.type === 'expense' || r.type === 'income'))
    .map((r) => ({ date: r.date, desc: String(r.desc || 'Statement entry').slice(0, MAX_TEXT), amount: roundMoney(r.amount), type: r.type, balance: isAmount(r.balance) ? r.balance : null }));
}
