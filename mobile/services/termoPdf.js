// Gerador de PDF dos termos (Boton/iButton e uso/guarda de veículo) em
// JS puro — sem biblioteca nova (não há jspdf/expo-print no app).
// PDF A4 multipágina, Helvetica/Helvetica-Bold com WinAnsiEncoding
// (acentos pt-BR: ç, ã, é, º, ª...), quebra de linha por largura
// estimada da fonte, tabela simples de dados e linha de assinatura
// em branco: o condutor baixa o PDF, assina a caneta ou com
// assinatura gov.br/digital e sobe o arquivo assinado pelo app.
// Nada de assinatura desenhada na tela (sem validade jurídica).
// Cabeçalho com o logo EIXO (JPEG embutido em base64, XObject
// DCTDecode) e faixa amarela: logo grande na 1ª página, menor nas
// seguintes.
//
// Os textos jurídicos abaixo são os dos arquivos oficiais enviados pela
// empresa (TERMO_DE_RESPONSABILIDADE_BOTON_-_TELEMETRIA.docx e
// Termo_de_Responsabilidade_de_uso_e_guarda_de_ve_culo.DOCX), sem
// alteração de cláusulas — só os campos em branco são preenchidos com
// os dados do cadastro. No DOCX do veículo, os blocos "Dados do
// Veículo" e "Condições Específicas" vinham duplicados e colados no
// mesmo parágrafo (artefato da tabela); aqui entram uma vez cada.

import { LOGO_EIXO_JPEG } from "../assets/logoEixoJpeg.js";

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

export const CATEGORIAS_VEICULO_TERMO = [
  ["beneficios", "Benefícios (Presidente/Diretores)"],
  ["uso_eventual_pool", "Uso Eventual (Pool)"],
  ["uso_dedicado", "Uso Dedicado"],
  ["operacionais", "Veículos Operacionais"],
];

// Código do iButton como gravado no termo/cadastro: maiúsculas, sem
// espaços nas pontas (ex.: TKUA).
export function normalizarCodigoIbutton(codigo) {
  return String(codigo ?? "").trim().toUpperCase().replace(/\s+/g, "");
}

export function validarCodigoIbutton(codigo) {
  const limpo = normalizarCodigoIbutton(codigo);
  if (!limpo) return "Informe o código do seu iButton (ex.: TKUA).";
  if (limpo.length > 20) return "Código do iButton muito longo (máx. 20 caracteres).";
  if (!/^[A-Z0-9-]+$/.test(limpo)) {
    return "Código do iButton inválido: use letras, números e hífen (ex.: TKUA).";
  }
  return "";
}

function campo(valor, tamanho = 24) {
  const texto = String(valor ?? "").trim();
  return texto || "_".repeat(tamanho);
}

function dataExtenso(data) {
  const d = data instanceof Date && !Number.isNaN(data.getTime()) ? data : new Date();
  return { dia: d.getDate(), mes: MESES[d.getMonth()], ano: d.getFullYear(), data: d };
}

function dataHoraBR(data) {
  const d = data instanceof Date && !Number.isNaN(data.getTime()) ? data : new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} às ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---------- Blocos dos termos (texto integral dos DOCX oficiais) ----------

// Modelo em branco (preencher à mão): mesmo texto integral e logo,
// mas nenhum dado pessoal — todos os campos viram linhas em branco,
// inclusive cidade/data e nome sob a assinatura.
function dadosEfetivos(dados) {
  if (!dados.modeloManual) return dados;
  return { modeloManual: true, geradoEm: dados.geradoEm };
}

function linhaCidadeData(dados) {
  if (dados.modeloManual) {
    return `${campo("", 22)}, ${campo("", 4)} de ${campo("", 18)} de ${campo("", 6)}.`;
  }
  const { dia, mes, ano } = dataExtenso(dados.data);
  return `${campo(dados.cidade, 22)}, ${dia} de ${mes} de ${ano}.`;
}

