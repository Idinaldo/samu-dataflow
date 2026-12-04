// Painel Pulso 192
// Lê arquivos JSON no mesmo formato das respostas da API (GET /ocorrencias e
// POST /execucoes). O navegador nunca fala com a API nem vê a API key.
// Todo texto vindo dos dados entra na página por textContent, nunca por
// innerHTML, para não abrir brecha de XSS.

"use strict";

// ---------- configuração ----------

const FONTES = {
  demo: {
    pasta: "dados/demo",
    rodape: "Dados de exemplo gerados a partir da amostra do CIE (jan a jul de 2026), com horários arredondados para a hora cheia. Os gráficos usam uma amostra aleatória de 8.000 ocorrências."
  },
  real: {
    pasta: "dados/real",
    rodape: "Resposta real da API do Pulso 192 (GET /ocorrencias e POST /execucoes), salva em arquivo."
  }
};

// Nome técnico (do back) para nome de tela e gravidade
const ALERTAS = {
  idade_invalida: { nome: "Idade inválida", gravidade: "erro" },
  incoerencia_tipo_sexo: { nome: "Tipo incoerente com o sexo", gravidade: "erro" },
  incoerencia_finalizacao_desfecho: { nome: "Finalização incoerente com o desfecho", gravidade: "erro" },
  origem_chamado_invalida: { nome: "Origem do chamado inválida", gravidade: "erro" },
  bairro_invalido: { nome: "Bairro vazio", gravidade: "erro" },
  possivel_duplicata: { nome: "Possível duplicata", gravidade: "suspeita" },
  duplicata_operacional: { nome: "Duplicata operacional", gravidade: "suspeita" },
  trote: { nome: "Trote", gravidade: "suspeita" },
  local_invalido: { nome: "Fora da área do CIE", gravidade: "info" }
};

const REGRAS = { R01: "Registro de teste", R02: "Duplicata exata", R03: "Data ou hora inválida" };

const CORES = {
  tinta: "#151A21",
  tintaSuave: "#5E6673",
  linha: "#EEF0F2",
  pulso: "#D64559",
  pulsoVivo: "#E8596C",
  suspeita: "#C08A3E",
  ok: "#2F7D5C",
  neutroForte: "#3A4350",
  neutroClaro: "#C3C9D1",
  monitorTexto: "#7D8591",
  monitorGrade: "rgba(255, 255, 255, 0.05)"
};

