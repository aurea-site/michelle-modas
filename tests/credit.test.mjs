import test from "node:test";
import assert from "node:assert/strict";
import { cents, dueDate, newClient, receive, addSale, schedule, changePlan, inspect, remaining } from "../app/credit.mjs";
import { loadStore } from "../app/storage.mjs";

const terms = { installmentCount: "3", firstDueDate: "2027-01-31", paymentFrequency: "mensal" };
const date = "2026-12-26T15:00:00.000Z";
const sample = () => ({
  clients: [newClient({ ...terms, name: "Exemplo", creditAmount: "300", limit: "500" }, 1), { id: 2, debt: 0 }],
  products: [{ id: 4 }], cash: [{ id: 5 }], receipts: [{ id: 6 }]
});
function balance(d, value) {
  const c = d.clients[0];
  assert.equal(c.debt, value);
  assert.equal(c.used, value);
  assert.equal(inspect(c).open, cents(value));
}
const pay = (d, input) => receive(d, d.clients[0], input, 22, date);
const sale = (d, total = 90) => addSale(d, d.clients[0], { id: 8, total, date },
  { ...terms, firstDueDate: "2027-02-01", installmentCount: 2 });
const change = (d, action, fields = terms) => changePlan(d, d.clients[0], action, fields, 14, date);

