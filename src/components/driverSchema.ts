// Interface Driver — espelha a coleção `condutores` do Firestore.
// Documentos obrigatórios ficam em condutores/{id}/documentos com tipos:
// cnh | extrato_pontuacao | termo_veiculo | termo_boton.
export interface Driver {
  id: string;
  Nome: string;
  "Matrícula": string; // login do app (zeros à esquerda ignorados)
  CPF?: string; RG?: string; Cargo?: string;
  "Responsável Imediato"?: string;
  Status: "ATIVO" | "INATIVO" | "BLOQUEADO";
  "Data Admissão"?: string; "Tempo Empresa"?: string;
  Email?: string; Celular?: string;
  "Categoria CNH"?: string; "Validade CNH"?: string;
  "Total Pontuação Ativa CNH Frota"?: number;
  "Consulta CNH Data"?: string;
  "Número Ibutton"?: string;
  termoBotonIbuttonCodigo?: string; // código do termo conferido
  role?: "condutor"; // acesso só pelo app, sem login web
  trocarSenhaNoProximoLogin?: boolean;
  historicoStatus?: { status: string; motivo: string; em: string; por: string }[];
}
