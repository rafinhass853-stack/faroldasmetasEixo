import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { normalizeMatricula, matriculaVariants, normalizeSenha } = require("../functions/normalize.js");

test("matrícula ignora zeros à esquerda", () => {
  assert.equal(normalizeMatricula("007964"), "7964");
  assert.equal(normalizeMatricula("7964"), "7964");
  assert.equal(normalizeMatricula(7964), "7964");
  assert.equal(normalizeMatricula("000"), "0");
});

test("variantes localizam cadastro com ou sem zeros", () => {
  const variants = matriculaVariants("7964");
  assert.ok(variants.includes("7964"));
  assert.ok(variants.includes("007964"));
  assert.ok(variants.includes(7964));
});

test("senha numérica ignora zeros à esquerda; senha com letras não muda", () => {
  assert.equal(normalizeSenha("0369"), "369");
  assert.equal(normalizeSenha("369"), "369");
  assert.equal(normalizeSenha("0369abc"), "0369abc");
});