// Mistura duas cores hex; t de 0 a 1
function misturar(a, b, t) {
  const pa = a.match(/\w\w/g).map((h) => parseInt(h, 16));
  const pb = b.match(/\w\w/g).map((h) => parseInt(h, 16));
  return "#" + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

// Uma cor por barra, do mais forte (1º lugar) ao mais claro
function degrade(n, de, ate) {
  return Array.from({ length: n }, (_, i) => misturar(de, ate, n > 1 ? i / (n - 1) : 0));
}

const POR_PAGINA = 25;

// ---------- estado ----------

const estado = {
  fonte: "demo",
  execucoes: [],
  ocorrencias: [],
  graficos: [],
  pagina: 1
};

// ---------- utilidades ----------

const $ = (id) => document.getElementById(id);
const numero = new Intl.NumberFormat("pt-BR");
const porcento = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const dataHora = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Recife" });
const porcentoFino = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const dataSemPonto = (d) => dataCurta.format(d).replace(/\.$/, "");
const dataCurta = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" });

function el(tag, props = {}, filhos = []) {
  const no = document.createElement(tag);
  for (const [chave, valor] of Object.entries(props)) {
    if (chave === "texto") no.textContent = valor;
    else if (chave === "classe") no.className = valor;
    else no.setAttribute(chave, valor);
  }
  for (const filho of [].concat(filhos)) {
    if (filho == null) continue;
    no.append(filho instanceof Node ? filho : document.createTextNode(String(filho)));
  }
  return no;
}

const MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e"]);
function nomeBonito(texto) {
  if (!texto) return "";
  return texto
    .toLowerCase()
    .split(" ")
    .map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");
}

function frase(texto) {
  if (!texto) return "";
  const t = texto.toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const STATUS = { concluida: "Concluída", rodando: "Rodando", falha: "Falha" };

function contar(lista, chave) {
  const mapa = new Map();
  for (const item of lista) {
    const k = chave(item);
    if (k == null || k === "") continue;
    mapa.set(k, (mapa.get(k) || 0) + 1);
  }
  return [...mapa.entries()].sort((a, b) => b[1] - a[1]);
}

const diaDe = (ocorrencia) => ocorrencia.dataHora.slice(0, 10);
const temAlertaDeQualidade = (o) => o.sinalizacoes.some((s) => ALERTAS[s]?.gravidade !== "info");

function formatarDataHora(iso) {
  // dataHora já vem com o fuso de Recife (-03:00)
  return dataHora.format(new Date(iso)).replace(",", "");
}

function duracao(exec) {
  if (!exec.fim) return "em andamento";
  const s = (new Date(exec.fim) - new Date(exec.inicio)) / 1000;
  return s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

// ---------- carregamento ----------

async function lerJson(caminho) {
  const resposta = await fetch(caminho, { cache: "no-store" });
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status} em ${caminho}`);
  return resposta.json();
}

async function carregar(fonte) {
  const { pasta } = FONTES[fonte];
  const [execucoes, ocorrencias] = await Promise.all([
    lerJson(`${pasta}/execucoes.json`),
    lerJson(`${pasta}/ocorrencias.json`)
  ]);

  // POST /execucoes devolve um objeto; o histórico da demo é uma lista
  estado.execucoes = (Array.isArray(execucoes) ? execucoes : [execucoes])
    .slice()
    .sort((a, b) => a.inicio.localeCompare(b.inicio));

  // GET /ocorrencias devolve uma página { itens, ... }; aceita também lista de páginas
  const paginas = Array.isArray(ocorrencias) ? ocorrencias : [ocorrencias];
  estado.ocorrencias = paginas
    .flatMap((p) => (Array.isArray(p.itens) ? p.itens : [p]))
    .map((o) => ({ ...o, sinalizacoes: o.sinalizacoes || [] }))
    .sort((a, b) => a.dataHora.localeCompare(b.dataHora));
}

function mostrarErro(mensagem) {
  const aviso = $("aviso-erro");
  aviso.textContent = mensagem;
  aviso.hidden = !mensagem;
}

// ---------- gráficos ----------

Chart.defaults.font.family = '"Archivo", system-ui, sans-serif';
Chart.defaults.font.size = 12;
Chart.defaults.color = CORES.tintaSuave;
Chart.defaults.plugins.legend.display = false;
Chart.defaults.plugins.tooltip.backgroundColor = CORES.tinta;
Chart.defaults.plugins.tooltip.padding = 10;
Chart.defaults.plugins.tooltip.cornerRadius = 8;
Chart.defaults.plugins.tooltip.titleFont = { weight: "700" };
Chart.defaults.animation.duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 500;

function novoGrafico(id, config) {
  const g = new Chart($(id), config);
  estado.graficos.push(g);
  return g;
}

function limparGraficos() {
  estado.graficos.forEach((g) => g.destroy());
  estado.graficos = [];
}

function barrasHorizontais(id, rotulos, valores, cores) {
  return novoGrafico(id, {
    type: "bar",
    data: { labels: rotulos, datasets: [{ data: valores, backgroundColor: cores, borderRadius: 4, barThickness: "flex", maxBarThickness: 18 }] },
    options: {
      indexAxis: "y",
      maintainAspectRatio: false,
      scales: {
        x: { grid: { color: CORES.linha }, border: { display: false }, ticks: { precision: 0, callback: (v) => numero.format(v) } },
        y: { grid: { display: false }, border: { display: false }, ticks: { color: CORES.tinta } }
      },
      plugins: { tooltip: { callbacks: { label: (c) => ` ${numero.format(c.parsed.x)} ocorrências` } } }
    }
  });
}

function mensagemVazia(idCanvas, texto) {
  const caixa = $(idCanvas).parentElement;
  caixa.querySelector(".vazio-grafico")?.remove();
  if (texto) caixa.append(el("p", { classe: "vazio-grafico", texto }));
}

// ---------- visão geral ----------

function leitura(rotulo, valor, detalhe, classe = "") {
  return el("div", { classe: `leitura ${classe}`.trim() }, [
    el("dt", { texto: rotulo }),
    el("dd", {}, [valor, detalhe ? el("small", { texto: detalhe }) : null])
  ]);
}

function renderGeral() {
  const ocs = estado.ocorrencias;
  const lidos = estado.execucoes.reduce((s, e) => s + e.totalLidos, 0);
  const carregados = estado.execucoes.reduce((s, e) => s + e.totalCarregados, 0);
  const rejeitados = estado.execucoes.reduce((s, e) => s + e.totalRejeitados, 0);
  const comAlerta = ocs.filter(temAlertaDeQualidade).length;
  const fora = ocs.filter((o) => o.sinalizacoes.includes("local_invalido")).length;
  const total = ocs.length || 1;

  $("leituras-geral").replaceChildren(
    leitura("Registros lidos do Oracle", numero.format(lidos)),
    leitura("Carregados no banco final", numero.format(carregados), null, "bom"),
    leitura("Rejeitados", numero.format(rejeitados), rejeitados === 0 ? "nenhuma linha perdida" : `${numero.format(rejeitados)} de ${numero.format(lidos)} linhas`),
    leitura("Com alerta de qualidade", porcento.format(comAlerta / total), `${numero.format(comAlerta)} ocorrências`, comAlerta ? "alerta" : ""),
    leitura("Fora da área do CIE", porcento.format(fora / total), "municípios fora de Recife")
  );

  // ocorrências por dia, preenchendo dias sem chamado com zero
  const porDia = new Map(contar(ocs, diaDe));
  const dias = [];
  if (ocs.length) {
    const fim = new Date(diaDe(ocs[ocs.length - 1]) + "T00:00:00Z");
    for (let d = new Date(diaDe(ocs[0]) + "T00:00:00Z"); d <= fim; d.setUTCDate(d.getUTCDate() + 1)) {
      dias.push(d.toISOString().slice(0, 10));
    }
  }
  $("ecg-legenda").textContent = ocs.length
    ? `${numero.format(ocs.length)} ocorrências, de ${dataSemPonto(new Date(dias[0]))} a ${dataSemPonto(new Date(dias[dias.length - 1]))}.`
    : "Nenhuma ocorrência nesta fonte.";

  novoGrafico("grafico-dias", {
    type: "line",
    data: {
      labels: dias,
      datasets: [{
        data: dias.map((d) => porDia.get(d) || 0),
        borderColor: CORES.pulsoVivo,
        borderWidth: 1.8,
        pointRadius: dias.length > 40 ? 0 : 3,
        pointBackgroundColor: CORES.pulsoVivo,
        pointHoverRadius: 6,
        pointHoverBackgroundColor: "#12161C",
        pointHoverBorderColor: CORES.pulsoVivo,
        pointHoverBorderWidth: 2,
        tension: 0,
        fill: true,
        backgroundColor(ctx) {
          const area = ctx.chart.chartArea;
          if (!area) return "rgba(232, 89, 108, 0.10)";
          const g = ctx.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
          g.addColorStop(0, "rgba(232, 89, 108, 0.22)");
          g.addColorStop(1, "rgba(232, 89, 108, 0)");
          return g;
        }
      }]
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { autoSkip: true, maxTicksLimit: 8, maxRotation: 0, color: CORES.monitorTexto, callback(v) { return dataCurta.format(new Date(this.getLabelForValue(v))); } }
        },
        y: { beginAtZero: true, grid: { display: false }, border: { display: false }, ticks: { precision: 0, color: CORES.monitorTexto } }
      },
      plugins: {
        tooltip: {
          callbacks: {
            title: (itens) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "UTC" }).format(new Date(itens[0].label)),
            label: (c) => ` ${numero.format(c.parsed.y)} ocorrências`
          }
        }
      }
    }
  });

  // alertas de qualidade (sem "fora da área", que é informativo e esmagaria o resto)
  const alertas = contar(ocs.flatMap((o) => o.sinalizacoes).map((s) => ({ s })), (x) => x.s)
    .filter(([s]) => ALERTAS[s]?.gravidade !== "info");
  barrasHorizontais(
    "grafico-alertas",
    alertas.map(([s]) => ALERTAS[s]?.nome || s),
    alertas.map(([, n]) => n),
    alertas.map(([s]) => (ALERTAS[s]?.gravidade === "erro" ? CORES.pulso : CORES.suspeita))
  );
  mensagemVazia("grafico-alertas", alertas.length ? "" : "Nenhum alerta de qualidade nesta fonte.");

  const bairros = contar(ocs.filter((o) => o.municipio === "RECIFE"), (o) => o.bairro).slice(0, 10);
  barrasHorizontais("grafico-bairros", bairros.map(([b]) => nomeBonito(b)), bairros.map(([, n]) => n), degrade(bairros.length, CORES.neutroForte, CORES.neutroClaro));
  mensagemVazia("grafico-bairros", bairros.length ? "" : "Nenhuma ocorrência em Recife nesta fonte.");

  const tipos = contar(ocs, (o) => o.tipo).slice(0, 12);
  novoGrafico("grafico-tipos", {
    type: "bar",
    data: { labels: tipos.map(([t]) => nomeBonito(t)), datasets: [{ data: tipos.map(([, n]) => n), backgroundColor: degrade(tipos.length, CORES.neutroForte, CORES.neutroClaro), borderRadius: 4, maxBarThickness: 32 }] },
    options: {
      maintainAspectRatio: false,
      scales: {
        x: { grid: { display: false }, border: { display: false }, ticks: { color: CORES.tinta, maxRotation: 40, autoSkip: false } },
        y: { grid: { color: CORES.linha }, border: { display: false }, ticks: { precision: 0, callback: (v) => numero.format(v) } }
      },
      plugins: { tooltip: { callbacks: { label: (c) => ` ${numero.format(c.parsed.y)} ocorrências` } } }
    }
  });
}

// ---------- execuções ----------

function renderExecucoes() {
  const execs = estado.execucoes;
  const ultima = execs[execs.length - 1];
  const lidos = execs.reduce((s, e) => s + e.totalLidos, 0);
  const carregados = execs.reduce((s, e) => s + e.totalCarregados, 0);

  $("leituras-execucoes").replaceChildren(
    leitura("Última execução", ultima ? formatarDataHora(ultima.inicio).slice(0, 10) : "nenhuma", ultima ? `às ${formatarDataHora(ultima.inicio).slice(11)}` : null),
    leitura("Status", ultima ? (STATUS[ultima.status] || ultima.status) : "sem dados", null, ultima?.status === "concluida" ? "bom" : "alerta"),
    leitura("Duração", ultima ? duracao(ultima) : "sem dados"),
    leitura("Aproveitamento", porcentoFino.format(Math.floor((carregados / (lidos || 1)) * 10000) / 10000), `${numero.format(execs.length)} execuções`, "bom")
  );

  const rotulos = execs.map((e) => dataCurta.format(new Date(e.inicio)));
  novoGrafico("grafico-execucoes", {
    type: "bar",
    data: {
      labels: rotulos,
      datasets: [
        { label: "Carregados", data: execs.map((e) => e.totalCarregados), backgroundColor: CORES.neutroForte, borderRadius: 3, maxBarThickness: 48, stack: "s" },
        { label: "Rejeitados", data: execs.map((e) => e.totalRejeitados), backgroundColor: CORES.pulso, borderRadius: 3, maxBarThickness: 48, stack: "s" }
      ]
    },
    options: {
      maintainAspectRatio: false,
      scales: {
        x: { grid: { display: false }, border: { display: false }, ticks: { color: CORES.tinta } },
        y: { grid: { color: CORES.linha }, border: { display: false }, ticks: { precision: 0, callback: (v) => numero.format(v) } }
      },
      plugins: {
        legend: { display: true, position: "top", align: "end", labels: { boxWidth: 10, boxHeight: 10, color: CORES.tinta } },
        tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${numero.format(c.parsed.y)}` } }
      }
    }
  });

  const corpo = $("tabela-execucoes");
  if (!execs.length) {
    corpo.replaceChildren(el("tr", {}, el("td", { classe: "vazio", colspan: "7", texto: "Nenhuma execução registrada." })));
    return;
  }
  corpo.replaceChildren(...execs.slice().reverse().map((e) => {
    const regras = Object.entries(e.porRegra || {});
    return el("tr", {}, [
      el("td", { classe: "sem-quebra", texto: formatarDataHora(e.inicio) }),
      el("td", { classe: e.status === "concluida" ? "status-ok" : "status-falha", texto: STATUS[e.status] || e.status }),
      el("td", { texto: duracao(e) }),
      el("td", { classe: "num", texto: numero.format(e.totalLidos) }),
      el("td", { classe: "num", texto: numero.format(e.totalCarregados) }),
      el("td", { classe: "num", texto: numero.format(e.totalRejeitados) }),
      el("td", {}, regras.length
        ? regras.map(([r, n]) => el("span", { classe: "etiqueta erro", title: REGRAS[r] || r, texto: `${r}: ${n}` }))
        : el("span", { classe: "fraco", texto: "nenhuma" }))
    ]);
  }));
}

