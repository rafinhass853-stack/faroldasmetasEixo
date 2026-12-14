import { doc, getDoc } from "firebase/firestore";
import { plateId } from "../operationSchema";

export const MENSAGEM_VEICULO_NAO_CADASTRADO =
  "Veículo não cadastrado. Procure a equipe de Frotas.";

// Trava "só carros cadastrados": reserva, checklist e demais registros
// do app só aceitam placa existente em documentacao_veiculos (a base de
// veículos cadastrados na web). Retorna { id, ...dados } ou lança erro
// com a mensagem padrão para exibir ao condutor.
export async function verificarVeiculoCadastrado(db, placa) {
  const id = plateId(placa);
  if (!id) throw new Error("Informe a placa do veículo.");
  const snap = await getDoc(doc(db, "documentacao_veiculos", id));
  if (!snap.exists()) throw new Error(MENSAGEM_VEICULO_NAO_CADASTRADO);
  return { id: snap.id, ...snap.data() };
}
