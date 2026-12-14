// Normalização do login do condutor (regra do Rafael, 2026-12-14):
// zeros à esquerda são ignorados — matrícula 007964 é 7964 e senha
// numérica cadastrada 0369 é digitada 369 no app.
function normalizeMatricula(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.replace(/^0+(?=\d)/, "");
}

// Variantes para localizar o cadastro, esteja a matrícula gravada com
// ou sem zeros à esquerda (string ou número).
function matriculaVariants(value) {
  const normalized = normalizeMatricula(value);
  if (!normalized) return [];
  const variants = new Set([normalized, String(value ?? "").trim()]);
  for (let length = normalized.length + 1; length <= 10; length += 1) {
    variants.add(normalized.padStart(length, "0"));
  }
  variants.add(Number(normalized));
  return [...variants];
}

// Senha só de dígitos: zeros à esquerda ignorados (0369 == 369).
// Senha com letras/símbolos é usada exatamente como digitada.
function normalizeSenha(value) {
  const senha = String(value ?? "");
  return /^\d+$/.test(senha) ? senha.replace(/^0+(?=\d)/, "") : senha;
}

module.exports = { normalizeMatricula, matriculaVariants, normalizeSenha };
