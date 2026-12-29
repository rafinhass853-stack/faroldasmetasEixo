# Tempo real gratuito — sem faturamento Google (29/12/2026)

Decisão do Rafael: faturamento do Google bloqueado. O Farol passa a ver
as informações **em tempo real apenas**, sem custo:

## Arquitetura

| Peça | Antes (pago) | Agora (gratuito) |
|---|---|---|
| Mapa | Google Maps híbrido (chave + faturamento) | Satélite **Esri World Imagery** + rótulos **CARTO/OpenStreetMap**, sem chave (`src/services/mapaGratuito.js`), com queda para ruas OSM |
| Tempo real Cobli | Cloud Functions (exige Blaze) | **Cloudflare Worker** plano Free (100 mil req/dia) em `cloudflare-worker/`, chave Cobli como secret do Worker |
| Site/login/cadastros | Firebase Hosting/Auth/Firestore | Continua no plano gratuito (Spark): Hosting, Auth e Firestore dentro da cota grátis — tempo real **não** lê nem grava Firestore |

A chave da Cobli **nunca** vai para o navegador: quem consulta a Cobli é
o Worker, que valida o login Firebase (ADM vê tudo; condutor só o
veículo da matrícula dele). O link dos gestores (`/mapaPublico`) segue
somente leitura, com cache de 60s.

## Passo único do Rafael (uma vez)

1. Criar conta gratuita em cloudflare.com (sem cartão).
2. Workers & Pages → Create → Worker, nome `farol-cobli`, conectar ao
   repositório GitHub `faroldasmetasEixo` (Workers Builds), diretório
   raiz `cloudflare-worker`, comando de deploy `npx wrangler deploy`.
3. No Worker: Settings → Variables and Secrets → adicionar secret
   `COBLI_API_KEY` com a mesma chave da Cobli (colar direto lá, nunca
   no chat).
4. Me passar a URL gerada (`https://farol-cobli.<conta>.workers.dev`)
   para eu fixar em `src/services/cobliProxy.js` e republicar o site.
   Para testar antes: no navegador do Farol, F12 → console →
   `localStorage.setItem("farolCobliProxyUrl","https://farol-cobli.<conta>.workers.dev")`
   e atualizar a página.

## Limites honestos sem faturamento

- **Cloud Functions param**: acesso do condutor novo/reset de senha
  (`manageDriverAccess`), push de alerta, rodada de 5h que gravava
  eventos de velocidade/ociosidade e backup agendado. Login de quem já
  tem conta continua (Auth é gratuito).
- **Storage** (anexos/fotos) exige Blaze nos projetos novos; o que já
  está gravado continua acessível conforme o plano, upload novo pode
  falhar — conferir no primeiro teste.
- Link dos gestores sem cercas/postos/contador de visitantes (vinham do
  Firestore); veículos, ociosidade, sem posição, sem identificação e
  Top velocidade seguem ao vivo direto da Cobli.
- Cota gratuita do Worker: 100 mil requisições/dia. Com cache de 60s no
  link e no mapa, o uso esperado fica muito abaixo disso. Se estourar,
  o tempo real pausa até o dia seguinte — não gera cobrança.
- O deploy do site continua pelo GitHub Actions (Hosting é gratuito),
  mas a etapa "Deploy Cloud Functions" do workflow vai falhar sem
  faturamento; remover essa etapa (e a do segredo) do `deploy.yml`
  quando for colar a próxima versão do workflow.
