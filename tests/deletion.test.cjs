const {test} = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const ctx = vm.createContext({window:{},document:{addEventListener(){}},console});
vm.runInContext(fs.readFileSync(path.join(__dirname,"..","agenda.js"),"utf8"),ctx);
const items = [
  {id:"a1",group:"a",descricao:"Moto",pagoAnteriormente:true},
  {id:"a2",group:"a",descricao:"Moto"},
  {id:"a3",group:"a",descricao:"Moto"},
  {id:"b1",group:"b",descricao:"Moto"},
  {id:"c1",descricao:"Internet",pagoAnteriormente:true}
];
const movements = [
  {id:"agenda-a2",tipo:"despesa",valor:660},
  {id:"agenda-b1",tipo:"despesa",valor:660},
  {id:"cash",tipo:"despesa",descricao:"Moto",valor:660},
  {id:"salary",tipo:"receita",valor:5000}
];
const plan = id => JSON.parse(JSON.stringify(ctx.planCompleteDebtDeletion(items,movements,id)));
test("exclui inteira, incluindo pagamentos anteriores, vinculados e pendentes",()=>{
  const p=plan("a1");
  assert.deepEqual(p.removed.map(x=>x.id),["a1","a2","a3"]);
  assert.deepEqual(p.removedEntries.map(x=>x.id),["agenda-a2"]);
  assert.deepEqual(p.items.map(x=>x.id),["b1","c1"]);
  assert.deepEqual(p.entries.map(x=>x.id),["agenda-b1","cash","salary"]);
  assert.equal(items.length,5);
});
test("conta única, inclusive paga; não exclui outros registros sem grupo",()=>{
  const p=plan("c1");
  assert.deepEqual(p.removed.map(x=>x.id),["c1"]);
  assert.equal(p.removedEntries.length,0);
});
test("grupo quitado sem pendências pode ser removido",()=>{
  const data=[{id:"p1",group:"p",pagoAnteriormente:true},{id:"p2",group:"p",pagoAnteriormente:true}];
  const p=ctx.planCompleteDebtDeletion(data,[],"p1");
  assert.equal(p.items.length,0);
  assert.equal(p.removed.length,2);
});
test("item inexistente não modifica dados",()=>assert.equal(plan("x"),null));
function store(failKey) {
  const values=new Map([["agenda",JSON.stringify(items)],["entries",JSON.stringify(movements)]]);
  return {getItem:k=>values.get(k)??null,setItem:(k,v)=>{if(k===failKey)throw Error("write failed");values.set(k,v);},removeItem:k=>values.delete(k)};
}
test("salva ambas as listas sem registros órfãos",()=>{
  const s=store();
  ctx.commitCompleteDebtDeletion(s,"agenda","entries",s.getItem("agenda"),s.getItem("entries"),plan("a1"));
  assert.deepEqual(JSON.parse(s.getItem("agenda")).map(x=>x.id),["b1","c1"]);
  assert.deepEqual(JSON.parse(s.getItem("entries")).map(x=>x.id),["agenda-b1","cash","salary"]);
});
test("falha ao salvar extrato restaura agenda",()=>{
  const s=store("entries");
  const a=s.getItem("agenda"),e=s.getItem("entries");
  assert.throws(()=>ctx.commitCompleteDebtDeletion(s,"agenda","entries",a,e,plan("a1")));
  assert.equal(s.getItem("agenda"),a);assert.equal(s.getItem("entries"),e);
});
test("mudança em outra aba cancela a exclusão",()=>{
  const s=store(),a=s.getItem("agenda"),e=s.getItem("entries");
  s.setItem("entries","[]");
  assert.throws(()=>ctx.commitCompleteDebtDeletion(s,"agenda","entries",a,e,plan("a1")));
  assert.equal(s.getItem("agenda"),a);
  assert.equal(s.getItem("entries"),"[]");
});
