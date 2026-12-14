# Operação: backup e APK

## Backup do Firestore

Workflow manual `.github/workflows/backup-firestore.yml` (Actions → Backup
Firestore → Run workflow): exporta o Firestore para
`gs://faroldasmetaseixo-backups/firestore/<data>` usando o mesmo segredo do
deploy. Na primeira execução, confira se o bucket foi criado e o export
concluiu; depois disso, descomente o `schedule` semanal no workflow.
Teste de restauração: importar o export em um projeto de homologação
(`gcloud firestore import`) antes de confiar no backup.
Storage: ativar versionamento do bucket de anexos no console do Google Cloud
(Cloud Storage → bucket → Proteção → Versionamento de objetos).

## APK do condutor

Actions → "EIXO SP - APK Android" → Run workflow (build EAS profile
`preview`, APK interno). Requer o segredo `EXPO_TOKEN` configurado no
GitHub. Ao concluir, baixar o APK pelo link do EAS e testar em aparelho
real: login por matrícula, permissões de câmera/localização, reserva →
aprovação web → checklist → abastecimento com trava de km → documentos →
multas. Correções de JS depois disso podem ir por OTA quando
`expo-updates` for adotado; módulos nativos novos exigem novo APK.

## Ajustes de workflow pendentes (permissão do GitHub App)

O app de integração não tem permissão para alterar `.github/workflows/`.
Aplicar manualmente no GitHub:
1. `deploy.yml`: remover `continue-on-error: true` do passo "Deploy Storage rules".
2. `validate.yml`: após instalar dependências, adicionar `npm test` e
   `npm run lint` antes do build.
3. Adicionar o workflow de backup (arquivo preparado localmente em
   `.github/workflows/backup-firestore.yml`).
Alternativa: liberar a permissão "Workflows" para o app Muse no repositório.
