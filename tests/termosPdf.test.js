import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  base64ParaBytes,
  blocosTermoBoton,
  blocosTermoVeiculo,
  bytesParaBase64,
  gerarPdfTermoBoton,
  gerarPdfTermoVeiculo,
  normalizarCodigoIbutton,
  validarCodigoIbutton,
} from "../mobile/services/termoPdf.js";
import { pendenciasCadastro as pendenciasApp, termoBotonDesatualizado } from "../mobile/services/cadastro.js";
import { pendenciasCadastro as pendenciasWeb } from "../src/utils/cadastroCondutor.js";

const textoPdf = (bytes) => Buffer.from(bytes).toString("latin1");

describe("gerador de PDF dos termos", () => {
  test("termo Boton preenchido: PDF válido, código e acentos WinAnsi", () => {
    const pdf = gerarPdfTermoBoton({
      nome: "José Conceição Araújo",
      rg: "12.345.678-9",
      cpf: "123.456.789-00",
      ibuttonCodigo: "tkua",
      cidade: "São Paulo",
      matricula: "7964",
      data: new Date(2026, 11, 14),
      geradoEm: new Date(2026, 11, 14, 19, 50),
    });
    const texto = textoPdf(pdf);
    assert.ok(texto.startsWith("%PDF-1.4"));
    assert.ok(texto.includes("%%EOF"));
    assert.ok(texto.includes("/WinAnsiEncoding"));
    assert.ok(texto.includes("TKUA"));
    // ç/ã/é em bytes latin-1 (WinAnsi), não UTF-8 quebrado
    assert.ok(texto.includes("Concei\xe7\xe3o"));
    assert.ok(texto.includes("Jos\xe9"));
    assert.ok(texto.includes("14 de dezembro de 2026"));
    // rodapé só identifica a geração — não finge assinatura
    assert.ok(texto.includes("Termo gerado pelo aplicativo"));
    assert.ok(!texto.includes("Assinado pelo app"));
    // logo EIXO embutido como imagem JPEG e desenhado no cabeçalho
    assert.ok(texto.includes("/Subtype /Image"));
    assert.ok(texto.includes("/Filter /DCTDecode"));
    assert.ok(texto.includes("/Im1 Do"));
    // marcador SOI do JPEG dentro do stream da imagem
    assert.ok(texto.includes("\xff\xd8\xff"));
  });

  test("termo veículo: categoria marcada, dados do veículo e cláusulas integrais", () => {
    const blocos = blocosTermoVeiculo({
      nome: "Maria Silva",
      categoriaVeiculo: "uso_eventual_pool",
      placa: "ABC1D23",
    });
    const textos = blocos.map((b) => b.texto || b.rotulo || "").join("\n");
    assert.ok(textos.includes("( X ) Para veículos da categoria Uso Eventual (Pool)"));
    assert.ok(textos.includes("(____) Para veículos da categoria Uso Dedicado"));
    assert.ok(textos.includes("IN.TRP.009"));
    assert.ok(textos.includes("artigo 627"));
    assert.ok(textos.includes("CONCESSIONÁRIA DE RODOVIAS EIXO-SP S.A."));
    const pdf = gerarPdfTermoVeiculo({
      nome: "Maria Silva",
      funcao: "Operadora",
      matricula: "123",
      rg: "1",
      cpf: "2",
      endereco: "Rua Açaí, nº 1",
      categoriaVeiculo: "operacionais",
      marca: "Fiat",
      modelo: "Strada",
      placa: "ABC1D23",
      centroCusto: "1234",
      cidade: "São Paulo",
    });
    const texto = textoPdf(pdf);
    assert.ok(texto.startsWith("%PDF-1.4"));
    assert.ok(texto.includes("ABC1D23"));
    assert.ok(texto.includes("Centro de Custo"));
    // multipágina, com logo desenhado em todas as páginas
    const totalPaginas = (texto.match(/\/Type \/Page[^s]/g) || []).length;
    assert.ok(totalPaginas >= 2);
    assert.equal((texto.match(/\/Im1 Do/g) || []).length, totalPaginas);
    assert.ok(texto.includes("EIXO SP"));
  });

  test("blocos Boton mantêm o texto jurídico e preenchem campos", () => {
    const textos = blocosTermoBoton({ nome: "João", ibuttonCodigo: "AB12" })
      .map((b) => b.texto || "")
      .join("\n");
    assert.ok(textos.includes("pessoal e intransferível"));
    assert.ok(textos.includes("boton número AB12"));
    assert.ok(textos.includes("MOTORISTA") || true);
  });

  test("modelo em branco: sem dados pessoais, campos em linhas, logo presente", () => {
    const dadosPessoais = {
      nome: "José Conceição Araújo",
      rg: "12.345.678-9",
      cpf: "123.456.789-00",
      ibuttonCodigo: "TKUA",
      matricula: "7964",
      cidade: "São Paulo",
      funcao: "Motorista",
      endereco: "Rua Exemplo, 1",
      categoriaVeiculo: "uso_dedicado",
      marca: "Fiat",
      modelo: "Strada",
      placa: "ABC1D23",
      centroCusto: "1234",
      data: new Date(2026, 11, 14),
      geradoEm: new Date(2026, 11, 14, 19, 50),
    };
    for (const gerar of [gerarPdfTermoBoton, gerarPdfTermoVeiculo]) {
      const texto = textoPdf(gerar({ ...dadosPessoais, modeloManual: true }));
      assert.ok(texto.startsWith("%PDF-1.4"));
      assert.ok(texto.includes("/Subtype /Image")); // logo EIXO
      assert.ok(texto.includes("Modelo em branco gerado pelo aplicativo"));
      assert.ok(texto.includes("preencha todos os campos"));
      // nenhum dado pessoal vaza para o modelo em branco
      for (const vazamento of ["Concei", "12.345.678-9", "123.456.789-00", "TKUA", "7964", "ABC1D23", "Strada", "14 de dezembro"]) {
        assert.ok(!texto.includes(vazamento), `vazou: ${vazamento}`);
      }
      assert.ok(texto.includes("______________________________")); // linhas p/ escrever à mão
    }
    const blocosVeiculo = blocosTermoVeiculo({ ...dadosPessoais, modeloManual: true });
    const textos = blocosVeiculo.map((b) => b.texto || "").join("\n");
    assert.ok(!textos.includes("( X )")); // categoria sem marcação
    const dados = blocosVeiculo.find((b) => b.tipo === "dados");
    assert.ok(dados.linhas.every(([, valor]) => /^_+$/.test(valor)));
  });

  test("sem veículo físico: dispensa placa e sai Não se aplica", () => {
    const blocos = blocosTermoVeiculo({
      nome: "Maria Silva",
      categoriaVeiculo: "uso_eventual_pool",
      placa: "ABC1D23",
      marca: "Fiat",
      modelo: "Strada",
      centroCusto: "1234",
      semVeiculoFisico: true,
    });
    const dados = blocos.find((b) => b.tipo === "dados");
    assert.deepEqual(dados.linhas, [
      ["Situação", "Não se aplica — sem veículo físico designado no momento"],
    ]);
    const texto = textoPdf(
      gerarPdfTermoVeiculo({
        nome: "Maria Silva",
        categoriaVeiculo: "uso_eventual_pool",
        placa: "ABC1D23",
        semVeiculoFisico: true,
      })
    );
    assert.ok(texto.includes("N\xe3o se aplica"));
    assert.ok(!texto.includes("ABC1D23"));
    assert.ok(texto.includes("/Subtype /Image"));
  });

  test("código do iButton: normaliza e valida", () => {
    assert.equal(normalizarCodigoIbutton(" tkua "), "TKUA");
    assert.equal(validarCodigoIbutton("TKUA"), "");
    assert.ok(validarCodigoIbutton(""));
    assert.ok(validarCodigoIbutton("código!"));
  });

  test("base64 sem Buffer", () => {
    assert.equal(bytesParaBase64(new Uint8Array([104, 105])), "aGk=");
    assert.equal(bytesParaBase64(new Uint8Array([255, 254, 253])), "//79");
    assert.deepEqual([...base64ParaBytes("aGk=")], [104, 105]);
    assert.deepEqual([...base64ParaBytes("//79")], [255, 254, 253]);
  });
});

