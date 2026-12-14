// Trava de cadastro completo: condutor só reserva/pega carro com todos os
// dados e anexos obrigatórios conferidos. Mesma regra na web
// (src/utils/cadastroCondutor.js) e nas regras do Firestore (campos do
// cadastro). Pontuação ativa >= 40 = risco de perder a carteira.

export const LIMITE_PONTOS_CNH = 40;

const CAMPOS = [
  ["Telefone", "Celular"],
  ["Responsável Imediato", "Gestor imediato"],
  ["CPF", "CPF"],
  ["RG", "RG"],
  ["Número CNH", "Número da CNH"],
  ["Categoria CNH", "Categoria da CNH"],
  ["Validade CNH", "Data de vencimento da CNH"],
  ["Número Ibutton", "iButton de telemetria"],
];

const DOCUMENTOS = [
  ["cnh", "CNH em anexo conferida"],
  ["extrato_pontuacao", "Extrato de pontuação em anexo conferido"],
  ["termo_boton", "Termo de uso do iButton assinado e conferido"],
  ["termo_veiculo", "Termo de uso e guarda do veículo assinado e conferido"],
];

function vazio(valor) {
  return valor === undefined || valor === null || String(valor).trim() === "";
}

export function pontuacaoCnh(condutor) {
  const bruto =
    condutor?.["Total Pontuação Ativa CNH Frota"] ?? condutor?.["Consulta CNH Pontuação Ativa"];
  if (vazio(bruto)) return null;
  const numero = Number(String(bruto).replace(",", "."));
  return Number.isFinite(numero) ? numero : null;
}

function validadeVencida(valor) {
  const texto = String(valor || "").trim();
  let data = null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto);
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(texto);
  if (iso) data = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  else if (br) data = new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1]));
  if (!data || Number.isNaN(data.getTime())) return true;
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  return data < hoje;
}

export function pendenciasCadastro(condutor, documentos) {
  const pendencias = [];
  if (!condutor) return ["Cadastro do condutor não localizado"];
  for (const [campo, rotulo] of CAMPOS) {
    if (vazio(condutor[campo])) pendencias.push(rotulo);
  }
  if (!vazio(condutor["Validade CNH"]) && validadeVencida(condutor["Validade CNH"])) {
    pendencias.push("CNH vencida ou com validade inválida");
  }
  for (const [tipo, rotulo] of DOCUMENTOS) {
    const doTipo = (documentos || [])
      .filter((d) => d.tipo === tipo)
      .sort((a, b) => Number(b.criadoEmLocal || 0) - Number(a.criadoEmLocal || 0));
    if (!doTipo[0] || doTipo[0].status !== "Regular") pendencias.push(rotulo);
  }
  const pontos = pontuacaoCnh(condutor);
  if (pontos !== null && pontos >= LIMITE_PONTOS_CNH) {
    pendencias.push(
      "Pontuação da CNH em " + pontos + " pontos — risco de perder a carteira (limite " + LIMITE_PONTOS_CNH + ")"
    );
  }
  if (String(condutor["Consulta CNH Suspensa"] || "").toUpperCase() === "SIM") {
    pendencias.push("CNH suspensa na consulta");
  }
  if (String(condutor["Consulta CNH Impedimento"] || "").toUpperCase() === "SIM") {
    pendencias.push("Impedimento na consulta da CNH");
  }
  return pendencias;
}
