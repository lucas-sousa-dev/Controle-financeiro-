"use strict";

// Os compromissos usam o mesmo armazenamento da agenda original.
// Valores monetários agregados em centavos, sem depender das receitas.
function debtSnapshot(items, movements, month, date) {
  const paidIds = new Set(movements.filter(e => e.tipo === "despesa").map(e => e.id));
  const isPaid = item => item.pagoAnteriormente === true || paidIds.has("agenda-" + item.id);
  const sum = list => list.reduce((total, item) => total + item.centavos, 0);
  const pending = items.filter(item => !isPaid(item));
  const period = items.filter(item => item.vencimento.slice(0,7) === month);
  const next = shiftMonth(month, 1);
  const paid = period.filter(isPaid);
  const due = period.filter(item => !isPaid(item));
  const groups = new Map();
  for (const item of items) {
    const key = item.group || item.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return {
    total: sum(pending), count: pending.length, due: sum(due), paid: sum(paid),
    overdue: sum(pending.filter(item => item.vencimento < date)),
    next: sum(pending.filter(item => item.vencimento.slice(0,7) === next)),
    progress: sum(period) ? Math.round(sum(paid) / sum(period) * 100) : 0,
    months: Array.from(new Set(pending.map(item=>item.vencimento.slice(0,7))))
      .filter(key=>key>=month).sort().map(key=>({
        month:key, total:sum(pending.filter(item=>item.vencimento.startsWith(key))),
        count:pending.filter(item=>item.vencimento.startsWith(key)).length
      })),
    upcoming: due.slice().sort((a,b) => a.vencimento.localeCompare(b.vencimento)).slice(0,5),
    groups: Array.from(groups.values()).map(list => ({
      id: list[0].id, name: list[0].descricao, total: sum(list),
      remaining: sum(list.filter(item => !isPaid(item))),
      paid: list.filter(isPaid).length, count: list.length,
      recurring: list[0].modalidade === "recorrente"
    })).sort((a,b) => b.remaining-a.remaining)
  };
}

function renderDebtDashboard() {
  if (!$("debt-dashboard")) return;
  const view = debtSnapshot(readAgenda(), entries, selectedMonth(), today());
  const moneyCents = cents => money(cents / 100);
  for (const [id, val] of Object.entries({
    "debt-total": view.total, "debt-month": view.due, "debt-paid": view.paid,
    "debt-overdue": view.overdue, "debt-next": view.next
  })) $(id).textContent = moneyCents(val);
  $("debt-period-title").textContent = "Resumo de " + monthName(selectedMonth());
  $("debt-count").textContent = view.count + " vencimento(s) em aberto • inclui recorrências cadastradas";
  $("debt-progress").value = view.progress;
  $("debt-progress-label").textContent = view.progress + "%";
  $("debt-progress-detail").textContent = moneyCents(view.paid) + " de " + moneyCents(view.paid + view.due);
  const upcoming = $("debt-upcoming");
  upcoming.replaceChildren();
  if (!view.upcoming.length) upcoming.append(element("p","empty","Nenhuma conta pendente neste mês."));
  for (const item of view.upcoming) {
    const row = element("div","debt-row");
    const info = element("div");
    info.append(element("strong","",item.descricao),
      element("small","",(item.vencimento < today() ? "Vencido · " : "") + item.vencimento.split("-").reverse().join("/") +
      (item.totalParcelas > 1 ? " · " + item.parcela + "/" + item.totalParcelas : "")));
    const action = element("div","amount");
    const pay = element("button","","Registrar pago");
    pay.type = "button";
    pay.addEventListener("click", () => window.payDebt(item.id));
    action.append(element("strong","",moneyCents(item.centavos)),pay);
    row.append(info,action); upcoming.append(row);
  }
  const calendar = $("debt-calendar-list");
  calendar.replaceChildren();
  if(!view.months.length) calendar.append(element("p","empty","Sem compromissos futuros neste período."));
  for(const m of view.months) {
    const row=element("div","debt-row"), info=element("div");
    info.append(element("strong","",monthName(m.month)),element("small","",m.count+" pendente(s)"));
    const action=element("button","outline",moneyCents(m.total)); action.type="button";
    action.setAttribute("aria-label",monthName(m.month)+": "+moneyCents(m.total)+". Ver contas");
    action.addEventListener("click",()=>{$("mes").value=m.month;$("mes").dispatchEvent(new Event("change"));window.activateFinanceTab("dividas");});
    row.append(info,action);calendar.append(row);
  }
  const groups = $("debt-groups");
  groups.replaceChildren();
  const openGroups = view.groups.filter(group => group.remaining > 0);
  if (!openGroups.length) groups.append(element("p","empty","Nenhuma dívida em aberto. Consulte contas pagas em Dívidas."));
  for (const group of openGroups) {
    const row = element("div","debt-row"), info = element("div");
    info.append(element("strong","",group.name),
      element("small","",group.paid + "/" + group.count + " pagos" + (group.recurring ? " · Recorrente" : "") + (group.remaining === 0 ? " · Quitado" : "")));
    row.append(info,element("strong","amount",moneyCents(group.remaining)));
    groups.append(row);
  }
}

function setupFinanceTabs() {
  const main = document.querySelector("main.wrap"), toolbar = main.querySelector(".toolbar");
  const form = $("formulario").closest("section.card"), category = $("categorias-resumo").closest("section.card");
  const layout = form.parentElement;
  const history = $("historico").closest("section.card");
  const backup = $("backup").closest("section.card");
  const groups = [
    ["geral","⌂","Início",[$("debt-dashboard")]],
    ["dividas","▤","Dívidas",[$("agenda-financeira")]],
    ["movimentos","↔","Extrato",[main.querySelector(".stats"),form,$("lista-movimentacoes").closest("section.card")]],
    ["relatorios","▥","Relatórios",[$("debt-calendar"),$("previsao-proximo-mes"),history,category]],
    ["config","⚙","Ajustes",[backup]]
  ];
  const nav = element("nav","finance-tabs");
  nav.id = "finance-tabs"; nav.setAttribute("role","tablist"); nav.setAttribute("aria-label","Navegação principal");
  toolbar.after(nav);
  const panels = new Map(), buttons = new Map();
  for (const [id, icon, title, nodes] of groups) {
    const btn = element("button","finance-tab");
    btn.type = "button"; btn.id = "tab-"+id; btn.setAttribute("role","tab"); btn.setAttribute("aria-controls","panel-"+id);
    const glyph = element("span","tab-icon",icon); glyph.setAttribute("aria-hidden","true");
    btn.append(glyph,element("span","",title));
    const panel = element("div","finance-panel"); panel.id = "panel-"+id;
    panel.setAttribute("role","tabpanel"); panel.setAttribute("aria-labelledby",btn.id);
    panel.append(...nodes); main.append(panel); nav.append(btn);
    panels.set(id,panel); buttons.set(id,btn);
    btn.addEventListener("click",()=>activate(id));
  }
  layout.remove();
  backup.querySelector("details").append(document.querySelector(".legacy-agenda-backup"));
  function activate(id, scroll = true) {
    if (!panels.has(id)) id = "geral";
    for (const [key,panel] of panels) {
      panel.hidden = key !== id;
      buttons.get(key).setAttribute("aria-selected",String(key === id));
      buttons.get(key).tabIndex = key === id ? 0 : -1;
    }
    saveViewPreferences({tab:id});
    if(scroll) window.scrollTo({top:0,behavior:"instant"});
  }
  window.activateFinanceTab = activate;
  nav.addEventListener("keydown", e => {
    if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) return;
    e.preventDefault(); const keys = [...buttons.keys()];
    let i = keys.findIndex(k=>buttons.get(k).getAttribute("aria-selected")==="true");
    i = e.key==="Home"?0:e.key==="End"?keys.length-1:(i+(e.key==="ArrowRight"?1:-1)+keys.length)%keys.length;
    activate(keys[i]); buttons.get(keys[i]).focus();
  });
  $("new-debt").addEventListener("click",()=>{activate("dividas"); $("debt-form-box").open=true; $("agenda-descricao").focus();});
  $("see-debts").addEventListener("click",()=>{activate("dividas"); $("agenda-filter").value="month"; $("agenda-filter").dispatchEvent(new Event("change"));});
  // Mapeia nomes das abas antigas ao migrar da versão 1.
  const legacyTabs = {provisoes:"dividas", previsoes:"relatorios", historico:"relatorios"};
  let savedTab = readViewPreferences().tab;
  if (!savedTab) { try { savedTab = sessionStorage.getItem("finance-tab"); } catch {} }
  activate(legacyTabs[savedTab] || savedTab || "geral",false);
  renderDebtDashboard();
}
document.addEventListener("DOMContentLoaded",setupFinanceTabs);