export function blocosTermoBoton(dadosBrutos = {}) {
  const dados = dadosEfetivos(dadosBrutos);
  return [
    { tipo: "titulo", texto: "TERMO DE RESPONSABILIDADE DE USO E GUARDA DE IDENTIFICADOR (BOTON) TELEMETRIA" },
    {
      tipo: "paragrafo",
      texto:
        `Eu, ${campo(dados.nome, 42)}, portador (a) do RG nº: ${campo(dados.rg, 16)}, ` +
        `inscrito (a) no CPF sob o nº: ${campo(dados.cpf, 20)}, declaro para os devidos fins que ` +
        `recebi de forma gratuita o boton número ${campo(normalizarCodigoIbutton(dados.ibuttonCodigo), 16)}, ` +
        "para identificação no sistema de telemetria. Declaro também que tenho ciência que sempre " +
        "que utilizar o veículo da frota tenho a responsabilidade de me identificar conforme " +
        "política de frotas vigente, manifesto ainda que tenho conhecimento que o uso boton é " +
        "pessoal e intransferível.",
    },
    {
      tipo: "paragrafo",
      texto:
        "Afirmo estar ciente que o veículo possui dispositivo de rastreamento e que os dados " +
        "coletados deste equipamento poderão ser utilizados para validar as informações prestadas " +
        "sobre a execução do plano de serviço, bem como para localização irrestrita do veículo, " +
        "aferição da velocidade desenvolvida, utilização judicial e extrajudicial e outros.",
    },
    {
      tipo: "paragrafo",
      texto:
        "Declaro que na perda do dispositivo, autorizo, o desconto nos meios oficiais da companhia " +
        "o desconto para aquisição de um novo boton conforme contrato vigente.",
    },
    {
      tipo: "paragrafo",
      texto: "Por fim, me comprometo a devolver o dispositivo ao meu gestor imediato no caso de saída da empresa.",
    },
    { tipo: "espaco" },
    { tipo: "paragrafo", texto: linhaCidadeData(dados) },
    { tipo: "espaco" },
    {
      tipo: "assinatura",
      nome: dados.nome,
      rotulo: "MOTORISTA",
      matricula: dados.matricula,
    },
  ];
}

const ITENS_VEICULO_1 = [
  "Utilizar o veículo de acordo com Instrução Normativa IN.TRP.009 que estabelece as diretrizes para utilização dos veículos da frota, no âmbito das Concessionárias e da IBH Serviços.",
  "Torna-se responsável pela guarda, zelo, conservação, passageiros, cargas e cuidado dos referidos bens como se seus fossem, bem como se obriga a responder pela sua posse perante quaisquer pessoas ou órgãos e autarquias públicas, especialmente no caso de multas, sinistros e/ou avarias oriundas de sua utilização, não devendo emprestá-los ou cedê-los a terceiros, sendo responsável civil e penalmente por danos causados aos bens ou a terceiros em decorrência de sua utilização inadequada.",
  "Compromete-se a dirigir com prudência, perícia e a não agir com negligência, observando e cumprindo rigorosamente a legislação de trânsito e as normas internas da empresa, mantendo o veículo limpo, em plenas condições de uso e;",
  "Possuir Carteira Nacional de Habilitação (CNH) válida e compatível com a categoria do veículo e manter-me apto(a) para a condução.",
  "Disponibilizar o veículo com o tanque cheio e nas mesmas condições que foram entregues, conforme instruções da empresa.;",
  "Arcar com os custos com multas e manutenções por mau uso desde que comprovado sua responsabilidade.",
  "Compromete-se a utilizar os veículos da frota de forma restrita às situações profissionais, sendo vedada a utilização para quaisquer outros fins, inclusive particulares/pessoais, exceto nos casos previamente autorizados pela Instrução Normativa acima mencionada.",
  "Informar ao setor de frotas sobre qualquer transferência de setor ou baixa ocorrida com os bens, além de responder direta e exclusivamente pelo extravio dos bens ou qualquer dano a eles ocorridos, sob pena de lhe serem aplicadas as sanções civis e penais competentes.",
  "Não fumar, consumir alimentos ou bebidas no interior do veículo, mantendo-o sempre limpo e organizado.",
  "Não conduzir o veículo sob efeito de álcool, drogas ou medicamentos que possam comprometer a capacidade de direção, sob pena de aplicação das penalidades cabíveis, incluindo a rescisão do contrato de trabalho por justa causa (Art. 482 da CLT).",
  "Comunicar ao RH/SSO qualquer alteração em meu estado de saúde, uso de medicamentos ou impedimentos que possam afetar minha capacidade de condução segura do veículo.",
  "O veículo possui sistema de telemetria e/ou filmagem para monitoramento de sua utilização, segurança e desempenho, e que os dados coletados poderão ser utilizados para fins de gestão de frota, segurança e apuração de responsabilidades.",
  "Autorizar o tratamento de dados pessoais, incluindo dados de localização e desempenho do veículo, em conformidade com a Lei Geral de Proteção de Dados (LGPD), para os fins específicos de gestão de frota e segurança.",
  "Estar ciente de que a inobservância das normas da IN.TRP.009 e deste Termo de Responsabilidade poderá acarretar penalidades administrativas, disciplinares e/ou judiciais, incluindo advertência, suspensão, rescisão do contrato de trabalho por justa causa e responsabilidade civil e criminal pelos danos causados.",
];

