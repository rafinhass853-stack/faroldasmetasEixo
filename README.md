# Farol de Produtividade 2026

Aplicação React + Vite para acompanhamento das cinco metas da Gestão de Frotas EIXO SP.

## Tecnologias
- React + Vite
- Firebase (Firestore, Storage e Analytics opcional)
- Recharts, Lucide React e SheetJS (XLSX)

## Executar localmente
1. Instale Node.js LTS.
2. Execute `npm install`.
3. Copie `.env.example` para `.env.local` e preencha as configurações do Firebase.
4. Execute `npm run dev`.

## Build
`npm run build`

## Firebase
Ative Authentication, Firestore e Storage no projeto Firebase. As regras iniciais deste repositório negam acesso até a configuração da autenticação e das permissões. Não publique regras abertas.

## Indicadores
O dashboard inicial contém dados demonstrativos/estado vazio. Nenhum número de exemplo deve ser apresentado como resultado real. Persistência e fluxos de importação serão implementados nas próximas etapas, com prévia, validação e histórico.