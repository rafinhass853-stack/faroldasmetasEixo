import { useEffect, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { getBlob, ref } from "firebase/storage";
import { db, storage } from "../services/firebase";

export default function OperationEvidence({ operationId }) {
  const [items, setItems] = useState([]);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    setItems([]);
    setMessage("");
    if (!operationId || !db) return undefined;
    getDocs(collection(db, "fleet_operacoes", operationId, "evidencias"))
      .then((snapshot) => {
        if (active) setItems(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
      })
      .catch(() => {
        if (active) setMessage("Não foi possível consultar as fotos deste checklist.");
      });
    return () => { active = false; };
  }, [operationId]);

  async function download(item) {
    try {
      const blob = await getBlob(ref(storage, item.path));
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `checklist-${operationId}-${item.tipo}.${item.ext || "jpg"}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (error) {
      setMessage("Falha no download: " + (error.code || error.message));
    }
  }

  return (
    <div className="panel" style={{ padding: 16, marginTop: 12 }}>
      <h4>Evidências fotográficas do checklist</h4>
      <p>As imagens foram enviadas pelo condutor e estão protegidas pelas regras do Firebase.</p>
      {message && <p role="status">{message}</p>}
      {!items.length && !message && <p>Nenhuma evidência anexada até o momento.</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {items.map((item) => (
          <button key={item.id} type="button" className="outline-btn" onClick={() => download(item)}>
            Baixar foto · {item.tipo}
          </button>
        ))}
      </div>
    </div>
  );
}