const ITENS_VEICULO_ABASTECIMENTO = [
  "Utilizar exclusivamente o cartão de abastecimento fornecido pela empresa para o veículo designado e apenas para os serviços autorizados pela empresa (consulte o setor de frotas).",
  "Registrar corretamente a quilometragem do veículo a cada abastecimento.",
  "Conferir o cupom fiscal do abastecimento, verificando se os dados (placa, data, hora, valor, tipo de combustível) estão corretos e guardá-lo para eventual conferência. Caso as informações impressas no cupom estejam divergentes, deverei solicitar imediatamente o cancelamento da transação e a realização de uma nova transação com os dados corretos.",
  "Não compartilhar meu login e senha do sistema de abastecimento com terceiros, sendo o uso intransferível.",
  "Não é permitida em hipótese alguma a retenção do cartão pelo posto nos casos de cartão de abastecimento, salvo mediante a autorização da equipe de frotas. Reportar imediatamente qualquer problema com o cartão ou sistema de abastecimento à área de Frotas.",
  "Os dados inseridos no sistema serão registrados em tempo real e serão avaliados pelo Setor de Frotas e que o cartão de abastecimento é vinculado a um veículo específico, qualquer utilização indevida será caracterizada como tentativa de fraude, sujeita às penalidades e providências cabíveis.",
];

const ITENS_VEICULO_CATEGORIA = [
  ["beneficios", "Para veículos da categoria Benefícios (Presidente/Diretores): O veículo é concedido como benefício do cargo, permitindo uso estendido, incluindo deslocamentos para refeições fora da sede da empresa e pernoite na residência do colaborador, sem necessidade de autorização prévia para cada pernoite."],
  ["uso_eventual_pool", "Para veículos da categoria Uso Eventual (Pool): O uso é ocasional e mediante reserva via sistema, com período máximo de 2 (dois) dias consecutivos. O veículo deve ser devolvido abastecido e limpo. É obrigatória a realização de checklist diário na retirada e entrega do veículo. Todos os pertences pessoais devem ser retirados do veículo ao final do uso."],
  ["uso_dedicado", "Para veículos da categoria Uso Dedicado: O uso é integral para as atividades laborais. O pernoite do veículo na residência do colaborador é autorizado, mediante aprovação prévia da Diretoria. É obrigatória a realização de checklist a cada 15 (quinze) dias para verificação das condições do veículo. No período de férias o carro deverá permanecer nas dependências da empresa."],
  ["operacionais", "Para veículos da categoria Veículos Operacionais: O uso é integral em campo para as atividades operacionais. O pernoite do veículo deve ocorrer em estabelecimentos da empresa ou locais previamente autorizados pela gestão. É obrigatória a realização de checklist diário ou a cada troca de turno. Qualquer desvio ou ocorrência deve ser reportado imediatamente ao Centro de Controle Operacional (CCO)."],
];

