# Arquitetura da Gestão Integrada de Frotas

## Objetivo

Centralizar a visão operacional da frota EIXO SP em um único sistema, mantendo os sistemas especialistas como fontes de origem até que suas integrações sejam formalizadas.

## Sistemas e responsabilidades propostas

| Sistema | Papel no ecossistema |
|---|---|
| NextFleet | Sistema mestre de cadastros e processos de frota. Referência para veículos, condutores, multas e módulos operacionais que já existem nele. |
| Ticket Log | Origem de cartões combustível, transações e dados de abastecimento cobertos pelo contrato. |
| Cobli | Origem de telemetria, viagens e dados de utilização/odômetro disponíveis no serviço. |
| Farol / Gestão Integrada | Camada de gestão, consolidação, alertas, indicadores, evidências, auditoria e acompanhamento operacional. |

## Princípios de integração

1. Não criar uma segunda identidade para o mesmo veículo ou condutor: normalizar placa e matrícula antes de relacionar bases.
2. Preservar sistema de origem, data de importação, responsável e linha/arquivo de origem.
3. Importações devem apresentar prévia e preservar as colunas recebidas.
4. Não sobrescrever campos operacionais sem regra explícita de precedência.
5. Não simular sincronização de API. Integrações automáticas só serão habilitadas após documentação técnica, credenciais, escopos e autorização dos fornecedores.
6. Dados pessoais e operacionais ficam limitados às contas editoras autorizadas.

## Estrutura inicial já implementada

- `condutores_farol`: base importada de auditoria de condutores.
- `documentacao_veiculos`: cadastro documental e histórico de versões do CRLV.
- `fleet_cadastros`: cadastros de apoio de abastecimento e listas organizacionais.
- `fleet_operacoes`: lançamentos manuais, solicitações e transações importadas.
- `multas_importadas`: registros importados do NextFleet.
- `publicConfig`: configuração de objetivos e equipe.

## Módulos de navegação

### Abastecimento
Listas, painel, cadastro de bombas internas, abastecimento manual, cartões, solicitação de segunda via e importadores de bombas, cartões e transações.

### Alertas
Listas organizacionais (base gestão, base operacional, coordenação, diretoria, gerência, centro de custo, fornecedores, divisão, supervisão, unidades e vice-presidência), cadastros e importação.

### Checklist NextFleet
Compartilhamento veículo pool, condutor, configuração, desconto, despesas, equipamento veículo, manutenção, medição faturamento, multas, orçamento veículos, pedágio, pneus, roteirização, solicitações, tarefa, telemetria e veículo.

## Próximas etapas para integração real

1. Obter documentação/API e credenciais técnicas de NextFleet, Ticket Log e Cobli.
2. Mapear identificadores e campos equivalentes entre os três sistemas.
3. Definir precedência por entidade e política de atualização (somente leitura, sincronização unidirecional ou bidirecional).
4. Criar fila de sincronização, log de execução, controle de duplicidade e tratamento de falhas.
5. Mapear os campos, status, responsáveis, etapas e anexos dos módulos de checklist antes de ativar cada fluxo.
6. Validar conciliação de abastecimento: cartão, veículo, condutor, hodômetro, volume, valor, data e local, conforme disponibilidade real das fontes.

## Limites desta primeira entrega

Os menus, telas iniciais, cadastros e importadores de abastecimento/alertas foram criados. A integração automática com as APIs ainda não está ativa. O mapa aguarda coordenadas reais; não são gerados pontos estimados. Os módulos do checklist estão catalogados e navegáveis, mas precisam do mapeamento funcional de cada processo antes de receber gravação operacional.
