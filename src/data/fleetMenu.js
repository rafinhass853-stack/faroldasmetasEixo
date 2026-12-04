export const FLEET_MENU = [
  {
    id: "abastecimento", label: "Abastecimento", icon: "Fuel",
    sections: [
      { id: "listas", label: "Listas", items: [
        ["cartoes","Cartões"],["emissao_frota","Emissão frota"],["bombas","Lista bombas internas"],
        ["transacoes_bombas","Lista de transações bombas internas"],["abastecimentos","Listar abastecimento"],["mapa","Mapa de abastecimento"]
      ]},
      { id: "paineis", label: "Painéis", items: [["painel_abastecimento","Painel abastecimento"]] },
      { id: "operacoes", label: "Operações", items: [
        ["nova_bomba","Cadastrar nova bomba interna"],["novo_abastecimento","Cadastrar novo abastecimento"],
        ["novo_cartao","Cadastrar novo cartão combustível"],["segunda_via","Solicitar 2ª via cartão"]
      ]},
      { id: "importadores", label: "Importadores", items: [
        ["importar_bombas","Cadastrar bomba interna em lote"],["importar_cartoes","Importar cartão combustível"],
        ["importar_transacoes","Importar transações cartão"]
      ]}
    ]
  },
  {
    id: "alertas", label: "Alertas", icon: "Bell",
    sections: [
      { id: "listas", label: "Listas", items: [
        ["base_gestao","Base gestão"],["base_operacional","Base operacional"],["coordenacao","Coordenação"],
        ["diretoria","Diretoria"],["gerencia","Gerência"],["centro_custo","Lista centro de custo"],
        ["fornecedores","Lista fornecedores"],["divisao","Lista divisão"],["supervisao","Supervisão"],
        ["unidades","Unidades"],["vice_presidencia","Vice-presidência"]
      ]},
      { id: "operacoes", label: "Operações", items: [["cadastros","Cadastros de alertas"]] },
      { id: "importadores", label: "Importadores", items: [["importar_base","Importar cadastros"]] }
    ]
  },
  {
    id: "checklist", label: "Checklist", icon: "ClipboardCheck",
    items: [
      ["cadastro","Cadastro"],["checklist","Checklist"],["compartilhamento_veiculo_pool","Compartilhamento veículo pool"],["condutor","Condutor"],["configuracao","Configuração"],
      ["desconto","Desconto"],["despesas","Despesas"],["equipamento_veiculo","Equipamento veículo"],
      ["manutencao","Manutenção"],["medicao_faturamento","Medição faturamento"],["multas","Multas"],
      ["orcamento_veiculos","Orçamento veículos"],["pedagio","Pedágio"],["pneus","Pneus"],
      ["roteirizacao","Roteirização"],["solicitacoes","Solicitações"],["tarefa","Tarefa"],
      ["telemetria","Telemetria"],["veiculo","Veículo"]
    ]
  }
];

export const ALERT_CATEGORIES = FLEET_MENU.find(item => item.id === "alertas").sections[0].items
  .map(([id, label]) => ({ id, label }));

export function fleetPageLabel(page) {
  const [group, section, item] = String(page || "").split(":");
  const menu = FLEET_MENU.find(entry => entry.id === group);
  if (!menu) return "";
  if (group === "checklist") return menu.items.find(([id]) => id === section)?.[1] || menu.label;
  const foundSection = menu.sections.find(entry => entry.id === section);
  return foundSection?.items.find(([id]) => id === item)?.[1] || menu.label;
}
