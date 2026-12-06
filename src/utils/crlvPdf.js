import * as pdfjs from "pdfjs-dist/build/pdf.mjs";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";

// Os certificados SENATRAN possuem campos posicionados em duas colunas.
// Extraímos pelas coordenadas do conteúdo, nunca pelo nome do arquivo.
pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

const platePattern = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;
const clean = value => String(value || "").replace(/\s+/g, " ").trim();
const alnum = value => clean(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
const valid = value => value && !/^(?:\*+|\*[\s.]*\*|N[ÃA]O APLIC[ÁA]VEL|NAO INFORMADO)$/i.test(value);

export function parseCrlvContent(items, width, height) {
  const pieces = items.filter(i => i.str && Array.isArray(i.transform)).map(i => ({
    text: clean(i.str),
    x: i.transform[4] * 595 / width,
    y: (height - i.transform[5]) * 842 / height
  })).filter(i => i.text);
  const box = (left, right, top, bottom) =>
    clean(pieces.filter(i => i.x >= left && i.x < right && i.y >= top && i.y < bottom)
      .sort((a, b) => Math.abs(a.y - b.y) < 4 ? a.x - b.x : a.y - b.y)
      .map(i => i.text).join(" "));
  const field = (...coords) => {
    const value = box(...coords);
    return valid(value) ? value : "";
  };
  const placa = alnum(field(25, 98, 127, 144));
  const renavam = field(25, 180, 100, 117).replace(/\D/g, "");
  const chassi = alnum(field(120, 275, 358, 381));
  const exercicioCrlv = field(98, 160, 127, 144).match(/20\d{2}/)?.[0] || "";
  const anoFabricacao = field(25, 98, 152, 170).match(/(?:19|20)\d{2}/)?.[0] || "";
  const anoModelo = field(98, 165, 152, 170).match(/(?:19|20)\d{2}/)?.[0] || "";
  const motor = field(312, 448, 136, 156);
  const proprietario = field(312, 590, 189, 211);
  const observacoesCrlv = field(25, 305, 440, 505);
  const dataDocumento = field(500, 595, 251, 275).match(/\d{2}\/\d{2}\/\d{4}/)?.[0] || "";
  const modelo = field(25, 295, 287, 312);
  const especieTipo = field(25, 294, 322, 345);
  const localUf = field(312, 500, 251, 275);
  const ufDetran = box(25, 140, 48, 67).match(/\b(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/)?.[0] || "";
  const alertas = [];
  if (/\bRENAJUD\b|RESTRI[CÇ][ÃA]O JUDICIAL/i.test(observacoesCrlv)) alertas.push("Restrição judicial / RENAJUD — conferir");
  if (/\bARRENDAMENTO\b/i.test(observacoesCrlv)) alertas.push("Arrendamento informado no CRLV");
  if (/RESTRI[CÇ][ÃA]O|BLOQUEIO/i.test(observacoesCrlv) && !alertas.some(a => a.includes("judicial"))) alertas.push("Restrição documental — conferir");
  const year = new Date().getFullYear();
  if (exercicioCrlv && +exercicioCrlv < year) alertas.push("Exercício " + exercicioCrlv + " anterior ao ano atual — verificar licenciamento");
  const missing = [];
  if (!platePattern.test(placa)) missing.push("placa");
  if (!/^\d{11}$/.test(renavam)) missing.push("RENAVAM");
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(chassi)) missing.push("chassi");
  if (!/^20\d{2}$/.test(exercicioCrlv)) missing.push("exercício");
  if (!modelo) missing.push("modelo");
  return {
    placa, renavam, chassi, exercicioCrlv, anoFabricacao, anoModelo, modelo,
    marca: modelo.split("/")[0] || "", especieTipo,
    cor: field(25, 100, 395, 415),
    combustivel: field(102, 295, 395, 415),
    categoria: field(312, 500, 73, 94),
    carroceria: field(312, 590, 160, 181),
    motor, potenciaCilindrada: field(312, 500, 109, 127),
    capacidade: field(502, 592, 86, 104),
    pesoBrutoTotal: field(502, 592, 109, 127),
    cmt: field(445, 502, 136, 156), eixos: field(500, 537, 136, 156),
    lotacao: field(536, 590, 136, 156),
    proprietario, cnpjProprietario: field(458, 594, 220, 238),
    localUf, ufDetran, dataDocumento, observacoesCrlv,
    alertas, incompletos: missing
  };
}

export async function readCrlvPdf(data) {
  if (data.byteLength < 5 || String.fromCharCode(...data.slice(0, 5)) !== "%PDF-")
    throw new Error("Arquivo não é um PDF válido.");
  const task = pdfjs.getDocument({ data: data.slice(), useSystemFonts: true, isEvalSupported: false });
  try {
    const pdf = await task.promise;
    if (!pdf.numPages) throw new Error("PDF sem páginas.");
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const text = await page.getTextContent();
    if (!text.items.some(item => item.str?.trim()))
      throw new Error("PDF digitalizado sem texto pesquisável. Necessita conferência/OCR.");
    const result = parseCrlvContent(text.items, viewport.width, viewport.height);
    if (!result.placa && !result.renavam)
      throw new Error("Não foi possível identificar placa e RENAVAM no CRLV.");
    return result;
  } finally {
    await task.destroy().catch(() => {});
  }
}
