# EIXO SP Mobile

App Expo do condutor, separado do portal web. Configure `.env` a partir de `.env.example` usando os valores públicos de `src/services/firebase.js`.

```sh
cd mobile
npm install
npx expo start
```

## Acesso

Login pela **matrícula cadastrada em `condutores` na web** + senha individual definida pelo gestor. A Cloud Function `driverLogin` valida condutor ativo e acesso liberado e emite token com claims `role=condutor` e `driverId`; todas as regras do Firestore/Storage amarram os dados a esse vínculo — o condutor só vê e grava os próprios registros. O perfil mostra categoria/vencimento/pontuação da CNH vindos do cadastro web.

## Módulos (referências do app EIXO SP atual)

- **Localização vinculada à matrícula:** com o app aberto e permissão concedida, grava a última posição em `presenca_condutores/{driverId}` no máximo 1x a cada 15 min e somente se deslocou ≥ 100 m. O gestor acompanha no Monitoramento em Tempo Real da web (selo de desatualizado após 30 min). Sem rastreio em segundo plano.
- **Reserva de Veículos / Pool (Nova Viagem, Minhas Viagens):** local de retirada, categoria, passageiros, placa, período, destino e motivo; o gestor aprova na web (Checklist → Compartilhamento veículo pool) com trava de conflito por slots de 30 min. Reserva aprovada pode ser salva na agenda do Outlook via arquivo `.ics`.
- **Checklist:** tipos da operação (auditoria, recebimento/devolução pelo condutor e locadora, oficina, movimentação, novo veículo, periódico diário, troca de condutor), liberado 2 h antes da retirada de reserva aprovada (e na devolução, até 12 h após o fim), com fotos (incl. CRLV e hodômetro), perguntas, nível do tanque em oitavos e estado geral; item crítico bloqueia a liberação até revisão do gestor. Últimos 20 checklists ficam visíveis no app.
- **Registrar abastecimento / Meus abastecimentos:** foto do hodômetro obrigatória, localização exata capturada ao tocar em registrar com confirmação no mapa, e trava de km nas regras: nenhum lançamento aceita hodômetro menor que o `kmAtual` oficial do veículo. Entra como “Aguardando conferência”.
- **Meus documentos:** baixa os modelos dos termos (uso do carro e Boton) publicados pelo gestor na web, envia CNH, extrato de pontos e termos assinados para conferência, e baixa o CRLV do veículo pela placa.
- **Solicitações:** suporte a sinistro, manutenção corretiva/preventiva, agendamento de manutenção (novo/reagendar/cancelar) e atendimentos — tudo cai para o gestor na web.
- **Registro de Viagem / Check-in Hodômetro / SPOT check-in-out:** operação, placa, hodômetro (com trava visual vs km atual), uso a serviço, destino, foto e localização.
- **Gestão de Pneus:** pneus em uso, troca, medir sulco, medir pressão, rodízio manual e automático (registrado para o gestor executar/conferir).
- **Carregar Documentos do Veículo, Minhas Infrações, Veículos Online** (minha posição + bases; mapa completo da frota é do gestor), consulta por placa e bases operacionais.

## Build

Módulos nativos de localização/câmera/documentos exigem novo build EAS — não funcionam só com atualização JS:

```sh
npx eas-cli@latest build --platform android --profile preview
```

Configure as variáveis públicas também no ambiente EAS. Não coloque credenciais administrativas no app.

## Travas de cadastro e checklist (2026-12-13)

- **Cadastro completo obrigatório para pegar carro:** celular, gestor imediato, CPF, RG, número/categoria/validade da CNH e iButton no cadastro, mais CNH, extrato de pontuação e termos assinados (iButton de telemetria e uso/guarda do veículo) anexados e conferidos como Regular. Pontuação ativa da CNH >= 40, CNH suspensa ou com impedimento bloqueia. A trava vale no app (não solicita), nas regras do Firestore (campos do cadastro) e na aprovação web (tudo, incluindo anexos e pontuação). Celular e gestor imediato o próprio condutor informa no app; ao conferir o extrato, o gestor informa a pontuação e o sistema passa a verificar automaticamente.
- **Checklist obrigatório:** reserva só entra em uso com checklist de retirada concluído e só é marcada devolvida com checklist de devolução concluído (item crítico bloqueia).
- **Média do veículo na web:** aba de abastecimentos do app calcula km/l entre abastecimentos consecutivos por placa (hodômetro + litros) e mostra a média por veículo.
