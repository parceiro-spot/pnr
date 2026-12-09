// Análise Forms: grava na planilha de respostas do Forms o que for mudado no painel
// (STATUS DA EVIDÊNCIA, VALIDADOR e MOTIVO RESCUSA).
// Instalação: planilha de respostas > Extensões > Apps Script > cole TUDO > troque a CHAVE (com aspas) >
// Salvar > Implantar > Gerenciar implantações > lápis > Versão: Nova versão > Implantar.
const CHAVE = "pnr123456";

// Nome da aba das respostas. Vazio = acha sozinho a aba com a coluna STATUS DA EVIDÊNCIA (a de mais linhas).
const ABA = "";

// Se não houver coluna com o cabeçalho "ID", usa a COLUNA D.
const COLUNA_ID = 4;

function doPost(e) {
  const lock = LockService.getScriptLock();
  let out;
  try {
    lock.waitLock(20000);
    const req = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (CHAVE === "TROQUE-ESTA-CHAVE") throw new Error("troque a CHAVE no Apps Script antes de usar");
    if (String(req.chave || "") !== CHAVE) throw new Error("chave errada");
    if (req.acao === "testar") out = testar();
    else if (req.acao === "gravar") out = gravar(req);
    else throw new Error("ação desconhecida");
  } catch (err) {
    out = { ok: false, erro: String((err && err.message) || err) };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, msg: "Apps Script do Análise Forms no ar. O painel usa POST." }))
    .setMimeType(ContentService.MimeType.JSON);
}

// Mesmo "normalizar" do painel: sem acento, maiúsculo, só letras e números.
function N_(s) {
  return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function aba_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("este Apps Script não está dentro da planilha: abra a planilha de respostas > Extensões > Apps Script e cole lá");
  if (ABA) {
    const s = ss.getSheetByName(ABA);
    if (!s) throw new Error('não achei a aba "' + ABA + '" na planilha "' + ss.getName() + '"');
    return s;
  }
  // A aba das respostas: a que tem a coluna STATUS DA EVIDÊNCIA e mais linhas (nunca uma aba vazia ligada ao Forms).
  let melhor = null, max = -1;
  ss.getSheets().forEach(function (s) {
    const nc = s.getLastColumn(), nl = s.getLastRow();
    if (nc < 1 || nl < 1) return;
    const cab = s.getRange(1, 1, 1, nc).getDisplayValues()[0].map(N_);
    if (!cab.some(function (k) { return k.indexOf("STATUSDAEVID") === 0; })) return;
    if (nl > max) { max = nl; melhor = s; }
  });
  if (!melhor) throw new Error('nenhuma aba da planilha "' + ss.getName() + '" tem a coluna STATUS DA EVIDÊNCIA');
  return melhor;
}

// Coluna do ID: a de cabeçalho "ID"; se não houver, a COLUNA_ID.
function colunaId_(cab) {
  const i = cab.map(N_).indexOf("ID");
  return i >= 0 ? i + 1 : COLUNA_ID;
}

// Acha as colunas pelas mesmas regras do painel. "pedidas" = nomes que o painel viu no CSV.
function colunas_(cab, pedidas) {
  const n = cab.map(N_);
  const acha = function (fn) { const i = n.findIndex(fn); return i < 0 ? -1 : i; };
  const pelo = function (nome) { if (!nome) return -1; return n.indexOf(N_(nome)); };
  pedidas = pedidas || {};
  const c = {
    ts: acha(function (k) { return k.indexOf("CARIMBO") === 0 || k.indexOf("DATAHORA") >= 0; }),
    status: pelo(pedidas.status),
    validador: pelo(pedidas.validador),
    motivo: pelo(pedidas.motivo)
  };
  if (c.status < 0) c.status = acha(function (k) { return k.indexOf("STATUSDAEVID") === 0 || k === "STATUS"; });
  if (c.validador < 0) c.validador = acha(function (k) { return k === "VALIDADOR"; });
  if (c.motivo < 0) c.motivo = acha(function (k) { return /MOTIVO(RESCUSA|RECUSA)/.test(k); });
  if (c.ts < 0) c.ts = 0;
  return c;
}

