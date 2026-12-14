import BasesConsulta from "./BasesConsulta";
import LoginScreen from "./LoginScreen";
import AbastecimentoScreen from "./screens/AbastecimentoScreen";
import ChecklistScreen from "./screens/ChecklistScreen";
import DocumentosScreen from "./screens/DocumentosScreen";
import ReservasScreen from "./screens/ReservasScreen";
import SolicitacoesScreen from "./screens/SolicitacoesScreen";
import ViagemScreen from "./screens/ViagemScreen";
import PneusScreen from "./screens/PneusScreen";
import DocumentosVeiculoScreen from "./screens/DocumentosVeiculoScreen";
import InfracoesScreen from "./screens/InfracoesScreen";
import InicioScreen from "./screens/InicioScreen";
import VeiculosOnlineScreen from "./screens/VeiculosOnlineScreen";
import { iniciarPresenca } from "./services/presenca";
import React, { useState, useEffect } from "react";
import { SafeAreaView, View, Image, Text, TextInput, Pressable, StyleSheet, ScrollView } from "react-native";
import { getFirestore, doc, getDoc, collection, addDoc, serverTimestamp } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { initializeApp } from "firebase/app";
import { initializeAuth, getReactNativePersistence, onAuthStateChanged, signInWithCustomToken, signOut } from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { mobileModules, fieldFlows, checklistPreventiva, maintenanceTypes, daysUntilMobile, plateId } from "./operationSchema";

function createAuth() {
  const app = initializeApp({
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || "AIzaSyBX8zVo6GZaghQer6mQetlBJG5w6sH41HE",
    authDomain: "faroldasmetaseixo.firebaseapp.com",
    projectId: "faroldasmetaseixo",
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID || "1:549584145820:web:5abd21607a2a88b54f0c59",
  });
  db = getFirestore(app);
  storage = getStorage(app, "gs://faroldasmetaseixo.firebasestorage.app");
  return initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
}

let auth;
let startupError;
let db;
let storage;
const DRAFTS_KEY = "eixo-sp-drafts-v1";
const DRIVER_LOGIN_URL = process.env.EXPO_PUBLIC_DRIVER_LOGIN_URL || "https://us-central1-faroldasmetaseixo.cloudfunctions.net/driverLogin";
const TABS = [
  ["inicio", "Início"],
  ["consulta", "Veículo"],
  ["reservas", "Pool · Reserva"],
  ["checklist", "Checklist"],
  ["viagem", "Registro Viagem"],
  ["abastecimento", "Abastecimento"],
  ["solicitacoes", "Solicitações"],
  ["pneus", "Gestão de Pneus"],
  ["documentos", "Meus documentos"],
  ["docsVeiculo", "Docs do veículo"],
  ["infracoes", "Minhas infrações"],
  ["online", "Veículos online"],
  ["bases", "Bases operacionais"],
  ["manutencao", "Manutenção"],
  ["pendencias", "Pendências"],
];

function statusLabel(days) {
  if (days === null) return { text: "Sem validade informada", tone: "#94a3b8" };
  if (days < 0) return { text: `Vencido há ${-days} dias`, tone: "#ef4444" };
  if (days <= 30) return { text: `Vence em ${days} dias`, tone: "#f59e0b" };
  return { text: `Conforme · ${days} dias`, tone: "#22c55e" };
}

