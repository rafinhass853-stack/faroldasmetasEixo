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

// Login simples do condutor: conta Firebase Auth (e-mail/senha) criada
// pela web ao salvar a senha. E-mail interno derivado da matrícula.
function driverEmail(matricula) {
  return `matricula${normalizeMatricula(matricula)}@condutores.faroldasmetaseixo.app`;
}

// Senha padrão de 6 dígitos: zeros à esquerda ignorados dos dois lados
// (cadastrada 036912, digitada 36912 ou 036912 — tudo vira 036912).
function canonicalSenha6(value) {
  return normalizeSenha(value).padStart(6, "0");
}

module.exports = { normalizeMatricula, matriculaVariants, normalizeSenha, driverEmail, canonicalSenha6 };
