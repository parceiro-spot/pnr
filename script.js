const $ = s => document.querySelector(s);
const ST = ["Com penalidade", "Aguardando comprovante"];
let regTodas = [], pnr = null, bsc = null, driverRows = null, rows = [], total = 0, statusAll = {};
let cur = ST[0], tipo = "TODOS", data = "TUDO", regional = "TODAS", pnrQuery = "", pnrPeriod = "data", pnrMonth = "", pnrQ = "AMBAS", presentation = false, charts = [];
let showDatesInExport = false, exporting = false;
// "Ocultar data" nos gráficos por data: ativado (padrão) = o gráfico NÃO sai no print e fica meio transparente na tela.
const hideDateChart = (() => {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem("pnr_ocultar_data_graficos") || "{}") || {}; } catch (e) {}
  return {c3: saved.c3 !== false, c4: saved.c4 !== false};
})();
const saveHideDateChart = () => { try { localStorage.setItem("pnr_ocultar_data_graficos", JSON.stringify(hideDateChart)); } catch (e) {} };
const dateHideLabel = on => on ? "🙈 Ocultar data: ATIVADO" : "👁 Ocultar data: desativado";
const dateChartCard = (id, title, sub) => `<div class="card date-chart${hideDateChart[id] ? " is-hidden" : ""}" data-chart="${id}" style="margin-top:12px"><div class="chart-head"><h3>${title}</h3><button type="button" class="date-hide-btn${hideDateChart[id] ? " on" : ""}" data-chart="${id}" aria-pressed="${hideDateChart[id]}" title="Ativado: este gráfico não aparece no print e fica meio transparente na tela">${dateHideLabel(hideDateChart[id])}</button></div><p>${sub}</p><div class="cv" style="height:320px"><canvas id="${id}"></canvas></div></div>`;

