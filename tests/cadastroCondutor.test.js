import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  LIMITE_PONTOS_CNH,
  mediaConsumo,
  pendenciasCadastro,
  pontuacaoCnh,
} from "../src/utils/cadastroCondutor.js";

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
  "Número Ibutton": "IB-123",
  "Total Pontuação Ativa CNH Frota": 10,
});

const documentosRegulares = () =>
  ["cnh", "extrato_pontuacao", "termo_boton", "termo_veiculo"].map((tipo, i) => ({
    tipo,
    status: "Regular",
    criadoEmLocal: 1000 + i,
  }));

describe("pendenciasCadastro (web)", () => {
  test("cadastro completo e documentos regulares: sem pendências", () => {
    assert.deepEqual(pendenciasCadastro(condutorCompleto(), documentosRegulares()), []);
  });

  test("sem condutor: bloqueia", () => {
    assert.equal(pendenciasCadastro(null, documentosRegulares()).length, 1);
  });

  test("sem iButton: pendência nomeada", () => {
    const condutor = condutorCompleto();
    delete condutor["Número Ibutton"];
    const pendencias = pendenciasCadastro(condutor, documentosRegulares());
    assert.ok(pendencias.some((p) => p.includes("iButton")), pendencias.join("; "));
  });

  test("sem celular e sem gestor imediato: duas pendências", () => {
    const condutor = condutorCompleto();
    condutor.Telefone = "  ";
    delete condutor["Responsável Imediato"];
    const pendencias = pendenciasCadastro(condutor, documentosRegulares());
    assert.ok(pendencias.some((p) => p.includes("Celular")));
    assert.ok(pendencias.some((p) => p.includes("Gestor imediato")));
  });

  test("CNH vencida: bloqueia", () => {
    const condutor = { ...condutorCompleto(), "Validade CNH": iso(-1) };
    const pendencias = pendenciasCadastro(condutor, documentosRegulares());
    assert.ok(pendencias.some((p) => p.includes("CNH vencida")), pendencias.join("; "));
  });

  test("validade em dd/mm/yyyy futura: aceita", () => {
    const [ano, mes, dia] = iso(365).split("-");
    const condutor = { ...condutorCompleto(), "Validade CNH": `${dia}/${mes}/${ano}` };
    assert.deepEqual(pendenciasCadastro(condutor, documentosRegulares()), []);
  });

  test("documento aguardando conferência: pendência", () => {
    const documentos = documentosRegulares();
    documentos[0] = { ...documentos[0], status: "Aguardando conferência" };
    const pendencias = pendenciasCadastro(condutorCompleto(), documentos);
    assert.ok(pendencias.some((p) => p.includes("aguardando conferência")), pendencias.join("; "));
  });

  test("documento mais recente reprovado prevalece sobre regular antigo", () => {
    const documentos = [
      ...documentosRegulares(),
      { tipo: "cnh", status: "Reprovado", criadoEmLocal: 9999 },
    ];
    const pendencias = pendenciasCadastro(condutorCompleto(), documentos);
    assert.ok(pendencias.some((p) => p.includes("CNH em anexo")), pendencias.join("; "));
  });

  test("documento não enviado: pendência", () => {
    const documentos = documentosRegulares().filter((d) => d.tipo !== "termo_boton");
    const pendencias = pendenciasCadastro(condutorCompleto(), documentos);
    assert.ok(pendencias.some((p) => p.includes("iButton")), pendencias.join("; "));
  });

  test(`${LIMITE_PONTOS_CNH} pontos: bloqueia (risco de perder a carteira)`, () => {
    const condutor = {
      ...condutorCompleto(),
      "Total Pontuação Ativa CNH Frota": LIMITE_PONTOS_CNH,
    };
    const pendencias = pendenciasCadastro(condutor, documentosRegulares());
    assert.ok(pendencias.some((p) => p.includes("perder a carteira")), pendencias.join("; "));
  });

  test("39 pontos: não bloqueia por pontuação", () => {
    const condutor = { ...condutorCompleto(), "Total Pontuação Ativa CNH Frota": 39 };
    assert.deepEqual(pendenciasCadastro(condutor, documentosRegulares()), []);
  });

  test("CNH suspensa na consulta: bloqueia", () => {
    const condutor = { ...condutorCompleto(), "Consulta CNH Suspensa": "SIM" };
    const pendencias = pendenciasCadastro(condutor, documentosRegulares());
    assert.ok(pendencias.some((p) => p.includes("suspensa")), pendencias.join("; "));
  });

  test("impedimento na consulta: bloqueia", () => {
    const condutor = { ...condutorCompleto(), "Consulta CNH Impedimento": "sim" };
    const pendencias = pendenciasCadastro(condutor, documentosRegulares());
    assert.ok(pendencias.some((p) => p.includes("Impedimento")), pendencias.join("; "));
  });

  test("pontuacaoCnh: prioridade do campo da frota e fallback da consulta", () => {
    assert.equal(
      pontuacaoCnh({ "Total Pontuação Ativa CNH Frota": "12", "Consulta CNH Pontuação Ativa": 30 }),
      12,
    );
    assert.equal(pontuacaoCnh({ "Consulta CNH Pontuação Ativa": "7,5" }), 7.5);
    assert.equal(pontuacaoCnh({}), null);
    assert.equal(pontuacaoCnh(null), null);
  });
});

