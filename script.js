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
  btnSair: document.getElementById("btn-sair"),
  obsModal: document.getElementById("obs-modal"),
  obsForm: document.getElementById("obs-form"),
  obsTextarea: document.getElementById("obs-textarea"),
  obsModalLogin: document.getElementById("obs-modal-login"),
  btnCancelObs: document.getElementById("btn-cancel-obs"),
  toast: document.getElementById("toast")
};

let toastTimer = null;
function mostrarToast(msg) {
  if (!el.toast) return;
  el.toast.textContent = msg;
  el.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("show"), 3200);
}

function normalizar(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function pegarCampo(linha, candidatos) {
  const chaves = Object.keys(linha);
  for (const cand of candidatos) {
    const alvo = normalizar(cand);
    const encontrada = chaves.find((k) => normalizar(k) === alvo || normalizar(k).includes(alvo));
    if (encontrada !== undefined && linha[encontrada] !== undefined && linha[encontrada] !== null) {
      return String(linha[encontrada]).trim();
    }
  }
  return "";
}

function extrairCto(sinalTexto, ctoColuna) {
  if (ctoColuna) return ctoColuna;
  const match = String(sinalTexto || "").match(/CAIXA\s*:\s*([^\r\n]+)/i);
  return match ? match[1].trim() : "";
}

function inferirConexao(valorColuna, sinalTexto) {
  const norm = normalizar(valorColuna);
  if (["sim", "s", "online", "on-line", "conectado", "ativo", "1", "true"].includes(norm)) {
    return "Sim";
  }
  if (["nao", "n", "offline", "off-line", "desconectado", "inativo", "0", "false"].includes(norm)) {
    return "Não";
  }
  if (/status\s*:\s*on-?line/i.test(sinalTexto)) return "Sim";
  if (/status\s*:\s*off-?line/i.test(sinalTexto)) return "Não";
  return "Não";
}

function inferirOnuStatus(valorColuna, sinalTexto) {
  const norm = normalizar(valorColuna);
  if (norm.includes("off")) return "Offline";
  if (norm.includes("on")) return "Online";
  if (/status\s*:\s*off-?line|link-?loss/i.test(sinalTexto)) return "Offline";
  if (/status\s*:\s*on-?line/i.test(sinalTexto)) return "Online";
  return "Offline";
}

function processarLinhasPlanilha(linhas) {
  if (!Array.isArray(linhas) || !linhas.length) {
    mostrarToast("Planilha vazia ou sem linhas válidas.");
    return;
  }

  const novasOrdens = linhas
    .map((linha, idx) => {
      const abertura = pegarCampo(linha, ["abertura", "data abertura", "data_abertura", "data"]);
      const cidade = pegarCampo(linha, ["cidade", "municipio", "município"]);
      const colaborador = pegarCampo(linha, ["colaborador", "tecnico", "técnico", "responsavel", "responsável"]);
      const login = pegarCampo(linha, ["login", "usuario", "usuário", "pppoe"]);
      const relato = pegarCampo(linha, ["relato do cliente", "relato", "assunto", "mensagem", "descricao", "descrição"]);
      const sinalFibra = pegarCampo(linha, ["sinal da fibra", "sinal", "fibra", "diagnostico", "diagnóstico", "onu"]);
      const acoes = pegarCampo(linha, ["acoes tomadas", "ações tomadas", "acoes", "ações", "acao", "ação"]);
      const obs = pegarCampo(linha, ["observacoes", "observações", "obs", "observacao", "observação"]);
      const ctoColuna = pegarCampo(linha, ["caixa / cto", "caixa/cto", "caixa", "cto"]);
      const conexaoColuna = pegarCampo(linha, ["conexao", "conexão", "conectado"]);
      const onuColuna = pegarCampo(linha, ["onu", "status onu", "onu status"]);

      return {
        id: Date.now() + idx,
        abertura,
        cidade,
        colaborador,
        login,
        relato,
        conexao: inferirConexao(conexaoColuna, sinalFibra),
        onuStatus: inferirOnuStatus(onuColuna, sinalFibra),
        cto: extrairCto(sinalFibra, ctoColuna),
        sinalFibra,
        acoes,
        obs
      };
    })
    .filter((item) => item.login || item.cidade || item.relato || item.abertura);

  if (!novasOrdens.length) {
    mostrarToast("Nenhuma linha reconhecida na planilha.");
    return;
  }

  ordens = novasOrdens;
  limparFiltros();
  mostrarToast(`${ordens.length} ordem(ns) carregada(s).`);
}

function carregarArquivoPlanilha(file) {
  if (!file) return;

  const nome = file.name.toLowerCase();
  const isExcel = nome.endsWith(".xlsx") || nome.endsWith(".xls");
  const isCsv = nome.endsWith(".csv");

  if (!isExcel && !isCsv) {
    mostrarToast("Formato não suportado. Use .xlsx, .xls ou .csv.");
    return;
  }

  if (typeof XLSX === "undefined") {
    mostrarToast("Biblioteca XLSX não carregada. Verifique a conexão com a CDN.");
    return;
  }

  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const data = ev.target?.result;
      const workbook = isExcel
        ? XLSX.read(data, { type: "array" })
        : XLSX.read(data, { type: "string", raw: false });

      const primeiraAba = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[primeiraAba];
      const linhas = XLSX.utils.sheet_to_json(worksheet, { defval: "" });
      processarLinhasPlanilha(linhas);
    } catch (err) {
      console.error(err);
      mostrarToast("Erro ao ler a planilha.");
    }
  };

  if (isExcel) {
    reader.readAsArrayBuffer(file);
  } else {
    reader.readAsText(file, "UTF-8");
  }
}

el.fileInput.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  carregarArquivoPlanilha(file);
  e.target.value = "";
});

if (el.dropzone) {
  ["dragenter", "dragover"].forEach((evtName) => {
    el.dropzone.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.dropzone.classList.add("dragover");
    });
  });

  ["dragleave", "drop"].forEach((evtName) => {
    el.dropzone.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.dropzone.classList.remove("dragover");
    });
  });

  el.dropzone.addEventListener("drop", (e) => {
    const file = e.dataTransfer?.files?.[0];
    carregarArquivoPlanilha(file);
  });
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
        ${escapeHtml(c.label)}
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

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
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
  mostrarToast("Observação salva.");
});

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
  mostrarToast("CSV exportado.");
});

if (el.btnSair) {
  el.btnSair.addEventListener("click", () => {
    mostrarToast("Sessão encerrada no painel.");
  });
}

render();
