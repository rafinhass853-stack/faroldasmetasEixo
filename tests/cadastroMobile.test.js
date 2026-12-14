import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { pendenciasCadastro as pendenciasApp } from "../mobile/services/cadastro.js";
import { pendenciasCadastro as pendenciasWeb } from "../src/utils/cadastroCondutor.js";

// A trava do app (mobile/services/cadastro.js) é pura, sem dependência de
// React Native, e precisa concordar com a da web: liberado num lado e
// bloqueado no outro é o pior resultado possível para o condutor.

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

describe("pendenciasCadastro (app)", () => {
  test("cadastro completo: sem pendências", () => {
    assert.deepEqual(pendenciasApp(condutorCompleto(), documentosRegulares()), []);
  });

  test("sem iButton: pendência", () => {
    const condutor = condutorCompleto();
    delete condutor["Número Ibutton"];
    assert.ok(pendenciasApp(condutor, documentosRegulares()).some((p) => p.includes("iButton")));
  });

  test("CNH vencida: pendência", () => {
    const condutor = { ...condutorCompleto(), "Validade CNH": iso(-1) };
    assert.ok(pendenciasApp(condutor, documentosRegulares()).some((p) => p.includes("vencida")));
  });

  test("documento aguardando conferência: pendência", () => {
    const documentos = documentosRegulares();
    documentos[1] = { ...documentos[1], status: "Aguardando conferência" };
    assert.ok(pendenciasApp(condutorCompleto(), documentos).length > 0);
  });

  test("40 pontos: bloqueia; 39: libera", () => {
    const com40 = { ...condutorCompleto(), "Total Pontuação Ativa CNH Frota": 40 };
    assert.ok(pendenciasApp(com40, documentosRegulares()).some((p) => p.includes("carteira")));
    const com39 = { ...condutorCompleto(), "Total Pontuação Ativa CNH Frota": 39 };
    assert.deepEqual(pendenciasApp(com39, documentosRegulares()), []);
  });

  test("CNH suspensa: bloqueia", () => {
    const condutor = { ...condutorCompleto(), "Consulta CNH Suspensa": "SIM" };
    assert.ok(pendenciasApp(condutor, documentosRegulares()).some((p) => p.includes("suspensa")));
  });

  test("paridade app × web: liberado/bloqueado sempre concordam", () => {
    const casos = [
      [condutorCompleto(), documentosRegulares()],
      [{ ...condutorCompleto(), "Número Ibutton": "" }, documentosRegulares()],
      [{ ...condutorCompleto(), "Validade CNH": iso(-30) }, documentosRegulares()],
      [{ ...condutorCompleto(), "Total Pontuação Ativa CNH Frota": 40 }, documentosRegulares()],
      [{ ...condutorCompleto(), "Consulta CNH Suspensa": "SIM" }, documentosRegulares()],
      [condutorCompleto(), []],
      [null, []],
    ];
    for (const [condutor, documentos] of casos) {
      assert.equal(
        pendenciasApp(condutor, documentos).length === 0,
        pendenciasWeb(condutor, documentos).length === 0,
        `divergência app/web para ${JSON.stringify(condutor)}`,
      );
    }
  });
});