// O Forms usa IndexedDB porque os arquivos podem ser grandes. O PNR segue o mesmo padrão
// para restaurar LOGISTICS_PNR e BSC automaticamente depois de F5 ou ao reabrir a página.
const pnrStore = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open("analise_pnr", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  }));
  const run = (mode, fn) => open().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction("kv", mode), store = tx.objectStore("kv");
    let req;
    try { req = fn(store); } catch (e) { reject(e); return; }
    if (req) { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }
    else { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); }
  }));
  return {
    get(key) { return run("readonly", st => st.get(key)); },
    set(key, value) { return run("readwrite", st => st.put(value, key)); }
  };
})();
const savePnrData = (key, value) => pnrStore.set(key, value).catch(() => {
  try { localStorage.setItem("pnr_" + key, JSON.stringify(value)); } catch (e) {}
});
const getPnrData = async key => {
  try { const value = await pnrStore.get(key); if (value != null) return value; } catch (e) {}
  try { return JSON.parse(localStorage.getItem("pnr_" + key)); } catch (e) { return null; }
};
const brl = v => v.toLocaleString("pt-BR", {style: "currency", currency: "BRL"});
const ddmm = d => d.split("-").reverse().join("/");
const isXPT = b => (b || "").toString().trim().toUpperCase().startsWith("E");
const regionBases = {
  "ESPÍRITO SANTO": { xpt: ["EES", "EBA"], svc: ["SES"] },
  "MINAS GERAIS": { xpt: ["EMG"], svc: ["SMG"] },
  "NORDESTE": { xpt: [], svc: ["SBA"] },
  "RIO DE JANEIRO": { xpt: ["ERJ"], svc: ["SRJ"] },
  "SÃO PAULO": { xpt: [], svc: ["SSP"] }
};
const regionName = value => {
  const norm = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  return Object.keys(regionBases).find(r => norm(r) === norm(value)) || "";
};
const regionForBase = base => {
  const norm = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const b = norm(base);
  return Object.keys(regionBases).find(r => [...regionBases[r].xpt, ...regionBases[r].svc].some(code => b === norm(code) || b.startsWith(norm(code)))) || "";
};
// Cada caso tem UMA base só (igual à planilha Análise PNR): o tipo (XPT/SVC) vem dela.
const rowBases = r => [r.base];
const rowHasXPT = r => isXPT(r.base);
const rowHasSVC = r => !isXPT(r.base);
const basesForRow = r => [r.base];
const matchesRegional = r => regional === "TODAS" || basesForRow(r).some(b => regionForBase(b) === regional);
const displayBase = r => r.base;
const field = (r, names) => {
  const norm = s => (s || "").replace(/^\uFEFF/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const wanted = names.map(norm), keys = Object.keys(r || {});
  const key = keys.find(k => wanted.includes(norm(k))) || keys.find(k => wanted.some(n => norm(k).includes(n)));
  return key ? (r[key] || "").toString().trim() : "";
};
const routeKey = value => (value || "").toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const getRegional = r => field(r, ["REGIONAL", "REGIAO", "REGIONAL DE ATENDIMENTO", "REGIONAL OPERACIONAL"]);
// Aceita formatos como "R$ 48.00", "R$ 1.234,56" e "R$ 1,234.56".
function money(v) {
  let s = (v ?? "").toString().trim().replace(/[^\d,.-]/g, "");
  if (!s) return 0;
  const comma = s.lastIndexOf(","), dot = s.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    s = comma > dot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (comma >= 0) {
    s = s.replace(/\./g, "").replace(",", ".");
  }
  return Number(s) || 0;
}

// O BSC tem ~180 mil linhas x 36 colunas (35 MB). Ler tudo de uma vez travava a aba.
// Agora lê em pedaços (a tela continua viva, com %) e guarda só ROTAS, XPT e SVC.
const findKey = (r, names) => {
  const norm = s => (s || "").replace(/^\uFEFF/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const wanted = names.map(norm), keys = Object.keys(r || {});
  return keys.find(k => wanted.includes(norm(k))) || keys.find(k => wanted.some(n => norm(k).includes(n)));
};
function bscKeep() {
  let K = null;
  return r => {
    K ??= {rota: findKey(r, ["ROTAS", "IDROTA", "ID DA ROTA", "ROTA"]), xpt: findKey(r, ["XPT"]), svc: findKey(r, ["SVC"])};
    return {ROTAS: r[K.rota], XPT: r[K.xpt], SVC: r[K.svc]};
  };
}
function driverKeep() {
  let K = null;
  return r => {
    // O report_carrier do Mercado Livre usa "Nome do transportador";
    // outros relatórios usam "Nome do motorista". Aceitamos os dois.
    K ??= {bandeja: findKey(r, ["ID DA BANDEJA", "BANDEJA", "ID DA ROTA", "IDROTA", "ROTA"]), motorista: findKey(r, ["NOME DO MOTORISTA", "NOME DO TRANSPORTADOR", "MOTORISTA", "TRANSPORTADOR", "DRIVER"])};
    return {bandeja: K.bandeja ? r[K.bandeja] : "", motorista: K.motorista ? r[K.motorista] : ""};
  };
}
function load(file, st, cb, box, keep) {
  $(st).textContent = "lendo " + file.name + "… 0%";
  if (/\.xlsx?$/i.test(file.name) && window.XLSX) {
    file.arrayBuffer().then(buf => {
      const wb = XLSX.read(buf, {type: "array", cellDates: false});
      const first = wb.SheetNames[0];
      const raw = first ? XLSX.utils.sheet_to_json(wb.Sheets[first], {defval: ""}) : [];
      // `keep` já é a função criada no wire (driverKeep/bscKeep).
      // Chamar keep() aqui antes do map transformava o retorno em objeto
      // e fazia o XLSX falhar com "object is not a function".
      const out = keep ? raw.map(keep) : raw;
      cb(out, file); $(st).textContent = file.name + " · " + out.length.toLocaleString("pt-BR") + " linhas";
      $(box).classList.add("ok"); setTimeout(build, 30);
    }).catch(e => { $(st).textContent = "erro ao ler " + file.name + ": " + (e && e.message || e); });
    return;
  }
  const out = [];
  Papa.parse(file, {header: true, skipEmptyLines: true, chunkSize: 2 * 1024 * 1024,
    chunk: res => {
      for (const r of res.data) out.push(keep ? keep(r) : r);
      $(st).textContent = "lendo " + file.name + "… " + Math.min(99, Math.round(res.meta.cursor / file.size * 100)) + "%";
    },
    complete: () => {
      cb(out, file); $(st).textContent = file.name + " · " + out.length.toLocaleString("pt-BR") + " linhas";
      $(box).classList.add("ok");
      setTimeout(build, 30);
    },
    error: e => { $(st).textContent = "erro ao ler " + file.name + ": " + (e && e.message || e); }
  });
}
function wire(box, input, st, cb, mkKeep) {
  const go = f => f && load(f, st, cb, box, mkKeep && mkKeep());
  $(input).onchange = e => go(e.target.files[0]);
  $(box).ondragover = e => e.preventDefault();
  $(box).ondrop = e => { e.preventDefault(); go(e.dataTransfer.files[0]); };
}
wire("#d1", "#f1", "#s1", (d, file) => { pnr = d; savePnrData("pnr_rows", d); savePnrData("pnr_name", file?.name || "LOGISTICS_PNR salvo"); });
wire("#d2", "#f2", "#s2", (d, file) => { bsc = d; savePnrData("bsc_rows", d); savePnrData("bsc_name", file?.name || "SRM BSC salvo"); }, bscKeep);
wire("#d3", "#f3", "#s3", (d, file) => { driverRows = d; savePnrData("driver_rows", d); savePnrData("driver_name", file?.name || "Motoristas salvo"); }, driverKeep);

const vazio = v => { v = (v || "").toString().trim().toUpperCase(); return ["", "NULL", "ND", "#N/D"].includes(v) || v.startsWith("BRN"); };

function build() {
  if (!pnr || !bsc) { $("#info").textContent = "Falta subir " + (pnr ? "o SRM BSC." : "o LOGISTICS_PNR."); return; }
  $("#info").textContent = "";
  const mp = new Map();
  for (const r of bsc) {
    const k = routeKey(field(r, ["ROTAS", "IDROTA", "ID DA ROTA", "ROTA"]));
    if (k && !mp.has(k)) mp.set(k, {
      xpt: field(r, ["XPT"]),
      svc: field(r, ["SVC"])
    });
  }
  const motoristas = new Map();
  for (const r of (driverRows || [])) {
    const k = routeKey(field(r, ["ID DA BANDEJA", "BANDEJA", "ID DA ROTA", "IDROTA", "ROTA"]));
    const nome = field(r, ["NOME DO MOTORISTA", "NOME DO TRANSPORTADOR", "MOTORISTA", "TRANSPORTADOR", "DRIVER"]);
    if (k && nome && !motoristas.has(k)) motoristas.set(k, nome);
  }
  rows = []; statusAll = {}; total = pnr.length; regTodas = [];
  let brnFora = 0;
  for (const r of pnr) {
    const st = field(r, ["STATUS"]);
    statusAll[st] = (statusAll[st] || 0) + 1;
    const orig = field(r, ["ESTAÇÃO DE ORIGEM", "ORIGEM"]), rota = field(r, ["ID DA BANDEJA", "BANDEJA", "ID DA ROTA", "IDROTA", "ROTA"]);
    const hit = mp.get(routeKey(rota)), x = hit?.xpt || "", svc = hit?.svc || "";
    // Mesma regra das colunas CHECK/BASES do Relatório da planilha da Luiza:
    //  - rota não achada na BSC (ou sem SVC)  -> estação de origem do LOGISTICS
    //  - XPT = null                          -> base SVC da BSC
    //  - senão                               -> base XPT da BSC
    const nulo = v => ["", "NULL"].includes((v || "").toString().trim().toUpperCase());
    const base = (!hit || nulo(svc)) ? orig.trim() : (nulo(x) ? svc.trim() : x.trim());
    regTodas.push(regionForBase(base));
    if (!ST.includes(st)) continue;
    const motorista = field(r, ["NOME DO MOTORISTA", "NOME DO TRANSPORTADOR", "MOTORISTA", "TRANSPORTADOR", "DRIVER"]) || motoristas.get(routeKey(rota)) || "";
    const ok = !!hit;
    // Na aba Análise da planilha as bases BRN ficam desmarcadas no filtro: esses casos não entram em nada.
    if (/^BRN/i.test(base)) { brnFora++; continue; }
    const reg = regionForBase(base);
    rows.push({
      data: field(r, ["DATA DO CASO"]).slice(0, 10), status: st, id: field(r, ["ID DE ENVIO"]),
      valor: money(field(r, ["VALOR DA COMPRA"])),
      base, regional: reg, orig, rota, motorista, ok, xpt: x, svc
    });
  }
  const regs = Object.keys(regionBases);
  const oldReg = regional;
  $("#fRegional").innerHTML = '<option value="TODAS">Todas as regionais</option>' + regs.map(r => `<option value="${r}">${r}</option>`).join("");
  regional = regs.includes(oldReg) ? oldReg : "TODAS";
  $("#fRegional").value = regional;
  $("#fRegional").onchange = e => { regional = e.target.value; render(); };
  const dts = [...new Set(rows.map(r => r.data))].sort().reverse();
  $("#fData").innerHTML = '<option value="TUDO">(Tudo)</option>' + dts.map(d => `<option value="${d}">${ddmm(d)}</option>`).join("");
  $("#fData").onchange = e => { data = e.target.value; render(); };
  $("#pQ").value = pnrQuery;
  $("#pQ").oninput = e => { pnrQuery = e.target.value; render(); };
  $("#pPeriod").querySelectorAll("button[data-period]").forEach(b => { b.onclick = () => { pnrPeriod = b.dataset.period; syncPeriodUI(); render(); }; });
  $("#pQz").querySelectorAll("button").forEach(b => { b.onclick = () => { pnrQ = b.dataset.qz; syncPeriodUI(); render(); }; });
  $("#pMonth").onchange = e => { pnrMonth = e.target.value; render(); };
  syncPeriodUI();
  $("#pPresentation").onclick = togglePresentation;
  $("#fStatus").innerHTML = ""; $("#fTipo").innerHTML = "";
  ST.forEach(s => seg("#fStatus", s, () => cur === s, () => cur = s));
  [["TODOS", "Todas (XPT + SVC)"], ["XPT", "XPT"], ["SVC", "SVC"]].forEach(([k, t]) => seg("#fTipo", t, () => tipo === k, () => tipo = k));
  $("#bShot").onclick = () => shot(false); $("#bCopy").onclick = () => shot(true); 
  $("#app").hidden = false;
  render();
}
function renderResumo() {
  const todas = regional === "TODAS";
  const daRegional = todas ? rows : rows.filter(r => r.regional === regional);
  const casos = todas ? total : regTodas.filter(x => x === regional).length;
  const n = s => daRegional.filter(r => r.status === s);
  const vsum = a => a.reduce((t, r) => t + r.valor, 0);
  const num = v => v.toLocaleString("pt-BR");
  $("#resumo").innerHTML =
    k(`Casos na bandeja - <b class="resumo-regional">${todas ? "TODAS" : regional}</b>`, num(casos), "linhas do LOGISTICS_PNR (todos os status)") +
    ST.map(s => k(s, num(n(s).length), brl(vsum(n(s))) + " em aberto")).join("") +
    k("Rotas achadas no BSC", num(daRegional.filter(r => r.ok).length), "de " + num(daRegional.length) + " casos filtrados; o resto usa a base de origem");
}
const k = (t, v, s) => `<div class="k"><small>${t}</small><div>${v}</div><em>${s}</em></div>`;
function seg(box, text, on, set) {
  const b = document.createElement("button"); b.textContent = text; b._on = on;
  b.className = on() ? "on" : "";
  b.onclick = () => { set(); $(box).querySelectorAll("button").forEach(x => x.classList.toggle("on", x._on())); render(); };
  $(box).append(b);
}
// Escala de cor do Excel (2ª opção): menor = verde, mediana = amarelo, maior = vermelho
function colorFn(vals) {
  const s = [...vals].sort((a, b) => a - b), lo = s[0], hi = s[s.length - 1], md = s[Math.floor((s.length - 1) / 2)];
  const C = [[99, 190, 123], [255, 235, 132], [248, 105, 107]];
  const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
  return v => hi === lo ? mix(C[1], C[1], 0) : v <= md ? mix(C[0], C[1], md === lo ? 1 : (v - lo) / (md - lo)) : mix(C[1], C[2], hi === md ? 1 : (v - md) / (hi - md));
}
function agg(list) {
  const m = {}; for (const r of list) { const o = m[r.base] ??= {q: 0, v: 0}; o.q++; o.v += r.valor; } return m;
}
const num = v => v.toLocaleString("pt-BR", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const topLabel = {
  id: "top",
  afterDatasetsDraw(c) {
    const {ctx} = c, d = c.data.datasets[0], many = d.labels.length > 14;
    ctx.save(); ctx.font = `bold ${many ? 11 : 12}px Segoe UI, Arial`; ctx.fillStyle = getComputedStyle(document.body).color;
    c.getDatasetMeta(0).data.forEach((bar, i) => {
      const t = String(d.labels[i]);
      ctx.save(); ctx.textAlign = "center";
      // sempre reto (nada torto): com muitas barras o "R$ 1.234" quebra em duas linhas
      if (many && t.startsWith("R$ ")) { ctx.fillText(t.slice(3), bar.x, bar.y - 6); ctx.fillText("R$", bar.x, bar.y - 19); }
      else ctx.fillText(t, bar.x, bar.y - 6);
      ctx.restore();
    });
    ctx.restore();
  }
};
function vbar(id, keys, vals, colors, texts, labels = keys) {
  charts.push(new Chart($(id), {
    type: "bar", plugins: [topLabel],
    data: {labels, datasets: [{data: vals, backgroundColor: colors, labels: texts}]},
    options: {maintainAspectRatio: false, animation: false, ...(exporting ? {devicePixelRatio: 2} : {}), layout: {padding: {top: keys.length > 14 ? 44 : 24}},
      plugins: {legend: {display: false}, tooltip: {enabled: false}},
      scales: {y: {display: false}, x: {grid: {display: false}, ticks: {autoSkip: false, minRotation: 0, maxRotation: 0, font: {size: keys.length > 14 ? 11 : 12, weight: "bold"}}}}}
  }));
}
const MES_ABR = ["JAN","FEV","MAR","ABR","MAI","JUN","JUL","AGO","SET","OUT","NOV","DEZ"];
const monthOf = d => (d || "").slice(0, 7);
const monthLabel = m => m ? `${MES_ABR[Number(m.slice(5, 7)) - 1] || m.slice(5, 7)} ${m.slice(2, 4)}` : "";
const inQuinz = r => monthOf(r.data) === pnrMonth && (pnrQ === "AMBAS" || (Number(r.data.slice(8, 10)) <= 15 ? "1" : "2") === pnrQ);
// DATA = filtro "Data do caso" de sempre; QUINZENA (1: dias 1-15 · 2: dias 16-30/31 · ambas) e MÊS filtram o review inteiro.
const selPeriod = r => pnrPeriod === "mes" ? monthOf(r.data) === pnrMonth : pnrPeriod === "quinzena" ? inQuinz(r) : (data === "TUDO" || r.data === data);
const chartPeriod = r => pnrPeriod === "data" ? true : selPeriod(r);
const dataText = () => pnrPeriod === "mes" ? `Período: ${monthLabel(pnrMonth)}`
  : pnrPeriod === "quinzena" ? `Período: ${pnrQ === "AMBAS" ? "Quinzenas 1 e 2" : (pnrQ == 1 ? "1ª Quinzena (1 a 15)" : "2ª Quinzena (16 a 31)")} · ${monthLabel(pnrMonth)}`
  : `Data: ${data === "TUDO" ? "(Tudo)" : ddmm(data)}`;
function syncPeriodUI() {
  const months = [...new Set(rows.map(r => monthOf(r.data)).filter(Boolean))].sort().reverse();
  if (!months.includes(pnrMonth)) pnrMonth = months[0] || "";
  const sel = $("#pMonth");
  sel.innerHTML = months.map(m => `<option value="${m}">${monthLabel(m)}</option>`).join(""); sel.value = pnrMonth;
  $("#pQz").hidden = pnrPeriod !== "quinzena"; sel.hidden = pnrPeriod === "data";
  $("#pSub").hidden = pnrPeriod === "data";
  $("#pQz").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.qz === pnrQ));
  $("#pPeriod").querySelectorAll("button[data-period]").forEach(b => b.classList.toggle("on", b.dataset.period === pnrPeriod));
  const wrap = $("#fData").closest("div"); if (wrap) wrap.classList.toggle("dim", pnrPeriod !== "data"); $("#fData").disabled = pnrPeriod !== "data";
}
const periodKey = date => {
  if (!date) return "SEM DATA";
  return date;
};
const periodLabel = key => {
  return key === "SEM DATA" ? key : ddmm(key);
};
function togglePresentation() {
  presentation = !presentation;
  document.body.classList.toggle("presentation-mode", presentation);
  const b = $("#pPresentation");
  if (b) { b.textContent = presentation ? "SAIR DA APRESENTAÇÃO" : "APRESENTAÇÃO"; b.setAttribute("aria-pressed", String(presentation)); }
  if (presentation) { $("#modal").hidden = true; window.scrollTo({top: 0, behavior: "smooth"}); }
}
function render() {
  charts.forEach(c => c.destroy()); charts = [];
  renderResumo();
  // Regional que só tem SVC (ex.: São Paulo): sem botão XPT e sem a frase de resumo
  const soSVC = regional !== "TODAS" && !rows.some(r => regionForBase(r.base) === regional && isXPT(r.base));
  if (soSVC && tipo === "XPT") tipo = "TODOS";
  document.querySelectorAll("#fTipo button").forEach(b => { b.classList.toggle("on", b._on()); if (b.textContent === "XPT") b.style.display = soSVC ? "none" : ""; });
  const byTipo = r => r.status === cur && matchesRegional(r) &&
    (tipo === "TODOS" || (tipo === "XPT" ? rowHasXPT(r) : rowHasSVC(r)));
  const search = pnrQuery.trim();
  const searchNorm = s => (s || "").toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const matchesSearch = r => !search || searchNorm([r.id, r.rota, r.motorista, r.base, r.orig].join(" ")).includes(searchNorm(search));
  const list = rows.filter(r => byTipo(r) && matchesSearch(r) && (search || selPeriod(r))).map(r => ({...r, base: displayBase(r)}));
  const tot = list.reduce((t, r) => t + r.valor, 0);
  const P = $("#panel");
  P.innerHTML = `<h2 class="ttl">${cur}</h2>${soSVC ? "" : `<p class="resumo-linha">${tipo === "TODOS" ? "XPT + SVC" : tipo} - <span class="resumo-data">${dataText().replace("Data:", "Data")} - </span>${list.length} ${list.length === 1 ? "caso" : "casos"} - ${brl(tot)} em aberto</p>`}
  <div class="tabs">
   <div class="card"><h3>BASES × QUANTIDADE</h3><p>Número de casos por base. Vermelho = mais casos. Clique numa base para ver o detalhe.</p><table class="xl" id="t1"></table></div>
   <div class="card"><h3>BASE × VALOR EM ABERTO</h3><p>Soma do valor das PNR por base. Vermelho = maior valor. Clique numa base para ver o detalhe.</p><table class="xl" id="t2"></table></div>
  </div>
  ${dateChartCard("c3", "Quantidade por data", "Casos por data do caso (considera o status e o tipo escolhidos, todas as datas).")}
  ${dateChartCard("c4", "Valor por data", "Valor em aberto por data do caso.")}`;
  P.querySelectorAll(".date-hide-btn").forEach(b => b.onclick = () => {
    const id = b.dataset.chart; hideDateChart[id] = !hideDateChart[id]; saveHideDateChart();
    b.classList.toggle("on", hideDateChart[id]); b.setAttribute("aria-pressed", String(hideDateChart[id]));
    b.textContent = dateHideLabel(hideDateChart[id]);
    b.closest(".date-chart").classList.toggle("is-hidden", hideDateChart[id]);
  });
  if (!list.length) { P.insertAdjacentHTML("beforeend", '<div class="msg">Sem registros nesse filtro.</div>'); return; }
  const A = agg(list), keys = Object.keys(A);
  const byQ = [...keys].sort((a, b) => A[b].q - A[a].q || A[b].v - A[a].v), byV = [...keys].sort((a, b) => A[b].v - A[a].v);
  const cq = colorFn(keys.map(x => A[x].q)), cv = colorFn(keys.map(x => A[x].v));
  $("#t1").innerHTML = "<tr><th>BASES</th><th>QUANTIDADE</th></tr>" +
    byQ.map(x => `<tr data-b="${x}"><td>${x}</td><td class=q style="background:${cq(A[x].q)}">${A[x].q}</td></tr>`).join("") +
    `<tr class=tot><td>Total Geral</td><td class=q>${list.length}</td></tr>`;
  $("#t2").innerHTML = "<tr><th>BASE</th><th>VALOR EM ABERTO</th></tr>" +
    byV.map(x => `<tr data-b="${x}"><td>${x}</td><td class=v style="background:${cv(A[x].v)}"><div><span>R$</span><span>${num(A[x].v)}</span></div></td></tr>`).join("") +
    `<tr class=tot><td>Total Geral</td><td class=v><div><span>R$</span><span>${num(tot)}</span></div></td></tr>`;
  document.querySelectorAll("#panel tr[data-b]").forEach(tr => tr.onclick = () => openDetail(tr.dataset.b));
  const D = {};
  for (const r of rows.filter(r => byTipo(r) && matchesSearch(r) && (search || chartPeriod(r)))) { const key = periodKey(r.data); const o = D[key] ??= {q: 0, v: 0}; o.q++; o.v += r.valor; }
  const ds = Object.keys(D).sort(), labels = ds.map(d => ds.length > 12 && /^\d{4}-/.test(d) ? ddmm(d).slice(0, 5) : periodLabel(d)), dq = colorFn(ds.map(d => D[d].q)), dv = colorFn(ds.map(d => D[d].v));
  Chart.defaults.color = getComputedStyle(document.body).color;
  vbar("#c3", ds, ds.map(d => D[d].q), ds.map(d => dq(D[d].q)), ds.map(d => String(D[d].q)), labels);
  vbar("#c4", ds, ds.map(d => D[d].v), ds.map(d => dv(D[d].v)), ds.map(d => "R$ " + Math.round(D[d].v).toLocaleString("pt-BR")), labels);
}
function openDetail(base) {
  const search = pnrQuery.trim();
  const searchNorm = s => (s || "").toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const matchesSearch = r => !search || searchNorm([r.id, r.rota, r.motorista, r.base, r.orig].join(" ")).includes(searchNorm(search));
  const items = rows.filter(r => displayBase(r) === base && matchesRegional(r) &&
    (tipo === "TODOS" || (tipo === "XPT" ? rowHasXPT(r) : rowHasSVC(r))) && matchesSearch(r) && (search || selPeriod(r)));
  const tb = (s, cor) => {
    const l = items.filter(r => r.status === s).sort((a, b) => b.valor - a.valor);
    return `<div class="card"><table class="xl d"><tr><th style="background:${cor}">DATA</th><th style="background:${cor}">STATUS</th><th style="background:${cor}">ID DA PNR</th><th style="background:${cor}">NOME DO MOTORISTA</th><th style="background:${cor}">QTD</th><th style="background:${cor}">VALOR DAS PNR</th></tr>` +
      l.map(r => `<tr><td class="date-field">${ddmm(r.data)}</td><td>${r.status}</td><td>${r.id}</td><td>${r.motorista || "—"}</td><td class=q>1</td><td class=v><div><span>R$</span><span>${num(r.valor)}</span></div></td></tr>`).join("") +
      `<tr class=tot><td colspan=4>Total ${s}</td><td class=q>${l.length}</td><td class=v><div><span>R$</span><span>${num(l.reduce((t, r) => t + r.valor, 0))}</span></div></td></tr></table></div>`;
  };
  $("#dpanel").innerHTML = `<h2 class="ttl">${base} · ${isXPT(base) ? "XPT" : "SVC"}</h2><p class="tsub date-context">Detalhe de cada PNR · ${dataText()} · ordenado do maior valor para o menor</p><div class="tabs">${tb(ST[0], "#70AD47")}${tb(ST[1], "#4472C4")}</div>`;
  $("#modal").hidden = false; $("#modal").scrollTop = 0; curBase = base;
}
let curBase = "";
$("#mClose").onclick = () => $("#modal").hidden = true;
$("#mShot").onclick = () => shot(false, $("#dpanel"), `PNR_detalhe_${curBase}.png`);
$("#mCopy").onclick = () => shot(true, $("#dpanel"), `PNR_detalhe_${curBase}.png`);
function syncDateToggle() {
  const text = showDatesInExport ? "✅ Datas visíveis na foto" : "📅 Mostrar datas na foto";
  ["#pnrDateToggle", "#mDateToggle"].forEach(id => { const b = $(id); if (b) { b.textContent = text; b.classList.toggle("on", showDatesInExport); b.classList.toggle("dates-hidden", !showDatesInExport); } });
  document.body.classList.toggle("dates-hidden", !showDatesInExport);
}
function toggleExportDates() {
  showDatesInExport = !showDatesInExport;
  syncDateToggle();
  // Re-renderiza o painel para deixar imediatamente evidente quais datas serão ocultadas.
  if (rows.length && !$("#app").hidden) render();
}
$("#pnrDateToggle").onclick = toggleExportDates;
$("#mDateToggle").onclick = toggleExportDates;
syncDateToggle();
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const m = $("#modal");
  if (!m.hidden) m.hidden = true; // 1º Esc fecha o detalhe aberto
  else if (presentation) togglePresentation();
});
const canvas = (el = $("#panel")) => html2canvas(el, {backgroundColor: getComputedStyle(document.body).backgroundColor, scale: 2, onclone: doc => {
  doc.querySelectorAll(".date-chart.is-hidden").forEach(x => x.style.display = "none");
  doc.querySelectorAll(".date-hide-btn").forEach(x => x.style.display = "none");
  if (!showDatesInExport) doc.querySelectorAll(".resumo-data").forEach(x => x.remove());
  if (!showDatesInExport) doc.querySelectorAll(".date-field,.date-context").forEach(x => {
    x.classList.add("date-obscured");
    x.style.color = "transparent";
    x.style.backgroundColor = "#c8cfcc";
    x.style.borderRadius = "5px";
    x.style.textShadow = "none";
  });
}});
async function dl(c, name) {
  const blob = await new Promise(r => c.toBlob(r));
  try { const D = window.claude && await claude.use("downloads"); if (D) { await D.save({filename: name, data: blob}); return; } } catch (e) { if (e && e.code === "declined") return; }
  const a = document.createElement("a"); a.download = name; a.href = URL.createObjectURL(blob); a.click();
}
const sync = () => document.querySelectorAll("#fStatus button, #fTipo button").forEach(x => x.classList.toggle("on", x._on()));
async function shot(copy, el = $("#panel"), nm) {
  const isPanel = el === $("#panel");
  exporting = true;
  if (isPanel) render();
  try {
    const c = await canvas(el);
    if (copy) {
      try { const b = await new Promise(r => c.toBlob(r)); await navigator.clipboard.write([new ClipboardItem({"image/png": b})]); alert("Print copiado! Cole com Ctrl+V."); return; } catch (e) {}
    }
    await dl(c, nm || `PNR_${cur.replace(/ /g, "_")}_${tipo}.png`);
  } finally {
    exporting = false;
    if (isPanel) render();
  }
}