function testar() {
  const s = aba_();
  const cab = s.getRange(1, 1, 1, s.getLastColumn()).getDisplayValues()[0];
  const c = colunas_(cab, {});
  const nome = function (i) { return i >= 0 ? cab[i] : ""; };
  return { ok: true, aba: s.getParent().getName() + " › " + s.getName(), linhas: Math.max(0, s.getLastRow() - 1), colunas: { status: nome(c.status), validador: nome(c.validador), motivo: nome(c.motivo) } };
}

// [ano, mês, dia, hora, min, seg] da célula de carimbo, no fuso da planilha (é o que o CSV mostra)
function partes_(v, tz) {
  if (Object.prototype.toString.call(v) === "[object Date]") return Utilities.formatDate(v, tz, "yyyy,M,d,H,m,s").split(",").map(Number);
  const m = String(v || "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T,]*(\d{1,2})?:?(\d{2})?:?(\d{2})?/);
  return m ? [+m[3], +m[2], +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)] : null;
}

function gravar(req) {
  const id = String(req.id || "");
  if (!/^\d{11}$/.test(id)) throw new Error("ID inválido");
  const campos = req.campos || {};
  const s = aba_(), tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  const ult = s.getLastRow(), ncol = s.getLastColumn();
  if (ult < 2) throw new Error('a aba "' + s.getName() + '" está vazia');
  const cab = s.getRange(1, 1, 1, ncol).getDisplayValues()[0];
  const pedidas = {};
  Object.keys(campos).forEach(function (f) { pedidas[f] = campos[f].coluna; });
  const c = colunas_(cab, pedidas);

  // linhas cujo ID contém este ID de 11 dígitos
  const ids = s.getRange(2, colunaId_(cab), ult - 1, 1).getDisplayValues();
  const tss = s.getRange(2, c.ts + 1, ult - 1, 1).getValues();
  const cand = [];
  for (let i = 0; i < ids.length; i++) {
    const toks = String(ids[i][0]).match(/\d+/g) || [];
    if (toks.indexOf(id) >= 0) cand.push(i);
  }
  if (!cand.length) throw new Error("o ID " + id + ' não está na aba "' + s.getName() + '"');

  // escolhe a resposta com o mesmo carimbo de data/hora (a última resposta daquele ID no painel)
  let alvo = -1;
  const want = Array.isArray(req.carimbo) ? req.carimbo.map(Number) : null;
  if (want) {
    for (let k = cand.length - 1; k >= 0 && alvo < 0; k--) {
      const p = partes_(tss[cand[k]][0], tz);
      if (p && p.join(",") === want.join(",")) alvo = cand[k];
    }
  } else if (cand.length === 1) {
    alvo = cand[0];
  }
  if (alvo < 0) throw new Error("não achei a resposta do ID " + id + " com esse carimbo de data/hora");
  const linha = alvo + 2;

  const gravados = [], conflitos = [], erros = [];
  Object.keys(campos).forEach(function (f) {
    const col = c[f];
    if (col == null || col < 0) { erros.push(f + ": coluna não encontrada"); return; }
    const cel = s.getRange(linha, col + 1);
    const atual = cel.getDisplayValue();
    const de = campos[f].de, para = campos[f].para;
    if (N_(atual) === N_(para)) { gravados.push(f); return; }            // já está certo
    if (N_(atual) !== N_(de)) { conflitos.push({ campo: f, atual: atual }); return; } // alguém mudou: não sobrescreve
    try { cel.setValue(para); gravados.push(f); }
    catch (err) { erros.push(f + ": " + ((err && err.message) || err)); }
  });
  if (erros.length && !gravados.length && !conflitos.length) throw new Error(erros.join("; "));
  return { ok: true, linha: linha, gravados: gravados, conflitos: conflitos, erros: erros };
}
