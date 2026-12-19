// Ativo (veículo, implemento ou maquinário) — coleções veiculos e
// documentacao_veiculos, docId = placa normalizada.
export type ClassificacaoAtivo = "Veículo" | "Implemento" | "Maquinário";
export interface Ativo {
  ClassificacaoAtivo: ClassificacaoAtivo;
  Placa?: string; numeroSerie?: string; horimetro?: number;
  Marca?: string; Modelo?: string; "Modelo Completo"?: string;
  "Ano Fabricação"?: string; "Ano Modelo"?: string; Cor?: string;
  Renavam?: string; Chassi?: string; Combustivel?: string;
  "Usa Arla"?: string; "Tanque Combustível"?: string;
  "Nº Frota"?: string; "Centro de Custo"?: string; Aplicacao?: string;
  pendenteCrlv?: boolean; // sem CRLV = rascunho, não "ativo regular"
  // Diesel exige laudo de fumaça preta com data do teste e validade.
  fumacaPreta?: { dataTeste: string; validade: string; status: "Aprovado" | "Reprovado" };
  Status: "ATIVO" | "INATIVO";
  historicoStatus?: { status: string; motivo: string; em: string }[];
  codigoDispositivoCobli?: string;
}