export function blocosTermoVeiculo(dadosBrutos = {}) {
  const dados = dadosEfetivos(dadosBrutos);
  const categoria = dados.categoriaVeiculo || "";
  const semVeiculoFisico = !dados.modeloManual && !!dadosBrutos.semVeiculoFisico;
  return [
    { tipo: "titulo", texto: "TERMO DE RESPONSABILIDADE" },
    { tipo: "subtitulo", texto: "USO E GUARDA DE VEÍCULOS" },
    {
      tipo: "paragrafo",
      texto:
        `Eu, ${campo(dados.nome, 42)}, devidamente contratado(a) pela EIXO-SP CONCESSIONÁRIA DE ` +
        `RODOVIAS S.A., para exercício da função de ${campo(dados.funcao, 30)}, devidamente ` +
        `registrado(a) sob a matricula n.º ${campo(dados.matricula, 16)}, portador(a) da cédula de ` +
        `identidade RG n.º ${campo(dados.rg, 20)}, inscrito(a) no CPF/MF sob n.º ${campo(dados.cpf, 24)}, ` +
        `residente e domiciliado(a) ${campo(dados.endereco, 48)}, firmo o presente termo de ` +
        "responsabilidade, na qualidade de depositário(a), nos termos do artigo 627 e seguintes do " +
        "Código Civil Brasileiro (Lei n.º 10.406/2002), dos bens relacionados no Anexo que faz parte " +
        "integrante deste instrumento, o qual encontra-se devidamente rubricado.",
    },
    { tipo: "paragrafo", texto: "Declara, para todos os fins de direito, estar ciente e responsável por:" },
    ...ITENS_VEICULO_1.map((texto) => ({ tipo: "item", texto })),
    { tipo: "paragrafo", texto: "Em relação ao sistema de abastecimento, declaro-me ciente e responsável por:" },
    ...ITENS_VEICULO_ABASTECIMENTO.map((texto) => ({ tipo: "item", texto })),
    { tipo: "paragrafo", texto: "Procedimentos adicionais específicos à categoria do veículo:" },
    ...ITENS_VEICULO_CATEGORIA.map(([chave, texto]) => ({
      tipo: "item",
      texto: `(${categoria === chave ? " X " : "____"}) ${texto}`,
    })),
    semVeiculoFisico
      ? {
          // Nem todos têm veículo físico designado: dispensa placa,
          // marca, modelo e centro de custo no termo.
          tipo: "dados",
          titulo: "Dados do Veículo:",
          linhas: [["Situação", "Não se aplica — sem veículo físico designado no momento"]],
        }
      : {
          tipo: "dados",
          titulo: "Dados do Veículo:",
          linhas: [
            ["Marca", campo(dados.marca, 18)],
            ["Modelo", campo(dados.modelo, 24)],
            ["Placa", campo(dados.placa, 18)],
            ["Centro de Custo", campo(dados.centroCusto, 18)],
          ],
        },
    {
      tipo: "paragrafo",
      texto:
        "Condições Específicas (quando aplicável): Os benefícios concedidos pela empresa, além " +
        "daqueles expressamente previstos na proposta de trabalho aceita pelo Colaborador e " +
        "integrada ao contrato de trabalho, constituem mera liberalidade da empregadora, não " +
        "integrando o salário para qualquer fim, sem gerar reflexos em verbas como aviso prévio, " +
        "13º salário, férias + 1/3, FGTS ou outras trabalhistas/previdenciárias; sua cessação, " +
        "alteração ou suspensão, a qualquer tempo e por qualquer motivo, não enseja indenização, " +
        "compensação ou direito adquirido, ressalvados os benefícios da proposta aceita.",
    },
    {
      tipo: "paragrafo",
      texto:
        "O Colaborador declara ciência e anuência plena, isentando a Concessionária de " +
        "responsabilidade por uso indevido. Este termo integra o contrato de trabalho.",
    },
    { tipo: "espaco" },
    { tipo: "paragrafo", texto: linhaCidadeData(dados) },
    { tipo: "espaco" },
    {
      tipo: "assinatura",
      nome: dados.nome,
      rotulo: "(PREENCHA SEU NOME)",
      matricula: dados.matricula,
    },
    { tipo: "espaco" },
    {
      tipo: "assinatura",
      nome: "",
      rotulo: "CONCESSIONÁRIA DE RODOVIAS EIXO-SP S.A.",
    },
  ];
}

// ---------- Motor PDF (JS puro) ----------

const PAGINA = { largura: 595.28, altura: 841.89, margem: 56, base: 64 };
const LARGURA_TEXTO = PAGINA.largura - PAGINA.margem * 2;

// Larguras aproximadas da Helvetica (unidades/1000) para quebra de linha.
function larguraCaractere(c) {
  if (c === " ") return 278;
  if ("ilj.,:;|'!".includes(c)) return 278;
  if ("ftr()[]-".includes(c)) return 333;
  if ("mwMW".includes(c)) return 889;
  if (c >= "A" && c <= "Z") return 667;
  if (c >= "0" && c <= "9") return 556;
  if (c === "_") return 556;
  return 556;
}

