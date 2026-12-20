// Catálogo inicial MBFT (código -> descrição, gravidade e pontos do CTB).
// Só entram códigos conhecidos; código fora do catálogo não é inferido —
// o ADM informa descrição/pontos/gravidade manualmente no formulário.
// Pontos pela gravidade (art. 259 do CTB): leve 3, média 4, grave 5,
// gravíssima 7. A NIC (50020) não gera pontos para o condutor.
export const fineCatalog = {
  // Velocidade (art. 218) e NIC (art. 257, § 8º)
  "74550": { descricao: "Transitar em velocidade superior à máxima permitida em até 20%", gravidade: "Média", pontos: 4 },
  "74630": { descricao: "Transitar em velocidade superior à máxima permitida em mais de 20% até 50%", gravidade: "Grave", pontos: 5 },
  "74710": { descricao: "Transitar em velocidade superior à máxima permitida em mais de 50%", gravidade: "Gravíssima", pontos: 7 },
  "50020": { descricao: "Multa por não identificação do condutor infrator (NIC)", gravidade: "Não aplicável", pontos: 0 },
  // Habilitação e conduta
  "50100": { descricao: "Dirigir veículo sem possuir CNH ou permissão para dirigir", gravidade: "Gravíssima", pontos: 7 },
  "50371": { descricao: "Dirigir veículo com CNH vencida há mais de 30 dias", gravidade: "Gravíssima", pontos: 7 },
  "51691": { descricao: "Dirigir sob a influência de álcool", gravidade: "Gravíssima", pontos: 7 },
  "51851": { descricao: "Deixar o condutor ou passageiro de usar o cinto de segurança", gravidade: "Grave", pontos: 5 },
  "76331": { descricao: "Dirigir veículo segurando telefone celular", gravidade: "Gravíssima", pontos: 7 },
  "76332": { descricao: "Dirigir veículo manuseando telefone celular", gravidade: "Gravíssima", pontos: 7 },
  "73662": { descricao: "Dirigir veículo utilizando-se de telefone celular", gravidade: "Gravíssima", pontos: 7 },
  // Circulação
  "57380": { descricao: "Transitar pela contramão de direção em via com sinalização de sentido único", gravidade: "Gravíssima", pontos: 7 },
  "59670": { descricao: "Ultrapassar pela contramão outro veículo em local com linha de divisão de fluxos opostos contínua amarela", gravidade: "Gravíssima", pontos: 7 },
  "60412": { descricao: "Executar operação de conversão em local proibido pela sinalização", gravidade: "Grave", pontos: 5 },
  "60503": { descricao: "Avançar o sinal vermelho do semáforo", gravidade: "Gravíssima", pontos: 7 },
  // Estacionamento e parada
  "55411": { descricao: "Estacionar em desacordo com a regulamentação especificada pela sinalização (placa de proibido estacionar)", gravidade: "Média", pontos: 4 },
  "56221": { descricao: "Parar em desacordo com a regulamentação especificada pela sinalização", gravidade: "Média", pontos: 4 },
  // Veículo e documentação
  "65992": { descricao: "Conduzir veículo que não esteja registrado e devidamente licenciado", gravidade: "Gravíssima", pontos: 7 },
  "66371": { descricao: "Conduzir veículo sem equipamento obrigatório ou estando este ineficiente/inoperante", gravidade: "Grave", pontos: 5 },
  "67261": { descricao: "Conduzir veículo em mau estado de conservação, comprometendo a segurança", gravidade: "Grave", pontos: 5 },
  "67690": { descricao: "Conduzir veículo com defeito no sistema de iluminação, sinalização ou lâmpadas queimadas", gravidade: "Média", pontos: 4 },
  "69120": { descricao: "Deixar de registrar o veículo no prazo de 30 dias", gravidade: "Média", pontos: 4 },
};
// Valor base por gravidade (CTB) e multiplicadores conhecidos
export const valorPorGravidade = { "Leve": 88.38, "Média": 130.16, "Grave": 195.23, "Gravíssima": 293.47 };
export const multiplicadorCodigo = { "74710": 3, "51691": 10, "50100": 3, "65992": 1 };
export const valorDaInfracao = (code) => {
  const item = fineCatalog[String(code ?? "").replace(/\D/g, "")];
  if (!item) return null;
  const base = valorPorGravidade[item.gravidade];
  if (!base) return null;
  return Math.round(base * (multiplicadorCodigo[String(code).replace(/\D/g, "")] || 1) * 100) / 100;
};
export const classifyFine = (code) => fineCatalog[String(code ?? "").replace(/\D/g, "")] || null;
