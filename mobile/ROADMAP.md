# Roadmap integrado EIXO SP — aplicativo e portal
Status: especificação, não implementação. Toda funcionalidade móvel deve ter acompanhamento web e autorização no backend.
## Identidade e acesso
Firebase Auth, vínculo UID-condutor, papéis master/ADM/gestor/condutor, escopo por equipe e veículo autorizado. Não liberar dados pessoais antes de regras testadas.
## Documentos
CNH, extrato, termos veículo/iButton, modelos versionados, câmera/galeria/PDF, validação de MIME/tamanho, Storage privado, revisão pelo gestor, histórico e vencimento. OCR opcional com revisão humana.
## Reservas
Disponibilidade por intervalo, placa/modelo, destino/motivo, aprovação do gestor, transação backend contra conflito, bloqueios por manutenção/documentação, retirada/devolução com checklist.
## Checklist
Hodômetro e foto, frente, traseira, laterais, teto opcional, pneus, iluminação, freios, itens de segurança, avarias, observações, fotos e assinatura/aceite. Não incentivar uso do telefone ao dirigir. Defeito crítico bloqueia liberação até revisão.
## Manutenção
Gestor revisa checklist, abre plano de ação, preventiva/corretiva/pneus, prioridade, responsável, prazo, ordem de serviço, custo e evidência de conclusão.
## Abastecimento
Veículo, hodômetro/foto, litros, preço unitário, total, combustível, comprovante, data, posto, localização pontual opcional com permissão. Média por veículo (distância / litros entre abastecimentos completos), custo/km, validação de hodômetro, registros parciais e duplicados. Histórico compartilhado apenas com usuários autorizados ao veículo, sem expor dados pessoais desnecessários.
## Localização
Preferir telemetria veicular existente. Localização do celular somente durante atividade autorizada, com aviso claro, permissão revogável, indicador visível, encerramento automático, acesso restrito e retenção definida; sem rastreamento fora da jornada ou coleta oculta. Mapa web mostra veículo/colaborador autorizado e horário da última atualização, não promete tempo real. Revisão LGPD antes de produção.
## Outros
Notificações, multas próprias, solicitações, alertas de vencimento, offline com fila de sincronização, auditoria, indicadores de qualidade de dados. 
## Sequência
1. Autenticação e regras; 2. documentos; 3. reservas/checklists; 4. manutenção; 5. abastecimento; 6. localização após revisão de privacidade; 7. notificações e dashboards. Testes de autorização, concorrência e build EAS antes de disponibilizar.
