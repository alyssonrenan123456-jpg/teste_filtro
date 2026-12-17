// Dados de exemplo (substitua pelos dados carregados da sua planilha IXC / API)
let ordens = [
  {
    id: 1,
    abertura: "15/12/2026 14:47:06",
    cidade: "Lages",
    colaborador: "PRÓPRIOS LGS - DIEGO DE SOUZA PEREIRA",
    login: "maria.vieira.lgs",
    relato: "SEM ACESSO A INTERNET",
    conexao: "Não",
    onuStatus: "Offline",
    cto: "LGS-A0403-2",
    sinalFibra: [
      "SERIAL NUMBER: HWTC2053B49D",
      "CLIENTE: MARIA.VIEIRA.LGS",
      "CAIXA: LGS-A0403-2",
      "PORTA: 14",
      "ONU TIPO: AN5506-01-A1",
      "STATUS: OFF-LINE",
      "CAUSA ÚLTIMA QUEDA: LINK-LOSS",
      "TEMPO ON-LINE: -",
      "RX ONU (DBM): -",
      "TX ONU (DBM): -",
      "RX OLT X ONU (DBM): -"
    ].join("\n"),
    acoes: "ONU PISCANDO VERMELHO SEM ACESSO ALARMANDO LINK LOSS",
    obs: ""
  },
  {
    id: 2,
    abertura: "15/12/2026 13:20:10",
    cidade: "Joinville",
    colaborador: "EQUIPE N2 - JOÃO FRETES",
    login: "carlos.silva.jlle",
    relato: "QUEDAS INTERMITENTES",
    conexao: "Sim",
    onuStatus: "Online",
    cto: "JLL-B0102-1",
    sinalFibra: [
      "CAIXA: JLL-B0102-1",
      "PORTA: 29",
      "ONU TIPO: ZTE-F601",
      "STATUS: ON-LINE",
      "CAUSA ÚLTIMA QUEDA: DYING-GASP",
      "TEMPO ON-LINE: 116H 23M 51S",
      "RX ONU (DBM): -26.02",
      "TX ONU (DBM): 2.59"
    ].join("\n"),
    acoes: "CLIENTE FICOU ONLINE, RETORNO -26, DEIXEI A ORDEM ABERTA PARA ACOMPANHAR",
    obs: "Retorno -26, deixei a ordem aberta para ser vista tbm (1)"
  }
];

const state = {
  busca: "",
  conexao: "",
  onu: "Todas",
  cidade: "",
  cto: "",
  colaborador: "",
  causa: "",
  obsFiltro: "",
  editingId: null
};

const el = {
  busca: document.getElementById("filtro-busca"),
  conexao: document.getElementById("filtro-conexao"),
  onu: document.getElementById("filtro-onu"),
  cidade: document.getElementById("filtro-cidade"),
  cto: document.getElementById("filtro-cto"),
  colaborador: document.getElementById("filtro-colaborador"),
  causa: document.getElementById("filtro-causa"),
  obsFiltro: document.getElementById("filtro-obs"),
  btnLimpar: document.getElementById("btn-limpar"),
  btnBuscar: document.getElementById("btn-buscar"),
  btnToggleAvancados: document.getElementById("btn-toggle-avancados"),
  advancedFilters: document.getElementById("advanced-filters"),
  activeFiltersBar: document.getElementById("active-filters-bar"),
  tbody: document.getElementById("os-tbody"),
  resultsCounter: document.getElementById("results-counter"),
  countTotal: document.getElementById("count-total"),
  countConnSim: document.getElementById("count-conn-sim"),
  countOnuOffline: document.getElementById("count-onu-offline"),
  countFiltered: document.getElementById("count-filtered"),
  fileInput: document.getElementById("file-input"),
  dropzone: document.querySelector(".dropzone"),
  btnExportar: document.getElementById("btn-exportar"),
  obsModal: document.getElementById("obs-modal"),
  obsForm: document.getElementById("obs-form"),
  obsTextarea: document.getElementById("obs-textarea"),
  obsModalLogin: document.getElementById("obs-modal-login"),
  btnCancelObs: document.getElementById("btn-cancel-obs")
};

