// Contrato compartilhado de módulos. Não concede permissões nem grava dados.
export const mobileModules = [
  {
    "id": "documentos",
    "title": "Minha documentação",
    "description": "CNH, extrato e termos",
    "status": "planned"
  },
  {
    "id": "reservas",
    "title": "Agendar viagem",
    "description": "Disponibilidade e aprovação",
    "status": "planned"
  },
  {
    "id": "checklist",
    "title": "Checklist",
    "description": "Inspeção e fotos",
    "status": "planned"
  },
  {
    "id": "abastecimento",
    "title": "Abastecimento",
    "description": "Hodômetro, litros e valores",
    "status": "planned"
  },
  {
    "id": "veiculo",
    "title": "Meu veículo",
    "description": "Histórico e consumo",
    "status": "planned"
  },
  {
    "id": "multas",
    "title": "Minhas multas",
    "description": "Infrações e documentos",
    "status": "planned"
  },
  {
    "id": "manutencao",
    "title": "Manutenção",
    "description": "Solicitações e planos de ação",
    "status": "planned"
  },
  {
    "id": "viagens",
    "title": "Minhas viagens",
    "description": "Retirada e devolução",
    "status": "planned"
  },
  {
    "id": "notificacoes",
    "title": "Notificações",
    "description": "Avisos e pendências",
    "status": "planned"
  }
];
export const checklistPhotos=["hodometro","frente","lateralDireita","lateralEsquerda","traseira","teto","pneus"];
export const documentTypes=["cnh","extrato_pontuacao","termo_veiculo","termo_ibutton"];
export function fuelTotal(liters,price){const l=Number(liters),p=Number(price);return Number.isFinite(l)&&Number.isFinite(p)&&l>0&&p>0?Math.round(l*p*100)/100:null;}
export function fuelAverage(previousKm,currentKm,liters){const d=Number(currentKm)-Number(previousKm),l=Number(liters);return Number.isFinite(d)&&Number.isFinite(l)&&d>0&&l>0?d/l:null;}
