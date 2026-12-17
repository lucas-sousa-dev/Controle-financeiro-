
"use strict";

/* AGENDA FINANCEIRA — VERSÃO 1.4 */

function addMonths(start, offset) {
    const [y, m, d] = start.split("-").map(Number);
    const first = new Date(y, m - 1 + offset, 1);
    const last = new Date(
      first.getFullYear(),
      first.getMonth() + 1,
      0
    ).getDate();

    return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
  }


// A data informada é a próxima parcela não paga; parcelas anteriores
// ficam nos meses anteriores, sem criar movimentações de caixa.
function installmentDueDate(nextDue, installmentNumber, previouslyPaid) {
  return addMonths(nextDue, installmentNumber - 1 - previouslyPaid);
}

// Corrige somente séries completas, sem pagamentos vinculados ao extrato.
// Mantém IDs, valores e categorias; não recria nem duplica parcelas.
function realignInstallmentSeries(series, previouslyPaid, nextDue, linkedIds = new Set()) {
  if (!series.length || !Number.isInteger(previouslyPaid)) return null;
  const total = series[0].totalParcelas;
  if (!Number.isInteger(total) || total < 1 || total > 120 ||
      previouslyPaid < 0 || previouslyPaid > total || series.length !== total ||
      new Set(series.map(x => x.parcela)).size !== total ||
      series.some(x => x.modalidade !== "parcelada" || x.totalParcelas !== total ||
        !Number.isInteger(x.parcela) || x.parcela < 1 || x.parcela > total || linkedIds.has(x.id))) return null;
  return series.map(item => ({
    ...item,
    vencimento: installmentDueDate(nextDue, item.parcela, previouslyPaid),
    pagoAnteriormente: item.parcela <= previouslyPaid,
    vencimentoEstimado: item.parcela <= previouslyPaid
  }));
}

// Exclusão integral da conta: identifica a série pelo ID, nunca pelo nome.
// Os lançamentos de outras contas (mesmo com descrição igual) são preservados.
function planCompleteDebtDeletion(items, movements, itemId) {
  const target = items.find(item => item.id === itemId);
  if (!target) return null;
  const removed = items.filter(item => item.id === itemId ||
    (typeof target.group === "string" && target.group && item.group === target.group));
  const ids = new Set(removed.map(item => item.id));
  const linkedIds = new Set(removed.map(item => "agenda-" + item.id));
  const removedEntries = movements.filter(entry => linkedIds.has(entry.id));
  return {
    removed, removedEntries,
    items: items.filter(item => !ids.has(item.id)),
    entries: movements.filter(entry => !linkedIds.has(entry.id))
  };
}

// As duas listas precisam ficar consistentes. Confere se não houve alteração
// em outra aba durante a confirmação e restaura a primeira escrita se a segunda falhar.
function commitCompleteDebtDeletion(storage, agendaKey, entryKey, oldAgenda, oldEntries, plan) {
  if (storage.getItem(agendaKey) !== oldAgenda || storage.getItem(entryKey) !== oldEntries) {
    throw Error("Os dados mudaram em outra aba. Atualize e tente novamente.");
  }
  storage.setItem(agendaKey, JSON.stringify(plan.items));
  try {
    storage.setItem(entryKey, JSON.stringify(plan.entries));
  } catch {
    try {
      if (oldAgenda === null) storage.removeItem(agendaKey);
      else storage.setItem(agendaKey, oldAgenda);
    } catch {
      throw Error("Falha ao salvar e restaurar a agenda. Confira seu backup antes de continuar.");
    }
    throw Error("Não foi possível excluir a conta. Os dados anteriores foram preservados.");
  }
}