function normalizar(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function obterFiltradas() {
  const qBusca = normalizar(state.busca);
  const qCidade = normalizar(state.cidade);
  const qCto = normalizar(state.cto);
  const qColab = normalizar(state.colaborador);
  const qCausa = normalizar(state.causa);

  return ordens.filter((item) => {
    if (state.conexao && item.conexao !== state.conexao) return false;
    if (state.onu && state.onu !== "Todas" && item.onuStatus !== state.onu) return false;
    if (qCidade && !normalizar(item.cidade).includes(qCidade)) return false;
    if (qCto && !normalizar(`${item.cto} ${item.sinalFibra}`).includes(qCto)) return false;
    if (qColab && !normalizar(item.colaborador).includes(qColab)) return false;
    if (qCausa && !normalizar(item.sinalFibra).includes(qCausa)) return false;

    if (state.obsFiltro === "com-obs" && !item.obs.trim()) return false;
    if (state.obsFiltro === "sem-obs" && item.obs.trim()) return false;

    if (qBusca) {
      const agregado = normalizar([
        item.login,
        item.cidade,
        item.colaborador,
        item.cto,
        item.relato,
        item.sinalFibra,
        item.acoes,
        item.obs
      ].join(" "));
      if (!agregado.includes(qBusca)) return false;
    }

    return true;
  });
}

function atualizarMetricas(filtradas) {
  const total = ordens.length;
  const connSim = ordens.filter((o) => o.conexao === "Sim").length;
  const onuOffline = ordens.filter((o) => o.onuStatus === "Offline").length;

  el.countTotal.textContent = total;
  el.countConnSim.textContent = connSim;
  el.countOnuOffline.textContent = onuOffline;
  el.countFiltered.textContent = filtradas.length;
  el.resultsCounter.innerHTML = `<strong>${filtradas.length}</strong> de <strong>${total}</strong> chamados`;
}

function renderChips() {
  const chips = [];

  if (state.busca) chips.push({ key: "busca", label: `Busca: "${state.busca}"` });
  if (state.conexao) chips.push({ key: "conexao", label: `Conexão: ${state.conexao}` });
  if (state.onu && state.onu !== "Todas") chips.push({ key: "onu", label: `ONU: ${state.onu}` });
  if (state.cidade) chips.push({ key: "cidade", label: `Cidade: ${state.cidade}` });
  if (state.cto) chips.push({ key: "cto", label: `CTO: ${state.cto}` });
  if (state.colaborador) chips.push({ key: "colaborador", label: `Colaborador: ${state.colaborador}` });
  if (state.causa) chips.push({ key: "causa", label: `Causa: ${state.causa}` });
  if (state.obsFiltro) chips.push({ key: "obsFiltro", label: `Obs: ${state.obsFiltro}` });

  el.activeFiltersBar.innerHTML = chips
    .map(
      (c) => `
      <span class="filter-chip">
        ${c.label}
        <button type="button" data-clear-key="${c.key}" title="Remover filtro">×</button>
      </span>
    `
    )
    .join("");

  el.activeFiltersBar.querySelectorAll("button[data-clear-key]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.clearKey;
      state[key] = key === "onu" ? "Todas" : "";
      sincronizarInputsComEstado();
      render();
    });
  });
}

function renderTabela(filtradas) {
  if (!filtradas.length) {
    el.tbody.innerHTML = `
      <tr>
        <td colspan="8" class="empty-row">Nenhuma ordem de serviço encontrada com os filtros atuais.</td>
      </tr>
    `;
    return;
  }

  el.tbody.innerHTML = filtradas
    .map(
      (item) => `
      <tr>
        <td>${escapeHtml(item.abertura)}</td>
        <td><strong>${escapeHtml(item.cidade)}</strong></td>
        <td>${escapeHtml(item.colaborador)}</td>
        <td>${escapeHtml(item.login)}</td>
        <td>${escapeHtml(item.relato)}</td>
        <td><pre class="fiber-pre">${escapeHtml(item.sinalFibra)}</pre></td>
        <td>${escapeHtml(item.acoes)}</td>
        <td>
          <div class="obs-box">
            ${item.obs ? `<div class="obs-saved">${escapeHtml(item.obs)}</div>` : ""}
            <button type="button" class="btn-obs" data-obs-id="${item.id}">
              ${item.obs ? "Editar obs" : "+ Descrever obs"}
            </button>
          </div>
        </td>
      </tr>
    `
    )
    .join("");

  el.tbody.querySelectorAll("button[data-obs-id]").forEach((btn) => {
    btn.addEventListener("click", () => abrirModalObs(Number(btn.dataset.obsId)));
  });
}

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function sincronizarInputsComEstado() {
  el.busca.value = state.busca;
  el.conexao.value = state.conexao;
  el.onu.value = state.onu;
  el.cidade.value = state.cidade;
  el.cto.value = state.cto;
  el.colaborador.value = state.colaborador;
  el.causa.value = state.causa;
  el.obsFiltro.value = state.obsFiltro;
}

function limparFiltros() {
  state.busca = "";
  state.conexao = "";
  state.onu = "Todas";
  state.cidade = "";
  state.cto = "";
  state.colaborador = "";
  state.causa = "";
  state.obsFiltro = "";
  sincronizarInputsComEstado();
  render();
}