function larguraTexto(texto, tamanho, negrito) {
  let total = 0;
  for (const c of String(texto)) total += larguraCaractere(c);
  return (total / 1000) * tamanho * (negrito ? 1.04 : 1);
}

function quebrarLinhas(texto, tamanho, larguraMax, negrito = false) {
  const palavras = String(texto).split(/\s+/).filter(Boolean);
  const linhas = [];
  let atual = "";
  for (const palavra of palavras) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (atual && larguraTexto(tentativa, tamanho, negrito) > larguraMax) {
      linhas.push(atual);
      atual = palavra;
    } else {
      atual = tentativa;
    }
    // Palavra maior que a linha (ex.: campo em branco longo): corta.
    while (larguraTexto(atual, tamanho, negrito) > larguraMax && atual.length > 1) {
      let corte = atual.length - 1;
      while (corte > 1 && larguraTexto(atual.slice(0, corte), tamanho, negrito) > larguraMax) corte -= 1;
      linhas.push(atual.slice(0, corte));
      atual = atual.slice(corte);
    }
  }
  if (atual) linhas.push(atual);
  return linhas.length ? linhas : [""];
}

// WinAnsiEncoding: latin-1 cobre o pt-BR; especiais mapeados à mão.
const WINANSI_ESPECIAIS = {
  "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87,
  "‰": 0x89, "‹": 0x8b, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94,
  "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99, "›": 0x9b,
};

function bytesWinAnsi(texto) {
  const bytes = [];
  for (const c of String(texto)) {
    const codigo = c.codePointAt(0);
    if (codigo < 0x80) bytes.push(codigo);
    else if (codigo <= 0xff) bytes.push(codigo);
    else if (WINANSI_ESPECIAIS[c]) bytes.push(WINANSI_ESPECIAIS[c]);
    else bytes.push(0x3f); // "?" para o que a Helvetica/WinAnsi não tem
  }
  return bytes;
}

// Literal PDF "(...)" com escape de parênteses/barra, já em bytes WinAnsi.
function literalPdf(texto) {
  const bytes = [];
  for (const b of bytesWinAnsi(texto)) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) bytes.push(0x5c);
    bytes.push(b);
  }
  return bytes;
}

function bytesAscii(texto) {
  const bytes = [];
  for (let i = 0; i < texto.length; i += 1) bytes.push(texto.charCodeAt(i) & 0xff);
  return bytes;
}

const numero = (n) => {
  const v = Math.round(n * 100) / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, "");
};

// Cores da identidade EIXO (amostradas do logo): azul-marinho e amarelo.
const AZUL_EIXO = [39 / 255, 52 / 255, 152 / 255];
const AMARELO_EIXO = [253 / 255, 217 / 255, 0];
const PROPORCAO_LOGO = LOGO_EIXO_JPEG.altura / LOGO_EIXO_JPEG.largura;

// Cabeçalho de cada página: 1ª página com logo grande centralizado e
// faixa amarela; seguintes com logo menor à esquerda, "EIXO SP ·
// Gestão de Frotas" à direita e faixa amarela fina. Retorna as
// operações e o y onde o conteúdo pode começar (sem sobrepor texto).
function cabecalhoPagina(indice) {
  const operacoes = [];
  if (indice === 0) {
    const larguraLogo = 190;
    const alturaLogo = larguraLogo * PROPORCAO_LOGO;
    const yLogo = PAGINA.altura - 38 - alturaLogo;
    operacoes.push({
      tipo: "imagem",
      x: (PAGINA.largura - larguraLogo) / 2,
      y: yLogo,
      largura: larguraLogo,
      altura: alturaLogo,
    });
    operacoes.push({
      tipo: "retangulo",
      x: PAGINA.margem,
      y: yLogo - 13,
      largura: LARGURA_TEXTO,
      altura: 3,
      cor: AMARELO_EIXO,
    });
    return { operacoes, yInicio: yLogo - 38 };
  }
  const larguraLogo = 104;
  const alturaLogo = larguraLogo * PROPORCAO_LOGO;
  const yLogo = PAGINA.altura - 34 - alturaLogo;
  operacoes.push({
    tipo: "imagem",
    x: PAGINA.margem,
    y: yLogo,
    largura: larguraLogo,
    altura: alturaLogo,
  });
  const rotulo = "EIXO SP · Gestão de Frotas";
  operacoes.push({
    tipo: "texto",
    linha: rotulo,
    tamanho: 8.5,
    negrito: true,
    x: PAGINA.largura - PAGINA.margem - larguraTexto(rotulo, 8.5, true),
    y: yLogo + 7,
    cor: AZUL_EIXO,
  });
  operacoes.push({
    tipo: "retangulo",
    x: PAGINA.margem,
    y: yLogo - 10,
    largura: LARGURA_TEXTO,
    altura: 2,
    cor: AMARELO_EIXO,
  });
  return { operacoes, yInicio: yLogo - 30 };
}

