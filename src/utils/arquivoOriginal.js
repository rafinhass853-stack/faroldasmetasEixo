// Preservação de arquivos originais: toda importação guarda a planilha
// original no Storage e um registro de vínculo no Firestore
// (importacoes_arquivos), para nenhuma informação se perder e tudo ficar
// interligado (módulo, arquivo, quem importou, quando, quantas linhas).
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { ref, uploadBytes } from "firebase/storage";
import { db, storage } from "../services/firebase";

const seguro = (nome) =>
  String(nome || "arquivo").replace(/[^\w.\- ]+/g, "_").slice(0, 120);

export async function salvarArquivoOriginal({ modulo, file, user, linhas, detalhe }) {
  if (!file || !storage) return null;
  const path = `importacoes/${modulo}/${Date.now()}-${seguro(file.name)}`;
  await uploadBytes(ref(storage, path), file, {
    contentType: file.type || "application/octet-stream",
  });
  const registro = {
    modulo,
    nome: file.name,
    path,
    tamanho: file.size || 0,
    linhas: linhas ?? null,
    detalhe: detalhe || "",
    importadoPor: user?.email || "",
    criadoEm: serverTimestamp(),
    criadoEmLocal: Date.now(),
  };
  if (db) await addDoc(collection(db, "importacoes_arquivos"), registro);
  return { path, nome: file.name };
}
