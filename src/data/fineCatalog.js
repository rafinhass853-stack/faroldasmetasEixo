// Catálogo inicial MBFT; não inferir códigos desconhecidos.
export const fineCatalog={"74550":{gravidade:"Média",pontos:4},"74630":{gravidade:"Grave",pontos:5},"74710":{gravidade:"Gravíssima",pontos:0},"50020":{gravidade:"Não aplicável",pontos:0}};
export const classifyFine=code=>fineCatalog[String(code??"").replace(/\D/g,"")]||null;