// Layout: transforma blocos em páginas de operações de desenho.
function paginar(blocos, rodapeGeracao) {
  const primeira = cabecalhoPagina(0);
  const paginas = [primeira.operacoes];
  let y = primeira.yInicio;
  const limiteInferior = PAGINA.base + 18;

  function novaPaginaSePreciso(altura) {
    if (y - altura < limiteInferior) {
      const cabecalho = cabecalhoPagina(paginas.length);
      paginas.push(cabecalho.operacoes);
      y = cabecalho.yInicio;
    }
  }
  function texto(linha, { tamanho = 11, negrito = false, x = PAGINA.margem, alturaLinha = 15 } = {}) {
    novaPaginaSePreciso(alturaLinha);
    paginas[paginas.length - 1].push({ tipo: "texto", linha, tamanho, negrito, x, y });
    y -= alturaLinha;
  }
  function paragrafo(conteudo, { tamanho = 11, recuo = 0, marcador = "" } = {}) {
    const largura = LARGURA_TEXTO - recuo;
    const linhas = quebrarLinhas(conteudo, tamanho, largura - (marcador ? 14 : 0));
    linhas.forEach((linha, i) => {
      texto(i === 0 && marcador ? `${marcador} ${linha}` : linha, {
        tamanho,
        x: PAGINA.margem + recuo + (i === 0 || !marcador ? 0 : 14),
        alturaLinha: tamanho * 1.42,
      });
    });
    y -= 5;
  }

  for (const bloco of blocos) {
    if (bloco.tipo === "titulo" || bloco.tipo === "subtitulo") {
      const tamanho = bloco.tipo === "titulo" ? 14 : 12.5;
      for (const linha of quebrarLinhas(bloco.texto, tamanho, LARGURA_TEXTO, true)) {
        const x = (PAGINA.largura - larguraTexto(linha, tamanho, true)) / 2;
        texto(linha, { tamanho, negrito: true, x, alturaLinha: tamanho * 1.35 });
      }
      y -= bloco.tipo === "titulo" ? 4 : 10;
    } else if (bloco.tipo === "paragrafo") {
      paragrafo(bloco.texto);
    } else if (bloco.tipo === "item") {
      paragrafo(bloco.texto, { recuo: 12, marcador: "•" });
    } else if (bloco.tipo === "espaco") {
      y -= 12;
    } else if (bloco.tipo === "dados") {
      novaPaginaSePreciso(24 + bloco.linhas.length * 18);
      texto(bloco.titulo, { tamanho: 11.5, negrito: true, alturaLinha: 18 });
      for (const [rotulo, valor] of bloco.linhas) {
        novaPaginaSePreciso(18);
        const pagina = paginas[paginas.length - 1];
        pagina.push({ tipo: "texto", linha: `${rotulo}:`, tamanho: 11, negrito: true, x: PAGINA.margem, y });
        pagina.push({ tipo: "texto", linha: String(valor), tamanho: 11, negrito: false, x: PAGINA.margem + 130, y });
        pagina.push({
          tipo: "linha",
          x1: PAGINA.margem, y1: y - 4, x2: PAGINA.largura - PAGINA.margem, y2: y - 4, cinza: 0.85,
        });
        y -= 19;
      }
      y -= 6;
    } else if (bloco.tipo === "assinatura") {
      const alturaBloco = 118;
      novaPaginaSePreciso(alturaBloco);
      const pagina = paginas[paginas.length - 1];
      const xLinha = PAGINA.margem + 40;
      const larguraLinha = 300;
      const yLinha = y - 62;
      pagina.push({ tipo: "linha", x1: xLinha, y1: yLinha, x2: xLinha + larguraLinha, y2: yLinha, cinza: 0.2 });
      let yTexto = yLinha - 16;
      const nome = String(bloco.nome || "").trim();
      if (nome) {
        pagina.push({ tipo: "texto", linha: nome, tamanho: 11, negrito: true, x: xLinha, y: yTexto });
        yTexto -= 15;
      }
      pagina.push({ tipo: "texto", linha: bloco.rotulo || "", tamanho: 10.5, negrito: false, x: xLinha, y: yTexto });
      yTexto -= 15;
      y -= alturaBloco;
    }
  }

  // Rodapé de cada página (identificação da geração + paginação).
  paginas.forEach((pagina, i) => {
    if (rodapeGeracao) {
      quebrarLinhas(rodapeGeracao, 8, LARGURA_TEXTO - 90).forEach((linha, indice) => {
        pagina.push({
          tipo: "texto", linha, tamanho: 8, negrito: false,
          x: PAGINA.margem, y: 52 - indice * 11, cinza: 0.45,
        });
      });
    }
    const rotulo = `Página ${i + 1} de ${paginas.length}`;
    pagina.push({
      tipo: "texto",
      linha: rotulo,
      tamanho: 8,
      negrito: false,
      x: PAGINA.largura - PAGINA.margem - larguraTexto(rotulo, 8, false),
      y: 41,
      cinza: 0.45,
    });
  });
  return paginas;
}

