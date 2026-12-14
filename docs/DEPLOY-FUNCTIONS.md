# Deploy das Cloud Functions (login do app do condutor)

## Por que este documento existe

Salvar a senha do condutor na web e logar no app dependem de duas
Cloud Functions em `functions/index.js`:

- `manageDriverAccess` — a web chama ao clicar em "Salvar senha do app";
  grava salt/hash (scrypt) em `condutores/{id}/acesso_privado/mobile`.
  As regras do Firestore não permitem gravar esse documento pelo
  cliente (de propósito), então não há caminho alternativo.
- `driverLogin` — o app chama com matrícula + senha; valida condutor
  ativo + acesso ativo e emite o token com claims `role=condutor` e
  `driverId`, que as regras do Firestore/Storage usam.

Em 2026-12-14 os dois endereços respondiam **HTTP 404**: as funções
existiam no código, mas nunca tinham sido publicadas, porque o
workflow de deploy só publica Hosting e regras (o passo de Functions
foi retirado em `cf8ed79` pelo bloqueio de faturamento/HTTP 403).
Sintoma: web não salva a senha e app não loga.

## Pré-requisitos (uma vez)

1. **Plano Blaze** ativo no projeto Firebase `faroldasmetaseixo`
   (Cloud Functions exige faturamento habilitado). Sem isso o deploy
   retorna 403.
2. APIs do Google Cloud habilitadas no projeto (o primeiro deploy
   costuma pedir e habilitar): Cloud Functions, Cloud Run,
   Cloud Build, Artifact Registry, Eventarc e Pub/Sub.
3. Se o deploy for pelo GitHub Actions, a conta de serviço do secret
   `FIREBASE_SERVICE_ACCOUNT_FAROLDASMETASEIXO` precisa, além das
   permissões atuais de Hosting/regras, de:
   - Cloud Functions Admin (ou Developer);
   - Service Account User sobre a conta de serviço de runtime
     (a padrão do projeto), para poder "rodar como" ela;
   - Artifact Registry Writer;
   - Firebase Authentication Viewer.
   Sem isso o passo de Functions falha com 403 mesmo com Blaze ativo.

## Publicar manualmente (caminho mais rápido)

Na máquina com o repositório, logado com a conta dona do projeto:

```bash
npm install --prefix functions
npx --yes firebase-tools@latest deploy --only functions --project faroldasmetaseixo
```

## Publicar pelo workflow (definitivo)

Recolocar o passo de deploy das Functions no fim de
`.github/workflows/deploy.yml`, depois do passo que instala as
dependências das Functions (patch preparado em
`deploy-functions-workflow.patch`, entregue junto com este runbook):

```yaml
      - name: Deploy Cloud Functions
        run: npx --yes firebase-tools@latest deploy --only functions --project faroldasmetaseixo --non-interactive
```

Ele fica por último de propósito: se as Functions falharem, o Hosting
já foi publicado, mas o run fica vermelho — falha de Functions nunca
mais passa escondida atrás de um deploy verde. Não usar
`continue-on-error` neste passo.

## Verificar depois do deploy

Sem nenhuma credencial real, um POST com JSON vazio deve responder
erro de validação em JSON — nunca mais 404 em HTML:

```bash
curl -s -X POST -H "Content-Type: application/json" -d '{}' \
  https://us-central1-faroldasmetaseixo.cloudfunctions.net/driverLogin
# esperado: HTTP 401 {"error":"Credenciais inválidas"}

curl -s -X POST -H "Content-Type: application/json" -d '{}' \
  https://us-central1-faroldasmetaseixo.cloudfunctions.net/manageDriverAccess
# esperado: HTTP 400 {"error":"Não foi possível atualizar o acesso"}
```

Depois: na web, abrir um condutor ativo, aba "Acesso ao sistema",
definir a senha do app (**mínimo de 10 caracteres**, individual) e
salvar — a tela confirma "Senha do app salva". No app, entrar com a
matrícula e essa senha.

## Se algo falhar

- **404 nos endpoints**: funções ainda não publicadas (deploy não
  rodou ou foi para outro projeto/região — as funções são
  `us-central1`).
- **403 no deploy**: Blaze/faturamento ou permissões da conta de
  serviço (ver pré-requisitos).
- **401 no login com senha recém-salva**: conferir se o condutor está
  com Status ATIVO, se a matrícula digitada é exatamente a cadastrada
  (só números, sem zeros a mais) e se não há dois cadastros com a
  mesma matrícula — a função exige exatamente um.
- **429 no login**: limite de 5 tentativas por matrícula em 15
  minutos; aguardar.