// ---------- ocorrências ----------

function preencherSelect(select, opcoes, primeira) {
  const atual = select.value;
  select.replaceChildren(primeira.cloneNode(true), ...opcoes.map(([valor, texto]) => el("option", { value: valor, texto })));
  select.value = opcoes.some(([v]) => v === atual) ? atual : primeira.value;
}

function prepararFiltros() {
  const municipios = contar(estado.ocorrencias, (o) => o.municipio)
    .map(([m]) => m).sort((a, b) => a.localeCompare(b, "pt-BR"));
  preencherSelect($("filtro-municipio"), municipios.map((m) => [m, nomeBonito(m)]), el("option", { value: "", texto: "Todos" }));

  const presentes = new Set(estado.ocorrencias.flatMap((o) => o.sinalizacoes));
  const alertas = Object.keys(ALERTAS).filter((s) => presentes.has(s));
  const sel = $("filtro-alerta");
  sel.replaceChildren(
    el("option", { value: "", texto: "Qualquer um" }),
    el("option", { value: "__sem", texto: "Sem alerta" }),
    ...alertas.map((s) => el("option", { value: s, texto: ALERTAS[s].nome }))
  );

  const dias = estado.ocorrencias.map(diaDe);
  for (const id of ["filtro-inicio", "filtro-fim"]) {
    $(id).min = dias[0] || "";
    $(id).max = dias[dias.length - 1] || "";
  }
  atualizarBairros();
}

