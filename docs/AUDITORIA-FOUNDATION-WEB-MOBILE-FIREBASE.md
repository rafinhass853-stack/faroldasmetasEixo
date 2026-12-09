# EIXO SP — Auditoria técnica Web, Mobile e Firebase

Data: 08/12/2026 (horário de Brasília)
Repositório: rafinhass853-stack/faroldasmetasEixo
Branch de implementação: feat/foundation-web-mobile-firebase

## Escopo verificado

- `src/App.jsx`, `src/app/AppShell.jsx`, `src/app/AppRoutes.js`, `src/services/firebase.js`, `src/services/driverAccess.js`
- `src/data/fleetModuleSchemas.js`, `src/data/metas.js`, `src/calculations/score.js`
- `src/components/DriversPanel.jsx`, `src/components/DriverDocuments.jsx`, `src/components/VehicleDocuments.jsx`
- `src/components/VehicleOperations.jsx`, `src/components/FleetModuleWorkspace.jsx`, `src/components/FineBulkImport.jsx`, `src/components/CrlvZipImporter.jsx`
- `mobile/App.js`, `mobile/operationSchema.js`, `mobile/package.json`, `mobile/app.json`, `mobile/eas.json`
- `functions/index.js`, `firestore.rules`, `storage.rules`, `firebase.json`, CI/CD e os CSS globais

## Constatações confirmadas

| Severidade | Componente | Constatação | Tratamento desta branch |
|---|---|---|---|
| Alta | Deploy | GitHub Actions #219: npm build aprovado; compilação das regras Firestore aprovada; Hosting API retornou HTTP 503. | Deploy desmembrado e Hosting com tentativas limitadas. |
| Alta | Mobile | Os nove módulos estavam apenas em estado planejado e não gravavam operações. | Primeiro módulo real: checklist com fila local e leitura do histórico. |
| Alta | Firestore | Não havia regra autorizando operações individuais de condutor. | Autorização por claims, status ativo, perfil privado e placa do cadastro. |
| Alta | Storage | Evidências de checklist não tinham caminho/regra própria. | Caminho segregado por condutor e operação, JPG/PNG e limite de 5 MB. |
| Alta | Web | `canEdit = Boolean(user)` confundia autenticação com autorização. | Editar depende de usuário autenticado e perfil verificado. |
| Média | Configuração | `.env.example` Mobile tinha somente API key e app id. | Paridade de configuração Web/Mobile e emuladores. |
| Média | CSS | Três folhas globais somavam ~163 KB e se sobrepunham. | Ordem explícita de carregamento e novos tokens compatíveis. |
| Média | Documentos | Mobile referia `termo_ibutton`, enquanto Web/Storage usam `termo_boton`. | Tipo harmonizado, preservando documentos existentes. |
| Média | Auth | Os fluxos de login de matrícula dependem de Cloud Function já existente; deploy automático anterior só publicava Hosting e regras. | Guia inclui deploy explícito de Functions. |
| Média | Importação | Exclusão física de condutores na UI não é permitida por `firestore.rules`. | Não flexibilizado; recomenda-se inativação e trilha de auditoria. |
| Média | Performance | `VehicleOperations` lê toda a coleção `fleet_operacoes` e filtra por placa no cliente. | Não alterado nesta etapa: requer migração/indexação segura. |
| Média | Metas | Faixas de score existentes precisam ser homologadas contra as metas vigentes. | Mantidas, sem alterar resultados executivos. |

### Sobreposição de CSS medida

Com base na extração estática de seletores:
- `styles.css` x `experience.css`: 205 seletores repetidos;
- `styles.css` x `farol-refactor.css`: 73 seletores repetidos;
- `experience.css` x `farol-refactor.css`: 65 seletores repetidos.

Exemplos: `.panel`, `.solid-btn`, `.outline-btn`, `.new-topbar`, `.sidebar-link`, `.driver-field input`.
A centralização de importações elimina a imprevisibilidade de ordem, mas a remoção física de todas as duplicatas exige regressão visual de cada tela.

