# Integração Cobli — eventos de velocidade

## O que foi preparado

- Endpoint HTTPS Firebase Functions: `cobliSpeedWebhook`.
- Recepção dos dois eventos entregues pela assinatura Cobli `speed`:
  - `alert_driven_over_speed`
  - `end_alert_driven_over_speed`
- Validação do HMAC-SHA256 usando o corpo bruto e o header `X-Cobli-Signature`.
- Comparação em tempo constante.
- Deduplicação pelo `eventId` determinístico da Cobli.
- Persistência na coleção `cobli_speed_events`.
- Painel de consulta no menu Checklist → Telemetria.

## Configuração necessária antes do deploy

1. Revogue qualquer API Key que tenha sido compartilhada em chat e gere uma nova no painel Cobli. A API Key não é necessária para receber estes webhooks.
2. Gere um segredo aleatório forte (por exemplo, 32 bytes) e guarde-o em um gerenciador de senhas. Não o envie por chat nem o grave no Git.
3. Instale a Firebase CLI e faça login na conta que administra o projeto `faroldasmetaseixo`.
4. Na raiz do projeto, cadastre esse segredo no Firebase:
   ```bash
   firebase functions:secrets:set COBLI_WEBHOOK_SECRET
   ```
   Cole o segredo gerado. Esse é o segredo HMAC, não a API Key da Cobli.
5. Execute:
   ```bash
   npm install
   npm --prefix functions install
   firebase deploy --only functions:cobliSpeedWebhook,firestore:rules
   ```
6. Copie a URL HTTPS exibida no deploy. No painel Cobli, em Integrações → Webhooks, crie uma assinatura com essa URL e informe exatamente o mesmo segredo HMAC cadastrado no Firebase. Selecione o tipo `speed`.
7. Use o disparo de evento de teste da Cobli e confirme o recebimento em Checklist → Telemetria.

## Contrato do webhook

A Cobli envia `POST application/json` com `eventId`, `eventTime`, `eventType` e `eventData`. A assinatura é HMAC-SHA256 do corpo UTF-8 bruto, em hexadecimal, no header `X-Cobli-Signature`.

A documentação Cobli informa que a assinatura `speed` entrega o início e o fim do alerta como eventos inseparáveis. O endpoint responde em 2xx após persistir; duplicatas recebem 200 sem nova gravação. Erros temporários de persistência recebem 500 para permitir retentativa da Cobli.

## Coleção Firestore

`cobli_speed_events/{eventId}` armazena tipo, horário do evento, placa, IDs de veículo/dispositivo/condutor, velocidade, limite, excesso, severidade, duração (quando encerrado), coordenadas e payload original.

Leitura é restrita às contas editoras já autorizadas no Farol. Escrita direta pelo cliente é bloqueada; somente o backend Firebase Admin grava os eventos.

## Limitações desta etapa

- O painel mostra o ID do condutor Cobli; ainda não converte automaticamente esse ID em nome/matrícula.
- O painel apresenta os 150 eventos mais recentes; não é ainda um BI histórico completo.
- O deploy e o cadastro da assinatura no painel Cobli exigem ação no ambiente Firebase/Cobli. O código não contém credenciais.
