"""Rodar com Playwright e Chromium em uma instância local descartável."""
from playwright.sync_api import sync_playwright
import os
from json import loads

URL = "http://127.0.0.1:3131"
MAIN = "mm_full_mvp_v3"
RECEIPTS = "mm_sales_receipts_v1"

def run(p, width):
    page = p.new_page(viewport={"width": width, "height": 900}, timezone_id="America/Sao_Paulo")
    page.set_default_timeout(3500)
    errors, dialogs = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    def dialog(d):
        dialogs.append(d.message)
        d.accept()
    page.on("dialog", dialog)
    page.goto(URL)
    page.evaluate("""() => {
      sessionStorage.setItem("mm_pin_session","1");
      localStorage.setItem("mm_full_mvp_v3", JSON.stringify({
        products:[{id:7,name:"Produto fictício",price:90,qty:4}],
        cash:[{id:9,description:"Movimento anterior",kind:"Entrada",value:10}],
        clients:[], custom:{keep:true}
      }));
      localStorage.setItem("mm_sales_receipts_v1",JSON.stringify([{id:10,total:10,items:[]}]));
    }""")
    def raw(key=MAIN):
        return loads(page.evaluate("key => localStorage.getItem(key)", key))
    def click(name):
        page.get_by_role("button", name=name, exact=True).click()
    def field(name, value):
        page.locator('[name="' + name + '"]').fill(value)
    def terms(count, first):
        field("installmentCount", count)
        field("firstDueDate", first)
    def verify_layout():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    try:
        page.reload()
        click("Crediário")
        click("+ Novo cliente")
        field("name","Cliente de teste")
        field("limit","800")
        page.locator(".credit-installment-setup summary").click()
        field("creditAmount","300")
        terms("3","2027-01-31")
        click("Cadastrar cliente")
        page.locator(".credit-card").wait_for()
        assert [x["dueDate"] for x in raw()["clients"][0]["installments"]] == ["2027-01-31","2027-02-28","2027-03-31"]
        click("Registrar recebimento")
        field("value","125,50")
        click("Confirmar recebimento")
        assert raw()["clients"][0]["debt"] == 174.5
        assert len(raw()["cash"]) == 2
        click("Caixa")
        page.locator("form select").nth(0).select_option("7")
        click("Adicionar")
        page.locator("form select").nth(1).select_option("Crediário")
        page.locator("form select").nth(2).select_option(index=1)
        terms("2","2027-02-01")
        click("Finalizar venda")
        page.get_by_text("Histórico de cupons").wait_for()
        assert raw()["products"][0]["qty"] == 3
        assert raw(RECEIPTS)[0]["installments"][1]["amount"] == 45
        assert raw(RECEIPTS)[1]["id"] == 10
        assert len(raw()["cash"]) == 2
        click("Crediário")
        page.locator(".credit-installments summary").first.click()
        page.get_by_text("28/02/2027 · Parcial",exact=False).first.wait_for()
        verify_layout()
        click("Registrar recebimento")
        field("value","45")
        click("Confirmar recebimento")
        old = raw()["clients"][0]
        assert old["installments"][3]["paid"] == 45
        assert old["installments"][1]["paid"] == 25.5
        assert old["used"] == old["debt"] == 219.5
        click("Renegociar saldo")
        terms("4","2027-03-31")
        verify_layout()
        click("Confirmar renegociação")
        page.reload()
        click("Crediário")
        page.get_by_text("Histórico de ajustes e acordos",exact=False).click()
        current = raw()["clients"][0]
        assert current["creditAdjustments"][0]["previousInstallments"] == old["installments"]
        assert len(current["installments"]) == 4 and current["debt"] == 219.5
        assert len(raw()["cash"]) == 3 and raw()["cash"][-1]["id"] == 9
        assert raw()["custom"]["keep"]
        click("Registrar recebimento")
        field("value","219,51")
        click("Confirmar recebimento")
        assert "supera" in dialogs[-1]
        assert raw()["clients"][0] == current
        field("value","219,50")
        click("Confirmar recebimento")
        assert raw()["clients"][0]["used"] == 0
        assert all(r["amount"] == r["paid"] for r in raw()["clients"][0]["installments"])
        assert len(raw()["cash"]) == 4
        # Relê uma ficha do formato antigo, com uma baixa parcial e fevereiro pulado.
        old_data = raw()
        old_data["clients"] = [dict(name="Exemplo antigo",id=98,limit=600,used=275,debt=275,
            firstDueDate="2027-01-31",paymentFrequency="mensal",installments=[
                dict(number=1,amount=100,paid=25,dueDate="2027-01-31"),
                dict(number=2,amount=100,paid=0,dueDate="2027-03-03"),
                dict(number=3,amount=100,paid=0,dueDate="2027-03-31")])]
        def load_legacy():
            page.evaluate("d=>localStorage.setItem('mm_full_mvp_v3',JSON.stringify(d))",old_data)
            page.reload()
            click("Crediário")
            page.get_by_text("Regularizar parcelas").wait_for()
            assert raw() == old_data
            click("Regularizar parcelas")
        load_legacy()
        click("Confirmar regularização")
        repaired = raw()["clients"][0]
        assert repaired["installments"][1]["dueDate"] == "2027-02-28"
        assert repaired["installments"][0]["paid"] == 25
        assert repaired["creditAdjustments"][0]["previousInstallments"][1]["dueDate"] == "2027-03-03"
        assert raw()["cash"] == old_data["cash"]
        old_data["clients"][0].update(debt=197,used=197)
        load_legacy()
        terms("2","2027-01-31")
        click("Confirmar regularização")
        assert raw()["clients"][0]["installments"][1]["amount"] == 98.5
        assert raw()["cash"] == old_data["cash"]
        click("Caixa")
        page.locator("form select").nth(0).select_option("7")
        click("Adicionar")
        click("Finalizar venda")
        page.get_by_text("Histórico de cupons").wait_for()
        assert raw()["clients"][0]["debt"] == 197
        assert raw()["cash"][0]["value"] == 90 and raw(RECEIPTS)[0]["payment"] == "Pix"
        assert not errors, errors
        print("OK",width,"px — cadastro, venda, recebimentos, acordo, histórico, recarga, quitação, correção de datas, divergência e Pix")
    except Exception:
        print(errors, dialogs, page.locator("body").inner_text()[-1300:])
        raise
    finally:
        page.close()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
    for width in (1366, 390):
        run(browser, width)
    browser.close()
