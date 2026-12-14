// Travas de cadastro do condutor e média de consumo do veículo.
//
// Cadastro completo é pré-requisito para o condutor pegar carro (aprovar
// reserva): celular, gestor imediato, CPF, RG, número/categoria/validade da
// CNH, iButton e os quatro documentos conferidos como "Regular" — CNH,
// extrato de pontuação, termo de uso do iButton (telemetria) e termo de uso
// e guarda do veículo. Pontuação ativa >= 40 ou CNH suspensa/impedida
// bloqueia: é o limite em que o condutor perde a carteira.

export const LIMITE_PONTOS_CNH = 40;

const DOCUMENTOS_OBRIGATORIOS = [
  ["cnh", "CNH em anexo"],
  ["extrato_pontuacao", "Extrato de pontuação da CNH em anexo"],
  ["termo_boton", "Termo de uso do iButton (telemetria) assinado"],
  ["termo_veiculo", "Termo de uso e guarda do veículo assinado"],
];

const CAMPOS_OBRIGATORIOS = [
  ["Telefone", "Celular não cadastrado"],
  ["Responsável Imediato", "Gestor imediato não cadastrado"],
  ["CPF", "CPF não cadastrado"],
  ["RG", "RG não cadastrado"],
  ["Número CNH", "Número da CNH não cadastrado"],
  ["Categoria CNH", "Categoria da CNH não cadastrada"],
  ["Número Ibutton", "iButton não cadastrado — todos os condutores têm que ter iButton"],
];

const vazio = (valor) => valor === null || valor === undefined || String(valor).trim() === "";

// Aceita yyyy-mm-dd, dd/mm/yyyy e Timestamp/Date. Retorna Date ou null.
function parseData(valor) {
  if (!valor) return null;
  if (valor?.toDate) return valor.toDate();
  const texto = String(valor).trim();
  let match = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto);
  if (match) {
    const data = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(data.getTime()) ? null : data;
  }
  match = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(texto);
  if (match) {
    const data = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
    return Number.isNaN(data.getTime()) ? null : data;
  }
  const data = new Date(texto);
  return Number.isNaN(data.getTime()) ? null : data;
}

// Pontuação ativa da CNH: campo da frota tem prioridade; cai para a
// consulta quando o primeiro não foi preenchido. null = sem dado.
export function pontuacaoCnh(condutor) {
  if (!condutor) return null;
  for (const campo of ["Total Pontuação Ativa CNH Frota", "Consulta CNH Pontuação Ativa"]) {
    const valor = condutor[campo];
    if (!vazio(valor)) {
      const numero = Number(String(valor).replace(",", "."));
      if (Number.isFinite(numero)) return numero;
    }
  }
  return null;
}

const sim = (valor) => String(valor || "").trim().toUpperCase() === "SIM";


export function normalizarCodigoIbutton(codigo) {
  return String(codigo ?? "").trim().toUpperCase().replace(/\s+/g, "");
}

function millis(valor) {
  if (!valor) return 0;
  if (typeof valor === "number") return valor;
  if (valor.toDate) return valor.toDate().getTime();
  const t = new Date(valor).getTime();
  return Number.isFinite(t) ? t : 0;
}

// Termo do iButton desatualizado: o código atual difere do código do
// termo conferido Regular (termoBotonIbuttonCodigo gravado na
// conferência web, ou ibuttonCodigo do documento). Termo antigo sem
// código registrado só vira pendência se o iButton foi alterado depois
// da conferência (marcador ibuttonAlteradoEm) — quem já estava regular
// não é travado retroativamente.
export function termoBotonDesatualizado(condutor, documentos) {
  const codigoAtual = normalizarCodigoIbutton(condutor?.["Número Ibutton"]);
  const doTipo = (documentos || [])
    .filter((d) => d.tipo === "termo_boton")
    .sort((a, b) => Number(b.criadoEmLocal || 0) - Number(a.criadoEmLocal || 0));
  const regular = doTipo.find((d) => d.status === "Regular");
  if (!codigoAtual || !regular) return { desatualizado: false, codigoAtual, codigoTermo: "" };
  const codigoTermo = normalizarCodigoIbutton(
    condutor?.termoBotonIbuttonCodigo || regular.ibuttonCodigo
  );
  if (codigoTermo) {
    return { desatualizado: codigoTermo !== codigoAtual, codigoAtual, codigoTermo };
  }
  const alteradoEm = millis(condutor?.ibuttonAlteradoEm);
  const conferidoEm = millis(regular.conferidoEm) || Number(regular.criadoEmLocal || 0);
  return {
    desatualizado: alteradoEm > 0 && alteradoEm > conferidoEm,
    codigoAtual,
    codigoTermo: "",
  };
}

