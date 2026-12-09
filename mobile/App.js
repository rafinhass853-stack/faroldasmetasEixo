import React, { useState, useEffect } from "react";
import { SafeAreaView, View, Image, Text, TextInput, Pressable, StyleSheet, ScrollView } from "react-native";
import { getFirestore, doc, getDoc } from "firebase/firestore";
import { initializeApp } from "firebase/app";
import { initializeAuth, getReactNativePersistence, onAuthStateChanged, signInWithEmailAndPassword, signInWithCustomToken, signOut } from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { mobileModules, fieldFlows, checklistPreventiva, maintenanceTypes, fuelTotal, fuelAverage, daysUntilMobile, plateId } from "./operationSchema";

function createAuth() {
  const app = initializeApp({
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || "AIzaSyBX8zVo6GZaghQer6mQetlBJG5w6sH41HE",
    authDomain: "faroldasmetaseixo.firebaseapp.com",
    projectId: "faroldasmetaseixo",
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID || "1:549584145820:web:5abd21607a2a88b54f0c59",
  });
  db = getFirestore(app);
  return initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
}

let auth;
let startupError;
let db;
const DRAFTS_KEY = "eixo-sp-drafts-v1";
const TABS = [
  ["consulta", "Consulta"],
  ["manutencao", "Manutenção"],
  ["abastecimento", "Abastecimento"],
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
  const [tab, setTab] = useState("consulta");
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
  // Abastecimento (cálculo local)
  const [fuelPlate, setFuelPlate] = useState("");
  const [fuelKm, setFuelKm] = useState("");
  const [fuelPrevKm, setFuelPrevKm] = useState("");
  const [fuelLiters, setFuelLiters] = useState("");
  const [fuelPrice, setFuelPrice] = useState("");

  useEffect(() => {
    try {
      auth = auth || createAuth();
      return onAuthStateChanged(auth, (u) => { setUser(u); setReady(true); }, (e) => { setError(e.code || "Falha na autenticação"); setReady(true); });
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
      if (email.includes("@")) {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else {
        const response = await fetch("https://us-central1-faroldasmetaseixo.cloudfunctions.net/driverLogin", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ matricula: email.trim(), senha: password }),
        });
        if (!response.ok) throw new Error("Login indisponível");
        const result = await response.json();
        await signInWithCustomToken(auth, result.token);
      }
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
    const draft = {
      kind: "manutencao", tipo: maintType, placa: plateId(maintPlate), descricao: maintDesc.trim(),
      km: maintKm, checklist: checklistPreventiva.filter((c) => checks[c]), createdAt: new Date().toISOString(),
    };
    await saveDraft(draft);
    setDraftMsg("Rascunho salvo neste aparelho. Mostre-o a um editor para validar e lançar no sistema — ainda não foi enviado ao Firestore.");
    setMaintDesc(""); setMaintKm("");
  }

  async function saveFuel() {
    if (!fuelPlate.trim() || !fuelLiters) { setDraftMsg("Informe a placa e os litros abastecidos."); return; }
    const draft = {
      kind: "abastecimento", placa: plateId(fuelPlate), km: fuelKm, litros: fuelLiters, preco: fuelPrice,
      total: fuelTotal(fuelLiters, fuelPrice), media: fuelAverage(fuelPrevKm, fuelKm, fuelLiters),
      createdAt: new Date().toISOString(),
    };
    await saveDraft(draft);
    setDraftMsg(`Rascunho de abastecimento salvo neste aparelho${draft.total ? ` · total R$ ${draft.total.toFixed(2).replace(".", ",")}` : ""}. Valide com um editor para lançar no sistema.`);
  }

  const fuelTotalValue = fuelTotal(fuelLiters, fuelPrice);
  const fuelAvgValue = fuelAverage(fuelPrevKm, fuelKm, fuelLiters);
  const activeModules = mobileModules.filter((m) => m.status === "active");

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
                {[["Nome", profile.nome], ["Matrícula", profile.matricula], ["Cargo", profile.cargo], ["Unidade", profile.unidade], ["Centro de custo", profile.centroCusto]].map(([label, value]) => (
                  <Text key={label} style={s.text}>{label}: {value || "Não informado"}</Text>
                ))}
              </View>
            ) : <Text style={s.text}>Cadastro individual ainda não vinculado à conta.</Text>}

            <View style={s.tabs}>
              {TABS.map(([id, label]) => (
                <Pressable key={id} style={[s.tab, tab === id && s.tabActive]} onPress={() => { setTab(id); setDraftMsg(""); }}>
                  <Text style={[s.tabText, tab === id && s.tabTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </View>

            {tab === "consulta" && (
              <View style={s.card}>
                <Text style={s.cardTitle}>{fieldFlows.consulta.title}</Text>
                <Text style={s.text}>{fieldFlows.consulta.hint}</Text>
                <TextInput style={s.input} placeholder="Placa (ex.: ABC1234)" placeholderTextColor="#b8c5d9" autoCapitalize="characters" value={plate} onChangeText={setPlate} />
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
                  </View>
                )}
              </View>
            )}

            {tab === "manutencao" && (
              <View style={s.card}>
                <Text style={s.cardTitle}>{fieldFlows.manutencao.title}</Text>
                <Text style={s.text}>{fieldFlows.manutencao.hint}</Text>
                <TextInput style={s.input} placeholder="Placa" placeholderTextColor="#b8c5d9" autoCapitalize="characters" value={maintPlate} onChangeText={setMaintPlate} />
                <View style={s.chips}>
                  {maintenanceTypes.map((t) => (
                    <Pressable key={t} style={[s.chip, maintType === t && s.chipActive]} onPress={() => setMaintType(t)}>
                      <Text style={[s.chipText, maintType === t && s.chipTextActive]}>{t}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput style={[s.input, { minHeight: 90, textAlignVertical: "top" }]} placeholder="Descrição da falha / serviço" placeholderTextColor="#b8c5d9" multiline value={maintDesc} onChangeText={setMaintDesc} />
                <TextInput style={s.input} placeholder="Hodômetro (km)" placeholderTextColor="#b8c5d9" keyboardType="numeric" value={maintKm} onChangeText={setMaintKm} />
                <Text style={s.cardTitle}>Checklist de preventiva</Text>
                {checklistPreventiva.map((item) => (
                  <Pressable key={item} style={s.checkRow} onPress={() => setChecks((o) => ({ ...o, [item]: !o[item] }))}>
                    <Text style={s.checkBox}>{checks[item] ? "☑" : "☐"}</Text>
                    <Text style={s.text}>{item}</Text>
                  </Pressable>
                ))}
                <Text style={s.text}>Foto da avaria: anexe pelo checklist web — o app ainda não tem captura de foto.</Text>
                <Pressable style={s.button} onPress={saveMaintenance}><Text style={s.buttonText}>Salvar rascunho no aparelho</Text></Pressable>
                {draftMsg ? <Text style={s.text}>{draftMsg}</Text> : null}
              </View>
            )}

            {tab === "abastecimento" && (
              <View style={s.card}>
                <Text style={s.cardTitle}>{fieldFlows.abastecimento.title}</Text>
                <Text style={s.text}>{fieldFlows.abastecimento.hint}</Text>
                <TextInput style={s.input} placeholder="Placa" placeholderTextColor="#b8c5d9" autoCapitalize="characters" value={fuelPlate} onChangeText={setFuelPlate} />
                <TextInput style={s.input} placeholder="Hodômetro atual (km)" placeholderTextColor="#b8c5d9" keyboardType="numeric" value={fuelKm} onChangeText={setFuelKm} />
                <TextInput style={s.input} placeholder="Hodômetro anterior (km) — opcional" placeholderTextColor="#b8c5d9" keyboardType="numeric" value={fuelPrevKm} onChangeText={setFuelPrevKm} />
                <TextInput style={s.input} placeholder="Litros" placeholderTextColor="#b8c5d9" keyboardType="decimal-pad" value={fuelLiters} onChangeText={setFuelLiters} />
                <TextInput style={s.input} placeholder="Preço por litro (R$) — opcional" placeholderTextColor="#b8c5d9" keyboardType="decimal-pad" value={fuelPrice} onChangeText={setFuelPrice} />
                {fuelTotalValue !== null && <Text style={s.text}>Total estimado: R$ {fuelTotalValue.toFixed(2).replace(".", ",")}</Text>}
                {fuelAvgValue !== null && <Text style={s.text}>Consumo médio: {fuelAvgValue.toFixed(2).replace(".", ",")} km/l</Text>}
                <Pressable style={s.button} onPress={saveFuel}><Text style={s.buttonText}>Salvar rascunho no aparelho</Text></Pressable>
                {draftMsg ? <Text style={s.text}>{draftMsg}</Text> : null}
              </View>
            )}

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
        ) : (
          <>
            <Text style={s.text}>Acesso individual · matrícula ou e-mail</Text>
            <TextInput style={s.input} placeholder="Matrícula ou e-mail" placeholderTextColor="#b8c5d9" autoCapitalize="none" value={email} onChangeText={setEmail} />
            <TextInput style={s.input} placeholder="Senha" placeholderTextColor="#b8c5d9" secureTextEntry value={password} onChangeText={setPassword} />
            <Pressable disabled={busy} style={s.button} onPress={login}><Text style={s.buttonText}>{busy ? "Entrando…" : "Entrar"}</Text></Pressable>
            <Text style={s.text}>{error}</Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#14294c" },
  content: { padding: 20, flexGrow: 1, justifyContent: "center", gap: 14 },
  brandCard: { backgroundColor: "white", borderRadius: 12, padding: 16, alignItems: "center" },
  title: { color: "white", fontSize: 24, fontWeight: "600" },
  text: { color: "#e2e8f0", fontSize: 16 },
  error: { color: "#fca5a5", fontSize: 15 },
  input: { backgroundColor: "#243b60", color: "white", padding: 16, borderRadius: 10, fontSize: 16 },
  button: { backgroundColor: "#facc15", padding: 16, borderRadius: 10 },
  buttonText: { color: "#14294c", fontWeight: "bold", textAlign: "center", fontSize: 16 },
  profileCard: { backgroundColor: "#243b60", padding: 16, borderRadius: 12, gap: 6 },
  card: { backgroundColor: "#1e3a5f", padding: 16, borderRadius: 12, gap: 12 },
  cardTitle: { color: "#facc15", fontSize: 18, fontWeight: "700" },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tab: { backgroundColor: "#243b60", paddingVertical: 12, paddingHorizontal: 14, borderRadius: 999 },
  tabActive: { backgroundColor: "#facc15" },
  tabText: { color: "#e2e8f0", fontWeight: "700" },
  tabTextActive: { color: "#14294c" },
  chips: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: { backgroundColor: "#243b60", paddingVertical: 10, paddingHorizontal: 14, borderRadius: 999 },
  chipActive: { backgroundColor: "#facc15" },
  chipText: { color: "#e2e8f0", fontWeight: "700" },
  chipTextActive: { color: "#14294c" },
  checkRow: { flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 6 },
  checkBox: { color: "#facc15", fontSize: 20 },
  draftRow: { backgroundColor: "#243b60", padding: 12, borderRadius: 10, gap: 4 },
});
