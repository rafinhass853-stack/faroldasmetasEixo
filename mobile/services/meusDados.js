import { collection, doc, serverTimestamp, writeBatch } from "firebase/firestore";

// Campos do cadastro que o próprio funcionário pode alterar pelo app.
// "Gestor" e "gestor imediato" são o mesmo campo no cadastro
// ("Responsável Imediato") — não existe campo Gestor distinto.
export const CAMPOS_EDITAVEIS_APP = [
  ["Telefone", "Celular"],
  ["Email", "E-mail"],
  ["Responsável Imediato", "Gestor imediato"],
  ["Centro Custo", "Centro de custo"],
  ["Número Ibutton", "Código do iButton"],
  ["fotoPerfil", "Foto de perfil"],
];

const ROTULOS = Object.fromEntries(CAMPOS_EDITAVEIS_APP);

function textoDoValor(campo, valor) {
  if (campo === "fotoPerfil") {
    return valor?.storagePath ? "Foto de perfil atualizada" : "Sem foto de perfil";
  }
  if (campo === "Número Ibutton") {
    return String(valor ?? "").trim().toUpperCase().replace(/\s+/g, "");
  }
  return String(valor ?? "").trim();
}

export function validarMeusDados(valores) {
  const telefone = String(valores.Telefone ?? "").trim();
  if (telefone.length < 8 || telefone.length > 20) {
    return "Informe o celular com DDD (8 a 20 caracteres).";
  }
  const email = String(valores.Email ?? "").trim();
  if (email && (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return "Informe um e-mail válido (ex.: nome@empresa.com.br).";
  }
  const gestor = String(valores["Responsável Imediato"] ?? "").trim();
  if (gestor.length < 3 || gestor.length > 120) {
    return "Informe o nome do gestor imediato (3 a 120 caracteres).";
  }
  const centroCusto = String(valores["Centro Custo"] ?? "").trim();
  if (centroCusto.length > 120) {
    return "Centro de custo muito longo (máx. 120 caracteres).";
  }
  if ("Número Ibutton" in valores) {
    const ibutton = String(valores["Número Ibutton"] ?? "").trim().toUpperCase().replace(/\s+/g, "");
    if (!ibutton) return "Informe o código do seu iButton (ex.: TKUA).";
    if (ibutton.length > 20 || !/^[A-Z0-9-]+$/.test(ibutton)) {
      return "Código do iButton inválido: use letras, números e hífen (ex.: TKUA).";
    }
  }
  return "";
}

// Salva as alterações do funcionário em lote atômico:
// 1) atualiza só os campos permitidos em condutores/{driverId}, com os
//    marcadores atualizadoPeloAppEm/Campos/HistoricoId (o ADM vê o selo
//    "Atualizado pelo app" na web);
// 2) grava o registro imutável em condutores/{driverId}/historico_alteracoes
//    com campo, valor anterior e valor novo de cada mudança.
// As regras do Firestore exigem os dois juntos (getAfter no histórico),
// então não há como alterar pelo app sem deixar registro.
// Retorna a lista de campos alterados (vazia se nada mudou).
export async function salvarAlteracoesApp({ db, driverId, matricula, atual, novos }) {
  const alteracoes = [];
  const payload = {};
  for (const [campo] of CAMPOS_EDITAVEIS_APP) {
    if (!(campo in novos)) continue;
    const de = textoDoValor(campo, atual?.[campo]);
    const para = textoDoValor(campo, novos[campo]);
    if (campo === "fotoPerfil" ? atual?.fotoPerfil?.storagePath === novos.fotoPerfil?.storagePath : de === para) {
      continue;
    }
    alteracoes.push({ campo, rotulo: ROTULOS[campo], de: de.slice(0, 200), para: para.slice(0, 200) });
    payload[campo] =
      campo === "fotoPerfil"
        ? novos.fotoPerfil
        : campo === "Número Ibutton"
          ? String(novos[campo] ?? "").trim().toUpperCase().replace(/\s+/g, "")
          : String(novos[campo] ?? "").trim();
  }
  if (!alteracoes.length) return [];

  const historicoRef = doc(collection(db, "condutores", driverId, "historico_alteracoes"));
  const batch = writeBatch(db);
  // Troca do iButton cobra novo termo assinado: o marcador registra
  // quando o código mudou (a pendência compara com o termo conferido).
  if ("Número Ibutton" in payload) payload.ibuttonAlteradoEm = serverTimestamp();
  batch.update(doc(db, "condutores", driverId), {
    ...payload,
    atualizadoPeloAppEm: serverTimestamp(),
    atualizadoPeloAppCampos: alteracoes.map((a) => a.campo),
    atualizadoPeloAppHistoricoId: historicoRef.id,
  });
  batch.set(historicoRef, {
    driverId,
    matricula: String(matricula || ""),
    origem: "app",
    campos: alteracoes,
    criadoEm: serverTimestamp(),
    criadoEmLocal: Date.now(),
  });
  await batch.commit();
  return alteracoes;
}