test("31 de janeiro não pula fevereiro e recupera o dia 31", () => {
  assert.deepEqual(sample().clients[0].installments.map(p => p.dueDate), ["2027-01-31","2027-02-28","2027-03-31"]);
});
test("bissexto, virada de ano e meses curtos", () => {
  assert.equal(dueDate("2027-12-31","mensal",2),"2028-02-29");
  assert.equal(dueDate("2027-03-31","mensal",1),"2027-04-30");
  assert.equal(dueDate("2027-11-30","mensal",2),"2028-01-30");
});
test("quinzenal soma 15 dias civis", () => {
  assert.equal(dueDate("2027-01-31","quinzenal",2),"2027-03-02");
  assert.equal(dueDate("2026-12-26","quinzenal",1),"2027-01-10");
});
test("centavos, vírgula e resíduo de ponto flutuante", () => {
  assert.equal(cents("0,01"),1);
  assert.equal(cents(0.1+0.2),30);
  assert.deepEqual(schedule(10000,terms,"t").map(p => p.amount),[33.34,33.33,33.33]);
});
test("todas as quantidades de 1 a 60 conservam o total e as datas", () => {
  for(let i=1;i<=60;i++) {
    const p = schedule(23971,{ ...terms, installmentCount: i },"t");
    assert.equal(p.reduce((a,x) => a+remaining(x),0),23971);
    assert.ok(p.every((x,j) => x.amount > 0 && (!j || x.dueDate>p[j-1].dueDate)));
  }
});
test("bloqueia plano inválido e cadastro incompleto", () => {
  for(const installmentCount of [0,-1,2.5,61,"",NaN]) assert.throws(() => schedule(300,{...terms,installmentCount},"t"));
  assert.throws(() => schedule(2,terms,"t"));
  assert.throws(() => schedule(300,{...terms,firstDueDate:"2027-02-29"},"t"));
  assert.throws(() => schedule(300,{...terms,paymentFrequency:"dia"},"t"));
  assert.throws(() => newClient({name:"A",creditAmount:100},1));
  assert.throws(() => newClient({name:"A",creditAmount:100,limit:99,...terms},1));
  assert.equal(newClient({name:"A"},1).debt,0);
});
test("pagamento parcial distribuído e uma única entrada no caixa", () => {
  const d = sample(), before = structuredClone(d), next = pay(d,"125,50");
  balance(next,174.5);
  assert.deepEqual(next.clients[0].installments.map(x=>x.paid),[100,25.5,0]);
  assert.equal(next.cash.length,2);
  assert.equal(next.cash[0].value,125.5);
  assert.equal(next.cash[0].clientId,1);
  assert.deepEqual(next.cash[0].allocations.map(a=>a.value),[100,25.5]);
  assert.deepEqual(d,before);
  assert.equal(next.clients[1],d.clients[1]);
  assert.equal(next.receipts,d.receipts);
});
test("quitação exata e bloqueio de pagamento em duplicidade após quitação", () => {
  const d = pay(pay(sample(), "0,01"), "299.99");
  balance(d,0);
  assert.ok(d.clients[0].installments.every(x=>remaining(x)===0));
  assert.throws(()=>pay(d,0.01));
});
test("valores inválidos não movimentam o caixa", () => {
  const d=sample();
  for(const value of [0,-1,"-5","2.555","",null,NaN,Infinity,"1e2","300,01","1.000,00"]) {
    assert.throws(()=>pay(d,value));
  }
  assert.equal(d.cash.length,1);
  balance(d,300);
});
test("venda com plano próprio mantém acordos, cupom e pagamentos anteriores", () => {
  const d=pay(sample(),100);
  const next=sale(d);
  balance(next,290);
  assert.deepEqual(next.clients[0].installments.slice(0,3),d.clients[0].installments);
  assert.equal(next.cash,d.cash);
  assert.equal(next.receipts[1],d.receipts[0]);
  assert.equal(next.receipts[0].clientId,1);
  assert.equal(next.receipts[0].installments.length,2);
  const paid=pay(next,55);
  assert.deepEqual(paid.clients[0].installments.map(p=>p.paid),[100,10,0,45,0]);
  assert.equal(paid.receipts[0].installments[0].paid,0);
});
test("limite sobre a dívida efetiva, sem aceitar venda de zero", () => {
  const d=sample();
  d.clients[0].used=0;
  assert.throws(()=>sale(d,200.01));
  assert.throws(()=>sale(d,0));
  balance(sale(d,200),500);
});
test("renegociação preserva caixa, vendas e plano pago em parte", () => {
  const d=pay(sale(sample()),111.11);
  const next=change(d,"renegociação",{...terms,installmentCount:4,paymentFrequency:"quinzenal"});
  balance(next,278.89);
  assert.equal(next.clients[0].installments.length,4);
  const entry=next.clients[0].creditAdjustments[0];
  assert.deepEqual(entry.previousInstallments,d.clients[0].installments);
  assert.equal(next.cash,d.cash);
  assert.equal(next.receipts,d.receipts);
  const after=pay(next,12);
  assert.equal(after.clients[0].creditAdjustments[0].newInstallments[0].paid,0);
  assert.throws(()=>change(pay(next,278.89),"renegociação"));
});
test("ajuste e cancelamento ficam no histórico sem crédito fictício no caixa", () => {
  const d=sample();
  const next=change(d,"ajuste",{...terms,balance:"250,12"});
  balance(next,250.12);
  const closed=change(next,"cancelamento");
  balance(closed,0);
  assert.equal(closed.cash,d.cash);
  assert.equal(closed.clients[0].creditAdjustments.length,2);
  assert.deepEqual(closed.clients[0].creditAdjustments[0].previousInstallments,d.clients[0].installments);
});
test("legado divergente exige conferência e não inventa recebimentos", () => {
  for(const debt of [0,175,350]) {
    const d=sample(), c=d.clients[0];
    c.debt=debt;
    c.creditAdjustments=[{id:7}];
    assert.throws(()=>pay(d,1));
    assert.throws(()=>sale(d));
    const ok=change(d,"regularização");
    balance(ok,debt);
    assert.equal(ok.cash,d.cash);
    assert.equal(ok.clients[0].creditAdjustments[0].id,7);
    assert.deepEqual(ok.clients[0].creditAdjustments[1].previousInstallments,c.installments);
  }
});
test("legado sem cronograma só é reorganizado após conferência", () => {
  const d=sample();
  delete d.clients[0].installments;
  assert.ok(inspect(d.clients[0]).mismatch);
  balance(change(d,"regularização"),300);
});
test("calendário de 31/01 gerado pelo sistema antigo fica arquivado", () => {
  const d=sample(), c=d.clients[0];
  c.installments.forEach(p=>delete p.origin);
  c.installments[1].dueDate="2027-03-03";
  assert.ok(inspect(c).shifted);
  const next=change(d,"regularização");
  assert.equal(next.clients[0].installments[1].dueDate,"2027-02-28");
  assert.equal(next.clients[0].creditAdjustments[0].previousInstallments[1].dueDate,"2027-03-03");
});
test("IDs duplicados não alteram fichas homônimas", () => {
  const d=sample();
  d.clients[1].id="1";
  assert.throws(()=>pay(d,1));
});
const main="mm_full_mvp_v3", receipts="mm_sales_receipts_v1";
function mock() {
  const {receipts:list,...rest}=sample();
  const values=new Map([[main,JSON.stringify({...rest,extra:"preservar"})],[receipts,JSON.stringify(list)]]);
  return {values,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
}
test("apenas abrir não regrava, salvar e recarregar preservam campos extras", () => {
  const s=mock(), before=new Map(s.values), {data,persist}=loadStore(s);
  assert.deepEqual(s.values,before);
  persist(pay(data,12));
  const next=loadStore(s).data;
  balance(next,288);
  assert.equal(next.extra,"preservar");
  assert.equal(s.getItem(receipts),before.get(receipts));
});
test("falha da segunda gravação restaura os cupons", () => {
  const s=mock(), before=new Map(s.values), {data,persist}=loadStore(s);
  s.setItem=(k,v)=>{if(k===main)throw Error("quota");s.values.set(k,v)};
  assert.throws(()=>persist(sale(data)),/quota/);
  assert.deepEqual(s.values,before);
});
test("base corrompida e alterações em outra aba não são sobrescritas", () => {
  const s=mock(), {data,persist}=loadStore(s);
  s.setItem(main,"{");
  assert.throws(()=>persist(pay(data,12)));
  assert.throws(()=>loadStore(s));
  assert.equal(s.getItem(main),"{");
});
test("correção só de datas não redistribui centavos nem apaga baixas", () => {
  const d=sample(), c=d.clients[0];
  c.debt=c.used=75;
  c.creditAmount=100;
  c.installments=[
    {number:1,amount:33.33,paid:25,dueDate:"2027-01-31"},
    {number:2,amount:33.33,paid:0,dueDate:"2027-03-03"},
    {number:3,amount:33.34,paid:0,dueDate:"2027-03-31"}
  ];
  const next=change(d,"regularização",{});
  balance(next,75);
  assert.equal(next.clients[0].creditAmount,100);
  assert.deepEqual(next.clients[0].installments,[c.installments[0],{...c.installments[1],dueDate:"2027-02-28"},c.installments[2]]);
  assert.equal(c.installments[1].dueDate,"2027-03-03");
  balance(pay(next,8.33),66.67);
});