describe("mediaConsumo", () => {
  test("trecho: 500 km com 50 L = 10 km/l", () => {
    const [veiculo] = mediaConsumo([
      { id: "a", placa: "ABC1234", hodometro: 10000, litros: 40 },
      { id: "b", placa: "ABC1234", hodometro: 10500, litros: 50 },
    ]);
    assert.equal(veiculo.mediaKmL, 10);
    assert.equal(veiculo.kmRodados, 500);
    assert.equal(veiculo.litros, 50);
    assert.equal(veiculo.ultimoKm, 10500);
    assert.deepEqual(veiculo.trechos, [{ id: "b", kmL: 10, kmRodados: 500, litros: 50 }]);
  });

  test("média ponderada de vários trechos, fora de ordem na entrada", () => {
    const [veiculo] = mediaConsumo([
      { id: "c", placa: "abc1234", hodometro: 11000, litros: 25 },
      { id: "a", placa: "ABC1234", hodometro: 10000, litros: 40 },
      { id: "b", placa: "ABC1234", hodometro: 10500, litros: 50 },
    ]);
    // (500 + 500) km / (50 + 25) L
    assert.equal(veiculo.mediaKmL, 1000 / 75);
    assert.equal(veiculo.registros, 3);
  });

  test("sem abastecimento anterior: mediaKmL null, nunca estima", () => {
    const [veiculo] = mediaConsumo([{ id: "a", placa: "ABC1234", hodometro: 10000, litros: 40 }]);
    assert.equal(veiculo.mediaKmL, null);
    assert.deepEqual(veiculo.trechos, []);
  });

  test("delta zero ou litros inválidos não geram trecho", () => {
    const [veiculo] = mediaConsumo([
      { id: "a", placa: "ABC1234", hodometro: 10000, litros: 40 },
      { id: "b", placa: "ABC1234", hodometro: 10000, litros: 10 },
      { id: "c", placa: "ABC1234", hodometro: 10400, litros: 0 },
    ]);
    assert.equal(veiculo.mediaKmL, null);
  });

  test("separa por placa e ignora registros inválidos", () => {
    const resultado = mediaConsumo([
      { id: "a", placa: "XYZ9A99", hodometro: 1000, litros: 10 },
      { id: "b", placa: "ABC1234", hodometro: 2000, litros: 10 },
      { id: "c", placa: "", hodometro: 3000, litros: 10 },
      { id: "d", placa: "ABC1234", hodometro: "abc", litros: 10 },
      null,
    ]);
    assert.deepEqual(resultado.map((v) => v.placa), ["ABC1234", "XYZ9A99"]);
    assert.deepEqual(mediaConsumo(null), []);
  });
});
