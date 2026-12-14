// Geração automática dos termos da multa com os dados do infrator do
// cadastro (condutores) e da infração, no formato de tabelas usado na
// operação: "AUTORIZAÇÃO DE DESCONTO DE MULTA" (identificação do
// funcionário, dados da multa, dados do desconto e declaração de
// desconto em folha + transferência de pontos) e "TERMO DE RECUSA
// APRESENTAÇÃO CONDUTOR" com o protocolo de recebimento das
// notificações (art. 257 do CTB e aceite da NIC, para os pontos não
// irem para a CNH). Abre janela de impressão A4 (salvar como PDF ou
// imprimir para assinatura); a cópia gerada fica no Storage.

const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const numero = (v) => {
  const s = String(v ?? "").replace(/[^0-9,.-]/g, "");
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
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
    unidade: multa.unidade || c.Unidade || c["Base Operacional"] || "—",
    gestor: c["Responsável Imediato"] || "—",
  };
}

// Valores do desconto com os mesmos defaults do formulário: valor com
// desconto = 80% do valor, total = com desconto + taxa + juros.
function valores(multa) {
  const valor = numero(multa.valor);
  const comDesconto = numero(multa.valorComDesconto) || Math.round(valor * 0.8 * 100) / 100;
  const taxa = numero(multa.taxaAdministrativa);
  const juros = numero(multa.juros);
  const total = numero(multa.valorTotal) || comDesconto + taxa + juros;
  const totalFuncionario = numero(multa.valorTotalFuncionario) || total;
  const parcelas = Math.max(1, Math.round(numero(multa.parcelas)) || 1);
  const valorParcela = numero(multa.valorParcela) || totalFuncionario / parcelas;
  return { valor, comDesconto, taxa, juros, total, totalFuncionario, parcelas, valorParcela };
}

function tabela(titulo, linhas) {
  return `<h2>${esc(titulo)}</h2><table>${linhas
    .map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${esc(v || "—")}</td></tr>`)
    .join("")}</table>`;
}

function tabelaFuncionario(multa, d) {
  return tabela("Dados de identificação do funcionário", [
    ["Condutor", d.nome],
    ["Matrícula", d.matricula],
    ["CPF / RG", `${d.cpf} / ${d.rg}`],
    ["CNH", `${d.cnh} · categoria ${d.categoria} · validade ${d.validadeCnh}`],
    ["Cargo", d.cargo],
    ["Unidade", d.unidade],
    ["Apropriação / centro de custo", multa.centroCusto],
    ["Responsável imediato", d.gestor],
    ["Placa", multa.placa],
    ["Modelo do veículo", multa.modeloVeiculo || multa.modelo],
  ]);
}

function tabelaMulta(multa, { comPrazo = false } = {}) {
  const linhas = [
    ["Auto de infração (AIT)", multa.ait],
    ["Data e horário da infração", `${dataBR(multa.dataInfracao)}${multa.horaInfracao ? " às " + multa.horaInfracao : ""}`],
    ["Código da infração", [multa.codigo, multa.descricao].filter(Boolean).join(" — ")],
    ["Pontuação / gravidade",
      [multa.pontos !== "" && multa.pontos != null ? multa.pontos + " pontos" : "", multa.gravidade]
        .filter(Boolean).join(" · ")],
    ["Órgão autuador", multa.orgao],
    ["Local da infração", [multa.local, multa.municipio].filter(Boolean).join(" — ")],
    ["Velocidade medida / regulamentada / considerada",
      [multa.medicao, multa.limite, multa.considerado].some((v) => String(v ?? "").trim())
        ? `${multa.medicao || "—"} / ${multa.limite || "—"} / ${multa.considerado || "—"} km/h`
        : "Não aplicável"],
    ["Valor da multa", moeda(multa.valor)],
  ];
  if (comPrazo) {
    linhas.push(["Data limite para apresentação do condutor", dataBR(multa.prazo)]);
    linhas.push(["Protocolo", multa.protocolo]);
  }
  return tabela("Dados da multa", linhas);
}

function documento(titulo, corpo, d, multa, assinaturas) {
  const hoje = new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
  const cidade = String(multa?.municipio || "").split(/[-/]/)[0].trim() || "São Paulo";
  const blocoAssinaturas = assinaturas || `<div class="assinaturas">
  <div class="linha">${esc(d.nome)}<br>Matrícula ${esc(d.matricula)} · Condutor</div>
  <div class="linha">Gestão de Frotas / RH<br>EIXO SP</div>