function conteudoPagina(operacoes) {
  const partes = [];
  const empurrar = (bytes) => partes.push(...bytes);
  for (const op of operacoes) {
    if (op.tipo === "imagem") {
      empurrar(bytesAscii(
        `q ${numero(op.largura)} 0 0 ${numero(op.altura)} ${numero(op.x)} ${numero(op.y)} cm /Im1 Do Q\n`
      ));
    } else if (op.tipo === "retangulo") {
      const [r, g, b] = op.cor;
      empurrar(bytesAscii(
        `${numero(r)} ${numero(g)} ${numero(b)} rg ${numero(op.x)} ${numero(op.y)} ` +
        `${numero(op.largura)} ${numero(op.altura)} re f\n`
      ));
    } else if (op.tipo === "texto") {
      const cor = op.cor
        ? `${numero(op.cor[0])} ${numero(op.cor[1])} ${numero(op.cor[2])} rg`
        : `${numero(op.cinza ?? 0)} g`;
      empurrar(bytesAscii(`BT /${op.negrito ? "F2" : "F1"} ${numero(op.tamanho)} Tf ${cor} `));
      empurrar(bytesAscii(`1 0 0 1 ${numero(op.x)} ${numero(op.y)} Tm (`));
      empurrar(literalPdf(op.linha));
      empurrar(bytesAscii(") Tj ET\n"));
    } else if (op.tipo === "linha") {
      empurrar(bytesAscii(
        `${numero(op.cinza ?? 0.2)} G 0.7 w ${numero(op.x1)} ${numero(op.y1)} m ${numero(op.x2)} ${numero(op.y2)} l S\n`
      ));
    }
  }
  return new Uint8Array(partes);
}

