import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { aitDocId, aitKey } from "../src/utils/aitKey.js";

// A chave do AIT é a trava de duplicidade da multa: o mesmo auto digitado
// com hífen, espaço ou caixa diferente precisa cair no mesmo documento.
describe("aitKey / aitDocId", () => {
  test("normaliza caixa, hífen e espaços", () => {
    assert.equal(aitKey("abc-1234"), "ABC1234");
    assert.equal(aitKey(" ABC 1234 "), "ABC1234");
    assert.equal(aitKey("A.B/C_1234"), "ABC1234");
  });

  test("mesmo AIT em formatos diferentes gera a mesma chave", () => {
    assert.equal(aitKey("sp-2026/001"), aitKey("SP2026001"));
  });

  test("vazio, null e undefined viram string vazia", () => {
    assert.equal(aitKey(""), "");
    assert.equal(aitKey(null), "");
    assert.equal(aitKey(undefined), "");
    assert.equal(aitKey("---"), "");
  });

  test("aitDocId prefixa a chave normalizada", () => {
    assert.equal(aitDocId("abc-1234"), "multa_ABC1234");
  });
});
