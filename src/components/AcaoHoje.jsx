import { useEffect, useState } from "react";
import { collection, collectionGroup, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "../services/firebase";
import { buscarCobliAoVivo } from "../services/cobliAoVivo";

// Painel "o que precisa da sua ação hoje": multas com prazo curto, veículos
// sem posicionar +48h, parados ligados >15min e documentos aguardando
// conferência — num lugar só, clicando vai direto ao módulo.
export default function AcaoHoje({ onNavigate }) {
  const [dados, setDados] = useState(null);
  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const [multasSnap, cobliAoVivo, docsSnap] = await Promise.all([
          getDocs(query(collection(db, "fleet_operacoes"), where("tipo", "==", "modulo_multas"), limit(1000))).catch(() => ({ docs: [] })),
          buscarCobliAoVivo().catch(() => ({ veiculos: [] })),
          getDocs(query(collectionGroup(db, "documentos"), where("status", "==", "Aguardando conferência"), limit(200))).catch(() => ({ docs: [] })),
        ]);
        const em7dias = Date.now() + 7 * 86400000;
        const multasPrazo = multasSnap.docs.filter((d) => {
          const dadosMulta = d.data().dados || {};
          const prazo = dadosMulta.prazoApresentacaoCondutor || dadosMulta.prazoIndicacao;
          const quando = prazo ? new Date(prazo).getTime() : NaN;
          return Number.isFinite(quando) && quando <= em7dias && !/conclu|paga|cancel/i.test(d.data().status || "");
        }).length;
        let semPosicao = 0; let ociosos = 0;
        for (const v of cobliAoVivo.veiculos || []) {
          const posicaoEm = v.posicaoEm ? new Date(v.posicaoEm).getTime() : NaN;
          if (!Number.isFinite(posicaoEm) || Date.now() - posicaoEm > 48 * 3600000) semPosicao += 1;
          if (v.paradoLigadoDesde && Date.now() - new Date(v.paradoLigadoDesde).getTime() > 15 * 60000) ociosos += 1;
        }
        if (ativo) setDados({ multasPrazo, semPosicao, ociosos, documentos: docsSnap.docs.length });
      } catch { if (ativo) setDados({}); }
    })();
    return () => { ativo = false; };
  }, []);
  if (!dados) return null;
  const itens = [
    ["Multas com prazo em até 7 dias", dados.multasPrazo, "multas", "#b42318"],
    ["Documentos aguardando conferência", dados.documentos, "condutores", "#b54708"],
    ["Parados ligados há +15 min", dados.ociosos, "mapa_geral", "#b54708"],
    ["Sem posicionar há +48h", dados.semPosicao, "mapa_geral", "#6941c6"],
  ];
  return (
    <section aria-label="Ação hoje" style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "4px 0 14px" }}>
      {itens.map(([rotulo, valor, rota, cor]) => (
        <button key={rotulo} type="button" onClick={() => onNavigate(rota)}
          style={{ flex: "1 1 200px", textAlign: "left", background: "#fff", border: `1.5px solid ${cor}`, borderRadius: 14, padding: "12px 16px", cursor: "pointer" }}>
          <strong style={{ display: "block", fontSize: 26, color: cor }}>{valor ?? "—"}</strong>
          <span style={{ fontSize: 13, fontWeight: 700, color: "#101d42" }}>{rotulo}</span>
        </button>
      ))}
    </section>
  );
}