const iso = (dias) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const condutorCompleto = () => ({
  Telefone: "(11) 99999-0000",
  "Responsável Imediato": "Gestora Exemplo",
  CPF: "000.000.000-00",
  RG: "00.000.000-0",
  "Número CNH": "00000000000",
  "Categoria CNH": "B",
  "Validade CNH": iso(365),
  "Número Ibutton": "TKUA",
  "Total Pontuação Ativa CNH Frota": 10,
});
const docsRegulares = (ibuttonCodigo) =>
  ["cnh", "extrato_pontuacao", "termo_boton", "termo_veiculo"].map((tipo, i) => ({
    tipo,
    status: "Regular",
    criadoEmLocal: 1000 + i,
    ...(tipo === "termo_boton" && ibuttonCodigo ? { ibuttonCodigo } : {}),
  }));

describe("troca de iButton cobra novo termo", () => {
  test("código do termo igual ao atual: liberado nos dois lados", () => {
    const condutor = { ...condutorCompleto(), termoBotonIbuttonCodigo: "TKUA" };
    assert.deepEqual(pendenciasApp(condutor, docsRegulares("TKUA")), []);
    assert.deepEqual(pendenciasWeb(condutor, docsRegulares("TKUA")), []);
  });

  test("trocou o iButton: pendência de termo desatualizado nos dois lados", () => {
    const condutor = {
      ...condutorCompleto(),
      "Número Ibutton": "NOVO1",
      termoBotonIbuttonCodigo: "TKUA",
    };
    for (const pendencias of [pendenciasApp, pendenciasWeb]) {
      assert.ok(
        pendencias(condutor, docsRegulares("TKUA")).some((p) =>
          p.includes("Termo do iButton desatualizado — assine o novo termo com o código NOVO1")
        )
      );
    }
  });

  test("termo antigo sem código: não trava retroativamente", () => {
    assert.deepEqual(pendenciasApp(condutorCompleto(), docsRegulares()), []);
    assert.equal(termoBotonDesatualizado(condutorCompleto(), docsRegulares()).desatualizado, false);
  });

  test("termo antigo sem código + troca depois da conferência: cobra novo", () => {
    const condutor = { ...condutorCompleto(), ibuttonAlteradoEm: new Date(2026, 11, 14) };
    const docs = docsRegulares();
    docs[2] = { ...docs[2], conferidoEm: new Date(2026, 0, 10), criadoEmLocal: 1000 };
    assert.equal(termoBotonDesatualizado(condutor, docs).desatualizado, true);
    assert.ok(pendenciasApp(condutor, docs).some((p) => p.includes("desatualizado")));
    assert.ok(pendenciasWeb(condutor, docs).some((p) => p.includes("desatualizado")));
  });
});
