# EIXO SP — Guia de desenvolvimento, emuladores e publicação

Requisitos recomendados:
- Node.js 22 e npm;
- Git;
- Java 21 para o emulador Firestore;
- Android Studio/Android Emulator ou Expo Go para testes Mobile;
- Conta autorizada no Firebase `faroldasmetaseixo` e, para APK, no Expo/EAS.

## 1. Clonar a versão de desenvolvimento

```bash
git clone https://github.com/rafinhass853-stack/faroldasmetasEixo.git
cd faroldasmetasEixo
git switch feat/foundation-web-mobile-firebase
npm install
```

## 2. Variáveis de ambiente Web

No Linux/macOS:
```bash
cp .env.example .env
```

No PowerShell (Windows):
```powershell
Copy-Item .env.example .env
```

O arquivo contém os identificadores **públicos** já utilizados pelo projeto. Configure `VITE_FIREBASE_EMULATORS=true` somente para testes locais; em produção deve ser `false`.

Executar:
```bash
npm run dev
npm run build
npm run preview
```

Vite mostra a porta local disponível, normalmente `http://localhost:5173`.

## 3. Variáveis de ambiente e execução Mobile

```bash
cd mobile
npm install
```

No Linux/macOS: `cp .env.example .env`. No PowerShell: `Copy-Item .env.example .env`.

```bash
npx expo start --clear
```

Para usar o emulador Android, tecle `a` no terminal do Expo com Android Studio configurado ou execute `npm run android`. Em dispositivo físico, o celular e o computador precisam conseguir se comunicar pela mesma rede quando usar emuladores Firebase.

`EXPO_PUBLIC_FIREBASE_EMULATOR_HOST`:
- Android Emulator: `10.0.2.2`.
- iOS Simulator: `127.0.0.1`.
- Aparelho físico: IP local do computador que executa os emuladores.

Para testes com Functions locais:
- Mobile: `EXPO_PUBLIC_FIREBASE_FUNCTIONS_BASE_URL=http://10.0.2.2:5001/faroldasmetaseixo/us-central1` no emulador Android.
- Web: `VITE_FIREBASE_FUNCTIONS_BASE_URL=http://127.0.0.1:5001/faroldasmetaseixo/us-central1`.

NÃO coloque senhas, tokens de fornecedores, credenciais de conta de serviço ou segredos nestas variáveis públicas.

## 4. Firebase Emulator Suite

Na raiz do projeto:
```bash
npm --prefix functions install
npx firebase-tools login
npx firebase-tools use faroldasmetaseixo
npx firebase-tools emulators:start --only auth,firestore,storage,functions --project faroldasmetaseixo
```

Para executar com dados totalmente fictícios, prefira um projeto `demo-*` dedicado e não importe registros reais de colaboradores sem autorização.

Quando usar emuladores, habilite as flags `*_FIREBASE_EMULATORS=true` nos respectivos arquivos `.env`. Nunca misture a API de produção com emuladores sem uma separação explícita de dados.

## 5. Identidade e permissões

- Administradores Web continuam podendo entrar com e-mail autorizado pelo Firebase Auth.
- Condutores entram usando matrícula e senha individual via `driverLogin` (Cloud Function).
- É necessário que o cadastro de condutor esteja ativo e tenha acesso provisionado em `condutores/{id}/acesso_privado/mobile`.
- Ao entrar, a Function atualiza `mobile_profiles/{uid}`, incluindo a placa vinculada. Sem placa atribuída no cadastro mestre, o checklist não é habilitado.
- A redefinição de credenciais é administrativa via `manageDriverAccess`; não existe redefinição pública no Mobile.
- Para registro de fotos, primeiro o checklist precisa ser sincronizado; depois o condutor escolhe uma imagem JPG/PNG de até 5 MB.

## 6. Implantação — somente após homologação

```bash
npm run build
npx firebase-tools deploy --only firestore:rules,storage,functions,hosting --project faroldasmetaseixo
```

O workflow `.github/workflows/deploy.yml` publicado na `main` faz deploy automático de Hosting e regras de Firestore/Storage, mas **não publica Cloud Functions automaticamente**. Mudanças em `functions/index.js` precisam de deploy próprio com uma conta autorizada.

Para gerar um APK de testes:
```bash
cd mobile
npx eas-cli build --platform android --profile preview
```

O build EAS depende de autenticação e configuração do projeto Expo e de credenciais Android. Não confundir exportação do bundle JavaScript na CI com um APK instalado e validado.

## 7. Homologação obrigatória

- Login administrativo e de condutor.
- Regras impedindo que condutor leia/edite documentos de outro colaborador.
- Checklist online, offline e sincronização sem duplicar.
- Upload de JPG/PNG, download na Web e rejeição de arquivo inválido.
- Documentação CRLV, importação de veículos, planilhas de condutores e multas existentes.
- Responsividade, modo escuro e cálculos do Farol das Metas.
