import { Suspense, lazy, useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc } from "firebase/firestore";
import { getDownloadURL, getMetadata, ref, uploadBytesResumable } from "firebase/storage";
import { db, storage } from "../services/firebase";
import { buscarCobliAoVivo } from "../services/cobliAoVivo";
import { readCrlvPdf } from "../utils/crlvPdf";

// Cadastro de veículos simplificado (decisão do Rafael): só informações
// do CRLV. Cadastrar ou atualizar = subir o anexo do CRLV (PDF); o
// sistema lê placa, RENAVAM, chassi, modelo, anos, cor, combustível,
// espécie/tipo, categoria, exercício e proprietário direto do documento,
// preserva o PDF no Storage com histórico de versões e amarra a placa
// em documentacao_veiculos (base que app/reserva/checklist consultam).
// Para lote, o importador ZIP de CRLVs continua abaixo.

const CrlvZipImporter = lazy(() => import("./CrlvZipImporter.jsx"));
const placaId = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function sha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export default function CadastroVeiculosCrlv({ canEdit }) {
  const [rows, setRows] = useState([]);
  const [previa, setPrevia] = useState([]);
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [busca, setBusca] = useState("");
  const [filtroDash, setFiltroDash] = useState("");
  const [ficha, setFicha] = useState(null);
  const [editando, setEditando] = useState({});
  const [manual, setManual] = useState(null);

  async function load() {
    if (!canEdit) return;
    try {
      const [s, cobli] = await Promise.all([
        getDocs(collection(db, "veiculos")),
        buscarCobliAoVivo().catch(() => ({ veiculos: [] })),
      ]);
      const cadastrados = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      const ids = new Set(cadastrados.map((r) => placaId(r.placa || r.id)));
      // Veículos da Cobli ainda sem cadastro aparecem como pendentes de CRLV.
      const pendentesCobli = (cobli.veiculos || [])
        .filter((v) => !ids.has(placaId(v.placa || v.id)))
        .map((v) => ({
          id: v.id, placa: v.placa || v.id, modelo: v.modelo, marca: v.marca,
          especieTipo: v.tipoVeiculo, origemCadastro: "Cobli", pendenteCrlv: true,
        }));
      setRows([...cadastrados, ...pendentesCobli]
        .sort((a, b) => String(a.placa || a.id).localeCompare(String(b.placa || b.id))));
    } catch (e) { setInfo(e.message); }
  }
  useEffect(() => { load(); }, [canEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  async function analisar(files) {
    const lista = [...files].filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (!lista.length) { setInfo("Selecione o PDF do CRLV."); return; }
    setBusy(true); setInfo("Lendo CRLV…");
    try {
      const itens = [];
      for (const file of lista) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const dados = await readCrlvPdf(bytes);
        itens.push({ file, bytes, dados, existe: rows.some((r) => placaId(r.placa || r.id) === dados.placa) });
      }
      setPrevia(itens);
      setInfo(`${itens.length} CRLV(s) lido(s). Confira e confirme para cadastrar/atualizar.`);
    } catch (e) {
      setInfo(`Não consegui ler o CRLV: ${e.message}`);
    } finally { setBusy(false); }
  }

  async function confirmar() {
    if (!canEdit || busy || !previa.length) return;
    setBusy(true);
    let salvos = 0;
    const erros = [];
    for (const { file, bytes, dados } of previa) {
      try {
        if (dados.incompletos?.length) throw new Error(`campos não lidos: ${dados.incompletos.join(", ")}`);
        const id = dados.placa;
        const checksum = await sha256(bytes);
        const storagePath = `veiculos/${id}/crlv/${checksum}.pdf`;
        const objectRef = ref(storage, storagePath);
        let jaExiste = false;
        try { await getMetadata(objectRef); jaExiste = true; }
        catch (e) { if (e.code !== "storage/object-not-found") throw e; }
        if (!jaExiste) {
          const task = uploadBytesResumable(objectRef, bytes, {
            contentType: "application/pdf",
            customMetadata: { sha256: checksum, placa: id, exercicio: dados.exercicioCrlv },
          });
          await new Promise((ok, fail) => task.on("state_changed", null, fail, ok));
        }
        const patch = {
          placa: id,
          renavam: dados.renavam, chassi: dados.chassi,
          modelo: dados.modelo, marca: dados.marca,
          anoFabricacao: dados.anoFabricacao, anoModelo: dados.anoModelo,
          cor: dados.cor, combustivel: dados.combustivel,
          especieTipo: dados.especieTipo, categoria: dados.categoria,
          carroceria: dados.carroceria, exercicioCrlv: dados.exercicioCrlv,
          proprietarioCrlv: dados.proprietario, observacoesCrlv: dados.observacoesCrlv,
          alertasCrlv: dados.alertas || [],
          statusCrlv: dados.alertas?.length ? "A conferir — alertas" : "Aguardando conferência",
          dadosCrlv: dados, origemCrlv: "Anexo CRLV", crlvAnexado: true,
          atualizadoEm: new Date().toISOString(),
        };
        await setDoc(doc(db, "veiculos", id), { ...patch, pendenteCrlv: false }, { merge: true });
        // Base de placas do app/reserva/checklist, só com dados do CRLV.
        await setDoc(doc(db, "documentacao_veiculos", id), {
          placa: id, modelo: dados.modelo, marca: dados.marca,
          combustivel: dados.combustivel, especieTipo: dados.especieTipo,
          exercicioCrlv: dados.exercicioCrlv,
          crlv: { storagePath, nome: file.name, sha256: checksum },
          pendenteCrlv: false,
          atualizadoEm: new Date().toISOString(),
        }, { merge: true });
        await setDoc(doc(db, "veiculos", id, "documentos", `crlv_${checksum}`), {
          tipo: "crlv", nome: file.name, path: storagePath, sha256: checksum,
          referencia: dados.exercicioCrlv, status: "Aguardando conferência",
          alertas: dados.alertas || [], origem: "Anexo CRLV",
          criadoEm: serverTimestamp(), criadoEmLocal: Date.now(),
        }, { merge: true });
        salvos += 1;
      } catch (e) {
        erros.push(`${file.name}: ${e.message}`);
      }
    }
    setPrevia([]);
    await load();
    setInfo(`${salvos} veículo(s) cadastrado(s)/atualizado(s) pelo CRLV.${erros.length ? " Erros: " + erros.join(" | ") : ""}`);
    setBusy(false);
  }

  if (!canEdit) return <section className="panel" style={{ padding: 20 }}><p>Entre com uma conta ADM.</p></section>;
  const locadoraDe = (r) => String(r.Locadora || r.locadora || r["Locadora Veículo"] || "Sem locadora / próprio").trim() || "Sem locadora / próprio";
  const vencimentoCrlv = (r) => {
    const exercicio = Number(r.exercicioCrlv || r["Exercício"] || r.exercicio || 0);
    const placa = placaId(r.placa || r.Placa || r.id);
    const final = placa.slice(-1);
    if (!exercicio || !/\d/.test(final)) return null;
    const mes = { "1": 7, "2": 7, "3": 8, "4": 8, "5": 9, "6": 9, "7": 10, "8": 10, "9": 11, "0": 12 }[final];
    return new Date(exercicio + 1, mes, 0);
  };
  const diasParaVencer = (r) => {
    const v = vencimentoCrlv(r);
    return v ? Math.ceil((v - Date.now()) / 86400000) : null;
  };
  const filtrados = rows.filter((r) => {
    if (filtroDash === "__sem_crlv" && (r.crlvAnexado || r.crlvStoragePath || r.crlv?.storagePath)) return false;
    if (filtroDash === "__vencendo") { const d = diasParaVencer(r); if (d === null || d > 60) return false; }
    if (filtroDash && !filtroDash.startsWith("__") && locadoraDe(r) !== filtroDash) return false;
    return [r.placa, r.Placa, r.modelo, r.Modelo, r.marca, r.Marca, r.renavam, r.Renavam].some((v) =>
      String(v || "").toUpperCase().includes(busca.toUpperCase()));
  });

  return (
    <section className="panel" style={{ padding: 20 }}>
      <h2>Cadastro de veículos — CRLV</h2>
      <p style={{ color: "#475569" }}>
        Simples assim: suba o <strong>PDF do CRLV</strong> e o veículo é cadastrado ou atualizado
        com as informações do documento. Se precisar, cadastre manual.
      </p>
      <button type="button" className="solid-btn" onClick={() => setManual(manual ? null : {})}>
        {manual ? "Fechar cadastro manual" : "Cadastrar veículo manual"}
      </button>
      {manual && (
        <form style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12, margin: "16px 0",
          background: "#0B1120", borderRadius: 18, padding: 18, color: "#e5edff" }}
          onSubmit={async (e) => {
            e.preventDefault();
            const id = placaId(manual.placa);
            if (id.length < 7) { setInfo("Informe a placa completa."); return; }
            setBusy(true);
            try {
              const dados = { ...manual, placa: id, Placa: id, Status: "ATIVO",
                pendenteCrlv: true, origemCadastro: "Manual",
                atualizadoEm: new Date().toISOString() };
              await setDoc(doc(db, "veiculos", id), dados, { merge: true });
              await setDoc(doc(db, "documentacao_veiculos", id), dados, { merge: true });
              setInfo(`Veículo ${id} cadastrado. Anexe o CRLV quando tiver.`);
              setManual(null); await load();
            } catch (err) { setInfo(err.message); }
            setBusy(false);
          }}>
          {[["placa", "Placa*"], ["marca", "Marca"], ["modelo", "Modelo"], ["anoModelo", "Ano modelo"],
            ["combustivel", "Combustível"], ["locadora", "Locadora (vazio = próprio)"],
            ["unidade", "Unidade/base"], ["centroCusto", "Centro de custo"],
            ["renavam", "Renavam"], ["chassi", "Chassi"]].map(([k, rotulo]) => (
            <label key={k} style={{ display: "grid", gap: 4, fontWeight: 700 }}>{rotulo}
              <input value={manual[k] || ""} style={{ height: 42, borderRadius: 10, padding: "0 12px" }}
                onChange={(e) => setManual({ ...manual, [k]: e.target.value })} />
            </label>
          ))}
          <button type="submit" className="solid-btn" disabled={busy}>Salvar veículo</button>
        </form>
      )}
      {(() => {
        const porLocadora = {};
        for (const r of rows) {
          const loc = String(r.Locadora || r.locadora || r["Locadora Veículo"] || "Sem locadora / próprio").trim() || "Sem locadora / próprio";
          const pesado = /pesad|caminh/i.test(`${r.ClassificacaoVelocidade || ""} ${r.porteCobli || ""} ${r.tipoVeiculo || ""} ${r.Tipo || ""}`);
          porLocadora[loc] = porLocadora[loc] || { loc, leves: 0, pesados: 0, total: 0 };
          porLocadora[loc][pesado ? "pesados" : "leves"] += 1;
          porLocadora[loc].total += 1;
        }
        const lista = Object.values(porLocadora).sort((a, b) => b.total - a.total);
        if (!lista.length) return null;
        return (
          <div style={{ margin: "16px 0" }}>
            <h3>Veículos por locadora</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 12 }}>
              {lista.map((x) => (
                <button type="button" key={x.loc} onClick={() => setFiltroDash(filtroDash === x.loc ? "" : x.loc)}
                  style={{ textAlign: "left", cursor: "pointer", background: "linear-gradient(135deg,#0a0f1e,#111827)",
                  border: filtroDash === x.loc ? "3px solid #FFD700" : "1px solid #FFD700", borderRadius: 18, padding: 16, color: "#fff" }}>
                  <div style={{ fontWeight: 800, color: "#FFD700" }}>{x.loc}</div>
                  <div style={{ fontSize: 30, fontWeight: 900 }}>{x.total}</div>
                  <div style={{ fontSize: 14 }}>Leves: <strong>{x.leves}</strong> · Pesados: <strong>{x.pesados}</strong></div>
                  <div style={{ fontSize: 12, color: "#FFD700" }}>{filtroDash === x.loc ? "Filtro ativo — clique para limpar" : "Clique para filtrar"}</div>
                </button>
              ))}
              {(() => {
                const semCrlv = rows.filter((r) => !(r.crlvAnexado || r.crlvStoragePath || r.crlv?.storagePath)).length;
                const vencendo = rows.filter((r) => { const d = diasParaVencer(r); return d !== null && d <= 60; }).length;
                const card = (chave, titulo, total, detalhe) => (
                  <button type="button" key={chave} onClick={() => setFiltroDash(filtroDash === chave ? "" : chave)}
                    style={{ textAlign: "left", cursor: "pointer", background: "#7f1d1d",
                      border: filtroDash === chave ? "3px solid #FFD700" : "1px solid #fca5a5",
                      borderRadius: 18, padding: 16, color: "#fff" }}>
                    <div style={{ fontWeight: 800, color: "#fecaca" }}>{titulo}</div>
                    <div style={{ fontSize: 30, fontWeight: 900 }}>{total}</div>
                    <div style={{ fontSize: 14 }}>{detalhe}</div>
                    <div style={{ fontSize: 12, color: "#FFD700" }}>{filtroDash === chave ? "Filtro ativo — clique para limpar" : "Clique para filtrar"}</div>
                  </button>
                );
                return (<>
                  {card("__sem_crlv", "Sem CRLV anexado", semCrlv, "veículo(s) aguardando documento")}
                  {card("__vencendo", "CRLV vencendo em até 60 dias", vencendo, "pela regra do final da placa (Detran-SP)")}
                </>);
              })()}
            </div>
          </div>
        );
      })()}
      <label className="field">
        <span>Subir CRLV (PDF, um ou vários)</span>
        <input type="file" accept=".pdf,application/pdf" multiple disabled={busy}
          onChange={(e) => { analisar(e.target.files); e.target.value = ""; }} />
      </label>
      <p role="status">{info}</p>
      {previa.length ? (
        <div style={{ border: "1.5px solid #e2e8f0", borderRadius: 12, padding: 14, marginBottom: 14 }}>
          {previa.map(({ dados, existe }, i) => (
            <p key={i} style={{ margin: "4px 0", fontSize: 14 }}>
              <strong>{dados.placa || "placa não lida"}</strong> · {dados.modelo} · {dados.anoFabricacao}/{dados.anoModelo}
              {" · "}{dados.combustivel} · exercício {dados.exercicioCrlv}
              {" · "}{existe ? "atualiza cadastro existente" : "novo cadastro"}
              {dados.incompletos?.length ? ` · ⚠️ não lido: ${dados.incompletos.join(", ")}` : ""}
              {dados.alertas?.length ? ` · ⚠️ ${dados.alertas.join("; ")}` : ""}
            </p>
          ))}
          <button className="solid-btn" disabled={busy} onClick={confirmar}>
            {busy ? "Gravando…" : "Confirmar cadastro pelo CRLV"}
          </button>
        </div>
      ) : null}

      <h3>Veículos cadastrados ({filtrados.length})
        {rows.some((r) => r.pendenteCrlv && !r.crlvAnexado)
          ? ` · ${rows.filter((r) => r.pendenteCrlv && !r.crlvAnexado).length} pendente(s) de anexar o CRLV (vieram da Cobli)`
          : ""}
      </h3>
      <input placeholder="Buscar placa, modelo ou RENAVAM" value={busca}
        onChange={(e) => setBusca(e.target.value)} style={{ marginBottom: 12 }} />
      <div className="driver-card-grid">
        {filtrados.slice(0, 60).map((r) => (
          <article className="driver-person-card" key={r.id}>
            <div className="driver-card-identity">
              <div className="driver-card-name">
                <h4 style={{ fontSize: 20, letterSpacing: ".5px" }}>{r.placa || r.Placa || r.id}</h4>
                <p>{[r.marca || r.Marca, r.modelo || r["Modelo Completo"] || r.Modelo].filter(Boolean).join(" · ") || "Modelo não informado"}</p>
                {r.pendenteCrlv && !r.crlvAnexado
                  ? <p style={{ color: "#b45309", fontWeight: 800, fontSize: 12.5 }}>
                      ⏳ Pendente: anexar o CRLV{r.origemCadastro === "Cobli" ? " (veículo da Cobli)" : ""}
                    </p> : null}
              </div>
            </div>
            <div className="driver-card-details">
              <div><small>STATUS</small><b>{r.Status || r.status || "ATIVO"}</b></div>
              <div><small>ANO</small><b>{[r.anoFabricacao || r["Ano Fabricação"], r.anoModelo || r["Ano Modelo"]].filter(Boolean).join("/") || "—"}</b></div>
              <div><small>COMBUSTÍVEL</small><b>{r.combustivel || r["Combustível"] || "—"}</b></div>
              <div><small>BASE / UNIDADE</small><b>{r["Base Operacional"] || r.Unidade || r.cor || r.Cor || "—"}</b></div>
              <div><small>TIPO</small><b>{r["Tipo Veículo"] || r.especieTipo || "—"}</b></div>
              <div><small>DISPOSITIVO COBLI</small><b>{r.codigoDispositivoCobli || r.cobliDeviceId || "—"}</b></div>
            </div>
            <div className="driver-card-footer">
              <button type="button" className="outline-btn"
                onClick={() => {
                  window.history.pushState({}, "", `/farol/veiculo/${placaId(r.placa || r.Placa || r.id)}`);
                  window.dispatchEvent(new window.PopStateEvent("popstate"));
                }}>
                Abrir cadastro
              </button>
              {(r.crlvStoragePath || r.crlv?.storagePath) ? (
                <button type="button" className="solid-btn" onClick={async () => {
                  try {
                    const url = await getDownloadURL(ref(storage, r.crlvStoragePath || r.crlv.storagePath));
                    window.open(url, "_blank", "noopener");
                  } catch { setInfo("Não foi possível abrir o CRLV agora."); }
                }}>Ver CRLV</button>
              ) : null}
              <label style={{ cursor: "pointer", fontWeight: 700, fontSize: 13 }}>
                {r.pendenteCrlv && !r.crlvAnexado ? "Anexar o CRLV" : "Atualizar subindo novo CRLV"}
                <input type="file" accept=".pdf,application/pdf" disabled={busy} style={{ display: "none" }}
                  onChange={(e) => { analisar(e.target.files); e.target.value = ""; }} />
              </label>
            </div>
          </article>
        ))}
      </div>
      {filtrados.length > 60 ? (
        <p style={{ color: "#64748b", fontSize: 13 }}>
          Mostrando 60 de {filtrados.length} — use a busca por placa, modelo ou RENAVAM para achar o veículo.
        </p>
      ) : null}


      <details style={{ marginTop: 20 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>Importar vários CRLVs de uma vez (ZIP)</summary>
        <Suspense fallback={<p className="feedback">Carregando módulo…</p>}>
          <CrlvZipImporter canEdit={canEdit} onImported={load} />
        </Suspense>
      </details>
    </section>
  );
}
