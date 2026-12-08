# EIXO SP Mobile

Protótipo Expo separado do portal web. Configure `.env` a partir de `.env.example` usando os valores públicos de `src/services/firebase.js`.

```sh
cd mobile
npm install
npx expo start
```

Para vincular à sua conta Expo: `npx eas-cli@latest login`, `npx eas-cli@latest init`, `npx eas-cli@latest build --platform android --profile preview`. Configure as variáveis públicas também no ambiente EAS. Não coloque credenciais administrativas no app. Login por matrícula e permissões de condutor dependem de backend e regras ainda não implementados. Não disponibilize a produção antes de validar esses controles.
