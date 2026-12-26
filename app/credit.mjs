// Valores persistidos continuam em reais. Todas as operações usam centavos.
function check(condition, message) {
  if (!condition) throw new Error(message);
}

export function cents(value) {
  if (typeof value === "number") {
    // Tolera apenas o resíduo de ponto flutuante dos saldos antigos.
    const n = Math.round(value * 100);
    check(Number.isSafeInteger(n) && value >= 0 && Math.abs(value * 100 - n) < 0.0001,
      "Valor inválido. Confira os centavos.");
    return n;
  }
  const m = typeof value === "string" && /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim());
  check(m, "Informe um valor positivo ou zero com até duas casas decimais.");
  const n = Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0"));
  check(Number.isSafeInteger(n) && Math.round(n / 100 * 100) === n, "Valor fora do intervalo.");
  return n;
}

function civilDate(s) {
  check(typeof s === "string" && /^[1-9]\d{3}-\d\d-\d\d$/.test(s), "Informe o primeiro vencimento.");
  const d = new Date(s + "T00:00:00Z");
  check(Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s, "Data inexistente.");
  return d;
}

export function dueDate(start, frequency, offset) {
  const base = civilDate(start);
  check(["mensal", "quinzenal"].includes(frequency), "Frequência inválida.");
  const d = new Date(base);
  if (frequency === "quinzenal") d.setUTCDate(base.getUTCDate() + offset * 15);
  else {
    // Último dia do mês alvo, sempre ancorado no dia do primeiro vencimento.
    d.setUTCMonth(base.getUTCMonth() + offset + 1, 0);
    d.setUTCDate(Math.min(base.getUTCDate(), d.getUTCDate()));
  }
  check(d.getUTCFullYear() <= 9999, "Vencimento fora do calendário.");
  return d.toISOString().slice(0, 10);
}

export function schedule(total, terms, origin) {
  const { firstDueDate, paymentFrequency = "mensal", installmentCount } = terms;
  const count = Number(installmentCount);
  check(Number.isInteger(count) && count >= 1 && count <= 60, "Escolha entre 1 e 60 parcelas.");
  check(Number.isSafeInteger(total) && total >= count, "Cada parcela deve ter ao menos R$ 0,01.");
  const each = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => ({
    origin, number: i + 1, dueDate: dueDate(firstDueDate, paymentFrequency, i),
    amount: (each + Number(i < total % count)) / 100, paid: 0, paymentFrequency,
  }));
}

export function remaining(p) {
  const value = cents(p.amount) - cents(p.paid ?? 0);
  check(value >= 0, "Parcela com pagamento superior ao valor.");
  return value;
}

export function inspect(c) {
  const debt = cents(c.debt ?? c.used ?? 0);
  const rows = c.installments ?? [];
  check(Array.isArray(rows), "Formato de parcelas desconhecido.");
  let open = 0;
  let shifted = false;
  rows.forEach((p, i) => {
    civilDate(p.dueDate);
    open += remaining(p);
    // Identifica o calendário do cadastro antigo sem reescrever datas contratadas.
    if (!p.origin && c.firstDueDate && c.paymentFrequency !== "quinzenal" &&
        p.dueDate !== dueDate(c.firstDueDate, "mensal", i)) shifted = true;
  });
  return { debt, rows, open, shifted, mismatch: debt !== open };
}

function current(c) {
  const state = inspect(c);
  check(!state.mismatch, "Confira o saldo e regularize as parcelas na ficha do cliente antes de continuar.");
  check(!state.shifted, "Confira os vencimentos antigos e regularize a ficha no Crediário.");
  return state;
}

function withBalance(c, debt, installments) {
  const next = { ...c, debt: debt / 100, used: debt / 100, installments };
  check(!inspect(next).mismatch, "As parcelas não fecham com o saldo.");
  return next;
}

function withinLimit(c, amount) {
  const limit = cents(c.limit || 0);
  check(!limit || amount <= limit, "Limite insuficiente.");
}

export function newClient(fields, id) {
  const amount = cents(fields.creditAmount || 0);
  const c = { ...fields, id, limit: cents(fields.limit || 0) / 100,
    name: fields.name.trim(), phone: (fields.phone || "").trim(),
    cpf: (fields.cpf || "").trim(), address: (fields.address || "").trim(),
    paymentFrequency: fields.paymentFrequency || "mensal" };
  check(c.name, "Informe o nome do cliente.");
  check(amount || (!fields.installmentCount && !fields.firstDueDate), "Informe o valor a parcelar.");
  withinLimit(c, amount);
  return withBalance(c, amount, amount ? schedule(amount, c, "cadastro") : []);
}