function montarPdf(paginas) {
  // Objetos: 1 catálogo, 2 páginas, 3 fonte normal, 4 fonte negrito,
  // 5 logo EIXO (JPEG/DCTDecode), depois (página, conteúdo) por página.
  const objetos = [];
  const idsPaginas = paginas.map((_, i) => 6 + i * 2);
  objetos.push(bytesAscii("<< /Type /Catalog /Pages 2 0 R >>"));
  objetos.push(bytesAscii(
    `<< /Type /Pages /Kids [${idsPaginas.map((id) => `${id} 0 R`).join(" ")}] /Count ${paginas.length} >>`
  ));
  objetos.push(bytesAscii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"));
  objetos.push(bytesAscii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"));
  const logo = base64ParaBytes(LOGO_EIXO_JPEG.base64);
  const cabecalhoLogo = bytesAscii(
    `<< /Type /XObject /Subtype /Image /Width ${LOGO_EIXO_JPEG.largura} /Height ${LOGO_EIXO_JPEG.altura} ` +
    `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.length} >>\nstream\n`
  );
  const rodapeLogo = bytesAscii("\nendstream");
  const objetoLogo = new Uint8Array(cabecalhoLogo.length + logo.length + rodapeLogo.length);
  objetoLogo.set(cabecalhoLogo, 0);
  objetoLogo.set(logo, cabecalhoLogo.length);
  objetoLogo.set(rodapeLogo, cabecalhoLogo.length + logo.length);
  objetos.push(objetoLogo);
  paginas.forEach((operacoes, i) => {
    const conteudo = conteudoPagina(operacoes);
    objetos.push(bytesAscii(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${numero(PAGINA.largura)} ${numero(PAGINA.altura)}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im1 5 0 R >> >> /Contents ${7 + i * 2} 0 R >>`
    ));
    const cabecalho = bytesAscii(`<< /Length ${conteudo.length} >>\nstream\n`);
    const rodape = bytesAscii("\nendstream");
    const objeto = new Uint8Array(cabecalho.length + conteudo.length + rodape.length);
    objeto.set(cabecalho, 0);
    objeto.set(conteudo, cabecalho.length);
    objeto.set(rodape, cabecalho.length + conteudo.length);
    objetos.push(objeto);
  });

  const partes = [bytesAscii("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")];
  const deslocamentos = [];
  let tamanho = partes[0].length;
  objetos.forEach((objeto, i) => {
    deslocamentos.push(tamanho);
    const inicio = bytesAscii(`${i + 1} 0 obj\n`);
    const fim = bytesAscii("\nendobj\n");
    partes.push(inicio, objeto, fim);
    tamanho += inicio.length + objeto.length + fim.length;
  });
  const inicioXref = tamanho;
  let xref = `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const deslocamento of deslocamentos) {
    xref += `${String(deslocamento).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`;
  partes.push(bytesAscii(xref));

  const total = partes.reduce((soma, parte) => soma + parte.length, 0);
  const pdf = new Uint8Array(total);
  let posicao = 0;
  for (const parte of partes) {
    pdf.set(parte, posicao);
    posicao += parte.length;
  }
  return pdf;
}

function gerarPdf(blocos, dados) {
  const geradoEm = dados.geradoEm instanceof Date ? dados.geradoEm : new Date();
  const rodape = dados.modeloManual
    ? `Modelo em branco gerado pelo aplicativo em ${dataHoraBR(geradoEm)} — preencha todos os campos à mão, assine a caneta ou com assinatura gov.br/digital e envie o arquivo assinado pelo app.`
    : `Termo gerado pelo aplicativo em ${dataHoraBR(geradoEm)}${dados.matricula ? `, matrícula ${dados.matricula}` : ""} — assine a caneta ou com assinatura gov.br/digital e envie o arquivo assinado pelo app.`;
  return montarPdf(paginar(blocos, rodape));
}

export function gerarPdfTermoBoton(dados = {}) {
  return gerarPdf(blocosTermoBoton(dados), dados);
}

export function gerarPdfTermoVeiculo(dados = {}) {
  return gerarPdf(blocosTermoVeiculo(dados), dados);
}

// Base64 sem Buffer/btoa (não existem no React Native): para gravar o
// PDF no cache com expo-file-system antes de compartilhar/baixar.
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// Decodifica base64 sem Buffer/atob (não existem no React Native):
// usado para embutir o JPEG do logo EIXO no PDF.
export function base64ParaBytes(base64) {
  const limpo = String(base64).replace(/[^A-Za-z0-9+/=]/g, "");
  const bytes = [];
  for (let i = 0; i < limpo.length; i += 4) {
    const a = BASE64.indexOf(limpo[i]);
    const b = BASE64.indexOf(limpo[i + 1]);
    const c = limpo[i + 2] === "=" ? -1 : BASE64.indexOf(limpo[i + 2]);
    const d = limpo[i + 3] === "=" ? -1 : BASE64.indexOf(limpo[i + 3]);
    bytes.push((a << 2) | (b >> 4));
    if (c >= 0) bytes.push(((b & 15) << 4) | (c >> 2));
    if (d >= 0) bytes.push(((c & 3) << 6) | d);
  }
  return new Uint8Array(bytes);
}

export function bytesParaBase64(bytes) {
  let saida = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    saida += BASE64[a >> 2];
    saida += BASE64[((a & 3) << 4) | (b >> 4)];
    saida += i + 1 < bytes.length ? BASE64[((b & 15) << 2) | (c >> 6)] : "=";
    saida += i + 2 < bytes.length ? BASE64[c & 63] : "=";
  }
  return saida;
}
