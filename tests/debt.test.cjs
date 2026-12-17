const {test} = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const context = vm.createContext({document:{addEventListener(){}},console});
for (const filename of ["script.js","dashboard.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,"..",filename),"utf8"),context);
}
const calc = (items, entries, month="2026-12") => {
  context.input = {items,entries,month};
  return vm.runInContext('JSON.parse(JSON.stringify(debtSnapshot(input.items,input.entries,input.month,"2026-12-17")))',context);
};
const items = [
  {id:"a",group:"x",descricao:"Compra",centavos:10000,vencimento:"2026-12-20"},
  {id:"b",group:"x",descricao:"Compra",centavos:10000,vencimento:"2027-01-20"},
  {id:"c",group:"x",descricao:"Compra",centavos:10000,vencimento:"2027-02-20"},
  {id:"d",descricao:"Internet",centavos:5000,vencimento:"2026-11-20"}
];
test("não depende da receita; inclui vencidos e próximo mês",()=>{
  const result=calc(items,[]);
  assert.equal(result.total,35000);assert.equal(result.due,10000);
  assert.equal(result.next,10000);assert.equal(result.overdue,5000);
  assert.equal(result.groups[0].remaining,30000);
  assert.equal(result.months.map(x=>x.month).join(","),"2026-12,2027-01,2027-02");
});
test("pagamento e estorno reduzem e repõem a dívida",()=>{
  const paid=calc(items,[{id:"agenda-a",tipo:"despesa"}]);
  assert.equal(paid.total,25000);assert.equal(paid.due,0);
  assert.equal(paid.paid,10000);assert.equal(paid.progress,100);
  assert.equal(paid.groups[0].remaining,20000);
  assert.equal(calc(items,[]).total,35000);
});
test("antecipação e pagamento anterior não duplicam dívida",()=>{
  const paid=calc(items.map(x=>x.id==="c"?{...x,pagoAnteriormente:true}:x),[{id:"agenda-b",tipo:"despesa"}]);
  assert.equal(paid.total,15000);assert.equal(paid.next,0);
});
test("seleção de mês e virada de ano",()=>{
  const result=calc(items,[],"2027-01");
  assert.equal(result.due,10000);assert.equal(result.next,10000);
});
test("sem dados não há dívida nem percentual inválido",()=>{
  const result=calc([],[]);
  assert.equal(result.total,0);assert.equal(result.progress,0);
});

test("janeiro mostra parcela de janeiro, não confunde com dezembro",()=>{
  const january = [{id:"moto",descricao:"Moto",centavos:80000,vencimento:"2027-01-10"}];
  const dec = calc(january,[],"2026-12");
  assert.equal(dec.due,0); assert.equal(dec.next,80000); assert.equal(dec.upcoming.length,0);
  const jan = calc(january,[],"2027-01");
  assert.equal(jan.due,80000); assert.equal(jan.upcoming[0].id,"moto");
  assert.equal(calc(january,[{id:"agenda-moto",tipo:"despesa"}],"2027-01").paid,80000);
});
test("mês e aba sobrevivem a nova instância do aplicativo",()=>{
  const local = new Map();
  const storage = {getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v)};
  function reload() {
    const c=vm.createContext({document:{addEventListener(){}},localStorage:storage,console});
    vm.runInContext(fs.readFileSync(path.join(__dirname,"..","script.js"),"utf8"),c);
    return c;
  }
  const a=reload();
  vm.runInContext('saveViewPreferences({month:"2027-01",tab:"dividas",agendaFilter:"pending"})',a);
  const b=reload();
  assert.equal(vm.runInContext("initialMonth()",b),"2027-01");
  assert.equal(vm.runInContext("readViewPreferences().tab",b),"dividas");
  assert.equal(vm.runInContext("readViewPreferences().agendaFilter",b),"pending");
  vm.runInContext('saveViewPreferences({tab:"geral"})',b);
  assert.equal(vm.runInContext("initialMonth()",reload()),"2027-01");
});
