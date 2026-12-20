import { useEffect, useState } from "react";
import { addDoc, collection, deleteDoc, doc, onSnapshot, updateDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import malha from "../data/malhaEixo.json";

export default function ParceirosComerciais() {
  const [postos, setPostos] = useState([]);
  const [novoPosto, setNovoPosto] = useState({ nome: "", tipo: "posto", cidade: "", cnpj: "", telefone: "", rodovia: "", km: "", sentido: "", latitude: "", longitude: "", raioMetros: 300 });
  useEffect(() => onSnapshot(collection(db, "postos_combustivel"),
    (s) => setPostos(s.docs.map((d) => ({ id: d.id, ...d.data() }))), () => {}), []);
  return (
      <section style={{ border: "1.5px solid #fde68a", background: "#fffbeb", borderRadius: 14, padding: 14, marginTop: 14 }}>
        <h3 style={{ margin: "0 0 4px", color: "#92400e", fontSize: 15 }}>
          Parceiros comerciais e pontos de apoio ({postos.length}) — preços do dia
        </h3>
        <p style={{ color: "#92400e", fontSize: 12.5, margin: "0 0 10px" }}>
          Cadastre parceiros comerciais: posto, oficina, borracharia, lavador, SAU e outros. Só nome e cidade são obrigatórios; com latitude/longitude, a cerca aparece no mapa. Nos postos, lance os preços diariamente.
          É a base para direcionar cada veículo ao posto mais barato compensando o desvio.
        </p>
        <form onSubmit={async (e) => {
          e.preventDefault();
          const lat = Number(String(novoPosto.latitude).replace(",", "."));
          const lng = Number(String(novoPosto.longitude).replace(",", "."));
          if (!novoPosto.nome.trim() || !novoPosto.cidade.trim()) return;
          await addDoc(collection(db, "postos_combustivel"), {
            nome: novoPosto.nome.trim(), tipo: novoPosto.tipo, cidade: novoPosto.cidade.trim(),
            cnpj: novoPosto.cnpj.trim(), telefone: novoPosto.telefone.trim(),
            rodovia: novoPosto.rodovia, km: novoPosto.km,
            sentido: novoPosto.sentido,
            latitude: Number.isFinite(lat) ? lat : null,
            longitude: Number.isFinite(lng) ? lng : null,
            raioMetros: Number(novoPosto.raioMetros) || 300,
            criadoEm: new Date().toISOString(),
          });
          setNovoPosto({ nome: "", tipo: "posto", cidade: "", cnpj: "", telefone: "", rodovia: "SP-310", km: "", sentido: "", latitude: "", longitude: "", raioMetros: 300 });
        }} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <select value={novoPosto.tipo} onChange={(e) => setNovoPosto({ ...novoPosto, tipo: e.target.value })}>
            <option value="posto">Posto de combustível</option>
            <option value="oficina">Oficina</option>
            <option value="borracharia">Borracharia</option>
            <option value="lavador">Lavador de veículos</option>
            <option value="sau">SAU</option>
            <option value="base">Base operacional</option>
            <option value="outro">Outro parceiro</option>
          </select>
          <input required placeholder="Nome do parceiro *" value={novoPosto.nome}
            onChange={(e) => setNovoPosto({ ...novoPosto, nome: e.target.value })} />
          <input required placeholder="Cidade *" value={novoPosto.cidade}
            onChange={(e) => setNovoPosto({ ...novoPosto, cidade: e.target.value })} />
          <input placeholder="CNPJ (opcional)" value={novoPosto.cnpj}
            onChange={(e) => setNovoPosto({ ...novoPosto, cnpj: e.target.value })} />
          <input placeholder="Telefone (opcional)" value={novoPosto.telefone}
            onChange={(e) => setNovoPosto({ ...novoPosto, telefone: e.target.value })} />
          <select value={novoPosto.rodovia} onChange={(e) => setNovoPosto({ ...novoPosto, rodovia: e.target.value })}>
            {malha.rodovias.map((r) => <option key={r.ref} value={r.ref}>{r.ref}</option>)}
          </select>
          <input placeholder="km" style={{ width: 70 }} value={novoPosto.km}
            onChange={(e) => setNovoPosto({ ...novoPosto, km: e.target.value })} />
          <input placeholder="Sentido (ex.: capital/interior)" value={novoPosto.sentido}
            onChange={(e) => setNovoPosto({ ...novoPosto, sentido: e.target.value })} />
          <input placeholder="Latitude (p/ cerca no mapa)" style={{ width: 120 }} value={novoPosto.latitude}
            onChange={(e) => setNovoPosto({ ...novoPosto, latitude: e.target.value })} />
          <input placeholder="Longitude (p/ cerca no mapa)" style={{ width: 120 }} value={novoPosto.longitude}
            onChange={(e) => setNovoPosto({ ...novoPosto, longitude: e.target.value })} />
          <input placeholder="Raio cerca (m)" style={{ width: 110 }} value={novoPosto.raioMetros}
            onChange={(e) => setNovoPosto({ ...novoPosto, raioMetros: e.target.value })} />
          <button type="submit" className="primary-btn">Cadastrar parceiro</button>
        </form>
        {postos.length ? (
          <div style={{ overflowX: "auto" }}>
            <table style={{ borderCollapse: "collapse", fontSize: 13, minWidth: 760 }}>
              <thead><tr>
                {["Posto", "Trecho", "Gasolina", "Etanol", "Diesel S10", "Diesel S500", "Preço de", ""].map((h) => (
                  <th key={h} style={{ textAlign: "left", padding: "4px 8px", color: "#92400e" }}>{h}</th>))}
              </tr></thead>
              <tbody>
                {[...postos].sort((a, b) => `${a.rodovia}${a.km}`.localeCompare(`${b.rodovia}${b.km}`)).map((posto) => (
                  <tr key={posto.id}>
                    <td style={{ padding: "4px 8px", fontWeight: 700 }}>{posto.nome}</td>
                    <td style={{ padding: "4px 8px" }}>{posto.rodovia} km {posto.km || "—"} {posto.sentido || ""}</td>
                    {[["precoGasolina"], ["precoEtanol"], ["precoDieselS10"], ["precoDieselS500"]].map(([campo]) => (
                      <td key={campo} style={{ padding: "4px 8px" }}>
                        <input style={{ width: 78 }} inputMode="decimal" placeholder="0,00"
                          defaultValue={posto[campo] ? String(posto[campo]).replace(".", ",") : ""}
                          onBlur={async (e) => {
                            const valor = Number(e.target.value.replace(",", "."));
                            if (!Number.isFinite(valor) || valor === Number(posto[campo])) return;
                            await updateDoc(doc(db, "postos_combustivel", posto.id), {
                              [campo]: valor,
                              precoAtualizadoEm: new Date().toLocaleDateString("pt-BR"),
                            });
                          }} />
                      </td>
                    ))}
                    <td style={{ padding: "4px 8px" }}>{posto.precoAtualizadoEm || "—"}</td>
                    <td style={{ padding: "4px 8px" }}>
                      <button type="button" className="outline-btn"
                        onClick={() => { if (window.confirm(`Excluir o posto ${posto.nome}?`)) deleteDoc(doc(db, "postos_combustivel", posto.id)); }}>
                        Excluir
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p style={{ fontSize: 13.5, margin: 0 }}>Nenhum posto cadastrado ainda — cadastre o primeiro acima (latitude/longitude pelo Google Maps: botão direito no ponto).</p>}
      </section>
  );
}
