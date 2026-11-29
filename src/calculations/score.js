/** Redução relativa comparada à referência; a meta esperada é reduzir 5%. */
export function calcularMelhoriaRelativa(referencia, atual, reducaoEsperada = 5) {
  if (!Number.isFinite(referencia) || referencia <= 0 || !Number.isFinite(atual) || atual < 0 || reducaoEsperada <= 0) {
    return { melhoria: null, atingimento: 0, faixa: "Sem dados", pontosPercentuais: 0 };
  }
  const melhoria = ((referencia - atual) / referencia) * 100;
  const atingimento = (melhoria / reducaoEsperada) * 100;
  const faixa = atingimento >= 51 ? "Integral" : atingimento >= 31 ? "Parcial" : "Não atingida";
  const pontosPercentuais = atingimento >= 51 ? 100 : atingimento >= 31 ? 50 : 0;
  return { melhoria: Number(melhoria.toFixed(2)), atingimento: Number(Math.max(0, atingimento).toFixed(2)), faixa, pontosPercentuais };
}
export function calcularFaixaPercentual(percentual) {
  if (!Number.isFinite(percentual)) return { faixa: "Sem dados", pontosPercentuais: 0 };
  if (percentual >= 51) return { faixa: "Integral", pontosPercentuais: 100 };
  if (percentual >= 31) return { faixa: "Parcial", pontosPercentuais: 50 };
  return { faixa: "Não atingida", pontosPercentuais: 0 };
}
export function calcularPontosPonderados(peso, pontosPercentuais) {
  return Number((peso * pontosPercentuais / 100).toFixed(2));
}