function setTheme(t) {
  document.documentElement.dataset.theme = t;
  $("#theme").textContent = t === "dark" ? "☀️ Tema claro" : "🌙 Tema escuro";
  try { localStorage.setItem("tema", t); } catch (e) {}
  if (rows.length && !$("#app").hidden) render();
}
$("#theme").onclick = () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
{ let t = null; try { t = localStorage.getItem("tema"); } catch (e) {}
  setTheme(t || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")); }


// Restaura automaticamente os arquivos da Análise PNR, como a Análise Forms.
(async function restoreSavedPnr(){
  const [savedPnr, savedBsc, savedDrivers, pnrName, bscName, driverName] = await Promise.all([
    getPnrData("pnr_rows"), getPnrData("bsc_rows"), getPnrData("driver_rows"), getPnrData("pnr_name"), getPnrData("bsc_name"), getPnrData("driver_name")
  ]);
  if (Array.isArray(savedPnr) && savedPnr.length) {
    pnr = savedPnr; $("#s1").textContent = `${pnrName || "LOGISTICS_PNR salvo"} · ${pnr.length.toLocaleString("pt-BR")} linhas salvas`; $("#d1").classList.add("ok");
  }
  if (Array.isArray(savedBsc) && savedBsc.length) {
    bsc = savedBsc; $("#s2").textContent = `${bscName || "SRM BSC salvo"} · ${bsc.length.toLocaleString("pt-BR")} linhas salvas`; $("#d2").classList.add("ok");
  }
  if (Array.isArray(savedDrivers) && savedDrivers.length) {
    driverRows = savedDrivers; $("#s3").textContent = `${driverName || "Motoristas salvo"} · ${driverRows.length.toLocaleString("pt-BR")} linhas salvas`; $("#d3").classList.add("ok");
  }
  if (pnr && bsc) setTimeout(build, 30);
})();
