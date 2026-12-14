import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { classifyFine, fineCatalog } from "../src/data/fineCatalog.js";
import { termoDescontoHtml, termoRecusaNicHtml } from "../src/utils/termoMulta.js";

// Catálogo e termos da multa no formato de tabelas da operação.
// Dados fictícios, sem nenhum dado pessoal real.
const multa = {
  ait: "AIT-FICTICIO-1",
  placa: "ABC1D23",
  modeloVeiculo: "Modelo Fictício",
  unidade: "1 - EIXO",
  centroCusto: "CC-100",
  protocolo: "20261214000001",
  dataInfracao: "2026-12-01",
  horaInfracao: "10:30",
  codigo: "74550",
  descricao: fineCatalog["74550"].descricao,
  pontos: 4,
  gravidade: "Média",
  orgao: "126200 | DER-SP",
  local: "Rodovia Fictícia km 10",
  municipio: "Cidade Fictícia - SP",
  medicao: 88,
  limite: 80,
  considerado: 81,
  valor: 100,
  valorComDesconto: 80,
  taxaAdministrativa: 10,
  juros: 5,
  valorTotal: 95,
  valorTotalFuncionario: 95,
  parcelas: 2,
  valorParcela: 47.5,
  prazo: "2026-12-31",
  valorNic: 100,
};
const condutor = {
  Nome: "Condutor Fictício",
  "Matrícula": "0001",
  CPF: "000.000.000-00",
  RG: "00.000.000-0",
  "Número CNH": "00000000000",
  "Categoria CNH": "B",
  "Validade CNH": "2030-01-01",
  Cargo: "Motorista",
  "Responsável Imediato": "Gestor Fictício",
};

describe("fineCatalog", () => {
  test("códigos conhecidos trazem descrição, gravidade e pontos", () => {
    for (const [codigo, item] of Object.entries(fineCatalog)) {
      assert.ok(item.descricao, codigo);
      assert.ok(item.gravidade, codigo);
      assert.equal(typeof item.pontos, "number", codigo);
    }
    assert.equal(classifyFine("74550").pontos, 4);
    assert.equal(classifyFine("50020").pontos, 0);
  });

  test("código desconhecido não é inferido", () => {
    assert.equal(classifyFine("99999"), null);
    assert.equal(classifyFine(""), null);
  });
});

describe("termoDescontoHtml", () => {
  test("traz as tabelas e a declaração de desconto + pontos", () => {
    const html = termoDescontoHtml(multa, condutor);
    assert.match(html, /AUTORIZAÇÃO DE DESCONTO DE MULTA/i);
    assert.match(html, /Dados de identificação do funcionário/i);
    assert.match(html, /Dados da multa/i);
    assert.match(html, /Dados do desconto/i);
    assert.match(html, /CC-100/);
    assert.match(html, /20261214000001/);
    assert.match(html, /descontar em folha de pagamento/i);
    assert.match(html, /transferência da pontuação/i);
  });

  test("sem valores calculados salvos, usa 80% do valor", () => {
    const html = termoDescontoHtml({ ...multa, valorComDesconto: "", valorTotal: "", valorTotalFuncionario: "", valorParcela: "", parcelas: 1 }, condutor);
    assert.match(html, /80,00/);
  });
});

describe("termoRecusaNicHtml", () => {
  test("traz protocolo de recebimento, art. 257, checkboxes e testemunhas", () => {
    const html = termoRecusaNicHtml(multa, condutor);
    assert.match(html, /TERMO DE RECUSA APRESENTAÇÃO CONDUTOR/i);
    assert.match(html, /PROTOCOLO DE RECEBIMENTO DAS NOTIFICAÇÕES DE MULTA/i);
    assert.match(html, /art\. 257/);
    assert.match(html, /Notificação de autuação/);
    assert.match(html, /apresentação do condutor/);
    assert.match(html, /31\/12\/2026/);
    assert.match(html, /Testemunha/);
    assert.match(html, /Responsável pela entrega/);
    // Aceite multa + NIC mantido.
    assert.match(html, /200,00/);
  });
});