export default function App() {
  const [user, setUser] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState(null);
  const [tab, setTab] = useState("inicio");
  // Consulta por placa (leitura pública de documentacao_veiculos)
  const [plate, setPlate] = useState("");
  const [plateResult, setPlateResult] = useState(null);
  const [plateBusy, setPlateBusy] = useState(false);
  const [plateError, setPlateError] = useState("");
  // Manutenção / corretiva (rascunho local)
  const [maintPlate, setMaintPlate] = useState("");
  const [maintType, setMaintType] = useState("Corretiva");
  const [maintDesc, setMaintDesc] = useState("");
  const [maintKm, setMaintKm] = useState("");
  const [checks, setChecks] = useState({});
  const [drafts, setDrafts] = useState([]);
  const [draftMsg, setDraftMsg] = useState("");
  const [driverId, setDriverId] = useState("");
  const [presenca, setPresenca] = useState(null);

  useEffect(() => {
    try {
      auth = auth || createAuth();
      return onAuthStateChanged(auth, async (u) => { try { if (u) { const c=(await u.getIdTokenResult()).claims; if (c.role!=="condutor" || !c.driverId) { await signOut(auth); u=null; setDriverId(""); } else setDriverId(String(c.driverId)); } else setDriverId(""); setUser(u); } catch { setUser(null); setDriverId(""); } finally { setReady(true); } }, (e) => { setError(e.code || "Falha na autenticação"); setReady(true); });
    } catch (e) {
      startupError = e.code || e.message || "Falha na inicialização";
      setError(startupError);
      setReady(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setProfile(null);
    if (user && db) getDoc(doc(db, "mobile_profiles", user.uid)).then((d) => { if (active) setProfile(d.exists() ? d.data() : null); }).catch(() => { if (active) setError("Não foi possível consultar o cadastro."); });
    return () => { active = false; };
  }, [user]);

  // Localização vinculada à matrícula: com o app aberto, envia no máximo
  // 1x a cada 15 min e somente se o condutor se deslocou >= 100 m.
  useEffect(() => {
    if (!user || !driverId || !profile || !db) { setPresenca(null); return undefined; }
    let parar = null;
    let cancelado = false;
    iniciarPresenca({ db, driverId, profile, onStatus: (status) => { if (!cancelado) setPresenca(status); } })
      .then((fn) => { if (cancelado) fn(); else parar = fn; })
      .catch(() => { if (!cancelado) setPresenca({ estado: "erro" }); });
    return () => { cancelado = true; if (parar) parar(); };
  }, [user, driverId, profile]);

  useEffect(() => {
    AsyncStorage.getItem(DRAFTS_KEY).then((raw) => { if (raw) setDrafts(JSON.parse(raw)); }).catch(() => {});
  }, []);

  async function saveDraft(draft) {
    const next = [draft, ...drafts].slice(0, 50);
    setDrafts(next);
    await AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(next));
  }

  async function login() {
    if (!auth) { setError(startupError || "Firebase indisponível"); return; }
    setBusy(true); setError("");
    try {
      if (!/^\d{1,20}$/.test(email.trim())) { setError("Informe a matrícula (somente números)."); return; }
      let response;
      let timeout;
      try {
        const controller = new AbortController();
        timeout = setTimeout(() => controller.abort(), 15000);
        response = await fetch(DRIVER_LOGIN_URL, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ matricula: email.trim().replace(/^0+(?=\d)/, ""), senha: /^\d+$/.test(password) ? password.replace(/^0+(?=\d)/, "") : password }),
          signal: controller.signal,
        });
      } catch {
        setError("Não foi possível acessar o serviço de login. Verifique a internet e tente novamente.");
        return;
      } finally {
        if (timeout) clearTimeout(timeout);
      }
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        // 404 = função driverLogin ainda não publicada no Firebase;
        // 401 = matrícula/senha não conferem; 429 = muitas tentativas.
        if (response.status === 404) setError("Serviço de login indisponível no momento. Avise a equipe de Frotas.");
        else if (response.status === 429) setError("Muitas tentativas. Aguarde alguns minutos e tente novamente.");
        else if (response.status === 401) setError("Matrícula ou senha não conferem. Confira e tente novamente.");
        else if (response.status >= 500) setError("O serviço de login está temporariamente indisponível. Tente novamente em instantes.");
        else setError(result?.error || "Serviço de login indisponível no momento. Tente novamente.");
        return;
      }
      if (!result?.token) { setError("Serviço de login indisponível no momento. Tente novamente."); return; }
      await signInWithCustomToken(auth, result.token);
      setPassword("");
    } catch (e) {
      setError("Não foi possível entrar. Confira suas credenciais.");
    } finally { setBusy(false); }
  }

  async function lookupPlate() {
    const id = plateId(plate);
    if (!id) { setPlateError("Informe a placa do veículo."); return; }
    setPlateBusy(true); setPlateError(""); setPlateResult(null);
    try {
      const snap = await getDoc(doc(db, "documentacao_veiculos", id));
      if (!snap.exists()) { setPlateError(`Placa ${id} não encontrada na base documental.`); return; }
      setPlateResult({ id: snap.id, ...snap.data() });
    } catch (e) {
      setPlateError("Não foi possível consultar a placa. Verifique a conexão.");
    } finally { setPlateBusy(false); }
  }

  async function saveMaintenance() {
    if (!maintPlate.trim() || !maintDesc.trim()) { setDraftMsg("Informe a placa e a descrição da falha."); return; }
    if (!driverId) { setDraftMsg("Sessão sem vínculo de condutor. Saia e entre novamente pela matrícula."); return; }
    try {
      const itens = checklistPreventiva.filter((c) => checks[c]);
      await addDoc(collection(db, "solicitacoes_mobile"), {
        driverId,
        matricula: String(profile?.matricula || ""),
        nomeCondutor: String(profile?.nome || ""),
        placa: plateId(maintPlate),
        tipo: maintType === "Preventiva" ? "manutencao_preventiva" : "manutencao_corretiva",
        titulo: "Manutenção " + maintType,
        descricao: maintDesc.trim() + (maintKm ? " | Hodômetro: " + maintKm + " km" : "") + (itens.length ? " | Checklist preventiva: " + itens.join(", ") : ""),
        dataPreferida: "",
        status: "Solicitada",
        criadoEm: serverTimestamp(),
      });
      setDraftMsg("Solicitação de manutenção enviada. A equipe de Frotas recebe na versão web e você acompanha na aba Solicitações.");
      setMaintDesc(""); setMaintKm(""); setChecks({});
    } catch (e) {
      setDraftMsg("Não foi possível enviar. Verifique a conexão e tente novamente.");
    }
  }


  const activeModules = mobileModules.filter((m) => m.status === "active");

  if (ready && !user) return <LoginScreen matricula={email} setMatricula={setEmail} password={password} setPassword={setPassword} login={login} busy={busy} error={error} />;

  return (
    <SafeAreaView style={s.root}>
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.brandCard}>
          <Image source={require("./assets/logo-eixo.png")} style={{ width: 240, height: 52, maxWidth: "100%" }} resizeMode="contain" accessibilityLabel="EIXO SP" />
        </View>
        <Text style={s.title}>Gestão de Frotas</Text>
        {!ready ? <Text style={s.text}>Carregando…</Text> : user ? (
          <>
            <Text style={s.text}>Sessão autenticada</Text>
            {profile ? (
              <View style={s.profileCard}>
                {[["Condutor", profile.nome], ["Matrícula", profile.matricula], ["Cargo", profile.cargo], ["Unidade", profile.unidade], ["Centro de custo", profile.centroCusto], ["Categoria CNH", profile.categoriaCnh], ["Vencimento CNH", profile.validadeCnh], ["Pontuação ativa CNH", profile.pontuacaoCnh], ["Status CNH", profile.statusCnh], ["Placa do veículo", profile.placaVeiculo]].filter(([, value]) => value).map(([label, value]) => (
                  <Text key={label} style={s.text}>{label}: {value || "Não informado"}</Text>
                ))}
              </View>
            ) : <Text style={s.text}>Cadastro individual ainda não vinculado à conta.</Text>}
            {presenca ? (
              <Text style={s.text}>
                {presenca.estado === "ativa"
                  ? `Localização ativa para a matrícula ${profile?.matricula || ""}${presenca.ultimaEnvioEm ? ` · último envio às ${new Date(presenca.ultimaEnvioEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""} (atualiza no máximo a cada 15 min, só se você se deslocar)`
                  : presenca.estado === "negada"
                    ? "Localização não autorizada neste aparelho. Ative a permissão para a operação acompanhar sua posição pela matrícula."
                    : "Localização indisponível no momento."}
              </Text>
            ) : null}

            <View style={s.tabs}>
              {TABS.map(([id, label]) => (
                <Pressable key={id} style={[s.tab, tab === id && s.tabActive]} onPress={() => { setTab(id); setDraftMsg(""); }}>
                  <Text style={[s.tabText, tab === id && s.tabTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </View>

            {tab === "inicio" && driverId && <InicioScreen db={db} driverId={driverId} profile={profile} irPara={setTab} />}
            {tab === "bases" && <BasesConsulta db={db}/>}
            {tab === "consulta" && (
              <View style={s.card}>
                <Text style={s.cardTitle}>{fieldFlows.consulta.title}</Text>
                <Text style={s.text}>{fieldFlows.consulta.hint}</Text>
                <TextInput style={s.input} placeholder="Placa (ex.: ABC1234)" placeholderTextColor="#94a3b8" autoCapitalize="characters" value={plate} onChangeText={setPlate} />
                <Pressable disabled={plateBusy} style={s.button} onPress={lookupPlate}><Text style={s.buttonText}>{plateBusy ? "Consultando…" : "Consultar placa"}</Text></Pressable>
                {plateError ? <Text style={s.error}>{plateError}</Text> : null}
                {plateResult && (
                  <View style={{ gap: 8, marginTop: 8 }}>
                    <Text style={s.text}>Placa: {plateResult.placa || plateResult.id}</Text>
                    <Text style={s.text}>CRLV anexado: {plateResult.crlv?.storagePath ? "Sim" : "Não informado"}</Text>
                    {[["Tacógrafo", plateResult.dadosDocumentais?.tacografoDataValidade], ["Fumaça preta", plateResult.dadosDocumentais?.fumacaPretaDataLimite]].map(([label, date]) => {
                      const st = statusLabel(daysUntilMobile(date));
                      return <Text key={label} style={[s.text, { color: st.tone }]}>{label}: {st.text}{date ? ` · ${String(date).slice(0, 10)}` : ""}</Text>;
                    })}
                    <Text style={s.text}>Disponibilidade: {plateResult.veiculo?.statusVeiculo || plateResult.veiculo?.status || "Não informada"}</Text>
                    <Text style={s.text}>Km atual registrado: {plateResult.kmAtual ? `${Number(plateResult.kmAtual).toLocaleString("pt-BR")} km` : "ainda não registrado pelo app"}</Text>
                  </View>
                )}
              </View>
            )}

            {tab === "manutencao" && (
              <View style={s.card}>
                <Text style={s.cardTitle}>{fieldFlows.manutencao.title}</Text>
                <Text style={s.text}>{fieldFlows.manutencao.hint}</Text>
                <TextInput style={s.input} placeholder="Placa" placeholderTextColor="#94a3b8" autoCapitalize="characters" value={maintPlate} onChangeText={setMaintPlate} />
                <View style={s.chips}>
                  {maintenanceTypes.map((t) => (
                    <Pressable key={t} style={[s.chip, maintType === t && s.chipActive]} onPress={() => setMaintType(t)}>
                      <Text style={[s.chipText, maintType === t && s.chipTextActive]}>{t}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput style={[s.input, { minHeight: 90, textAlignVertical: "top" }]} placeholder="Descrição da falha / serviço" placeholderTextColor="#94a3b8" multiline value={maintDesc} onChangeText={setMaintDesc} />
                <TextInput style={s.input} placeholder="Hodômetro (km)" placeholderTextColor="#94a3b8" keyboardType="numeric" value={maintKm} onChangeText={setMaintKm} />
                <Text style={s.cardTitle}>Checklist de preventiva</Text>
                {checklistPreventiva.map((item) => (
                  <Pressable key={item} style={s.checkRow} onPress={() => setChecks((o) => ({ ...o, [item]: !o[item] }))}>
                    <Text style={s.checkBox}>{checks[item] ? "☑" : "☐"}</Text>
                    <Text style={s.text}>{item}</Text>
                  </Pressable>
                ))}
                <Text style={s.text}>Foto de avaria do veículo da reserva: use a aba Checklist.</Text>
                <Pressable style={s.button} onPress={saveMaintenance}><Text style={s.buttonText}>Enviar solicitação</Text></Pressable>
                {draftMsg ? <Text style={s.text}>{draftMsg}</Text> : null}
              </View>
            )}

            {tab === "reservas" && driverId && <ReservasScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "checklist" && driverId && <ChecklistScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "abastecimento" && driverId && <AbastecimentoScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "documentos" && driverId && <DocumentosScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "solicitacoes" && driverId && <SolicitacoesScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "viagem" && driverId && <ViagemScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "pneus" && driverId && <PneusScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "docsVeiculo" && driverId && <DocumentosVeiculoScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "infracoes" && driverId && <InfracoesScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "online" && driverId && <VeiculosOnlineScreen db={db} storage={storage} driverId={driverId} profile={profile} />}

            {tab === "pendencias" && (
              <View style={s.card}>
                <Text style={s.cardTitle}>{fieldFlows.pendencias.title}</Text>
                <Text style={s.text}>{fieldFlows.pendencias.hint}</Text>
                <Text style={s.text}>Módulos ativos neste aparelho: {activeModules.map((m) => m.title).join(" · ")}</Text>
                <Text style={s.text}>Multas vinculadas ao condutor só aparecem após validação de um editor — a consulta de multas é restrita no Firestore.</Text>
                {drafts.length === 0 ? <Text style={s.text}>Nenhum rascunho salvo neste aparelho.</Text> : drafts.map((d, i) => (
                  <View key={i} style={s.draftRow}>
                    <Text style={s.text}>{d.kind === "manutencao" ? "Manutenção" : "Abastecimento"} · {d.placa} · {String(d.createdAt || "").slice(0, 10)}</Text>
                    <Text style={s.text}>{d.descricao || `${d.litros || ""} L`}</Text>
                  </View>
                ))}
              </View>
            )}

            <Pressable style={s.button} onPress={() => signOut(auth)}><Text style={s.buttonText}>Sair</Text></Pressable>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f2f6fb" },
  content: { padding: 18, paddingBottom: 32, flexGrow: 1, justifyContent: "center", gap: 14 },
  brandCard: { backgroundColor: "white", borderRadius: 14, padding: 16, alignItems: "center", borderWidth: 1, borderColor: "#dbe4ef", elevation: 2 },
  title: { color: "#173b75", fontSize: 24, fontWeight: "800", textAlign: "center" },
  text: { color: "#29415f", fontSize: 16, lineHeight: 23 },
  error: { color: "#b42318", fontSize: 15, lineHeight: 21 },
  input: { backgroundColor: "white", color: "#102a43", padding: 15, borderRadius: 10, fontSize: 16, borderWidth: 1, borderColor: "#cbd8e7" },
  button: { backgroundColor: "#0066ff", padding: 16, borderRadius: 10, elevation: 2 },
  buttonText: { color: "white", fontWeight: "800", textAlign: "center", fontSize: 15, textTransform: "uppercase", letterSpacing: 0.4 },
  profileCard: { backgroundColor: "white", padding: 16, borderRadius: 12, gap: 6, borderWidth: 1, borderColor: "#dbe4ef", elevation: 2 },
  card: { backgroundColor: "white", padding: 16, borderRadius: 12, gap: 12, borderWidth: 1, borderColor: "#dbe4ef", elevation: 2 },
  cardTitle: { color: "#173b75", fontSize: 20, fontWeight: "800", textAlign: "center" },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tab: { backgroundColor: "white", paddingVertical: 11, paddingHorizontal: 13, borderRadius: 999, borderWidth: 1, borderColor: "#cbd8e7" },
  tabActive: { backgroundColor: "#0066ff", borderColor: "#0066ff" },
  tabText: { color: "#29415f", fontWeight: "700" },
  tabTextActive: { color: "white" },
  chips: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: { backgroundColor: "#edf4ff", paddingVertical: 10, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: "#b8d2f5" },
  chipActive: { backgroundColor: "#0066ff", borderColor: "#0066ff" },
  chipText: { color: "#29415f", fontWeight: "700" },
  chipTextActive: { color: "white" },
  checkRow: { flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 6 },
  checkBox: { color: "#0066ff", fontSize: 20 },
  draftRow: { backgroundColor: "#edf4ff", padding: 12, borderRadius: 10, gap: 4, borderWidth: 1, borderColor: "#d6e6ff" },
});