## Contrato de checklist compartilhado

Coleção mestre: `fleet_operacoes/{operationId}`.

```json
{
  "schemaVersion": 1,
  "origem": "Mobile EIXO SP",
  "tipo": "modulo_checklist",
  "modulo": "checklist",
  "titulo": "Checklist",
  "condutorId": "id_do_documento_condutores",
  "uid": "uid_firebase",
  "status": "Pendente",
  "dados": {
    "placa": "ABC-1D23",
    "condutor": "Nome",
    "data": "2026-12-08",
    "tipo": "Saída",
    "hodometro": 12345,
    "pneus": "OK",
    "iluminacao": "OK",
    "documentos": "OK",
    "observacoes": ""
  },
  "criadoEm": "2026-12-08T12:00:00.000Z",
  "atualizadoEm": "2026-12-08T12:00:00.000Z"
}
```

Evidências:
- Objeto Storage: `checklists/{driverId}/{operationId}/{evidenceId}.jpg` ou `.png`.
- Metadados Firestore: `fleet_operacoes/{operationId}/evidencias/{evidenceId}`.
- Leitura permitida à equipe administradora e ao condutor proprietário.
- Alteração/apagamento de evidência não concedidos ao condutor para preservar rastreabilidade.

## Segurança

- O campo `role` exibido pela Web não é uma autoridade por si só. A validação efetiva é feita em Auth token + Firestore/Storage rules e Function.
- Operação de condutor é somente de criação, em seu próprio cadastro e placa associada. O administrador pode revisar.
- Dados de multas e algumas coleções de configuração/documentação continuam publicamente legíveis por compatibilidade com o projeto existente. **É necessário revisar classificação LGPD e reduzir exposições antes de produção empresarial aberta.**
- Não armazenar tokens Cobli, Ticket Log ou chaves de conta de serviço em `VITE_*` ou `EXPO_PUBLIC_*`. Essas variáveis ficam acessíveis ao aplicativo distribuído.
- A senha `Mudar@123` solicitada anteriormente não é permitida na Function atual (exige mínimo de 10 caracteres e bloqueia explicitamente esse valor); a regra de negócio deverá ser reconciliada com uma política de convite/troca obrigatória.
- Bloqueio de login por matrícula após tentativas repetidas foi mantido; proteção contra abuso e monitoramento devem ser avaliados em homologação.

## Limitações e não concluídos nesta entrega

- Conciliação completa dos nove módulos Mobile, incluindo reservas, abastecimento, multas, documentos, manutenção e notificações.
- Sincronização de evidências quando o aparelho está offline: checklists têm fila local; fotos só são enviadas online, depois da confirmação do checklist.
- Cobertura de testes de regras no Emulator Suite com usuários admin/condutor/inativo.
- Garantia de comportamento de produção em aparelhos Android/iOS reais e exportação EAS/APK.
- Auditoria visual por screenshot de todos os componentes e eliminação de seletores CSS duplicados.
- Testes de carga e migração das planilhas de 114 colunas, ZIP/CRLV, importações e score.
- Deploy em produção: esta branch foi criada para validação, não foi mesclada à `main`.

## Critérios de aceite antes de publicar

1. CI Web e Android concluída com sucesso na branch final.
2. Firebase Emulator Suite valida permissões de administrador, condutor ativo, condutor inativo e usuário anônimo.
3. Checklist com placa correta gravado na coleção e exibido na Web.
4. Foto JPG/PNG gravada no Storage com metadados no Firestore; administradores conseguem baixar pelo prontuário Web.
5. Modo avião: checklist fica apenas como pendente e não some após reiniciar; ao reconectar, sincroniza sem duplicar.
6. Regressão manual nos cadastros e importações de veículos/condutores/multas sem exclusão de histórico.
7. Homologação de segurança/LGPD e revisão da publicação de Cloud Functions.