(() => {
  const AGENDA_KEY = "gestao-financeira-agenda-v1";
  const byId = id => document.getElementById(id);

  const currency = value =>
    Number(value).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL"
    });

  const uid = () =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const isoToday = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const formatDate = s => s.split("-").reverse().join("/");

  const roundCents = value =>
    Math.round((value + Number.EPSILON) * 100);

  function parseValorBR(texto) {
    const valor = String(texto).trim();

    if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(valor)) {
      return NaN;
    }

    return Number(valor.replace(/\./g, "").replace(",", "."));
  }

  function validISO(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      return false;
    }

    const [y, m, d] = s.split("-").map(Number);
    const date = new Date(y, m - 1, d);

    return date.getFullYear() === y &&
      date.getMonth() === m - 1 &&
      date.getDate() === d;
  }


  const validItem = x =>
    x &&
    typeof x.id === "string" &&
    x.id.length < 100 &&
    typeof x.descricao === "string" &&
    x.descricao.trim().length > 0 &&
    x.descricao.length <= 100 &&
    typeof x.categoria === "string" &&
    x.categoria.length <= 80 &&
    validISO(x.vencimento) &&
    Number.isInteger(x.centavos) &&
    x.centavos > 0 &&
    x.centavos <= 1e14 &&
    Number.isInteger(x.parcela) &&
    x.parcela >= 1 &&
    Number.isInteger(x.totalParcelas) &&
    x.totalParcelas >= x.parcela &&
    x.totalParcelas <= 120 &&
    (
      x.pagoAnteriormente === undefined ||
      typeof x.pagoAnteriormente === "boolean"
    );

  let agenda = [];
  let editing = null;
  let expandedId = null;

  // ARMAZENAMENTO

  function save(next) {
    try {
      localStorage.setItem(AGENDA_KEY, JSON.stringify(next));
      agenda = next;
      return true;
    } catch {
      alert("Não foi possível salvar a agenda. Confira o armazenamento do navegador.");
      return false;
    }
  }

  function load() {
    try {
      const raw = localStorage.getItem(AGENDA_KEY);
      if (!raw) return [];

      const parsed = JSON.parse(raw);

      if (
        !Array.isArray(parsed) ||
        !parsed.every(validItem) ||
        new Set(parsed.map(x => x.id)).size !== parsed.length
      ) {
        throw Error("Formato inválido");
      }

      return parsed;
    } catch {
      alert("A agenda salva não pôde ser lida. Nenhum dado foi apagado. Faça uma cópia antes de continuar.");

      byId("agenda-form")
        .querySelector("button[type=submit]")
        .disabled = true;

      return [];
    }
  }

  // PAGAMENTOS E SITUAÇÃO

  function linkedEntry(item) {
    return entries.find(e => e.id === `agenda-${item.id}`);
  }

  function isPaid(item) {
    return item.pagoAnteriormente === true || !!linkedEntry(item);
  }

  function status(item) {
    if (isPaid(item)) return "Pago";

    return item.vencimento < isoToday()
      ? "Vencido"
      : "A vencer";
  }

  function refreshAll() {
    render();
  }

  function corrigirPagamentoAnterior(item) {
    if (!item.pagoAnteriormente) return;

    if (!confirm(
      `A parcela ${item.parcela}/${item.totalParcelas} está registrada como paga anteriormente.\n\nDeseja retirar essa confirmação de pagamento?`
    )) return;

    const next = agenda.map(x =>
      x.id === item.id
        ? { ...x, pagoAnteriormente: false }
        : x
    );

    if (save(next)) refreshAll();
  }

  function registrarPagamentoAnterior(item) {
    if (isPaid(item)) return;

    if (!confirm(
      `Confirmar que a parcela ${item.parcela}/${item.totalParcelas} já foi paga antes do cadastro?\n\nEla será marcada como paga sem criar uma nova despesa.`
    )) return;

    const next = agenda.map(x =>
      x.id === item.id
        ? { ...x, pagoAnteriormente: true }
        : x
    );

    if (save(next)) refreshAll();
  }

  // FORMULÁRIO

  function reset() {
    editing = null;

    byId("agenda-form").reset();
    byId("agenda-vencimento").value = isoToday();
    byId("agenda-tipo").value = "unica";
    byId("agenda-quantidade").value = 1;
    byId("agenda-pagas").value = 0;
    byId("agenda-valor-modo").value = "parcela";

    byId("agenda-form-title").textContent = "Cadastrar conta";
    byId("agenda-save").textContent = "Cadastrar conta";
    byId("agenda-cancel").classList.add("hidden");

    toggleQuantity();
  }

  function toggleQuantity() {
    const tipo = byId("agenda-tipo").value;
    const editando = !!editing;

    const parcelada = tipo === "parcelada" && !editando;
    const multipla = tipo !== "unica" && !editando;

    byId("agenda-quantidade-label").classList.toggle(
      "hidden", !multipla
    );

    byId("agenda-pagas-label").classList.toggle(
      "hidden", !parcelada
    );

    byId("agenda-valor-modo-label").classList.toggle(
      "hidden", !parcelada
    );

    byId("agenda-calculo").classList.toggle(
      "hidden", !parcelada
    );

    const modo = byId("agenda-valor-modo").value;

    const dueLabel = byId("agenda-vencimento-label");
    const total = Number(byId("agenda-quantidade").value);
    const paid = Number(byId("agenda-pagas").value);
    dueLabel.firstChild.textContent = editando ? "Vencimento desta parcela " :
      parcelada ? (paid >= total && total > 0 ? "Data de referência (mês após a última parcela) " : "Próximo vencimento a pagar ") : "Primeiro vencimento ";
    byId("agenda-vencimento-ajuda").classList.toggle("hidden", !parcelada);
    byId("agenda-valor-label").firstChild.textContent =
      parcelada
        ? modo === "total"
          ? "Valor total da compra (R$) "
          : "Valor de cada parcela (R$) "
        : "Valor (R$) ";

    atualizarCalculoParcelas();
  }

  // CÁLCULO DE PARCELAS

  function calcularParcelas(centavos, quantidade, modo) {
    const total =
      modo === "total"
        ? centavos
        : centavos * quantidade;

    if (
      !Number.isSafeInteger(total) ||
      total < 1 ||
      total > 1e14
    ) return null;

    const base = Math.floor(total / quantidade);
    const resto = total % quantidade;

    if (base < 1) return null;

    return {
      total,
      valores: Array.from(
        { length: quantidade },
        (_, i) => base + (i < resto ? 1 : 0)
      )
    };
  }

  function atualizarCalculoParcelas() {
    if (
      byId("agenda-tipo").value !== "parcelada" ||
      editing
    ) return;

    const valor = parseValorBR(byId("agenda-valor").value);
    const centavos = roundCents(valor);
    const quantidade = Number(byId("agenda-quantidade").value);
    const pagas = Number(byId("agenda-pagas").value);
    const modo = byId("agenda-valor-modo").value;

    const valido =
      Number.isSafeInteger(centavos) &&
      centavos > 0 &&
      Number.isInteger(quantidade) &&
      quantidade >= 1 &&
      quantidade <= 120 &&
      Number.isInteger(pagas) &&
      pagas >= 0 &&
      pagas <= quantidade;

    const calculo = valido
      ? calcularParcelas(centavos, quantidade, modo)
      : null;

    if (!calculo) {
      byId("agenda-calculo-total").textContent =
        "Informe valores válidos para visualizar o cálculo.";
      byId("agenda-calculo-pago").textContent = "";
      byId("agenda-calculo-restante").textContent = "";
      byId("agenda-calculo-proxima").textContent = "";
      return;
    }

    const pago = calculo.valores
      .slice(0, pagas)
      .reduce((s, v) => s + v, 0);

    byId("agenda-calculo-total").textContent =
      `Valor total: ${currency(calculo.total / 100)}`;

    byId("agenda-calculo-pago").textContent =
      `Já pago (${pagas} parcelas): ${currency(pago / 100)}`;

    byId("agenda-calculo-restante").textContent =
      `Restante (${quantidade - pagas} parcelas): ${currency((calculo.total - pago) / 100)}`;
    byId("agenda-calculo-proxima").textContent = pagas === quantidade
      ? "Todas as parcelas já pagas."
      : `Próxima parcela: ${pagas + 1}/${quantidade}`;
  }

  // CADASTRO E EDIÇÃO

  function submit(ev) {
    ev.preventDefault();

    const descricao = byId("agenda-descricao").value.trim();
    const valor = parseValorBR(byId("agenda-valor").value);
    const centavos = roundCents(valor);
    const vencimento = byId("agenda-vencimento").value;
    const categoria = byId("agenda-categoria").value;
    const tipo = byId("agenda-tipo").value;

    const quantidade =
      tipo === "unica" || editing
        ? 1
        : Number(byId("agenda-quantidade").value);

    const pagas =
      tipo === "parcelada" && !editing
        ? Number(byId("agenda-pagas").value)
        : 0;

    const modo =
      tipo === "parcelada" && !editing
        ? byId("agenda-valor-modo").value
        : "parcela";

    if (
      !descricao ||
      descricao.length > 100 ||
      !validISO(vencimento) ||
      !Number.isSafeInteger(centavos) ||
      centavos < 1 ||
      centavos > 1e14 ||
      !Number.isInteger(quantidade) ||
      quantidade < 1 ||
      quantidade > 120 ||
      !Number.isInteger(pagas) ||
      pagas < 0 ||
      pagas > quantidade
    ) {
      alert("Confira descrição, valor, vencimento, quantidade e parcelas já pagas.");
      return;
    }

    if (editing) {
      const item = agenda.find(x => x.id === editing);
      if (!item) return;

      if (isPaid(item)) {
        alert("Desfaça ou corrija o pagamento antes de editar esta provisão.");
        return;
      }

      const next = agenda.map(x =>
        x.id === editing
          ? { ...x, descricao, categoria, vencimento, centavos, vencimentoEstimado:false }
          : x
      );

      if (save(next)) {
        reset();
        byId("debt-form-box").open = false;
        refreshAll();
      }
      return;
    }

    const calculo = calcularParcelas(
      centavos,
      quantidade,
      modo
    );

    if (!calculo) {
      alert("O valor ou a quantidade de parcelas é inválido.");
      return;
    }

    const group = uid();

    const items = Array.from(
      { length: quantidade },
      (_, i) => ({
        id: uid(),
        group,
        descricao,
        categoria,
        vencimento:
          tipo === "unica"
            ? vencimento
            : installmentDueDate(vencimento, i + 1, tipo === "parcelada" ? pagas : 0),
        centavos: calculo.valores[i],
        parcela: i + 1,
        totalParcelas: quantidade,
        modalidade: tipo,
        pagoAnteriormente:
          tipo === "parcelada" && i < pagas,
        vencimentoEstimado:
          tipo === "parcelada" && i < pagas
      })
    );

    if (save([...agenda, ...items])) {
      reset();
      byId("debt-form-box").open = false;
      // Exibe a conta recém-cadastrada no mês do primeiro vencimento,
      // mantendo a aba de Dívidas. O mês escolhido também fica salvo.
      byId("mes").value = vencimento.slice(0,7);
      byId("mes").dispatchEvent(new Event("change"));
    }
  }

  // REGISTRAR PAGAMENTO

  window.payDebt = id => { const item = agenda.find(x => x.id === id); if (item) pay(item); };

  function pay(item) {
    if (isPaid(item)) return;

    const data = prompt(
      `Data do pagamento de ${item.descricao} (AAAA-MM-DD):`,
      isoToday()
    );

    if (data === null) return;

    if (!validISO(data)) {
      alert("Data inválida. Use AAAA-MM-DD.");
      return;
    }

    const entry = {
      id: `agenda-${item.id}`,
      descricao:
        `${item.descricao}${
          item.totalParcelas > 1
            ? ` (${item.parcela}/${item.totalParcelas})`
            : ""
        }`,
      valor: item.centavos / 100,
      data,
      tipo: "despesa",
      categoria: item.categoria
    };

    entry.descricao = entry.descricao.slice(0, 100);
    if (!validEntry(entry)) {
      alert("Não foi possível validar o lançamento.");
      return;
    }

    if (persist([...entries, entry])) {
      refreshAll();
    }
  }

  // DESFAZER PAGAMENTO

  function undo(item) {
    if (
      !linkedEntry(item) ||
      !confirm(
        `Desfazer pagamento de "${item.descricao}"? O lançamento correspondente será removido.`
      )
    ) return;

    if (
      persist(
        entries.filter(e => e.id !== `agenda-${item.id}`)
      )
    ) {
      refreshAll();
    }
  }

  // EDITAR PARCELA PENDENTE

  function edit(item) {
    if (isPaid(item)) {
      alert("Corrija ou desfaça o pagamento antes de editar.");
      return;
    }

    editing = item.id;

    byId("agenda-descricao").value = item.descricao;

    byId("agenda-valor").value =
      (item.centavos / 100).toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });

    byId("agenda-vencimento").value = item.vencimento;
    byId("agenda-categoria").value = item.categoria;
    byId("agenda-tipo").value = "unica";

    byId("agenda-form-title").textContent =
      "Editar provisão";

    byId("agenda-save").textContent =
      "Salvar alterações";

    byId("agenda-cancel").classList.remove("hidden");

    toggleQuantity();

    byId("debt-form-box").open = true;
    byId("agenda-form").scrollIntoView({
      behavior: "smooth",
      block: "center"
    });
  }

  // IDENTIFICAR PARCELAS DA MESMA PROVISÃO

  function sameSeries(item) {
    if (
      typeof item.group !== "string" ||
      !item.group
    ) {
      return [item];
    }

    return agenda.filter(x => x.group === item.group);
  }

  // AJUSTE DE SÉRIES CRIADAS COM A DATA DE REFERÊNCIA INCORRETA
  function corrigirSequencia(item) {
    const series = sameSeries(item);
    const linked = new Set(series.filter(x => linkedEntry(x)).map(x => x.id));
    if (linked.size) {
      alert("Esta compra tem pagamentos vinculados ao extrato. Não é seguro alterar a sequência automaticamente. Preserve os pagamentos e ajuste cada vencimento necessário.");
      return;
    }
    if (series.length !== item.totalParcelas) {
      alert("Esta compra tem parcelas excluídas. O ajuste automático exige todas as parcelas originais.");
      return;
    }
    const currentPaid = series.filter(isPaid).length;
    const countInput = prompt(`Quantas parcelas de ${item.totalParcelas} já foram pagas antes do cadastro?`, String(currentPaid));
    if (countInput === null) return;
    if (!/^\d+$/.test(countInput.trim())) { alert("Informe um número inteiro de parcelas."); return; }
    const paid = Number(countInput);
    if (paid < 0 || paid >= item.totalParcelas) {
      alert("Informe uma quantidade que deixe pelo menos uma parcela pendente.");
      return;
    }
    const when = prompt(`Qual é o vencimento da próxima parcela ${paid + 1}/${item.totalParcelas}? (DD/MM/AAAA)`, formatDate(item.vencimento));
    if (when === null) return;
    const due = /^\d{2}\/\d{2}\/\d{4}$/.test(when.trim()) ? when.trim().split("/").reverse().join("-") : when.trim();
    if (!validISO(due)) { alert("Data inválida."); return; }
    const fixed = realignInstallmentSeries(series, paid, due, linked);
    if (!fixed || !fixed.every(validItem)) { alert("Não foi possível ajustar esta série com segurança."); return; }
    const unpaid = fixed.filter(x => !x.pagoAnteriormente).reduce((sum,x)=>sum+x.centavos,0);
    if (!confirm(`Ajustar ${item.descricao}?\n\nParcelas já pagas: ${currentPaid} → ${paid}\nPróxima: ${paid + 1}/${item.totalParcelas}, em ${formatDate(due)}\nSaldo pendente: ${currency(unpaid/100)}\n\nOs vencimentos serão reorganizados; as datas das parcelas anteriores serão estimadas. Nenhuma movimentação será criada ou excluída.`)) return;
    const replacements = new Map(fixed.map(x => [x.id,x]));
    if (save(agenda.map(x => replacements.get(x.id) || x))) {
      expandedId = null;
      byId("mes").value = due.slice(0,7);
      byId("mes").dispatchEvent(new Event("change"));
    }
  }

  // Exclusão integral é uma ação separada das exclusões de parcelas pendentes.
  function removeComplete(item) {
    try {
      const oldAgenda = localStorage.getItem(AGENDA_KEY);
      const oldEntries = localStorage.getItem(KEY);
      const savedAgenda = JSON.parse(oldAgenda || "[]");
      const savedEntries = JSON.parse(oldEntries || "[]");
      if (!Array.isArray(savedAgenda) || !Array.isArray(savedEntries) ||
          !savedAgenda.every(validItem) || !savedEntries.every(validEntry)) {
        throw Error("Os dados salvos não puderam ser validados. Faça um backup antes de continuar.");
      }
      const plan = planCompleteDebtDeletion(savedAgenda, savedEntries, item.id);
      if (!plan) { alert("Esta conta já foi removida. Atualize a tela."); return; }
      const linkedIds = new Set(plan.removedEntries.map(e => e.id));
      const paid = plan.removed.filter(x => x.pagoAnteriormente || linkedIds.has("agenda-" + x.id)).length;
      const linkedTotal = plan.removedEntries.reduce((sum,e) => sum + e.valor,0);
      const message = `EXCLUIR CONTA COMPLETA: ${item.descricao}\n\n` +
        `${plan.removed.length} parcela(s): ${paid} paga(s) e ${plan.removed.length - paid} pendente(s).\n` +
        `${plan.removedEntries.length} lançamento(s) vinculado(s) no extrato: ${currency(linkedTotal)}.\n\n` +
        "Todas essas parcelas e seus lançamentos vinculados serão excluídos, inclusive os pagos. " +
        "Outras contas e movimentações não serão alteradas. Isso altera também os saldos do extrato, se houver lançamentos vinculados. " +
        "Não será possível desfazer sem um backup. Confirma a exclusão?";
      if (!confirm(message)) return;
      commitCompleteDebtDeletion(localStorage, AGENDA_KEY, KEY, oldAgenda, oldEntries, plan);
      agenda = plan.items;
      entries = plan.entries;
      const removedIds = new Set(plan.removed.map(x => x.id));
      if (editing && removedIds.has(editing)) {
        reset();
        byId("debt-form-box").open = false;
      }
      expandedId = null;
      refreshAll();
    } catch (error) {
      alert(error.message || "Não foi possível excluir a conta. Verifique o armazenamento.");
    }
  }

  function renderDebtManagement() {
    const root = byId("agenda-manage-list");
    root.replaceChildren();
    const groups = new Map();
    for (const item of agenda) {
      const key = item.group ? "group:" + item.group : "item:" + item.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    const sorted = Array.from(groups.values()).sort((a,b) => a[0].descricao.localeCompare(b[0].descricao,"pt-BR"));
    byId("agenda-manage-title").textContent = "Gerenciar contas cadastradas (" + sorted.length + ")";
    if (!sorted.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "Nenhuma conta cadastrada.";
      root.append(empty);
      return;
    }
    for (const series of sorted) {
      const item = series[0];
      const paid = series.filter(isPaid).length;
      const pending = series.reduce((sum,x) => sum + (isPaid(x) ? 0 : x.centavos),0);
      const dates = series.map(x => x.vencimento).sort();
      const row = document.createElement("article");
      row.className = "agenda-manage-row";
      const info = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = item.descricao;
      const meta = document.createElement("small");
      meta.textContent = paid + " paga(s) · " + (series.length - paid) + " pendente(s) · " + currency(pending / 100) + " em aberto";
      const period = document.createElement("small");
      period.textContent = formatDate(dates[0]) + (dates.length > 1 ? " a " + formatDate(dates[dates.length - 1]) : "");
      info.append(title,meta,period);
      const action = button("Excluir conta completa", () => removeComplete(item), "danger-btn");
      action.setAttribute("aria-label","Excluir conta completa: " + item.descricao);
      row.append(info,action);
      root.append(row);
    }
  }

  // EXCLUSÃO SEGURA

  function remove(item, scope = "single") {
    const series = sameSeries(item);

    let candidates;

    if (scope === "all") {
      candidates = series;
    } else if (scope === "future") {
      candidates = series.filter(
        x => x.parcela >= item.parcela
      );
    } else {
      candidates = [item];
    }

    // Parcelas pagas nunca são excluídas nesta operação.
    const removable = candidates.filter(x => !isPaid(x));
    const protectedCount = candidates.length - removable.length;

    if (!removable.length) {
      alert(
        "Não existem parcelas pendentes para excluir. Os pagamentos realizados estão protegidos."
      );
      return;
    }

    const description =
      scope === "all"
        ? "todas as parcelas pendentes desta provisão"
        : scope === "future"
          ? "esta parcela e todas as futuras pendentes"
          : "somente esta parcela";

    const message =
      `Deseja excluir ${description}?\n\n` +
      `Provisão: ${item.descricao}\n` +
      `Parcelas que serão excluídas: ${removable.length}\n` +
      `Parcelas pagas preservadas: ${protectedCount}\n\n` +
      "Os lançamentos financeiros já realizados não serão apagados.\n\n" +
      "Esta ação não pode ser desfeita sem um backup.";

    if (!confirm(message)) return;

    const ids = new Set(removable.map(x => x.id));

    const next = agenda.filter(x => !ids.has(x.id));

    if (save(next)) {
      if (editing && ids.has(editing)) reset();

      if (expandedId && ids.has(expandedId)) {
        expandedId = null;
      }

      refreshAll();
    }
  }

  // CRIAÇÃO DE BOTÕES

  function button(label, action, className = "outline") {
    const el = document.createElement("button");

    el.type = "button";
    el.className = className;
    el.textContent = label;
    el.addEventListener("click", action);

    return el;
  }

  // LISTAGEM E CARTÕES EXPANSÍVEIS

  function renderAgenda() {
    renderDebtManagement();
    const month = selectedMonth();

    const filter = byId("agenda-filter").value;
    const list = agenda
      .filter(x => filter === "all" ||
        (filter === "month" && x.vencimento.slice(0,7) === month) ||
        (filter === "pending" && !isPaid(x)) ||
        (filter === "overdue" && status(x) === "Vencido") ||
        (filter === "paid" && isPaid(x)))
      .sort((a, b) =>
        a.vencimento.localeCompare(b.vencimento)
      );

    const paid = list
      .filter(x => isPaid(x))
      .reduce((sum, x) => sum + x.centavos, 0);

    const pending = list
      .filter(x => !isPaid(x))
      .reduce((sum, x) => sum + x.centavos, 0);

    byId("agenda-previsto").textContent =
      currency((paid + pending) / 100);

    byId("agenda-pago").textContent =
      currency(paid / 100);

    byId("agenda-pendente").textContent =
      currency(pending / 100);

    const root = byId("agenda-lista");
    root.replaceChildren();

    if (!list.length) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent = "Nenhuma conta neste filtro.";
      root.append(p);
      return;
    }

    for (const item of list) {
      const state = status(item);
      const expanded = expandedId === item.id;

      const card = document.createElement("article");
      card.className = "agenda-item";

      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "agenda-item-toggle";

      toggle.style.cssText =
        "display:block;width:100%;padding:0;" +
        "border:0;background:transparent;" +
        "color:inherit;text-align:left;" +
        "font:inherit;cursor:pointer";

      toggle.setAttribute(
        "aria-expanded",
        String(expanded)
      );

      toggle.setAttribute(
        "aria-label",
        `Detalhes de ${item.descricao}, parcela ${item.parcela} de ${item.totalParcelas}`
      );

      const top = document.createElement("span");
      top.className = "agenda-item-top";

      const name = document.createElement("strong");

      name.textContent =
        `${item.descricao}${
          item.totalParcelas > 1
            ? ` — ${item.parcela}/${item.totalParcelas}`
            : ""
        }`;

      const badge = document.createElement("span");

      badge.className =
        `agenda-status ${
          state === "Pago"
            ? "pago"
            : state === "Vencido"
              ? "atrasado"
              : "pendente"
        }`;

      badge.textContent =
        item.pagoAnteriormente
          ? "Pago anteriormente"
          : state;

      top.append(name, badge);

      const detail = document.createElement("span");

      detail.style.cssText =
        "display:block;margin:10px 0;font-size:14px";

      detail.textContent =
        `${item.vencimentoEstimado ? "Vencimento estimado" : "Vence"}: ${formatDate(item.vencimento)} · ${item.categoria} · ${currency(item.centavos / 100)}`;

      const hint = document.createElement("span");

      hint.style.cssText =
        "display:block;margin-top:8px;" +
        "font-size:12px;color:#123456";

      hint.textContent = expanded
        ? "▲ Ocultar detalhes"
        : "▼ Toque para ver detalhes";

      toggle.append(top, detail, hint);

      toggle.addEventListener("click", () => {
        expandedId = expanded ? null : item.id;
        renderAgenda();
      });

      card.append(toggle);
      if (!isPaid(item)) {
        const quick = button(item.vencimento > isoToday() ? "Pagar / antecipar parcela" : "Marcar como pago", () => pay(item), "quick-pay");
        card.append(quick);
      }

      if (expanded) {
        const panel = document.createElement("div");

        panel.className = "agenda-item-details";

        panel.style.cssText =
          "border-top:1px solid #dce4ed;" +
          "margin-top:12px;padding-top:12px";

        const series = sameSeries(item);

        const paidCount = series.filter(isPaid).length;

        const info = document.createElement("p");

        const modalidade =
          item.modalidade === "parcelada"
            ? "Compra parcelada"
            : item.modalidade === "recorrente"
              ? "Conta recorrente"
              : "Conta única";

        info.textContent =
          `Modalidade: ${modalidade} · ` +
          `Parcela: ${item.parcela}/${item.totalParcelas} · ` +
          `Parcelas registradas: ${series.length} · ` +
          `Pagas: ${paidCount}`;

        panel.append(info);

        const actions = document.createElement("div");
        actions.className = "agenda-actions";

        if (item.pagoAnteriormente) {
          actions.append(
            button(
              "Corrigir pagamento",
              () => corrigirPagamentoAnterior(item)
            )
          );
        } else if (state === "Pago") {
          actions.append(
            button(
              "Desfazer pagamento",
              () => undo(item)
            )
          );
        } else {
          actions.append(
            button(
              "Já estava pago",
              () => registrarPagamentoAnterior(item)
            ),
            button(
              "Editar esta parcela",
              () => edit(item)
            ),
            button(
              "Excluir somente esta parcela",
              () => remove(item, "single"),
              "danger-btn"
            )
          );
        }

        if (item.modalidade === "parcelada" && series.length > 1) {
          actions.append(button("Ajustar sequência de parcelas", () => corrigirSequencia(item)));
        }
        if (series.length > 1) {
          actions.append(
            button(
              "Excluir esta e as futuras pendentes",
              () => remove(item, "future"),
              "danger-btn"
            ),
            button(
              "Excluir toda a provisão pendente",
              () => remove(item, "all"),
              "danger-btn"
            )
          );
        }

        actions.append(button("Excluir conta completa (inclusive pagas)", () => removeComplete(item), "danger-btn"));
        panel.append(actions);
        card.append(panel);
      }

      root.append(card);
    }
  }

  // BACKUP DA AGENDA

  function backupAgenda() {
    const payload = {
      app: "gestao-financeira-agenda",
      version: 1,
      exportedAt: new Date().toISOString(),
      items: agenda
    };

    const blob = new Blob(
      [JSON.stringify(payload, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");

    a.href = url;
    a.download = `backup-agenda-${isoToday()}.json`;

    document.body.append(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // RESTAURAR BACKUP

  function restoreAgenda(file) {
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      alert("Arquivo muito grande.");
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);

        if (
          data.app !== "gestao-financeira-agenda" ||
          data.version !== 1 ||
          !Array.isArray(data.items) ||
          data.items.length > 50000 ||
          !data.items.every(validItem) ||
          new Set(data.items.map(x => x.id)).size !== data.items.length
        ) {
          throw Error("Arquivo inválido");
        }

        if (!confirm(
          "Substituir todas as provisões atuais pelas provisões do backup? As movimentações não serão alteradas."
        )) return;

        if (save(data.items)) {
          expandedId = null;
          reset();
          refreshAll();
          alert("Agenda restaurada.");
        }
      } catch {
        alert("Backup da agenda inválido ou incompatível.");
      } finally {
        byId("agenda-restore").value = "";
      }
    };

    reader.onerror = () =>
      alert("Erro ao ler o arquivo.");

    reader.readAsText(file);
  }

  // INICIALIZAÇÃO

  document.addEventListener("DOMContentLoaded", () => {
    if (!byId("agenda-form")) return;

    agenda = load();

    byId("agenda-mes").value = selectedMonth();
    const savedFilter = readViewPreferences().agendaFilter;
    if (["month","pending","overdue","paid","all"].includes(savedFilter)) byId("agenda-filter").value = savedFilter;

    byId("agenda-form").addEventListener(
      "submit",
      submit
    );

    byId("agenda-tipo").addEventListener(
      "change",
      toggleQuantity
    );

    [
      "agenda-valor",
      "agenda-quantidade",
      "agenda-pagas",
      "agenda-valor-modo"
    ].forEach(id => {
      byId(id).addEventListener(
        "input",
        toggleQuantity
      );

      byId(id).addEventListener(
        "change",
        toggleQuantity
      );
    });

    byId("agenda-cancel").addEventListener("click", () => {reset(); byId("debt-form-box").open = false;});
    byId("agenda-filter").addEventListener("change", () => {saveViewPreferences({agendaFilter:byId("agenda-filter").value}); expandedId = null; renderAgenda();});

    byId("agenda-mes").addEventListener(
      "change",
      () => {
        expandedId = null;
        renderAgenda();
      }
    );

    byId("agenda-backup").addEventListener(
      "click",
      backupAgenda
    );

    byId("agenda-restore").addEventListener(
      "change",
      e => restoreAgenda(e.target.files[0])
    );

    byId("mes").addEventListener("change", () => {
      byId("agenda-mes").value = selectedMonth();
      byId("agenda-filter").value = "month";
      expandedId = null;
      renderAgenda();
    });

    byId("backup-full").addEventListener("click", () => {
      // Read raw data to avoid losing records if an old backup is malformed.
      try {
        const allEntries = JSON.parse(localStorage.getItem(KEY) || "[]");
        const allItems = JSON.parse(localStorage.getItem(AGENDA_KEY) || "[]");
        if (!Array.isArray(allEntries) || !Array.isArray(allItems)) throw Error("Dados inválidos");
        download(JSON.stringify({app:"gestao-financeira-completo",version:1,exportedAt:new Date().toISOString(),entries:allEntries,items:allItems},null,2),
          "backup-completo-"+isoToday()+".json","application/json;charset=utf-8");
      } catch { alert("Não foi possível criar backup completo. Nenhum dado foi alterado."); }
    });
    byId("restore-full").addEventListener("change", async event => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        if (file.size > 20 * 1024 * 1024) throw Error("Arquivo muito grande");
        const data = JSON.parse(await file.text());
        const validList = (list, validator) => Array.isArray(list) && list.length <= 50000 && list.every(validator) && new Set(list.map(x=>x.id)).size===list.length;
        if (data.app !== "gestao-financeira-completo" || data.version !== 1 ||
            !validList(data.entries,validEntry) || !validList(data.items,validItem)) throw Error("Formato inválido");
        if (!confirm("Substituir todas as movimentações e contas pelo backup completo?")) return;
        const previous = [localStorage.getItem(KEY),localStorage.getItem(AGENDA_KEY)];
        try {
          localStorage.setItem(KEY,JSON.stringify(data.entries));
          localStorage.setItem(AGENDA_KEY,JSON.stringify(data.items));
        } catch (error) {
          [KEY,AGENDA_KEY].forEach((key,i)=>{if(previous[i]===null)localStorage.removeItem(key);else localStorage.setItem(key,previous[i]);});
          throw error;
        }
        entries = data.entries; agenda = data.items;
        expandedId = null; reset(); resetForm(); refreshAll();
        alert("Backup completo restaurado.");
      } catch {alert("Não foi possível restaurar o backup. Verifique o arquivo e o espaço disponível.");}
      finally {event.target.value="";}
    });

    reset();
    renderAgenda();

    document.addEventListener("finance:rendered", renderAgenda);
    window.addEventListener("storage", event => {
      if (event.key === AGENDA_KEY || event.key === null) {
        agenda = load();
        renderAgenda();
      }
    });
    window.addEventListener("focus", () => {
      // Outra janela pode ter cadastrado ou pago uma conta enquanto esta estava inativa.
      agenda = load();
      renderAgenda();
    });
  });
})();