// Lista de pendências do cadastro (vazia = completo e liberado).
// documentos: array de condutores/{id}/documentos ({tipo, status, criadoEmLocal}).
export function pendenciasCadastro(condutor, documentos) {
  const pendencias = [];
  if (!condutor) return ["Cadastro do condutor não encontrado na web"];

  for (const [campo, rotulo] of CAMPOS_OBRIGATORIOS) {
    if (vazio(condutor[campo])) pendencias.push(rotulo);
  }

  const validade = parseData(condutor["Validade CNH"]);
  if (vazio(condutor["Validade CNH"])) {
    pendencias.push("Data de vencimento da CNH não cadastrada");
  } else if (!validade) {
    pendencias.push("Data de vencimento da CNH inválida no cadastro");
  } else {
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    if (validade < hoje) {
      pendencias.push(
        `CNH vencida em ${validade.toLocaleDateString("pt-BR")} — renovar antes de pegar carro`,
      );
    }
  }

  const lista = Array.isArray(documentos) ? documentos : [];
  for (const [tipo, rotulo] of DOCUMENTOS_OBRIGATORIOS) {
    const doTipo = lista
      .filter((doc) => doc?.tipo === tipo)
      .sort((a, b) => Number(b.criadoEmLocal || 0) - Number(a.criadoEmLocal || 0));
    const atual = doTipo[0];
    if (!atual) pendencias.push(`${rotulo}: não enviado`);
    else if (atual.status === "Aguardando conferência")
      pendencias.push(`${rotulo}: aguardando conferência do gestor`);
    else if (atual.status !== "Regular")
      pendencias.push(`${rotulo}: ${String(atual.status || "pendente").toLowerCase()}, enviar novamente`);
    else if (tipo === "termo_boton") {
      const termo = termoBotonDesatualizado(condutor, lista);
      if (termo.desatualizado) {
        pendencias.push(
          `Termo do iButton desatualizado — assine o novo termo com o código ${termo.codigoAtual}`,
        );
      }
    }
  }

  const pontos = pontuacaoCnh(condutor);
  if (pontos !== null && pontos >= LIMITE_PONTOS_CNH) {
    pendencias.push(
      `Pontuação CNH em ${pontos} pontos — risco de perder a carteira (limite ${LIMITE_PONTOS_CNH})`,
    );
  }
  if (sim(condutor["Consulta CNH Suspensa"])) {
    pendencias.push("CNH suspensa na consulta — condutor impedido de dirigir");
  }
  if (sim(condutor["Consulta CNH Impedimento"])) {
    pendencias.push("Impedimento na CNH na consulta — condutor impedido de dirigir");
  }

  return pendencias;
}

// Média de consumo por veículo a partir dos abastecimentos do app.
// Ordena por hodômetro; cada trecho entre abastecimentos consecutivos rende
// km/l = (km atual - km anterior) / litros do abastecimento atual (o
// combustível que repõe o trecho rodado). Retorna por placa:
// { placa, registros, kmRodados, litros, mediaKmL, ultimoKm,
//   trechos: [{ id, kmL, kmRodados, litros }] }
// mediaKmL é null sem trecho válido (menos de 2 registros ou delta/litros
// inválidos) — a tela mostra "sem dados suficientes", nunca estima.
export function mediaConsumo(abastecimentos) {
  const porPlaca = new Map();
  for (const item of Array.isArray(abastecimentos) ? abastecimentos : []) {
    const placa = String(item?.placa || "").trim().toUpperCase();
    const hodometro = Number(item?.hodometro);
    if (!placa || !Number.isFinite(hodometro) || item?.status === "Reprovado") continue;
    if (!porPlaca.has(placa)) porPlaca.set(placa, []);
    porPlaca.get(placa).push({ ...item, placa, hodometro, litros: Number(item.litros) });
  }

  return [...porPlaca.values()]
    .map((registros) => {
      const ordenados = registros.sort((a, b) => a.hodometro - b.hodometro);
      const trechos = [];
      for (let i = 1; i < ordenados.length; i += 1) {
        const kmRodados = ordenados[i].hodometro - ordenados[i - 1].hodometro;
        const litros = ordenados[i].litros;
        if (kmRodados > 0 && Number.isFinite(litros) && litros > 0) {
          trechos.push({ id: ordenados[i].id, kmL: kmRodados / litros, kmRodados, litros });
        }
      }
      const kmRodados = trechos.reduce((soma, trecho) => soma + trecho.kmRodados, 0);
      const litros = trechos.reduce((soma, trecho) => soma + trecho.litros, 0);
      return {
        placa: ordenados[0].placa,
        registros: ordenados.length,
        kmRodados,
        litros,
        mediaKmL: litros > 0 ? kmRodados / litros : null,
        ultimoKm: ordenados[ordenados.length - 1].hodometro,
        trechos,
      };
    })
    .sort((a, b) => a.placa.localeCompare(b.placa));
}
