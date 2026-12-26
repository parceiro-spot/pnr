const $ = s => document.querySelector(s);
const ST = ["Com penalidade", "Aguardando comprovante"];
let regTodas = [], pnr = null, bsc = null, driverRows = null, discountDriverRows = null, rows = [], descontoRows = [], total = 0, statusAll = {};
let cur = ST[0], tipo = "TODOS", data = "TUDO", regional = "TODAS", pnrQuery = "", pnrPeriod = "data", pnrMonth = "", pnrQ = "AMBAS", presentation = false, charts = [];
let showDatesInExport = false, exporting = false;
// "Ocultar data" nos gráficos por data: ativado (padrão) = o gráfico NÃO sai no print e fica meio transparente na tela.
const hideDateChart = (() => {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem("pnr_ocultar_data_graficos") || "{}") || {}; } catch (e) {}
  return {c3: saved.c3 !== false, c4: saved.c4 !== false};
})();
const saveHideDateChart = () => { try { localStorage.setItem("pnr_ocultar_data_graficos", JSON.stringify(hideDateChart)); } catch (e) {} };
const eyeSvg = open => `<svg class="eye-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>${open ? "" : "<path d=\"M4 4l16 16\"/>"}</svg>`;
const printBubble = active => `${eyeSvg(active)}<span class="print-toggle-label">${active ? "MOSTRANDO NO PRINT" : "OCULTANDO NO PRINT"}</span><span class="print-toggle-hint">${active ? "Clique para ocultar no print" : "Clique para adicionar no print"}</span>`;
const dateHideLabel = on => printBubble(!on);
const dateChartCard = (id, title, sub) => `<div class="card date-chart${hideDateChart[id] ? " is-hidden" : ""}" data-chart="${id}" style="margin-top:12px"><div class="chart-head"><h3>${title}</h3><button type="button" class="date-hide-btn${hideDateChart[id] ? "" : " on"}" data-chart="${id}" aria-pressed="${!hideDateChart[id]}" title="${hideDateChart[id] ? "Este gráfico está ocultado no print" : "Este gráfico será mostrado no print"}">${dateHideLabel(hideDateChart[id])}</button></div><p>${sub}</p><div class="cv" style="height:320px"><canvas id="${id}"></canvas></div></div>`;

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
    // O report_carrier usa "Id da rota", "ID do transportador" e
    // "Nome do transportador". O ID é preservado para cruzar diretamente
    // com "ID DO MOTORISTA" da planilha LOGISTICS_PNR.
    K ??= {bandeja: findKey(r, ["ID DA BANDEJA", "BANDEJA", "ID DA ROTA", "IDROTA", "ROTA"]), motorista: findKey(r, ["NOME DO MOTORISTA", "NOME DO TRANSPORTADOR", "MOTORISTA", "TRANSPORTADOR", "DRIVER"]), motoristaId: findKey(r, ["ID DO MOTORISTA", "ID DO TRANSPORTADOR", "ID TRANSPORTADOR", "TRANSPORTADOR ID", "DRIVER ID"])};
    const motoristaId = K.motoristaId ? r[K.motoristaId] : "";
    const dataKey = findKey(r, ["DATA", "DATA DA ROTA", "DATA DO CASO"]);
    return {bandeja: K.bandeja ? r[K.bandeja] : "", motorista: K.motorista ? r[K.motorista] : "", motoristaId, id: motoristaId, data: dataKey ? r[dataKey] : ""};
  };
}
function driverMaps(list) {
  const byRoute = new Map(), byId = new Map(), byRouteDate = new Map(), byIdDate = new Map();
  for (const r of (list || [])) {
    const rota = routeKey(r.bandeja || field(r, ["ID DA BANDEJA", "BANDEJA", "ID DA ROTA", "IDROTA", "ROTA"]));
    const nome = String(r.motorista || field(r, ["NOME DO MOTORISTA", "NOME DO TRANSPORTADOR", "MOTORISTA", "TRANSPORTADOR", "DRIVER"]) || "").trim();
    const id = routeKey(r.motoristaId || r.id || field(r, ["ID DO MOTORISTA", "ID DO TRANSPORTADOR", "ID TRANSPORTADOR", "TRANSPORTADOR ID", "DRIVER ID"]));
    const dia = String(r.data || field(r, ["DATA", "DATA DA ROTA", "DATA DO CASO"]) || "").slice(0, 10);
    if (rota && nome && !byRoute.has(rota)) byRoute.set(rota, nome);
    if (id && nome && !byId.has(id)) byId.set(id, nome);
    if (dia && rota && nome && !byRouteDate.has(rota + "|" + dia)) byRouteDate.set(rota + "|" + dia, nome);
    if (dia && id && nome && !byIdDate.has(id + "|" + dia)) byIdDate.set(id + "|" + dia, nome);
  }
  return {byRoute, byId, byRouteDate, byIdDate};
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
  const globalDrivers = driverMaps(driverRows), discountDrivers = driverMaps(discountDriverRows);
  rows = []; descontoRows = []; statusAll = {}; total = pnr.length; regTodas = [];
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
    // A bandeja LOGISTICS_PNR traz o ID DO MOTORISTA, mesmo quando o nome não veio
    // no arquivo. Para o botão de desconto, esse ID é um identificador válido.
    const motoristaId = field(r, ["ID DO MOTORISTA", "ID MOTORISTA", "DRIVER ID"]);
    const dataCaso = field(r, ["DATA DO CASO"]).slice(0, 10), idKey = routeKey(motoristaId), rotaKeyAtual = routeKey(rota), nomeDireto = field(r, ["NOME DO MOTORISTA", "NOME DO TRANSPORTADOR", "MOTORISTA", "TRANSPORTADOR", "DRIVER"]);
    const motoristaGlobal = nomeDireto || globalDrivers.byIdDate.get(idKey + "|" + dataCaso) || globalDrivers.byRouteDate.get(rotaKeyAtual + "|" + dataCaso) || globalDrivers.byId.get(idKey) || globalDrivers.byRoute.get(rotaKeyAtual) || motoristaId;
    const motoristaDesconto = nomeDireto || discountDrivers.byIdDate.get(idKey + "|" + dataCaso) || discountDrivers.byRouteDate.get(rotaKeyAtual + "|" + dataCaso) || discountDrivers.byId.get(idKey) || discountDrivers.byRoute.get(rotaKeyAtual) || motoristaGlobal;
    const ok = !!hit;
    const desconto = /ENVIAD(?:O|OS)?\s+PARA\s+FATURAMENTO/i.test(st.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
    const descontoRow = {
      data: field(r, ["DATA DO CASO"]).slice(0, 10), status: st, id: field(r, ["ID DE ENVIO"]),
      valor: money(field(r, ["VALOR DA COMPRA"])), base, regional: regionForBase(base), orig, rota, motorista: motoristaDesconto, ok, xpt: x, svc
    };
    if (desconto && !/^BRN/i.test(base)) descontoRows.push(descontoRow);
    regTodas.push(regionForBase(base));
    if (!ST.includes(st)) continue;
    // Na aba Análise da planilha as bases BRN ficam desmarcadas no filtro: esses casos não entram em nada.
    if (/^BRN/i.test(base)) { brnFora++; continue; }
    const reg = regionForBase(base);
    rows.push({
      data: field(r, ["DATA DO CASO"]).slice(0, 10), status: st, id: field(r, ["ID DE ENVIO"]),
      valor: money(field(r, ["VALOR DA COMPRA"])),
      base, regional: reg, orig, rota, motorista: motoristaGlobal, ok, xpt: x, svc
    });
  }
  const regs = Object.keys(regionBases);
  const oldReg = regional;
  $("#fRegional").innerHTML = '<option value="TODAS">Todas as regionais</option>' + regs.map(r => `<option value="${r}">${r}</option>`).join("");
  regional = regs.includes(oldReg) ? oldReg : "TODAS";
  $("#fRegional").value = regional;
  $("#fRegional").onchange = e => { regional = e.target.value; ofPadrao = true; render(); };
  const dts = [...new Set(rows.map(r => r.data))].sort().reverse();
  $("#fData").innerHTML = '<option value="TUDO">(Tudo)</option>' + dts.map(d => `<option value="${d}">${ddmm(d)}</option>`).join("");
  $("#fData").onchange = e => { data = e.target.value; ofPadrao = true; render(); };
  $("#pQ").value = pnrQuery;
  $("#pQ").oninput = e => { pnrQuery = e.target.value; ofPadrao = true; render(); };
  $("#pPeriod").querySelectorAll("button[data-period]").forEach(b => { b.onclick = () => { pnrPeriod = b.dataset.period; ofPadrao = true; syncPeriodUI(); render(); }; });
  $("#pQz").querySelectorAll("button").forEach(b => { b.onclick = () => { pnrQ = b.dataset.qz; ofPadrao = true; syncPeriodUI(); render(); }; });
  $("#pMonth").onchange = e => { pnrMonth = e.target.value; ofPadrao = true; render(); };
  syncPeriodUI();
  $("#pPresentation").onclick = togglePresentation;
  $("#fStatus").innerHTML = ""; $("#fTipo").innerHTML = "";
  ST.forEach(s => seg("#fStatus", s, () => cur === s, () => { cur = s; ofPadrao = true; }));
  [["TODOS", "Todas (XPT + SVC)"], ["XPT", "XPT"], ["SVC", "SVC"]].forEach(([k, t]) => seg("#fTipo", t, () => tipo === k, () => { tipo = k; ofPadrao = true; }));
  $("#bShot").onclick = () => shot(false);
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
  if (b) { b.textContent = presentation ? "SAIR DA APRESENTAÇÃO REUNIÃO" : "APRESENTAÇÃO REUNIÃO"; b.setAttribute("aria-pressed", String(presentation)); }
  if (presentation) { $("#modal").hidden = true; window.scrollTo({top: 0, behavior: "smooth"}); }
}
const messageIcon = () => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-4 2v-4.5A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11.5h.01M12 11.5h.01M16 11.5h.01"/></svg>`;
const messageButton = (id, title) => `<button type="button" class="message-action" id="${id}" title="${title}" aria-label="${title}">${messageIcon()}</button>`;
const cameraIcon = () => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/></svg>`;
const messageCameraButton = (id, title) => `<button type="button" class="message-action message-camera-action" id="${id}" title="${title}" aria-label="${title}">${cameraIcon()}</button>`;
const brlMsg = v => v.toLocaleString("pt-BR", {style: "currency", currency: "BRL"});
const msgStatusLabel = s => s === "Com penalidade" ? "COM PENALIDADE" : "AGUARDANDO COMPROVANTE";
function messagePackageText(list) {
  const tipoMsg = tipo === "TODOS" ? "XPT + SVC" : tipo, totalValue = list.reduce((t, r) => t + r.valor, 0);
  const statusHeader = cur === "Com penalidade" ? "🚨 COM PENALIDADE" : "⏳ AGUARDANDO COMPROVANTE";
  const introSentence = cur === "Com penalidade" ? "Time, segue a atualização dos casos com penalidade e valores em aberto por base:" : "Time, segue a atualização das pendências e valores em aberto por base:";
  const byBase = agg(list), keys = Object.keys(byBase), byValue = [...keys].sort((a, b) => byBase[b].v - byBase[a].v), byQty = [...keys].sort((a, b) => byBase[b].q - byBase[a].q || byBase[b].v - byBase[a].v);
  const lineValue = b => `${b}: ${brlMsg(byBase[b].v)} — ${byBase[b].q} ${byBase[b].q === 1 ? "caso" : "casos"}`;
  const lineQty = b => `${b}: ${byBase[b].q} ${byBase[b].q === 1 ? "caso" : "casos"} — ${brlMsg(byBase[b].v)}`;
  const share = v => totalValue ? (v / totalValue * 100).toLocaleString("pt-BR", {maximumFractionDigits: 1}) : "0";
  const top3 = byValue.slice(0, 3), top3Value = top3.reduce((t, b) => t + byBase[b].v, 0);
  const observacoes = byValue.length ? `- ${byValue[0]} lidera em valor, concentrando ${share(byBase[byValue[0]].v)}% do total.\n- As três bases de maior valor (${top3.join(", ")}) somam ${brlMsg(top3Value)}, aproximadamente ${share(top3Value)}% do total em aberto.` : "- Sem observações.";
  return `${statusHeader} — ${tipoMsg} ${cur === "Com penalidade" ? "🚨" : "⏳"}\n\n📊 ANÁLISE PNR | ${new Date().toLocaleDateString("pt-BR")} — ${new Date().toLocaleTimeString("pt-BR", {hour: "2-digit", minute: "2-digit"})}\n\n${introSentence}\n\n📊 VISÃO GERAL\nTotal: ${list.length} ${list.length === 1 ? "caso" : "casos"}\nValor em aberto: ${brlMsg(totalValue)}\n\n🔥 MAIORES IMPACTOS — VALORES EM ABERTO\n${byValue.slice(0, 7).map(lineValue).join("\n") || "Nenhum registro."}\n\n⚡ PONTOS DE ATENÇÃO — QUANTIDADE DE CASOS\n${byQty.slice(0, 7).map(lineQty).join("\n") || "Nenhum registro."}\n\n📌 OBSERVAÇÕES\n\n${observacoes}`;
}
function messageDriversText() {
  const tipoMsg = ofTipo === "TODOS" ? "XPT + SVC" : ofTipo, motivoMsg = ofDesconto ? "FORAM PARA DESCONTO" : msgStatusLabel(ofStatus).toUpperCase(), title = ofDesconto ? "com risco de faturamento" : "com maior quantidade de casos";
  const risco = o => { const dias = maxAtraso(o); const nivel = dias >= 6 ? "RISCO" : dias >= 3 ? "MODERADO" : dias >= 1 ? "LEVE" : "SEM ATRASO"; const emoji = dias >= 6 ? "🔴" : dias >= 3 ? "🟡" : dias >= 1 ? "🟢" : "⚪"; return {texto: `${nivel} — ${dias} ${dias === 1 ? "dia" : "dias"}`, emoji}; };
  const details = ofensores.map(o => { const riscoAtual = risco(o); return `${riscoAtual.emoji} BASE: ${[...new Set(o.items.map(r => r.base))].join(", ")}