function atualizarBairros() {
  const municipio = $("filtro-municipio").value;
  const base = municipio ? estado.ocorrencias.filter((o) => o.municipio === municipio) : estado.ocorrencias;
  const bairros = contar(base, (o) => o.bairro).map(([b]) => b).sort((a, b) => a.localeCompare(b, "pt-BR"));
  preencherSelect($("filtro-bairro"), bairros.map((b) => [b, nomeBonito(b)]), el("option", { value: "", texto: "Todos" }));
}

function filtradas() {
  const municipio = $("filtro-municipio").value;
  const bairro = $("filtro-bairro").value;
  const inicio = $("filtro-inicio").value;
  const fim = $("filtro-fim").value;
  const alerta = $("filtro-alerta").value;
  return estado.ocorrencias.filter((o) =>
    (!municipio || o.municipio === municipio) &&
    (!bairro || o.bairro === bairro) &&
    (!inicio || diaDe(o) >= inicio) &&
    (!fim || diaDe(o) <= fim) &&
    (!alerta || (alerta === "__sem" ? o.sinalizacoes.length === 0 : o.sinalizacoes.includes(alerta)))
  );
}

const SEXO = { MASCULINO: "Masculino", FEMININO: "Feminino", NAO_INFORMADO: "Não informado" };