function render() {
  const filtradas = obterFiltradas();
  atualizarMetricas(filtradas);
  renderChips();
  renderTabela(filtradas);
}

// Eventos dos filtros
[el.busca, el.cidade, el.cto, el.colaborador, el.causa].forEach((input) => {
  input.addEventListener("input", () => {
    state.busca = el.busca.value;
    state.cidade = el.cidade.value;
    state.cto = el.cto.value;
    state.colaborador = el.colaborador.value;
    state.causa = el.causa.value;
    render();
  });
});

[el.conexao, el.onu, el.obsFiltro].forEach((select) => {
  select.addEventListener("change", () => {
    state.conexao = el.conexao.value;
    state.onu = el.onu.value;
    state.obsFiltro = el.obsFiltro.value;
    render();
  });
});

el.btnLimpar.addEventListener("click", limparFiltros);
el.btnBuscar.addEventListener("click", render);

el.btnToggleAvancados.addEventListener("click", () => {
  const isHidden = el.advancedFilters.classList.toggle("hidden");
  el.btnToggleAvancados.textContent = isHidden
    ? "Exibir filtros avançados"
    : "Ocultar filtros avançados";
});

// Atalhos pelos badges do topo
document.querySelectorAll(".metric-pill[data-preset]").forEach((pill) => {
  pill.addEventListener("click", () => {
    const preset = pill.dataset.preset;
    limparFiltros();
    if (preset === "conn-sim") {
      state.conexao = "Sim";
    } else if (preset === "onu-offline") {
      state.onu = "Offline";
    }
    sincronizarInputsComEstado();
    render();
  });
});

// Modal de observações
function abrirModalObs(id) {
  const ordem = ordens.find((o) => o.id === id);
  if (!ordem) return;
  state.editingId = id;
  el.obsModalLogin.textContent = `Login: ${ordem.login} · Cidade: ${ordem.cidade}`;
  el.obsTextarea.value = ordem.obs || "";
  el.obsModal.showModal();
}

el.btnCancelObs.addEventListener("click", () => el.obsModal.close());

el.obsForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const ordem = ordens.find((o) => o.id === state.editingId);
  if (ordem) {
    ordem.obs = el.obsTextarea.value.trim();
  }
  el.obsModal.close();
  render();
});

// Importação CSV simples (para .xlsx/.xls pode usar a biblioteca SheetJS/XLSX no backend ou frontend)
el.fileInput.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.name.toLowerCase().endsWith(".csv")) {
    const reader = new FileReader();
    reader.onload = (ev) => importarCsv(String(ev.target?.result || ""));
    reader.readAsText(file, "UTF-8");
  } else {
    alert("Ficheiro selecionado: " + file.name + ". Para .xlsx/.xls, ligue o parser ao seu backend/SheetJS.");
  }
});

function importarCsv(textoCsv) {
  const linhas = textoCsv.split(/\r?\n/).filter((l) => l.trim());
  if (linhas.length < 2) return;
  const separador = linhas[0].includes(";") ? ";" : ",";
  const novas = linhas.slice(1).map((linha, idx) => {
    const cols = linha.split(separador).map((c) => c.replace(/^"|"$/g, "").trim());
    return {
      id: Date.now() + idx,
      abertura: cols[0] || "",
      cidade: cols[1] || "",
      colaborador: cols[2] || "",
      login: cols[3] || "",
      relato: cols[4] || "",
      sinalFibra: cols[5] || "",
      acoes: cols[6] || "",
      obs: cols[7] || "",
      conexao: /on-?line|sim/i.test(cols[5] || "") ? "Sim" : "Não",
      onuStatus: /off-?line|link-loss/i.test(cols[5] || "") ? "Offline" : "Online",
      cto: cols[8] || ""
    };
  });
  ordens = novas;
  render();
}

// Exportar CSV filtrado
el.btnExportar.addEventListener("click", () => {
  const filtradas = obterFiltradas();
  const cabecalho = ["Abertura", "Cidade", "Colaborador", "Login", "Relato", "Acoes", "Observacoes"];
  const linhas = [
    cabecalho.join(";"),
    ...filtradas.map((o) =>
      [o.abertura, o.cidade, o.colaborador, o.login, o.relato, o.acoes, o.obs]
        .map((v) => `"${String(v || "").replaceAll('"', '""')}"`)
        .join(";")
    )
  ];
  const blob = new Blob(["\uFEFF" + linhas.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ordens_sem_acesso_filtradas.csv";
  a.click();
  URL.revokeObjectURL(url);
});

render();
