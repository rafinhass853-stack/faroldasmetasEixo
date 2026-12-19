// Schema da entidade Infração / Solicitação de Desconto de Multa.
// Espelha os campos gravados em fleet_operacoes.dados (tipo modulo_multas).
export type TipoInfracao = "NOTIFICAÇÃO" | "MULTA" | "MULTA FORA DO PRAZO" | "AGRAVO" | "NIC" | "OUTRA";
export type Gravidade = "Leve" | "Média" | "Grave" | "Gravíssima" | "Não aplicável";

export interface Infracao {
  // 1. Veículo e alocação
  placa: string;            // autocomplete a partir de 1 caractere
  modeloVeiculo?: string;   // automático pela placa
  unidade?: string;
  centroCusto?: string;     // código | descrição, pesquisável
  condutor?: string;        // busca por nome, matrícula, CPF ou ID
  condutorId?: string;
  matricula?: string;       // automático ao vincular o condutor
  anotacaoInicial?: string;
  // 2. Dados da infração
  tipoInfracao: TipoInfracao;
  ait: string;              // obrigatório
  dataInfracao: string;     // ISO yyyy-mm-dd — libera o select de códigos
  horaInfracao: string;
  prazo: string;            // data limite apresentar condutor (alerta visual)
  expedidoEm?: string;
  recebidoEm?: string;
  dataRecebimentoMulta?: string;
  dataVencimentoMulta?: string;
  codigo: string;           // CTB; desabilitado até preencher dataInfracao
  descricao?: string;       // automática pelo código
  pontos?: number;          // automático pelo código
  gravidade?: Gravidade;    // automática, desabilitada
  // 3. Financeiro
  valor: number;
  descontoSne?: 0 | 20 | 40;
  valorComDesconto?: number;
  taxaAdministrativa?: number;
  juros?: number;
  valorTotal: number;       // valorComDesconto + taxa + juros (tempo real)
  valorTotalFuncionario?: number;
  // 4. Órgão autuador e medição
  orgao?: string;
  cnpjOrgao?: string;       // máscara 00.000.000/0000-00
  limite?: number;
  medicao?: number;
  considerado?: number;
  local?: string;
  municipio?: string;       // município / UF pesquisável
}
