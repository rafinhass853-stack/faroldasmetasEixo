// Trilha de auditoria: registra quem fez cada alteração (login do ADM ou
// matrícula do condutor), o quê e quando, numa coleção append-only
// (auditoria) que ninguém edita nem apaga pelas regras do Firestore.
// Nunca bloqueia a ação principal: se o registro falhar, a operação segue
// e o erro vai para o console.
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { db } from "../services/firebase";

export async function registrarAuditoria({ user, acao, entidade, entidadeId, detalhe }) {
  if (!db || !acao) return;
  try {
    await addDoc(collection(db, "auditoria"), {
      acao: String(acao).slice(0, 120),
      entidade: String(entidade || "").slice(0, 60),
      entidadeId: String(entidadeId || "").slice(0, 120),
      detalhe: String(detalhe || "").slice(0, 500),
      usuario: user?.email || user?.uid || "",
      criadoEm: serverTimestamp(),
      criadoEmLocal: Date.now(),
    });
  } catch (e) {
    console.error("Falha ao registrar auditoria:", e);
  }
}
