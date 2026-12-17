const {test} = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const ctx = vm.createContext({window:{},document:{addEventListener(){}},console});
vm.runInContext(fs.readFileSync(path.join(__dirname,"..","agenda.js"),"utf8"),ctx);
function due(date,number,paid) { return ctx.installmentDueDate(date,number,paid); }
function oldSeries(total,cents,paid) {
  return Array.from({length:total},(_,i)=>({id:"p"+(i+1),group:"g",descricao:"Compra",categoria:"Outros",centavos:cents,parcela:i+1,totalParcelas:total,modalidade:"parcelada",vencimento:due("2027-01-10",i+1,0),pagoAnteriormente:i<paid}));
}
function fix(series,paid,date,linked=[]) {
  ctx.input={series,paid,date,linked};
  return JSON.parse(vm.runInContext('JSON.stringify(realignInstallmentSeries(input.series,input.paid,input.date,new Set(input.linked)))',ctx));
}
test("Honda: janeiro 10/48; dezembro 9/48 pago; fevereiro 11/48",()=>{
  assert.equal(due("2027-01-10",10,9),"2027-01-10");
  assert.equal(due("2027-01-10",9,9),"2026-12-10");
  assert.equal(due("2027-01-10",11,9),"2027-02-10");
  const fixed=fix(oldSeries(48,71200,9),9,"2027-01-10");
  assert.equal(fixed.filter(x=>!x.pagoAnteriormente).length,39);
  assert.equal(fixed.filter(x=>!x.pagoAnteriormente).reduce((s,x)=>s+x.centavos,0),2776800);
  assert.equal(fixed.find(x=>x.vencimento==="2027-01-10").parcela,10);
});
test("Mottu: janeiro 11/36, 26 parcelas restantes e IDs preservados",()=>{
  const original=oldSeries(36,66000,10), fixed=fix(original,10,"2027-01-10");
  assert.equal(fixed.find(x=>x.vencimento==="2027-01-10").parcela,11);
  assert.equal(fixed.filter(x=>!x.pagoAnteriormente).length,26);
  assert.equal(fixed.filter(x=>!x.pagoAnteriormente).reduce((s,x)=>s+x.centavos,0),1716000);
  assert.deepEqual(fixed.map(x=>x.id),original.map(x=>x.id));
  assert.deepEqual(fixed.map(x=>x.centavos),original.map(x=>x.centavos));
  assert.equal(original[0].vencimento,"2027-01-10");
});
test("corrige série com parcelas pagas fora da sequência sem duplicá-las",()=>{
  const original=oldSeries(48,71200,0).map((x,i)=>({...x,pagoAnteriormente:i>=39}));
  const fixed=fix(original,9,"2027-01-10");
  assert.equal(fixed.length,48);
  assert.equal(fixed.filter(x=>x.pagoAnteriormente).length,9);
  assert.equal(fixed.find(x=>x.vencimento==="2027-01-10").parcela,10);
  assert.equal(fixed.find(x=>x.vencimento==="2027-01-10").pagoAnteriormente,false);
});
test("não ajusta série incompleta ou pagamentos vinculados ao extrato",()=>{
  assert.equal(fix(oldSeries(48,71200,9).slice(1),9,"2027-01-10"),null);
  assert.equal(fix(oldSeries(48,71200,9),9,"2027-01-10",["p10"]),null);
});
test("fim de mês, ano bissexto e ausência de pagamentos anteriores",()=>{
  assert.equal(due("2028-01-31",3,1),"2028-02-29");
  assert.equal(due("2028-01-31",4,1),"2028-03-31");
  assert.equal(due("2027-01-10",1,0),"2027-01-10");
});