function renderOcorrencias() {
  const lista = filtradas();
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  estado.pagina = Math.min(estado.pagina, paginas);
  const inicio = (estado.pagina - 1) * POR_PAGINA;
  const pagina = lista.slice(inicio, inicio + POR_PAGINA);

  $("contagem").textContent = lista.length === estado.ocorrencias.length
    ? `${numero.format(lista.length)} ocorrências`
    : `${numero.format(lista.length)} de ${numero.format(estado.ocorrencias.length)} ocorrências`;

  const corpo = $("tabela-ocorrencias");
  if (!pagina.length) {
    corpo.replaceChildren(el("tr", {}, el("td", { classe: "vazio", colspan: "7", texto: "Nenhuma ocorrência com esses filtros. Tente limpar algum filtro." })));
  } else {
    corpo.replaceChildren(...pagina.map((o) => el("tr", {}, [
      el("td", { classe: "sem-quebra", texto: formatarDataHora(o.dataHora) }),
      el("td", {}, [nomeBonito(o.municipio), el("br"), el("span", { classe: "fraco", texto: nomeBonito(o.bairro) || "sem bairro" })]),
      el("td", {}, [nomeBonito(o.tipo), el("br"), el("span", { classe: "fraco", texto: nomeBonito(o.subtipo) })]),
      el("td", { texto: SEXO[o.sexo] || o.sexo }),
      el("td", { classe: "num", texto: o.idade ?? "sem idade" }),
      el("td", { texto: o.desfecho ? frase(o.desfecho) : "sem desfecho" }),
      el("td", {}, o.sinalizacoes.length
        ? o.sinalizacoes.map((s) => el("span", { classe: `etiqueta ${ALERTAS[s]?.gravidade || "info"}`, texto: ALERTAS[s]?.nome || s }))
        : el("span", { classe: "fraco", texto: "nenhum" }))
    ])));
  }

  $("pagina-atual").textContent = `Página ${estado.pagina} de ${paginas}`;
  $("pagina-anterior").disabled = estado.pagina <= 1;
  $("pagina-proxima").disabled = estado.pagina >= paginas;
}

