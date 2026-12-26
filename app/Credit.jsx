import React, { useState } from "react";
import { cents, changePlan, inspect, receive, remaining } from "./credit.mjs";

const money = value => Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = value => value.split("-").reverse().join("/");
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const when = iso => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

export function Terms({ client }) {
  return <div className="mm-terms">
    <label>Parcelas<input name="installmentCount" type="number" min="1" max="60" step="1" defaultValue="1" required/></label>
    <label>Frequência<select name="paymentFrequency" defaultValue={client?.paymentFrequency || "mensal"}>
      <option value="mensal">Mensal</option><option value="quinzenal">Quinzenal</option>
    </select></label>
    <label>Primeiro vencimento<input name="firstDueDate" type="date" required/></label>
  </div>;
}

function Rows({ rows, archived = false }) {
  const now = today();
  return rows.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((p, i) => {
    const left = remaining(p);
    const overdue = !archived && left > 0 && p.dueDate < now;
    const status = !left ? "Paga" : cents(p.paid ?? 0) ? "Parcial" : "Em aberto";
    const ref = p.origin?.startsWith("venda-") ? "Venda " + p.origin.slice(6) :
      p.origin?.startsWith("acordo-") ? "Acordo" : "Cadastro";
    return <div className="mm-item" key={i}>
      <small>{ref} · {p.number}ª parcela</small>
      <b>{day(p.dueDate)} · {status}{overdue && " · Vencida"}</b>
      <span>{money(p.amount)} · Pago {money(p.paid ?? 0)}</span>
      <strong>Restam {money(left / 100)}</strong>
    </div>;
  });
}

function History({ c, data }) {
  const payments = data.cash.filter(x => x.clientId === c.id && Array.isArray(x.allocations));
  const changes = Array.isArray(c.creditAdjustments) ? c.creditAdjustments.slice().reverse() : [];
  return <>
    {payments.length > 0 && <details className="credit-installments">
      <summary>Recebimentos vinculados ({payments.length})</summary>
      {payments.map(x => <div key={x.id} className="mm-item">
        <b>{when(x.date)} · {money(x.value)}</b>
        {x.allocations.map((a, i) => <small key={i}>{a.origin} · {a.number}ª · {day(a.dueDate)} · {money(a.value)}</small>)}
        <span>Saldo após pagamento {money(x.next)}</span>
      </div>)}
    </details>}
    {changes.length > 0 && <details className="credit-installments">
      <summary>Histórico de ajustes e acordos ({changes.length})</summary>
      {changes.map((x, i) => <details key={i} className="mm-item">
        <summary>{when(x.date)} · {x.action} · {money(x.previous)} → {money(x.next)}</summary>
        {!!x.previousInstallments?.length && <><b>Parcelas anteriores</b><Rows archived rows={x.previousInstallments}/></>}
        {!!x.newInstallments?.length && <><b>Novo plano na data do acordo</b><Rows archived rows={x.newInstallments}/></>}
      </details>)}
    </details>}
  </>;
}

export function CreditActions({ data, c, save }) {
  const [action, setAction] = useState("");
  const [message, setMessage] = useState("");
  let state;
  try { state = inspect(c); }
  catch (err) { return <p role="alert">Confira a ficha antes de movimentar. {err.message}</p>; }
  const { debt, rows, open, mismatch, shifted } = state;
  const review = mismatch || shifted;
  const datesOnly = shifted && !mismatch && action === "regularização";
  const first = rows.filter(p => remaining(p)).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];

  function submit(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const id = Date.now(), date = new Date(id).toISOString();
    try {
      const paying = action === "receber";
      const next = paying ? receive(data, c, f.value, id, date) : changePlan(data, c, action, f, id, date);
      const updated = next.clients.find(x => x.id === c.id);
      const plan = updated.installments;
      const preview = paying ? "Receber " + money(next.cash[0].value) + " de " + c.name + "?" :
        "Confirmar " + action + " de " + c.name + "? O plano anterior ficará no histórico. Sem entrada no caixa." +
        (datesOnly ? "\nSomente os vencimentos serão corrigidos. Valores e baixas serão mantidos." :
          plan.length ? "\n" + plan.length + " parcela(s) de " + money(plan[0].amount) +
          (plan.at(-1).amount !== plan[0].amount ? " a " + money(plan.at(-1).amount) : "") +
          " · " + day(plan[0].dueDate) + " até " + day(plan.at(-1).dueDate) : "");
      if (!window.confirm(preview + "\nSaldo de " + money(debt / 100) + " para " + money(updated.debt))) return;
      if (save(next)) {
        setMessage((paying ? "Recebimento registrado." : "Ficha atualizada.") + " Saldo " + money(updated.debt));
        setAction("");
      }
    } catch (err) { window.alert(err.message); }
  }

  return <div className="mm-credit">
    {review && <p role="alert">{mismatch && "Parcelas em aberto somam " + money(open / 100) + ". Saldo registrado de " + money(debt / 100) + ". "}
      {shifted && "Há vencimentos antigos fora do dia previsto. "}
      Confira o histórico. A regularização usa o saldo registrado e arquiva as parcelas anteriores.</p>}
    {!!rows.length && <details className="credit-installments">
      <summary>Parcelas e vencimentos ({rows.length})</summary>
      <Rows rows={rows}/>
    </details>}
    {first && !review && <p>Próxima em aberto · {day(first.dueDate)} · {money(remaining(first) / 100)}</p>}
    {message && <p role="status">{message}</p>}
    {!action ? <>
      {review ? <button className="credit-receive" onClick={() => setAction("regularização")}>Regularizar parcelas</button> :
        <button className="credit-receive" disabled={!debt} onClick={() => setAction("receber")}>Registrar recebimento</button>}
      <div className="mm-controls">
        {!review && !!debt && <button onClick={() => setAction("renegociação")}>Renegociar saldo</button>}
        <button onClick={() => setAction("ajuste")}>Editar cobrança</button>
        <button disabled={!debt} onClick={() => setAction("cancelamento")}>Excluir cobrança</button>
      </div>
    </> : <form onSubmit={submit} key={action}>
      {action === "receber" ? <>
        <label>Valor recebido (R$)<input name="value" inputMode="decimal" placeholder="0,00" required/></label>
        <small>Pagamento parcial ou total, começando pelo vencimento mais antigo.</small>
      </> : <>
        {action === "ajuste" ? <label>Novo saldo (R$)<input name="balance" inputMode="decimal" required/></label> :
          <b>{action === "cancelamento" ? "Excluir cobrança de " : "Saldo conferido de "}{money(debt / 100)}</b>}
        {datesOnly && <p>Corrigir somente as datas mensais a partir de {day(c.firstDueDate)}, preservando os valores e as baixas de cada parcela.</p>}
        {!datesOnly && action !== "cancelamento" && (debt > 0 || action === "ajuste") && <Terms client={c}/>}
        <small>O plano anterior ficará no histórico. Esta operação não gera entrada no caixa.</small>
      </>}
      <div className="mm-controls">
        <button className="primary">{action === "receber" ? "Confirmar recebimento" : "Confirmar " + action}</button>
        <button type="button" onClick={() => setAction("")}>Cancelar</button>
      </div>
    </form>}
    <History c={c} data={data}/>
  </div>;
}