MOTORISTA: ${o.nome}
QTD: ${o.items.length} ${o.items.length === 1 ? "pacote" : "pacotes"}
VALOR: ${brlMsg(o.v)}
RISCO: ${riscoAtual.texto}`; }).join("\n\n");
  return `🚛 PONTOS DE ATENÇÃO — MOTORISTAS OFENSORES\n\n📊 ANÁLISE PNR | ${motivoMsg} — ${tipoMsg}\n\nSegue os motoristas ${title} com quantidade e valor elevados que precisam de atenção redobrada:\n\n${details || "Nenhum motorista ofensor encontrado no filtro atual."}\n\n📌 Total de motoristas listados: ${ofensores.length}`;
}
async function copyMessage(text, button) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
  if (button) { const label = button.getAttribute("aria-label") || "Copiar mensagem"; button.classList.add("copied"); button.title = "Mensagem copiada"; setTimeout(() => { button.classList.remove("copied"); button.title = label; }, 1400); }
}
async function copyPrintOnly(button, el) {
  exporting = true;
  try {
    const includeOffenders = el?.classList?.contains("ofens") || printDrivers;
    const c = await canvas(el, includeOffenders), image = await new Promise(resolve => c.toBlob(resolve, "image/png"));
    await navigator.clipboard.write([new ClipboardItem({"image/png": image})]);
    if (button) { const label = button.getAttribute("aria-label") || "Copiar print"; button.classList.add("copied"); button.title = "Print copiado"; setTimeout(() => { button.classList.remove("copied"); button.title = label; }, 1600); }
  } catch (e) {
    alert("Não foi possível copiar o print neste navegador.");
  } finally { exporting = false; }
}
function render() {
  charts.forEach(c => c.destroy()); charts = [];
  renderResumo();
  // Regional que só tem SVC (ex.: Bahia e São Paulo): não exibir XPT + SVC
  const soSVC = regional !== "TODAS" && !rows.some(r => regionForBase(r.base) === regional && isXPT(r.base));
  if (soSVC && tipo === "XPT") tipo = "TODOS";
  if (ofPadrao) { ofStatus = cur; ofTipo = tipo; ofRegional = regional; }
  document.querySelectorAll("#fTipo button").forEach((b, i) => { b.classList.toggle("on", b._on()); b.style.display = soSVC ? (i === 0 ? "" : "none") : ""; if (i === 0) b.textContent = soSVC ? "SVC" : "Todas (XPT + SVC)"; });
  const byTipo = r => r.status === cur && matchesRegional(r) &&
    (tipo === "TODOS" || (tipo === "XPT" ? rowHasXPT(r) : rowHasSVC(r)));
  const search = pnrQuery.trim();
  const searchNorm = s => (s || "").toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const matchesSearch = r => !search || searchNorm([r.id, r.rota, r.motorista, r.base, r.orig].join(" ")).includes(searchNorm(search));
  const list = rows.filter(r => byTipo(r) && matchesSearch(r) && (search || selPeriod(r))).map(r => ({...r, base: displayBase(r)}));
  const tot = list.reduce((t, r) => t + r.valor, 0);
  const tipoReview = tipo === "TODOS" ? (soSVC ? "SVC" : "XPT + SVC") : tipo;
  const P = $("#panel");
  P.innerHTML = `<div class="pnr-title-row"><h2 class="ttl">${cur.toUpperCase()} — ${tipoReview}</h2>${messageCameraButton("msgPkgPrint", "Copiar print dos pacotes")}${messageButton("msgPkg", "Copiar mensagem dos pacotes")}</div><p class="resumo-linha">${tipoReview} - <span class="resumo-data">${dataText().replace("Data:", "Data")} - </span>${list.length} ${list.length === 1 ? "caso" : "casos"} - ${brl(tot)} em aberto</p>
  <div class="tabs">
   <div class="card"><h3>BASES × QUANTIDADE</h3><p>Número de casos por base. Vermelho = mais casos. Clique numa base para ver o detalhe.</p><table class="xl" id="t1"></table></div>
   <div class="card"><h3>BASE × VALOR EM ABERTO</h3><p>Soma do valor das PNR por base. Vermelho = maior valor. Clique numa base para ver o detalhe.</p><table class="xl" id="t2"></table></div>
  </div>
  ${ofensoresCard(list)}
  ${dateChartCard("c3", "Quantidade por data", "Casos por data do caso (considera o status e o tipo escolhidos, todas as datas).")}
  ${dateChartCard("c4", "Valor por data", "Valor em aberto por data do caso.")}`;
  $("#msgPkg").onclick = e => copyMessage(messagePackageText(list), e.currentTarget);
  $("#msgPkgPrint").onclick = e => copyPrintOnly(e.currentTarget, P);
  $("#ofDesc").onclick = () => { ofDesconto = !ofDesconto; ofSemana = ""; render(); };
  $("#ofDefault").onclick = () => { ofPadrao = true; ofStatus = cur; ofTipo = tipo; ofRegional = regional; render(); };
  $("#ofStPenalty").onclick = () => { ofPadrao = false; ofStatus = ST[0]; render(); };
  $("#ofStProof").onclick = () => { ofPadrao = false; ofStatus = ST[1]; render(); };
  $("#ofTpAll").onclick = () => { ofPadrao = false; ofTipo = "TODOS"; render(); };
  $("#ofTpXpt").onclick = () => { ofPadrao = false; ofTipo = "XPT"; render(); };
  $("#ofTpSvc").onclick = () => { ofPadrao = false; ofTipo = "SVC"; render(); };
  $("#ofRegional").onchange = e => { ofPadrao = false; ofRegional = e.target.value; render(); };
  if ($("#ofSem")) $("#ofSem").onchange = e => { ofSemana = e.target.value; render(); };
  $("#ofTop").onchange = e => { ofensorTop = Number(e.target.value); render(); };
  if ($("#ofDriverAdd")) $("#ofDriverAdd").onclick = () => {
    let input = $("#ofDriverFile");
    if (!input) {
      input = document.createElement("input"); input.type = "file"; input.id = "ofDriverFile"; input.accept = ".csv,.xlsx,.xls"; input.hidden = true;
      document.body.appendChild(input);
      input.onchange = e => {
        const file = e.target.files && e.target.files[0]; if (!file) return;
        load(file, "#ofDriverStatus", (d, f) => { discountDriverRows = d; savePnrData("discount_driver_rows", d); savePnrData("discount_driver_name", f?.name || "Report Drive de desconto salvo"); build(); }, ".ofens", driverKeep());
      };
    }
    input.value = ""; input.click();
  };
  $("#msgDrv").onclick = e => copyMessage(messageDriversText(), e.currentTarget);
  $("#msgDrvPrint").onclick = e => copyPrintOnly(e.currentTarget, P.querySelector(".ofens"));
  $("#ofCopy").onclick = () => shot(true, P.querySelector(".ofens"), "Ofensores_por_motorista.png");
  $("#ofPrintToggle").onclick = () => { printDrivers = !printDrivers; render(); };
  P.querySelectorAll("[data-of-base]").forEach(b => b.onclick = () => { const o = ofensores[b.dataset.ofBaseIndex]; openDetail(o.base); });
  P.querySelectorAll("[data-drv]").forEach(b => b.onclick = () => openDriver(ofensores[b.dataset.drv]));
  P.querySelectorAll(".date-hide-btn").forEach(b => b.onclick = () => {
    const id = b.dataset.chart; hideDateChart[id] = !hideDateChart[id]; saveHideDateChart();
    b.classList.toggle("on", !hideDateChart[id]); b.setAttribute("aria-pressed", String(!hideDateChart[id]));
    b.innerHTML = dateHideLabel(hideDateChart[id]);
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
// OFENSORES: motorista entra com 3 pacotes ou mais no filtro/período escolhido.
const OFENSOR_MIN = 3;
const escH = s => (s ?? "").toString().replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const atrasoDias = data => { if (!/^\d{4}-\d{2}-\d{2}/.test(data || "")) return 0; const hoje = new Date(), fim = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()), inicio = Date.UTC(Number(data.slice(0, 4)), Number(data.slice(5, 7)) - 1, Number(data.slice(8, 10))); return Math.max(0, Math.floor((fim - inicio) / 86400000)); };
const atrasoClasse = dias => dias >= 6 ? "late-red" : dias >= 3 ? "late-yellow" : dias >= 1 ? "late-blue" : "late-zero";
const maxAtraso = o => Math.max(0, ...o.items.map(r => atrasoDias(r.data)));
let ofensores = [], drvChart = null;
function getOfensores(list) {
  const m = new Map();
  for (const r of list) {
    const nome = (r.motorista || "").trim().replace(/\s+/g, " ");
    if (!nome) continue;
    // Um motorista pode aparecer em mais de uma base ao longo do período.
    // Não misture as bases: cada linha representa motorista + base.
    const base = (r.base || "SEM BASE").trim().toUpperCase(), key = nome.toUpperCase() + "|" + base;
    const o = m.get(key) || {nome, base, items: [], v: 0};
    o.items.push(r); o.v += r.valor; m.set(key, o);
  }
  const out = [...m.values()].filter(o => o.items.length >= OFENSOR_MIN).sort((a, b) => b.items.length - a.items.length || b.v - a.v);
  out.forEach(o => o.items.sort((a, b) => a.data.localeCompare(b.data) || b.valor - a.valor));
  return out;
}
// Detalhe: uma linha por ID; se o mesmo ID aparece 2x, a QTD vira 2 e o valor soma.
const pkgTable = items => {
  const m = new Map();
  for (const r of items) { const k = r.id ? r.data + "|" + r.id : r, o = m.get(k) || {data: r.data, id: r.id, q: 0, v: 0}; o.q++; o.v += r.valor; m.set(k, o); }
  return `<table class="xl d ofens-pk"><tr><th>DATA</th><th>ID DA PNR</th><th>QTD</th><th>VALOR</th><th>ATRASO</th></tr>` +
    [...m.values()].map(o => { const dias = atrasoDias(o.data); return `<tr><td>${o.data ? ddmm(o.data) : "—"}</td><td>${escH(o.id)}</td><td class=q>${o.q}</td><td class=v>${brl(o.v)}</td><td><span class="atraso-pill ${atrasoClasse(dias)}">${dias} ${dias === 1 ? "dia" : "dias"}</span></td></tr>`; }).join("") +
    `<tr class=tot><td colspan=2>Total</td><td class=q>${items.length}</td><td class=v>${brl(items.reduce((t, r) => t + r.valor, 0))}</td><td>—</td></tr></table>`;
};
const drvBases = o => escH(o.base || [...new Set(o.items.map(r => r.base))][0] || "SEM BASE");
const drvResumo = o => `${o.items.length} pacotes · ${brl(o.v)} · ${drvBases(o)}`;
  let ofensorTop = 10, ofDesconto = false, ofSemana = "", ofPadrao = true, printDrivers = false, ofStatus = ST[0], ofTipo = "TODOS", ofRegional = "TODAS", ofContexto = {status: "", periodo: ""};
// Semana de domingo a sábado, pela data do caso. O botão "Foram para desconto"
// usa o status da própria bandeja: "Enviado(s) para faturamento".
const semanaDe = d => { if (!/^\d{4}-\d{2}-\d{2}/.test(d || "")) return ""; const x = new Date(d.slice(0, 10) + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() - x.getUTCDay()); return x.toISOString().slice(0, 10); };
const semanaTexto = ini => { if (!ini) return "sem casos"; const fim = new Date(ini + "T12:00:00Z"); fim.setUTCDate(fim.getUTCDate() + 6); return `${ddmm(ini).slice(0, 5)} a ${ddmm(fim.toISOString().slice(0, 10)).slice(0, 5)}`; };
function casosDesconto() {
  const norm = s => (s || "").toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase(), q = norm(pnrQuery.trim());
  const base = descontoRows.filter(r => (ofRegional === "TODAS" || regionForBase(r.base) === ofRegional) && (ofTipo === "TODOS" || (ofTipo === "XPT" ? rowHasXPT(r) : rowHasSVC(r))) &&
    (!q || norm([r.id, r.rota, r.motorista, r.base, r.orig].join(" ")).includes(q)));
  const semanas = [...new Set(base.map(r => semanaDe(r.data)).filter(Boolean))].sort().reverse();
  if (!semanas.includes(ofSemana)) ofSemana = semanas[0] || "";
  return {semanas, casos: base.filter(r => ofSemana && semanaDe(r.data) === ofSemana)};
}
function ofensoresCard(list) {
  const desc = ofDesconto ? casosDesconto() : null;
  if (desc) list = desc.casos;
  else {
    const search = pnrQuery.trim(), norm = s => (s || "").toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    list = rows.filter(r => r.status === ofStatus && (ofRegional === "TODAS" || regionForBase(r.base) === ofRegional) && (ofTipo === "TODOS" || (ofTipo === "XPT" ? rowHasXPT(r) : rowHasSVC(r))) &&
      (!search || norm([r.id, r.rota, r.motorista, r.base, r.orig].join(" ")).includes(norm(search))) && (search || selPeriod(r)));
  }
  ofContexto = desc ? {status: "Foram para desconto", periodo: "Semana " + semanaTexto(ofSemana)} : {status: ofStatus, periodo: dataText()};
  const ofStatusPrint = desc ? "FORAM PARA DESCONTO" : ofStatus.toUpperCase();
  const ofSoSVC = ofRegional !== "TODAS" && !rows.some(r => regionForBase(r.base) === ofRegional && isXPT(r.base));
  const ofTipoPrint = ofTipo === "TODOS" ? (ofSoSVC ? "SVC" : "XPT + SVC") : ofTipo;
  const ofRegionalPrint = ofRegional === "TODAS" ? "TODAS AS REGIONAIS" : ofRegional;
  const ofStatusClass = !desc && ofStatus === ST[0] ? "of-context-penalty" : "of-context-proof";
  const todos = getOfensores(list);
  ofensores = todos.slice(0, ofensorTop);
  const vazio = list.some(r => r.motorista) ? `Nenhum motorista com ${OFENSOR_MIN} pacotes ou mais nesse filtro.` : "Sem nome de motorista nesse filtro. Suba a base de motoristas.";
  const opts = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map(n => `<option value="${n}"${n === ofensorTop ? " selected" : ""}>Top ${n}</option>`).join("");
  const ofFilter = `<button type="button" id="ofDefault" class="of-default${ofPadrao ? " on" : ""}">PADRÃO</button><div class="of-filter-group"><div class="of-filter-label">STATUS</div><button type="button" id="ofStPenalty" class="${ofStatus === ST[0] ? "on" : ""}">Com penalidade</button><button type="button" id="ofStProof" class="${ofStatus === ST[1] ? "on" : ""}">Aguardando comprovante</button></div><div class="of-filter-group"><div class="of-filter-label">TIPO</div><button type="button" id="ofTpAll" class="${ofTipo === "TODOS" ? "on" : ""}">${ofSoSVC ? "SVC" : "XPT + SVC"}</button><button type="button" id="ofTpXpt" class="${ofTipo === "XPT" ? "on" : ""}">XPT</button><button type="button" id="ofTpSvc" class="${ofTipo === "SVC" ? "on" : ""}"${ofSoSVC ? " style=\"display:none\"" : ""}>SVC</button></div><label class="of-regional">REGIONAL<select id="ofRegional"><option value="TODAS">Todas</option>${Object.keys(regionBases).map(r => `<option value="${r}"${ofRegional === r ? " selected" : ""}>${r}</option>`).join("")}</select></label>`;
  const atrasoHead = !ofDesconto ? "<th>ATRASO</th>" : "";
  const atrasoCell = o => !ofDesconto ? `<td><span class="atraso-pill ${atrasoClasse(maxAtraso(o))}">${maxAtraso(o)} ${maxAtraso(o) === 1 ? "dia" : "dias"}</span></td>` : "";
  return `<div class="card ofens"><div class="chart-head"><h3>OFENSORES POR MOTORISTAS</h3><div class="ofens-actions">${ofFilter}<button type="button" id="ofDesc" class="${ofDesconto ? "on" : ""}" aria-pressed="${ofDesconto}">Foram para desconto</button>${ofDesconto ? `<button type="button" id="ofDriverAdd" title="Adicionar ou trocar a planilha Report Drive">＋ Report Drive</button><span id="ofDriverStatus" class="of-driver-status" aria-live="polite"></span>` : ""}${desc ? `<select id="ofSem" aria-label="Semana">${desc.semanas.map(w => `<option value="${w}"${w === ofSemana ? " selected" : ""}>Semana ${semanaTexto(w)}</option>`).join("")}</select>` : ""}<select id="ofTop" aria-label="Quantos ofensores mostrar">${opts}</select><button type="button" id="ofPrintToggle" class="of-print-toggle${printDrivers ? " on" : ""}">${printBubble(printDrivers)}</button>${messageCameraButton("msgDrvPrint", "Copiar print dos motoristas ofensores")}${messageButton("msgDrv", "Copiar mensagem dos motoristas ofensores")}<button type="button" id="ofCopy" title="Copiar print" aria-label="Copiar print"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/></svg></button></div></div><p class="of-print-context"><span class="${ofStatusClass}">${ofStatusPrint}</span> · <span class="of-context-type">${ofTipoPrint}</span> · <span class="of-context-regional">${ofRegionalPrint}</span></p> ` +
    (ofensores.length ? `<div class="ofens-wrap"><table class="xl ofens-list"><tr><th>BASE</th><th>MOTORISTA</th><th>QTD</th><th>VALOR</th>${atrasoHead}</tr>` +
      ofensores.map((o, i) => `<tr><td><button type="button" class="of-base-link" data-of-base data-of-base-index="${i}">${drvBases(o)}</button></td><td><button type="button" data-drv="${i}">${escH(o.nome)}</button></td><td class=q>${o.items.length}</td><td class=v>${brl(o.v)}</td>${atrasoCell(o)}</tr>`).join("") + `</table></div>` : `<div class="msg">${vazio}</div>`) + `</div>`;
}
function openOffenderBase(base, items) {
  const ordered = [...items].sort((a, b) => b.valor - a.valor || a.data.localeCompare(b.data));
  const totalValue = ordered.reduce((t, r) => t + r.valor, 0);
  const status = ofDesconto ? "Foram para desconto" : ofStatus;
  const rowsHtml = ordered.map(r => `<tr><td class="date-field">${r.data ? ddmm(r.data) : "—"}</td><td>${escH(r.id)}</td><td>${escH(r.motorista || "—")}</td><td>${escH(r.rota || "—")}</td><td class=q>1</td><td class=v><div><span>R$</span><span>${num(r.valor)}</span></div></td></tr>`).join("");
  $("#dpanel").innerHTML = `<h2 class="ttl">${escH(base)} · ${isXPT(base) ? "XPT" : "SVC"}</h2><p class="tsub date-context">Review da base · ${status} · ${ofContexto.periodo} · ordenado do maior valor para o menor</p><div class="card"><table class="xl d"><tr><th>DATA</th><th>ID DA PNR</th><th>MOTORISTA</th><th>ROTA/BANDEJA</th><th>QTD</th><th>VALOR</th></tr>${rowsHtml}<tr class=tot><td colspan=4>Total ${escH(base)}</td><td class=q>${ordered.length}</td><td class=v><div><span>R$</span><span>${num(totalValue)}</span></div></td></tr></table></div>`;
  $("#modal").hidden = false; $("#modal").scrollTop = 0; curBase = base;
}
function openDriver(o) {
  if (drvChart) drvChart.destroy();
  $("#dpanel").innerHTML = `<h2 class="ttl">${escH(o.nome)} — ${drvBases(o)}</h2><p class="tsub">${ofContexto.status} · <span class="date-context">${ofContexto.periodo}</span> · ${drvResumo(o)}</p>
  <div class="card"><h3>VALOR POR DATA</h3><p>A linha sobe e desce conforme o valor. Em cada ponto: o valor do dia.</p><div class="drv-cv"><canvas id="cDrv"></canvas></div></div>
  <div class="card" style="margin-top:12px"><h3>REVIEW DOS PACOTES</h3>${pkgTable(o.items)}</div>`;
  $("#modal").hidden = false; $("#modal").scrollTop = 0; curBase = o.nome.replace(/[^\p{L}\p{N}]+/gu, "_");
  const D = {};
  for (const r of o.items) { const d = D[periodKey(r.data)] ??= {v: 0}; d.v += r.valor; }
  const ds = Object.keys(D).sort();
  drvChart = new Chart($("#cDrv"), {
    type: "line", plugins: [topLabel],
    data: {labels: ds.map(periodLabel), datasets: [{data: ds.map(d => D[d].v), labels: ds.map(d => brl(D[d].v)),
      borderColor: "#54ad25", backgroundColor: "#54ad2522", pointBackgroundColor: "#26763b", pointRadius: 5, borderWidth: 3, fill: true, tension: 0}]},
    options: {maintainAspectRatio: false, animation: false, layout: {padding: {top: 28, left: 8, right: 8}},
      plugins: {legend: {display: false}, tooltip: {enabled: false}},
      scales: {y: {display: false, beginAtZero: true}, x: {offset: true, grid: {display: false}}}}
  });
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
if ($("#mDateToggle")) $("#mDateToggle").onclick = toggleExportDates;
syncDateToggle();
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const m = $("#modal");
  if (!m.hidden) m.hidden = true; // 1º Esc fecha o detalhe aberto
  else if (presentation) togglePresentation();
});
const canvas = (el = $("#panel"), includeOffenders = true) => html2canvas(el, {backgroundColor: getComputedStyle(document.body).backgroundColor, scale: 2, onclone: doc => {
  doc.querySelectorAll(".date-chart.is-hidden").forEach(x => x.style.display = "none");
  doc.querySelectorAll(".date-hide-btn,.ofens-actions,.message-action").forEach(x => x.style.display = "none");
  if (!includeOffenders) doc.querySelectorAll(".ofens").forEach(x => x.style.display = "none");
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
    const isOffenderOnly = el?.classList?.contains("ofens");
    const c = await canvas(el, isOffenderOnly || printDrivers);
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
  const [savedPnr, savedBsc, savedDrivers, savedDiscountDrivers, pnrName, bscName, driverName] = await Promise.all([
    getPnrData("pnr_rows"), getPnrData("bsc_rows"), getPnrData("driver_rows"), getPnrData("discount_driver_rows"), getPnrData("pnr_name"), getPnrData("bsc_name"), getPnrData("driver_name")
  ]);
  if (Array.isArray(savedPnr) && savedPnr.length) {
    pnr = savedPnr; $("#s1").textContent = `${pnrName || "LOGISTICS_PNR salvo"} · ${pnr.length.toLocaleString("pt-BR")} linhas salvas`; $("#d1").classList.add("ok");
  }
  if (Array.isArray(savedBsc) && savedBsc.length) {
    bsc = savedBsc; $("#s2").textContent = `${bscName || "SRM BSC salvo"} · ${bsc.length.toLocaleString("pt-BR")} linhas salvas`; $("#d2").classList.add("ok");
  }
  if (Array.isArray(savedDrivers) && savedDrivers.length) {
    const temIdTransportador = savedDrivers.some(r => r && (r.motoristaId || r.id));
    if (temIdTransportador) {
      driverRows = savedDrivers; $("#s3").textContent = `${driverName || "Report Carrier salvo"} · ${driverRows.length.toLocaleString("pt-BR")} linhas salvas · reconhecimento por ID`;
      $("#d3").classList.add("ok");
    } else {
      $("#s3").textContent = "Report Carrier antigo salvo · reenvie a planilha para reconhecer por ID";
      $("#d3").classList.remove("ok");
    }
  }
  if (Array.isArray(savedDiscountDrivers) && savedDiscountDrivers.length) discountDriverRows = savedDiscountDrivers;
  if (pnr && bsc) setTimeout(build, 30);
})();