function replace(data, c, next) {
  check(data.clients.filter(x => String(x.id) === String(c.id)).length === 1 && data.clients.includes(c),
    "Ficha desatualizada ou duplicada. Recarregue a página.");
  return { ...data, clients: data.clients.map(x => x === c ? next : x) };
}

export function addSale(data, c, sale, terms) {
  check(c, "Selecione o cliente.");
  const { debt, rows } = current(c);
  const amount = cents(sale.total);
  withinLimit(c, debt + amount);
  const plan = schedule(amount, terms, "venda-" + sale.id);
  const next = withBalance(c, debt + amount, [...rows, ...plan]);
  const receipt = { ...sale, clientId: c.id, installments: plan };
  return { ...replace(data, c, next), receipts: [receipt, ...data.receipts] };
}

export function receive(data, c, input, id, date) {
  const { rows, debt } = current(c);
  const value = cents(input);
  check(value > 0, "O recebimento precisa ser maior que zero.");
  check(value <= debt, "O valor supera o saldo em aberto.");
  let left = value;
  const allocations = [];
  const updated = rows.slice();
  const order = rows.map((p, i) => i).sort((a, b) =>
    rows[a].dueDate.localeCompare(rows[b].dueDate) || a - b);
  for (const index of order) {
    if (!left) break;
    const p = rows[index];
    const applied = Math.min(left, remaining(p));
    if (!applied) continue;
    updated[index] = { ...p, paid: (cents(p.paid ?? 0) + applied) / 100 };
    allocations.push({ origin: p.origin || "cadastro", number: p.number, dueDate: p.dueDate,
      value: applied / 100 });
    left -= applied;
  }
  check(!left, "Há saldo sem parcela. Regularize a ficha.");
  const next = withBalance(c, debt - value, updated);
  const entry = { id, clientId: c.id, kind: "Entrada", description: "Recebimento crediário · " + c.name,
    date, value: value / 100, previous: debt / 100, next: next.debt, allocations };
  return { ...replace(data, c, next), cash: [entry, ...data.cash] };
}

// Renegociação e conferência não alteram a dívida nem lançam dinheiro no caixa.
export function changePlan(data, c, action, terms, id, date) {
  const { debt, rows, mismatch, shifted } = inspect(c);
  check(["renegociação", "regularização", "ajuste", "cancelamento"].includes(action), "Ação inválida.");
  const amount = action === "cancelamento" ? 0 : action === "ajuste" ? cents(terms.balance) : debt;
  if (action === "renegociação") check(debt > 0 && !mismatch && !shifted, "Confira o saldo antes de renegociar.");
  if (action === "regularização") check(mismatch || shifted, "A ficha já está regular.");
  if (action === "ajuste") check(amount !== debt && amount > 0, "Para zerar, use Excluir cobrança. Para mudar prazos, use Renegociar.");
  if (action === "cancelamento") check(debt > 0, "Sem saldo em aberto.");
  if (amount > debt) withinLimit(c, amount);
  const datesOnly = action === "regularização" && shifted && !mismatch;
  const plan = datesOnly
    ? rows.map((p, i) => p.origin ? p : { ...p, dueDate: dueDate(c.firstDueDate, "mensal", i) })
    : amount ? schedule(amount, terms, "acordo-" + id) : [];
  const entry = { id, date, action, previous: debt / 100, next: amount / 100,
    previousInstallments: rows, previousUsed: c.used, newInstallments: plan,
    previousTerms: { creditAmount: c.creditAmount, installmentCount: c.installmentCount,
      firstDueDate: c.firstDueDate, paymentFrequency: c.paymentFrequency } };
  check(Array.isArray(c.creditAdjustments ?? []), "Confira o histórico de ajustes.");
  const newTerms = datesOnly ? {} : { creditAmount: amount / 100, installmentCount: plan.length,
    firstDueDate: plan[0]?.dueDate || "", paymentFrequency: plan[0]?.paymentFrequency || c.paymentFrequency };
  const next = withBalance({ ...c, ...newTerms,
    creditAdjustments: [...(c.creditAdjustments ?? []), entry] }, amount, plan);
  return replace(data, c, next);
}
