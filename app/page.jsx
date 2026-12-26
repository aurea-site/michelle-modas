"use client";
import React,{useState,useEffect} from "react";
import "./style.css";
import { CreditActions, Terms } from "./Credit";
import { addSale, cents, newClient } from "./credit.mjs";
import { loadStore } from "./storage.mjs";
const tabs=["Início","Caixa","Produtos","Relatórios","Crediário","Cupons de Venda"];
const money=n=>Number(n||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
export default function App(){
const [tab,setTab]=useState("Início"),[data,setData]=useState({products:[],cash:[],clients:[],receipts:[]}),[mode,setMode]=useState("loading"),[pin,setPin]=useState(""),[first,setFirst]=useState(""),[error,setError]=useState(""),[cart,setCart]=useState([]),[product,setProduct]=useState(""),[payment,setPayment]=useState("Pix"),[client,setClient]=useState(""),[discount,setDiscount]=useState(0);const [editingProduct,setEditingProduct]=useState(null);const [stockNotice,setStockNotice]=useState("");const [creditSearch,setCreditSearch]=useState(""),[creditFilter,setCreditFilter]=useState("todos"),[creditSort,setCreditSort]=useState("nome"),[creditView,setCreditView]=useState("grade"),[creditFormOpen,setCreditFormOpen]=useState(false);
const store = React.useRef(null);
useEffect(() => {
  try {
    store.current = loadStore(localStorage);
    setData(store.current.data);
    setMode(sessionStorage.getItem("mm_pin_session") === "1" ? "open" : "unlock");
  } catch {
    setMode("storage-error");
  }
}, []);
function save(d) {
  try {
    store.current.persist(d);
    setData(d);
    return true;
  } catch (err) {
    alert("Não foi possível salvar. Confira os dados antes de tentar novamente. " + err.message);
    return false;
  }
}
function unlock(e){e.preventDefault();if(pin!=='2469'){setError("PIN incorreto.");return}sessionStorage.setItem("mm_pin_session","1");setMode("open");setPin("");setError("")}
function addItem(){let p=data.products.find(x=>String(x.id)===product);if(!p||Number(p.qty)<=0)return;let current=cart.find(x=>x.id===p.id)?.qty||0;if(current>=Number(p.qty))return;setCart([...cart.filter(x=>x.id!==p.id),{id:p.id,name:p.name,price:Number(p.price),qty:current+1}])}
const subtotal = cart.reduce((sum, p) => sum + p.qty * Math.round(p.price * 100), 0);
const total = Math.max(0, subtotal - Math.round(Number(discount || 0) * 100)) / 100;
const selected = data.clients.find(x => String(x.id) === client);
function sell(e) {
  e.preventDefault();
  if (!cart.length) return;
  try {
    const off = cents(discount || 0);
    if (off > subtotal) throw Error("Desconto maior que a venda.");
    const id = Date.now();
    const sale = { id, date: new Date(id).toISOString(), items: cart, payment, total,
      discount: off / 100, customer: payment === "Crediário" ? selected?.name : "" };
    const next = payment === "Crediário"
      ? addSale(data, selected, sale, Object.fromEntries(new FormData(e.currentTarget)))
      : { ...data, receipts: [sale, ...data.receipts], cash: [
          { id, kind: "Entrada", description: "Venda", value: total, date: sale.date }, ...data.cash] };
    const products = data.products.map(p => {
      const item = cart.find(x => x.id === p.id);
      if (!item) return p;
      if (item.qty > Number(p.qty)) throw Error("Estoque insuficiente.");
      return { ...p, qty: Number(p.qty) - item.qty };
    });
    if (!save({ ...next, products })) return;
    setCart([]);
    setClient("");
    setDiscount(0);
    setTab("Cupons de Venda");
  } catch (err) { alert(err.message); }
}
function submit(e,type){e.preventDefault();let f=new FormData(e.currentTarget),id=Date.now(),o=Object.fromEntries(f);if(type==="products"){
const name=String(o.name||"").trim(),price=Number(o.price),qty=Number(o.qty),cost=Number(o.cost||0);
if(!name||!Number.isFinite(price)||price<0||!Number.isFinite(cost)||cost<0||!Number.isInteger(qty)||qty<0){alert("Informe um nome, valores válidos e uma quantidade inteira a partir de zero.");return}
const existing=editingProduct===null?null:data.products.find(p=>p.id===editingProduct);
if(editingProduct!==null&&!existing){alert("Produto não encontrado. Abra o cadastro novamente.");return}
const updated={...existing,...o,id:existing?existing.id:id,name,price,qty,cost};
if(!save({...data,products:existing?data.products.map(p=>p.id===existing.id?updated:p):[...data.products,updated]}))return;
if(existing)setCart(items=>items.flatMap(item=>item.id!==existing.id?[item]:qty>0?[{...item,name,price,qty:Math.min(item.qty,qty)}]:[]));
setEditingProduct(null);setStockNotice(existing?"Produto atualizado.":"Produto cadastrado.")
}
if (type === "clients") {
  try {
    const customer = newClient(o, id);
    if (!save({ ...data, clients: [...data.clients, customer] })) return;
    setCreditFormOpen(false);
  } catch (err) { alert(err.message); return; }
}
if (type === "cash") {
  o = { ...o, id, value: Number(o.value), date: new Date().toISOString() };
  if (!save({ ...data, cash: [o, ...data.cash] })) return;
}
e.currentTarget.reset();
}
function removeProduct(p){
if(!window.confirm("Excluir "+p.name+" do estoque? O histórico de vendas será mantido."))return;
if(!save({...data,products:data.products.filter(item=>item.id!==p.id)}))return;
setCart(items=>items.filter(item=>item.id!==p.id));
if(product===String(p.id))setProduct("");
if(editingProduct===p.id)setEditingProduct(null);
setStockNotice("Produto excluído do estoque.")
}
function print(r){let w=window.open("","_blank");if(!w)return;let esc=s=>String(s??"").replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));w.document.write("<html><body style='font:12px monospace;width:280px'><h2>MICHELLE MODAS</h2><p>Cupom não fiscal</p>"+r.items.map(x=>"<p>"+esc(x.name)+" x"+x.qty+" "+money(x.price*x.qty)+"</p>").join("")+"<hr><h3>Total "+money(r.total)+"</h3><p>"+esc(r.payment)+"</p></body></html>");w.document.close();w.print()}
if(mode==="loading")return null;
if(mode==="storage-error")return <main className="gate"><p role="alert">Não foi possível ler a base local. Nenhum dado foi alterado. Preserve os dados do navegador e solicite suporte.</p></main>;
if(mode!=="open")return <main className="gate"><form className="login" onSubmit={unlock}><div className="logo">M</div><h1>Michelle Modas</h1><p>{"Digite o PIN de entrada"}</p><input type="password" inputMode="numeric" maxLength={6} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,""))} placeholder="••••••"/><p className="error">{error}</p><button className="primary"> {"Entrar"} </button><small>PIN demonstrativo local · Concebido por Ingrid · ÁUREA</small></form></main>;
return <div className="shell"><aside><div className="identity"><div className="logo">M</div><div><b>MICHELLE MODAS</b><small>GESTÃO BOUTIQUE</small></div></div><nav>{tabs.map(t=><button key={t} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t}</button>)}</nav><small className="foot">Concebido por Ingrid · ÁUREA</small></aside><div className="work"><header><div><small>GESTÃO INTELIGENTE</small><h1>{tab}</h1></div><button onClick={()=>{sessionStorage.removeItem("mm_pin_session");setMode("unlock")}}>🔒 Bloquear</button></header><main className="content">
{tab==="Início"&&<><div className="stats">{[["Produtos",data.products.length],["Vendas",data.receipts.length],["Clientes",data.clients.length],["Total vendido",money(data.receipts.reduce((a,x)=>a+Number(x.total||0),0))]].map(([k,v])=><article key={k}><small>{k}</small><strong>{v}</strong></article>)}</div><section><h2>Bem-vinda à Michelle Modas</h2><p>Seu painel de gestão de boutique.</p><button className="primary" onClick={()=>setTab("Caixa")}>Iniciar venda →</button></section></>}
{tab==="Produtos"&&<div className="columns"><section><h2>{editingProduct===null?"Novo produto":"Editar produto"}</h2><form key={editingProduct===null?"new":editingProduct} onSubmit={e=>submit(e,"products")}><label htmlFor="stock-name">Nome</label><input id="stock-name" name="name" required defaultValue={data.products.find(p=>p.id===editingProduct)?.name||""}/><label htmlFor="stock-price">Preço</label><input id="stock-price" name="price" type="number" min="0" step=".01" required defaultValue={data.products.find(p=>p.id===editingProduct)?.price??""}/><label htmlFor="stock-cost">Custo</label><input id="stock-cost" name="cost" type="number" min="0" step=".01" defaultValue={data.products.find(p=>p.id===editingProduct)?.cost??""}/><label htmlFor="stock-qty">Quantidade</label><input id="stock-qty" name="qty" type="number" min="0" step="1" required defaultValue={data.products.find(p=>p.id===editingProduct)?.qty??""}/><button className="primary">{editingProduct===null?"Salvar":"Salvar alterações"}</button>{editingProduct!==null&&<button type="button" style={{marginLeft:8,marginTop:12}} onClick={()=>{setEditingProduct(null);setStockNotice("")}}>Cancelar edição</button>}</form><p role="status" aria-live="polite">{stockNotice}</p></section><section><h2>Estoque</h2>{data.products.length===0&&<p>Nenhum produto cadastrado.</p>}{data.products.map(p=><div className="line" key={p.id} style={{flexWrap:"wrap"}}><span>{p.name}<small>{p.qty} unidades</small></span><b>{money(p.price)}</b><div style={{display:"flex",flexWrap:"wrap",gap:8}}><button type="button" aria-label={"Editar "+p.name} onClick={()=>{setEditingProduct(p.id);setStockNotice("");requestAnimationFrame(()=>document.getElementById("stock-name")?.focus())}}>Editar</button><button type="button" aria-label={"Excluir "+p.name} onClick={()=>removeProduct(p)}>Excluir</button></div></div>)}</section></div>}
{tab==="Caixa"&&<><div className="columns"><section><form onSubmit={sell}><h2>Nova venda</h2><label>Produto</label><div className="row"><select value={product} onChange={e=>setProduct(e.target.value)}><option value="">Selecionar</option>{data.products.filter(x=>Number(x.qty)>0).map(p=><option key={p.id} value={p.id}>{p.name} — {money(p.price)}</option>)}</select><button type="button" className="primary" onClick={addItem}>Adicionar</button></div>{cart.map(p=><div className="line" key={p.id}><span>{p.name} × {p.qty}</span><b>{money(p.price*p.qty)}</b><button type="button" onClick={()=>setCart(cart.filter(x=>x.id!==p.id))}>×</button></div>)}<label>Desconto</label><input type="number" min="0" step=".01" value={discount} onChange={e=>setDiscount(e.target.value)}/><label>Pagamento</label><select value={payment} onChange={e=>setPayment(e.target.value)}>{["Pix","Dinheiro","Cartão","Crediário"].map(p=><option key={p}>{p}</option>)}</select>{payment==="Crediário"&&<><label>Cliente</label><select value={client} onChange={e=>setClient(e.target.value)}><option value="">Selecionar cliente</option>{data.clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
<p>Parcelamento desta venda</p>
<Terms key={client} client={selected}/>
</>}<h2>Total {money(total)}</h2><button type="submit" className="primary" disabled={!cart.length}>Finalizar venda</button></form></section><section><h2>Prévia do cupom</h2><div className="paper"><h3>MICHELLE MODAS</h3><small>CUPOM NÃO FISCAL</small><hr/>{cart.map(x=><p key={x.id}>{x.name} × {x.qty} — {money(x.price*x.qty)}</p>)}<hr/><h3>TOTAL {money(total)}</h3></div></section></div><section><h2>Movimentações de caixa</h2><form className="row" onSubmit={e=>submit(e,"cash")}><select name="kind"><option>Entrada</option><option>Saída</option></select><input name="description" placeholder="Descrição" required/><input name="value" type="number" step=".01" min=".01" placeholder="Valor" required/><button className="primary">Registrar</button></form>{data.cash.slice(0,12).map(x=><div className="line" key={x.id}><span>{x.description}</span><b>{money(x.value)}</b><small>{x.kind}</small></div>)}</section></>}
{tab==="Crediário"&&<div className="credit-layout"><section className="credit-clients"><div className="credit-head"><div><small>CONTROLE DE CRÉDITO</small><h2>Carteira de clientes</h2></div><span className="credit-count">{data.clients.length} clientes</span></div><div className="credit-toolbar"><input aria-label="Buscar cliente" placeholder="Buscar cliente pelo nome ou telefone..." value={creditSearch} onChange={e=>setCreditSearch(e.target.value)}/><select aria-label="Filtrar clientes" value={creditFilter} onChange={e=>setCreditFilter(e.target.value)}><option value="todos">Todos os clientes</option><option value="divida">Com saldo em aberto</option><option value="disponivel">Com limite disponível</option><option value="alerta">Uso acima de 80%</option><option value="sem-limite">Sem limite definido</option></select><select aria-label="Ordenar clientes" value={creditSort} onChange={e=>setCreditSort(e.target.value)}><option value="nome">Nome A–Z</option><option value="maior-divida">Maior dívida</option><option value="maior-uso">Maior percentual</option><option value="maior-limite">Maior limite</option></select><div className="credit-view-toggle"><button className={creditView==="grade"?"selected":""} onClick={()=>setCreditView("grade")}>▦ Grade</button><button className={creditView==="lista"?"selected":""} onClick={()=>setCreditView("lista")}>☷ Lista</button></div></div><div className="credit-summary"><div><small>Total em aberto</small><strong>{money(data.clients.reduce((a,c)=>a+Number(c.debt||0),0))}</strong></div><div><small>Limite concedido</small><strong>{money(data.clients.reduce((a,c)=>a+Number(c.limit||0),0))}</strong></div></div>{data.clients.length===0&&<p>Cadastre o primeiro cliente para acompanhar o limite e o crédito utilizado.</p>}<div className={"credit-cards "+(creditView==="lista"?"as-list":"")}>{data.clients.filter(c=>{const limit=Number(c.limit||0),used=Number(c.debt||0),pct=limit>0?used/limit*100:0;const q=creditSearch.trim().toLocaleLowerCase("pt-BR");return (!q||(String(c.name||"")+" "+String(c.phone||"")).toLocaleLowerCase("pt-BR").includes(q))&&(creditFilter==="todos"||creditFilter==="divida"&&used>0||creditFilter==="disponivel"&&limit>used||creditFilter==="alerta"&&pct>=80||creditFilter==="sem-limite"&&limit<=0)}).sort((a,b)=>creditSort==="maior-divida"?Number(b.debt||0)-Number(a.debt||0):creditSort==="maior-uso"?(Number(b.limit||0)>0?Number(b.debt||0)/Number(b.limit):0)-(Number(a.limit||0)>0?Number(a.debt||0)/Number(a.limit):0):creditSort==="maior-limite"?Number(b.limit||0)-Number(a.limit||0):String(a.name).localeCompare(String(b.name),"pt-BR")).map(c=>{const limit=Math.max(0,Number(c.limit||0));const used=Math.max(0,Number(c.debt||0));const pct=limit>0?Math.round(used/limit*100):0;return <article className="credit-card" key={c.id}><div className="credit-card-top"><div><strong>{c.name}</strong>{c.phone&&<small>{c.phone}</small>}{c.cpf&&<small>CPF: {c.cpf}</small>}{c.address&&<small>{c.address}</small>}{c.paymentFrequency&&<small>Pagamento: {c.paymentFrequency==="quinzenal"?"Quinzenal":"Mensal"}</small>}</div><span className={pct>=90?"credit-risk":"credit-ok"}>{limit<=0?"Sem limite":pct>=100?"Limite atingido":pct>=80?"Atenção":"Disponível"}</span></div><div className="credit-values"><div><small>Em uso</small><b>{money(used)}</b></div><div><small>Limite</small><b>{money(limit)}</b></div><div><small>Disponível</small><b>{money(Math.max(0,limit-used))}</b></div></div><div className="credit-progress-label"><span>Limite utilizado</span><strong>{limit>0?pct+"%":"—"}</strong></div><div className="credit-track" role="progressbar" aria-label={"Percentual de limite utilizado por "+c.name} aria-valuenow={Math.min(100,pct)} aria-valuemin={0} aria-valuemax={100}><div className={pct>=90?"credit-fill high":"credit-fill"} style={{width:Math.min(100,pct)+"%"}}/></div>
<CreditActions data={data} c={c} save={save}/>
</article>})}</div></section><section className="credit-register"><button className="credit-form-toggle" onClick={()=>setCreditFormOpen(!creditFormOpen)}>{creditFormOpen?"− Fechar cadastro":"+ Novo cliente"}</button>{creditFormOpen&&<><p>Defina o limite para acompanhar o percentual utilizado.</p><form className="credit-client-form" onSubmit={e=>submit(e,"clients")}><label>Nome completo<input name="name" required placeholder="Nome da cliente"/></label><label>Telefone<input name="phone" type="tel" placeholder="(31) 99999-9999"/></label><label>CPF<input name="cpf" inputMode="numeric" placeholder="000.000.000-00"/></label><label>Endereço completo<textarea name="address" rows={2} placeholder="Rua, número, bairro, cidade e CEP"/></label><label>Limite de crédito (R$)<input name="limit" type="number" min="0" step=".01" placeholder="0,00"/></label><label>Pagamento<select name="paymentFrequency" defaultValue="mensal"><option value="mensal">Mensal</option><option value="quinzenal">Quinzenal</option></select></label><details className="credit-installment-setup"><summary>Parcelas e vencimentos · expandir</summary><p>Para cadastrar um saldo inicial, preencha os três campos. Para um cadastro sem dívida, deixe todos vazios.</p><div className="credit-installment-fields"><label>Valor a parcelar (R$)<input name="creditAmount" type="number" min="0" step=".01"/></label><label>Quantidade de parcelas<input name="installmentCount" type="number" min="1" max="60" step="1"/></label><label>Primeiro vencimento<input name="firstDueDate" type="date"/></label></div></details><button className="primary">Cadastrar cliente</button></form></>}</section></div>}
{tab==="Relatórios"&&<section><h2>Resumo</h2><p>Vendas: {data.receipts.length}</p><p>Faturamento registrado: {money(data.receipts.reduce((a,r)=>a+Number(r.total||0),0))}</p><p>Crediário aberto: {money(data.clients.reduce((a,c)=>a+Number(c.debt||0),0))}</p></section>}
{tab==="Cupons de Venda"&&<section><h2>Histórico de cupons</h2>{data.receipts.map(r=><div className="line" key={r.id}><span>{new Date(r.date).toLocaleString("pt-BR")} · {r.payment}</span><b>{money(r.total)}</b><button onClick={()=>print(r)}>Imprimir</button></div>)}</section>}
</main></div></div>
}