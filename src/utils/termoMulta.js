// Geração automática dos termos da multa com os dados do infrator do
// cadastro (condutores) e da infração: termo de autorização de desconto
// em folha e termo de recusa de indicação do condutor (aceite da NIC,
// para os pontos não irem para a CNH). Abre janela de impressão A4
// (salvar como PDF ou imprimir para assinatura).

const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const numero = (v) => {
  const s = String(v ?? "").replace(/[^0-9,.-]/g, "");
  const n = Number(s.includes(",") ? s.replace(/\\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : 0;
};
const moeda = (v) => numero(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (v) => {
  if (!v) return "—";
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
};

function dadosCondutor(condutor, multa) {
  const c = condutor || {};
  return {
    nome: c.Nome || multa.condutor || "—",
    matricula: c["Matrícula"] || multa.matricula || "—",
    cpf: c.CPF || "—",
    rg: c.RG || "—",
    cnh: c["Número CNH"] || "—",
    categoria: c["Categoria CNH"] || "—",
    validadeCnh: dataBR(c["Validade CNH"]),
    cargo: c.Cargo || "—",
    unidade: c.Unidade || c["Base Operacional"] || "—",
    gestor: c["Responsável Imediato"] || "—",
  };
}

function tabelaInfracao(multa) {
  const linhas = [
    ["Auto de infração (AIT)", multa.ait],
    ["Placa do veículo", multa.placa],
    ["Data e horário da infração", `${dataBR(multa.dataInfracao)}${multa.horaInfracao ? " às " + multa.horaInfracao : ""}`],
    ["Código da infração", [multa.codigo, multa.descricao].filter(Boolean).join(" — ")],
    ["Gravidade / pontos", [multa.gravidade, multa.pontos !== "" && multa.pontos != null ? multa.pontos + " pontos" : ""].filter(Boolean).join(" · ")],
    ["Órgão autuador", multa.orgao],
    ["Local da infração", [multa.local, multa.municipio].filter(Boolean).join(" — ")],
    ["Velocidade medida / regulamentada / considerada",
      [multa.medicao, multa.limite, multa.considerado].some((v) => String(v ?? "").trim())
        ? `${multa.medicao || "—"} / ${multa.limite || "—"} / ${multa.considerado || "—"} km/h`
        : "Não aplicável"],
    ["Valor da multa", moeda(multa.valor)],
    ["Data limite para apresentação do condutor", dataBR(multa.prazo)],
  ];
  return `<table>${linhas
    .map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${esc(v || "—")}</td></tr>`)
    .join("")}</table>`;
}

function identificacao(d) {
  return `<p>Eu, <b>${esc(d.nome)}</b>, matrícula <b>${esc(d.matricula)}</b>, CPF <b>${esc(d.cpf)}</b>,
  RG <b>${esc(d.rg)}</b>, CNH nº <b>${esc(d.cnh)}</b> categoria <b>${esc(d.categoria)}</b>
  (validade ${esc(d.validadeCnh)}), cargo ${esc(d.cargo)}, unidade ${esc(d.unidade)},
  gestor imediato ${esc(d.gestor)}, declaro ter ciência da infração abaixo:</p>`;
}

function documento(titulo, corpo, d) {
  const hoje = new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>${esc(titulo)}</title>
<style>
  @page { size: A4; margin: 2cm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 13px; line-height: 1.55; }
  header { border-bottom: 3px solid #0b3d91; padding-bottom: 10px; margin-bottom: 18px; }
  header b { color: #0b3d91; font-size: 18px; letter-spacing: .5px; }
  header span { display: block; color: #444; font-size: 12px; }
  h1 { font-size: 16px; text-align: center; text-transform: uppercase; margin: 18px 0; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; }
  td { border: 1px solid #bbb; padding: 6px 8px; }
  td.k { width: 42%; background: #eef3fb; font-weight: bold; }
  .assinaturas { margin-top: 56px; display: grid; grid-template-columns: 1fr 1fr; gap: 40px; }
  .linha { border-top: 1px solid #111; padding-top: 6px; text-align: center; }
  .rodape { margin-top: 36px; color: #555; font-size: 11px; }
</style></head><body>
<header><b>EIXO SP</b><span>Gestão de Frotas · Farol das Metas</span></header>
<h1>${esc(titulo)}</h1>
${corpo}
<p>São Paulo, ${esc(hoje)}.</p>
<div class="assinaturas">
  <div class="linha">${esc(d.nome)}<br>Matrícula ${esc(d.matricula)} · Condutor</div>
  <div class="linha">Gestão de Frotas / RH<br>EIXO SP</div>
</div>
<p class="rodape">Documento gerado automaticamente pelo Farol das Metas a partir do cadastro do condutor e dos dados da infração. Após a assinatura, anexar a via assinada no processo da multa.</p>
<script>window.onload = () => setTimeout(() => window.print(), 300);</script>
</body></html>`;
}

export function termoDescontoHtml(multa, condutor) {
  const d = dadosCondutor(condutor, multa);
  const parcelas = numero(multa.parcelas) > 1 ? ` em ${numero(multa.parcelas)} parcelas mensais` : " em parcela única";
  const corpo = `${identificacao(d)}
  ${tabelaInfracao(multa)}
  <p>Reconheço que conduzia o veículo no momento da infração e <b>autorizo a EIXO SP a
  descontar em folha de pagamento</b> o valor de <b>${moeda(multa.valor)}</b>${parcelas},
  bem como eventuais taxas administrativas, juros e atualizações decorrentes desta infração,
  até a quitação integral do débito.</p>
  <p>Autorizo ainda a apresentação dos meus dados como condutor infrator ao órgão autuador,
  para que a pontuação correspondente seja registrada na minha CNH, nos termos do Código de
  Trânsito Brasileiro.</p>
  <p>Declaro que as informações acima são verdadeiras e que recebi cópia da notificação da infração.</p>`;
  return documento("Termo de autorização de desconto em folha — multa de trânsito", corpo, d);
}

export function termoRecusaNicHtml(multa, condutor) {
  const d = dadosCondutor(condutor, multa);
  const valorNic = numero(multa.valorNic) || numero(multa.valor);
  const total = numero(multa.valor) + valorNic;
  const corpo = `${identificacao(d)}
  ${tabelaInfracao(multa)}
  <p>Declaro que <b>não autorizo a minha indicação como condutor infrator</b> perante o órgão
  autuador referente à infração acima, ciente de que, em razão da não indicação, a pontuação
  não será registrada na minha CNH e será aplicada à empresa a <b>multa por não identificação
  do condutor (NIC)</b>, prevista no art. 257, § 8º, do Código de Trânsito Brasileiro.</p>
  <p>Em contrapartida, <b>aceito e autorizo o desconto em folha de pagamento</b> do valor total
  de <b>${moeda(total)}</b>, correspondente à multa original de ${moeda(multa.valor)} acrescida
  da NIC estimada de ${moeda(valorNic)}, bem como de eventuais taxas, juros e atualizações,
  até a quitação integral.</p>
  <p>Estou ciente de que esta recusa é definitiva para esta infração, de que a empresa não
  apresentará meus dados ao órgão autuador e de que eventuais consequências administrativas
  internas seguem as normas da EIXO SP.</p>`;
  return documento("Termo de recusa de indicação do condutor — aceite da NIC", corpo, d);
}

export function abrirTermo(html) {
  const janela = window.open("", "_blank");
  if (!janela) return false;
  janela.document.open();
  janela.document.write(html);
  janela.document.close();
  return true;
}