// ---------- abas ----------

function abrirAba(aba, focar = false) {
  const abas = [...document.querySelectorAll('[role="tab"]')];
  for (const a of abas) {
    const ativa = a === aba;
    a.setAttribute("aria-selected", String(ativa));
    a.tabIndex = ativa ? 0 : -1;
    $(a.getAttribute("aria-controls")).hidden = !ativa;
  }
  if (focar) aba.focus();
  // gráficos criados com a aba escondida nascem com tamanho zero; redesenha ao abrir
  estado.graficos.forEach((g) => { g.resize(); g.update(); });
}

function ligarAbas() {
  const abas = [...document.querySelectorAll('[role="tab"]')];
  abas.forEach((aba, i) => {
    aba.addEventListener("click", () => abrirAba(aba));
    aba.addEventListener("keydown", (e) => {
      const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (passo) abrirAba(abas[(i + passo + abas.length) % abas.length], true);
      if (e.key === "Home") abrirAba(abas[0], true);
      if (e.key === "End") abrirAba(abas[abas.length - 1], true);
    });
  });
}

// ---------- fonte dos dados ----------

async function trocarFonte(fonte) {
  estado.fonte = fonte;
  estado.pagina = 1;
  document.querySelectorAll(".fonte-opcao").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.fonte === fonte)));
  const url = new URL(location.href);
  url.searchParams.set("fonte", fonte);
  history.replaceState(null, "", url);
  $("rodape-fonte").textContent = FONTES[fonte].rodape;

  limparGraficos();
  try {
    await carregar(fonte);
    mostrarErro("");
  } catch (erro) {
    console.error(erro);
    estado.execucoes = [];
    estado.ocorrencias = [];
    mostrarErro(location.protocol === "file:"
      ? "O navegador bloqueia a leitura dos dados quando o painel é aberto direto do arquivo. Abra por um servidor local (veja o README)."
      : `Não encontrei os dados de ${fonte === "real" ? "saída real da API em dados/real" : "demonstração em dados/demo"}. Veja no README como gerar esses arquivos.`);
  }
  $("filtros").reset();
  prepararFiltros();
  renderGeral();
  renderExecucoes();
  renderOcorrencias();
}

// ---------- início ----------

function iniciar() {
  ligarAbas();

  document.querySelectorAll(".fonte-opcao").forEach((b) =>
    b.addEventListener("click", () => b.dataset.fonte !== estado.fonte && trocarFonte(b.dataset.fonte)));

  const aoFiltrar = () => { estado.pagina = 1; renderOcorrencias(); };
  $("filtro-municipio").addEventListener("change", () => { atualizarBairros(); aoFiltrar(); });
  for (const id of ["filtro-bairro", "filtro-inicio", "filtro-fim", "filtro-alerta"]) $(id).addEventListener("change", aoFiltrar);
  $("filtros").addEventListener("submit", (e) => e.preventDefault());
  $("filtros").addEventListener("reset", () => setTimeout(() => { atualizarBairros(); aoFiltrar(); }));
  $("pagina-anterior").addEventListener("click", () => { estado.pagina--; renderOcorrencias(); });
  $("pagina-proxima").addEventListener("click", () => { estado.pagina++; renderOcorrencias(); });

  const pedida = new URLSearchParams(location.search).get("fonte");
  trocarFonte(Object.hasOwn(FONTES, pedida ?? "") ? pedida : "demo");
}

iniciar();