</div>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>${esc(titulo)}</title>
<style>
  @page { size: A4; margin: 2cm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 13px; line-height: 1.55; }
  header { border-bottom: 3px solid #0b3d91; padding-bottom: 10px; margin-bottom: 18px; }
  header b { color: #0b3d91; font-size: 18px; letter-spacing: .5px; }
  header span { display: block; color: #444; font-size: 12px; }
  h1 { font-size: 16px; text-align: center; text-transform: uppercase; margin: 18px 0 6px; }
  h2 { font-size: 13px; text-transform: uppercase; color: #0b3d91; margin: 18px 0 6px; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0 12px; }
  td { border: 1px solid #bbb; padding: 6px 8px; }
  td.k { width: 42%; background: #eef3fb; font-weight: bold; }
  .check { margin: 4px 0; }
  .assinaturas { margin-top: 56px; display: grid; grid-template-columns: 1fr 1fr; gap: 40px; }
  .linha { border-top: 1px solid #111; padding-top: 6px; text-align: center; }
  .rodape { margin-top: 36px; color: #555; font-size: 11px; }
</style></head><body>
<header><b>EIXO SP</b><span>Gestão de Frotas · Farol das Metas</span></header>
<h1>${esc(titulo)}</h1>
${corpo}
<p>${esc(cidade)}, ${esc(hoje)}.</p>
${blocoAssinaturas}
<p class="rodape">Documento gerado automaticamente pelo Farol das Metas a partir do cadastro do condutor e dos dados da infração. Após a assinatura, anexar a via assinada no processo da multa.</p>
<script>window.onload = () => setTimeout(() => window.print(), 300);</script>
</body></html>`;
}

export function termoDescontoHtml(multa, condutor) {
  const d = dadosCondutor(condutor, multa);
  const v = valores(multa);
  const corpo = `
  ${tabelaFuncionario(multa, d)}
  ${tabelaMulta(multa)}
  ${tabela("Dados do desconto", [
    ["Valor com desconto", moeda(v.comDesconto)],
    ["Taxa administrativa", moeda(v.taxa)],
    ["Juros", moeda(v.juros)],
    ["Valor total", moeda(v.total)],
    ["Valor total do funcionário", moeda(v.totalFuncionario)],
    ["Quantidade de parcelas", v.parcelas > 1 ? `${v.parcelas}x` : "Parcela única"],
    ["Valor da parcela", moeda(v.valorParcela)],
    ["Protocolo", multa.protocolo],
  ])}
  <h2>Declaração</h2>
  <p>Eu, <b>${esc(d.nome)}</b>, matrícula <b>${esc(d.matricula)}</b>, declaro que conduzia o
  veículo de placa <b>${esc(multa.placa || "—")}</b> no momento da infração acima e
  <b>autorizo a EIXO SP a descontar em folha de pagamento</b> o valor total de
  <b>${moeda(v.totalFuncionario)}</b>${v.parcelas > 1 ? ` em ${v.parcelas} parcelas mensais de ${moeda(v.valorParcela)}` : " em parcela única"},
  bem como eventuais taxas administrativas, juros e atualizações decorrentes desta infração,
  até a quitação integral do débito.</p>
  <p>Autorizo ainda a apresentação dos meus dados como condutor infrator ao órgão autuador,
  para a <b>transferência da pontuação</b> correspondente para a minha CNH, nos termos do
  Código de Trânsito Brasileiro.</p>
  <p>Declaro que as informações acima são verdadeiras e que recebi cópia da notificação da infração.</p>`;
  return documento("Autorização de desconto de multa", corpo, d, multa);
}

export function termoRecusaNicHtml(multa, condutor) {
  const d = dadosCondutor(condutor, multa);
  const v = valores(multa);
  const valorNic = numero(multa.valorNic) || v.valor;
  const total = v.valor + valorNic;
  const corpo = `
  <h2>Protocolo de recebimento das notificações de multa</h2>
  <p>Eu, <b>${esc(d.nome)}</b>, matrícula <b>${esc(d.matricula)}</b>, CPF <b>${esc(d.cpf)}</b>,
  CNH nº <b>${esc(d.cnh)}</b> categoria <b>${esc(d.categoria)}</b> (validade ${esc(d.validadeCnh)}),
  declaro ter recebido da EIXO SP os documentos abaixo, referentes à infração identificada
  neste termo, ciente do prazo legal para apresentação do condutor previsto no
  <b>art. 257 do Código de Trânsito Brasileiro</b>:</p>
  <p class="check">☐ Notificação de autuação da infração de trânsito</p>
  <p class="check">☐ Formulário de apresentação do condutor infrator</p>
  ${tabelaFuncionario(multa, d)}
  ${tabelaMulta(multa, { comPrazo: true })}
  <h2>Declaração de recusa</h2>
  <p>Declaro que <b>não autorizo a minha apresentação como condutor infrator</b> perante o órgão
  autuador referente à infração acima, ciente de que, em razão da não identificação do condutor,
  a pontuação não será registrada na minha CNH e será aplicada à empresa a <b>multa por não
  identificação do condutor (NIC)</b>, prevista no art. 257, § 8º, do Código de Trânsito Brasileiro.</p>
  <p>Em contrapartida, <b>aceito e autorizo o desconto em folha de pagamento</b> do valor total
  de <b>${moeda(total)}</b>, correspondente à multa original de ${moeda(v.valor)} acrescida
  da NIC estimada de ${moeda(valorNic)}${v.parcelas > 1 ? `, em ${v.parcelas} parcelas mensais` : ""},
  bem como de eventuais taxas administrativas, juros e atualizações, até a quitação integral.</p>
  <p>Estou ciente de que esta recusa é definitiva para esta infração, de que a empresa não
  apresentará meus dados ao órgão autuador e de que eventuais consequências administrativas
  internas seguem as normas da EIXO SP.</p>`;
  const assinaturas = `<div class="assinaturas">
  <div class="linha">${esc(d.nome)}<br>Matrícula ${esc(d.matricula)} · Colaborador</div>
  <div class="linha">Responsável pela entrega<br>EIXO SP · Gestão de Frotas</div>
  <div class="linha">Testemunha<br>Nome / CPF: ______________________</div>
  <div class="linha">Testemunha<br>Nome / CPF: ______________________</div>
</div>`;
  return documento("Termo de recusa apresentação condutor", corpo, d, multa, assinaturas);
}

export function abrirTermo(html) {
  const janela = window.open("", "_blank");
  if (!janela) return false;
  janela.document.open();
  janela.document.write(html);
  janela.document.close();
  return true;
}
