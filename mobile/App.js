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
import MeusDadosScreen from "./screens/MeusDadosScreen";
import AlertaCondutor from "./components/AlertaCondutor";
import { atualizarSessaoApp, obterExpoPushToken, registrarEventoAcesso } from "./services/acessosAlertas";
import { HEARTBEAT_MS } from "./services/acessosLogica";
import { verificarVeiculoCadastrado } from "./services/veiculoCadastrado";
import { iniciarPresenca } from "./services/presenca";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { AppState, KeyboardAvoidingView, Platform, SafeAreaView, View, Image, Text, Pressable, StyleSheet, ScrollView, useWindowDimensions } from "react-native";
import { getFirestore, doc, getDoc, collection, addDoc, serverTimestamp } from "firebase/firestore";
import { getDownloadURL, getStorage, ref as storageRef } from "firebase/storage";
import { initializeApp } from "firebase/app";
import { initializeAuth, getReactNativePersistence, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { mobileModules, fieldFlows, checklistPreventiva, maintenanceTypes, daysUntilMobile, plateId } from "./operationSchema";
import { Atalho, AvatarIniciais, Botao, CabecalhoTela, Campo, Card, Chip, EstadoVazio, GradeDados, Icone, Mensagem, SecaoTitulo, Selo, Texto, Titulo } from "./components/ui";
import { tema } from "./theme";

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
const TABS = [
  ["inicio", "Início", "inicio", "Resumo e atalhos"],
  ["consulta", "Veículo", "busca", "Consultar placa e documentos"],
  ["reservas", "Pool · Reserva", "calendario", "Reservar carro do pool"],
  ["checklist", "Checklist", "checklist", "Retirada e devolução com fotos"],
  ["viagem", "Registro Viagem", "viagem", "Check-in e hodômetro"],
  ["abastecimento", "Abastecimento", "combustivel", "Registrar com foto do hodômetro"],
  ["solicitacoes", "Solicitações", "solicitacao", "Sinistro, manutenção e atendimentos"],
  ["pneus", "Gestão de Pneus", "pneu", "Registrar troca e rodízio"],
  ["meusDados", "Meus dados", "usuario", "Celular, e-mail, foto, gestor e centro de custo"],
  ["documentos", "Meus documentos", "documento", "CNH, extrato e termos"],
  ["docsVeiculo", "Docs do veículo", "escudo", "CRLV e documentos do carro"],
  ["infracoes", "Minhas infrações", "infracao", "Multas da minha matrícula"],
  ["online", "Veículos online", "localizacao", "Posição dos veículos"],
  ["bases", "Mapa / Cercas", "localizacao", "Sua localização e cercas das bases"],
  ["manutencao", "Manutenção", "manutencao", "Corretiva e preventiva"],
  ["pendencias", "Pendências", "pendencias", "Rascunhos neste aparelho"],
];

function statusLabel(days) {
  if (days === null) return { text: "Sem validade informada", tone: "#64748b" };
  if (days < 0) return { text: `Vencido há ${-days} dias`, tone: "#b42318" };
  if (days <= 30) return { text: `Vence em ${days} dias`, tone: "#b54708" };
  return { text: `Conforme · ${days} dias`, tone: "#067647" };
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
  const [alertasPendentes, setAlertasPendentes] = useState(0);
  const [sinalAbrirAlerta, setSinalAbrirAlerta] = useState(0);
  const loginPendenteRef = useRef(false);
  const acessoRegistradoRef = useRef("");
  const aoMudarPendentes = useCallback((n) => setAlertasPendentes(n), []);
  // Hook sempre no topo: nenhum hook pode ficar depois do return da tela
  // de login, senão sair da conta muda a contagem de hooks e o React
  // derruba o app (tela de login não abre).
  const { width: larguraTela } = useWindowDimensions();

  useEffect(() => {
    try {
      auth = auth || createAuth();
      return onAuthStateChanged(auth, async (u) => { try { if (u) { const c=(await u.getIdTokenResult()).claims; if (c.role!=="condutor" || !c.driverId) { await signOut(auth); u=null; setDriverId(""); } else setDriverId(String(c.driverId)); } else { setDriverId(""); acessoRegistradoRef.current = ""; } setUser(u); } catch { setUser(null); setDriverId(""); acessoRegistradoRef.current = ""; } finally { setReady(true); } }, (e) => { setError(e.code || "Falha na autenticação"); setReady(true); });
    } catch (e) {
      startupError = e.code || e.message || "Falha na inicialização";
      setError(startupError);
      setReady(true);
    }
  }, []);

  const [perfilVersao, setPerfilVersao] = useState(0);
  useEffect(() => {
    let active = true;
    if (!user || !db) { setProfile(null); return undefined; }
    (async () => {
      try {
        const perfilSnap = await getDoc(doc(db, "mobile_profiles", user.uid));
        const base = perfilSnap.exists() ? perfilSnap.data() : null;
        let cadastro = null;
        let fotoUrl = "";
        if (driverId) {
          const condutorSnap = await getDoc(doc(db, "condutores", driverId));
          if (condutorSnap.exists()) {
            cadastro = condutorSnap.data();
            if (cadastro.fotoPerfil?.storagePath && storage) {
              try { fotoUrl = await getDownloadURL(storageRef(storage, cadastro.fotoPerfil.storagePath)); } catch (e) { fotoUrl = ""; }
            }
          }
        }
        if (!active) return;
        if (!base && !cadastro) { setProfile(null); return; }
        // mobile_profiles traz o vínculo (nome/matrícula/CNH); os campos
        // que o funcionário altera no app vêm de condutores, para a
        // alteração aparecer na hora sem depender de republicar function.
        setProfile({
          ...(base || {}),
          nome: base?.nome || cadastro?.Nome || "",
          matricula: base?.matricula || cadastro?.["Matrícula"] || "",
          centroCusto: cadastro?.["Centro Custo"] ?? base?.centroCusto ?? "",
          telefone: cadastro?.Telefone || "",
          email: cadastro?.Email || "",
          gestorImediato: cadastro?.["Responsável Imediato"] || "",
          fotoPerfilPath: cadastro?.fotoPerfil?.storagePath || "",
          fotoUrl,
        });
      } catch (e) {
        if (active) setError("Não foi possível consultar o cadastro.");
      }
    })();
    return () => { active = false; };
  }, [user, driverId, perfilVersao]);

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

  // Histórico de acessos + sessão/online para o painel web: registra
  // login (sign-in) ou abertura (sessão restaurada) uma vez por sessão,
  // heartbeat a cada 2 min em primeiro plano e token de push do aparelho.
  useEffect(() => {
    if (!user || !driverId || !profile || !db) return undefined;
    const chave = `${user.uid}:${driverId}`;
    let cancelado = false;
    if (acessoRegistradoRef.current !== chave) {
      acessoRegistradoRef.current = chave;
      const tipo = loginPendenteRef.current ? "login" : "abertura";
      loginPendenteRef.current = false;
      registrarEventoAcesso(db, { driverId, profile, tipo }).catch(() => {});
      atualizarSessaoApp(db, { driverId, profile, online: true, ultimoAcesso: true, tipoAcesso: tipo }).catch(() => {});
      obterExpoPushToken()
        .then((token) => {
          if (!cancelado && token) {
            return atualizarSessaoApp(db, { driverId, profile, online: true, expoPushToken: token });
          }
          return undefined;
        })
        .catch(() => {});
    }
    const heartbeat = () => {
      if (AppState.currentState === "active") {
        atualizarSessaoApp(db, { driverId, profile, online: true }).catch(() => {});
      }
    };
    const temporizador = setInterval(heartbeat, HEARTBEAT_MS);
    const assinatura = AppState.addEventListener("change", (estado) => {
      if (estado === "active") heartbeat();
      else atualizarSessaoApp(db, { driverId, profile, online: false }).catch(() => {});
    });
    return () => {
      cancelado = true;
      clearInterval(temporizador);
      assinatura.remove();
    };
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
      const matricula = email.trim().replace(/^0+(?=\d)/, "");
      if (!/^\d{1,20}$/.test(email.trim()) || !matricula) { setError("Informe a matrícula (somente números)."); return; }
      if (!/^\d{1,6}$/.test(password)) { setError("Informe a senha de 6 dígitos numéricos definida pela equipe de Frotas."); return; }
      // Login simples (funcionários internos): conta Firebase Auth criada
      // pela web ao salvar a senha. Zeros à esquerda ignorados dos dois
      // lados: matrícula 007964 entra como 7964; senha 036912 pode ser
      // digitada 36912 ou 036912.
      loginPendenteRef.current = true;
      const emailInterno = `matricula${matricula}@condutores.faroldasmetaseixo.app`;
      const senha = password.replace(/^0+(?=\d)/, "").padStart(6, "0");
      await signInWithEmailAndPassword(auth, emailInterno, senha);
      setPassword("");
    } catch (e) {
      loginPendenteRef.current = false;
      const code = String(e?.code || "");
      if (code.includes("invalid-credential") || code.includes("user-not-found") || code.includes("wrong-password") || code.includes("invalid-email"))
        setError("Matrícula ou senha não conferem. Confira se a senha de 6 dígitos foi salva na web para esta matrícula.");
      else if (code.includes("user-disabled"))
        setError("Acesso desativado. Procure a equipe de Frotas.");
      else if (code.includes("network"))
        setError("Sem conexão. Verifique a internet e tente novamente.");
      else
        setError("Não foi possível entrar agora. Tente novamente em instantes.");
    } finally { setBusy(false); }
  }
  async function sair() {
    try {
      if (db && driverId && profile) {
        await registrarEventoAcesso(db, { driverId, profile, tipo: "logout" });
        await atualizarSessaoApp(db, { driverId, profile, online: false, ultimoAcesso: true, tipoAcesso: "logout" });
      }
    } catch (e) {
      // Sair da conta não pode travar por falha de registro.
    }
    acessoRegistradoRef.current = "";
    setPassword("");
    setError("");
    setTab("inicio");
    setProfile(null);
    setDriverId("");
    try { if (auth) await signOut(auth); } catch (e) { setUser(null); }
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
      const veiculo = await verificarVeiculoCadastrado(db, maintPlate);
      const itens = checklistPreventiva.filter((c) => checks[c]);
      await addDoc(collection(db, "solicitacoes_mobile"), {
        driverId,
        matricula: String(profile?.matricula || ""),
        nomeCondutor: String(profile?.nome || ""),
        placa: plateId(maintPlate),
        placaId: veiculo.id,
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
      setDraftMsg(e?.message?.includes("não cadastrado") ? e.message : "Não foi possível enviar. Verifique a conexão e tente novamente.");
    }
  }


  const activeModules = mobileModules.filter((m) => m.status === "active");

  if (ready && !user) return <LoginScreen matricula={email} setMatricula={setEmail} password={password} setPassword={setPassword} login={login} busy={busy} error={error} />;

  const primeiroNome = String(profile?.nome || "").trim().split(" ")[0];
  // Checklist e Agenda também estão na barra inferior. Antes, ao abrir uma
  // dessas telas, o destaque caía em Perfil e confundia a orientação do
  // condutor durante a operação.
  const ABAS_DA_BARRA = ["inicio", "mais", "consulta", "checklist", "reservas"];
  const abaPrincipal = ABAS_DA_BARRA.includes(tab) ? tab : "mais";
  const irPara = (id) => { setTab(id); setDraftMsg(""); };

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <View style={s.headerLinha}>
          <View style={s.logoPill}>
            <Image source={require("./assets/logo-eixo.png")} style={[s.logo, { width: Math.min(132, Math.max(88, larguraTela * 0.36)) }]} resizeMode="contain" accessibilityLabel="EIXO SP" />
          </View>
          {profile?.matricula ? <Selo tom="amarelo">Matrícula {profile.matricula}</Selo> : null}
        </View>
        <Text style={s.headerTitulo}>{primeiroNome ? `Olá, ${primeiroNome}` : "Gestão de Frotas"}</Text>
        <View style={s.headerStatus}>
          <View style={[s.statusDot, { backgroundColor: presenca?.estado === "ativa" ? "#4ade80" : "#facc15" }]} />
          <Text style={s.headerStatusTexto} numberOfLines={2}>
            {!ready
              ? "Carregando…"
              : presenca?.estado === "ativa"
                ? `Localização ativa${presenca.ultimaEnvioEm ? ` · último envio às ${new Date(presenca.ultimaEnvioEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}`
                : presenca?.estado === "negada"
                  ? "Localização não autorizada neste aparelho"
                  : "Sessão autenticada · localização indisponível no momento"}
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {!ready ? <Texto>Carregando…</Texto> : user ? (
          <>
            {tab === "inicio" && driverId && <InicioScreen db={db} driverId={driverId} profile={profile} irPara={irPara} alertasPendentes={alertasPendentes} abrirAlertas={() => setSinalAbrirAlerta((n) => n + 1)} />}
            {tab === "bases" && <BasesConsulta db={db}/>}
            {tab === "consulta" && (
              <>
                <CabecalhoTela icone="busca" titulo={fieldFlows.consulta.title} subtitulo={fieldFlows.consulta.hint} />
                <Card>
                  <Campo label="Placa" placeholder="Ex.: ABC1234" autoCapitalize="characters" value={plate} onChangeText={setPlate} />
                  <Botao icone="busca" disabled={plateBusy} onPress={lookupPlate}>{plateBusy ? "Consultando…" : "Consultar placa"}</Botao>
                  <Mensagem erro texto={plateError} />
                  {plateResult && (
                    <>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                        <View style={s.placaBadge}><Text style={s.placaTexto}>{plateResult.placa || plateResult.id}</Text></View>
                        <Selo>{plateResult.veiculo?.statusVeiculo || plateResult.veiculo?.status || "Disponibilidade não informada"}</Selo>
                      </View>
                      <GradeDados itens={[
                        ["CRLV anexado", plateResult.crlv?.storagePath ? "Sim" : "Não informado"],
                        ["Km atual registrado", plateResult.kmAtual ? `${Number(plateResult.kmAtual).toLocaleString("pt-BR")} km` : "Ainda não registrado pelo app"],
                      ]} />
                      {[["Tacógrafo", plateResult.dadosDocumentais?.tacografoDataValidade], ["Fumaça preta", plateResult.dadosDocumentais?.fumacaPretaDataLimite]].map(([label, date]) => {
                        const st = statusLabel(daysUntilMobile(date));
                        return (
                          <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                            <Texto style={{ fontWeight: "700" }}>{label}</Texto>
                            <Selo tom={st.tone === "#067647" ? "sucesso" : st.tone === "#b54708" ? "atencao" : st.tone === "#b42318" ? "erro" : "info"}>{st.text}</Selo>
                            {date ? <Texto>{String(date).slice(0, 10)}</Texto> : null}
                          </View>
                        );
                      })}
                    </>
                  )}
                </Card>
              </>
            )}

            {tab === "manutencao" && (
              <>
                <CabecalhoTela icone="manutencao" titulo={fieldFlows.manutencao.title} subtitulo={fieldFlows.manutencao.hint} />
                <Card>
                  <Campo label="Placa" placeholder="Ex.: ABC1234" autoCapitalize="characters" value={maintPlate} onChangeText={setMaintPlate} />
                  <SecaoTitulo>Tipo de manutenção</SecaoTitulo>
                  <View style={s.chips}>
                    {maintenanceTypes.map((t) => (
                      <Chip key={t} ativo={maintType === t} onPress={() => setMaintType(t)}>{t}</Chip>
                    ))}
                  </View>
                  <Campo label="Descrição" style={{ minHeight: 96, textAlignVertical: "top" }} placeholder="Descrição da falha / serviço" multiline value={maintDesc} onChangeText={setMaintDesc} />
                  <Campo label="Hodômetro (km)" placeholder="Ex.: 101027" keyboardType="numeric" value={maintKm} onChangeText={setMaintKm} />
                  <Titulo>Checklist de preventiva</Titulo>
                  {checklistPreventiva.map((item) => (
                    <Pressable key={item} accessibilityRole="checkbox" accessibilityState={{ checked: !!checks[item] }} style={[s.checkRow, checks[item] && s.checkRowAtivo]} onPress={() => setChecks((o) => ({ ...o, [item]: !o[item] }))}>
                      <View style={[s.checkBox, checks[item] && s.checkBoxAtivo]}>
                        {checks[item] ? <Icone nome="check" tamanho={16} cor="#ffffff" largura={2.6} /> : null}
                      </View>
                      <Texto style={{ flex: 1 }}>{item}</Texto>
                    </Pressable>
                  ))}
                  <Texto>Foto de avaria do veículo da reserva: use a aba Checklist.</Texto>
                  <Botao icone="manutencao" onPress={saveMaintenance}>Enviar solicitação</Botao>
                  <Mensagem texto={draftMsg} erro={draftMsg.startsWith("Não") || draftMsg.startsWith("Informe") || draftMsg.startsWith("Sessão")} />
                </Card>
              </>
            )}

            {tab === "reservas" && driverId && <ReservasScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "checklist" && driverId && <ChecklistScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "abastecimento" && driverId && <AbastecimentoScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "meusDados" && driverId && <MeusDadosScreen db={db} storage={storage} driverId={driverId} profile={profile} aoSalvar={() => setPerfilVersao((v) => v + 1)} />}
            {tab === "documentos" && driverId && <DocumentosScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "solicitacoes" && driverId && <SolicitacoesScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "viagem" && driverId && <ViagemScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "pneus" && driverId && <PneusScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "docsVeiculo" && driverId && <DocumentosVeiculoScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "infracoes" && driverId && <InfracoesScreen db={db} storage={storage} driverId={driverId} profile={profile} />}
            {tab === "online" && driverId && <VeiculosOnlineScreen db={db} storage={storage} driverId={driverId} profile={profile} />}

            {tab === "pendencias" && (
              <>
                <CabecalhoTela icone="pendencias" titulo={fieldFlows.pendencias.title} subtitulo={fieldFlows.pendencias.hint} />
                <Card>
                  <SecaoTitulo>Módulos ativos neste aparelho</SecaoTitulo>
                  <View style={s.chips}>
                    {activeModules.map((m) => <Selo key={m.title} tom="info">{m.title}</Selo>)}
                  </View>
                  <Texto>Multas vinculadas ao condutor só aparecem após validação de um editor — a consulta de multas é restrita no Firestore.</Texto>
                  {drafts.length === 0 ? (
                    <EstadoVazio icone="pendencias" texto="Nenhum rascunho salvo neste aparelho." />
                  ) : drafts.map((d, i) => (
                    <View key={i} style={s.draftRow}>
                      <Texto style={{ fontWeight: "700" }}>{d.kind === "manutencao" ? "Manutenção" : "Abastecimento"} · {d.placa} · {String(d.createdAt || "").slice(0, 10)}</Texto>
                      <Texto>{d.descricao || `${d.litros || ""} L`}</Texto>
                    </View>
                  ))}
                </Card>
              </>
            )}

            {tab === "mais" && (
              <>
                <Card>
                  {profile ? (
                    <>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                        <Pressable accessibilityRole="button" accessibilityLabel="Alterar foto de perfil em Meus dados" onPress={() => irPara("meusDados")} style={{ minWidth: 60, minHeight: 60, alignItems: "center", justifyContent: "center" }}>
                          <AvatarIniciais nome={profile.nome} tamanho={60} fotoUrl={profile.fotoUrl} />
                        </Pressable>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={s.perfilNome}>{profile.nome || "Condutor"}</Text>
                          <Selo tom="amarelo">Matrícula {profile.matricula || "—"}</Selo>
                        </View>
                      </View>
                      <GradeDados itens={[
                        ["Celular", profile.telefone],
                        ["E-mail", profile.email],
                        ["Gestor imediato", profile.gestorImediato],
                        ["Cargo", profile.cargo],
                        ["Unidade", profile.unidade],
                        ["Centro de custo", profile.centroCusto],
                        ["Categoria CNH", profile.categoriaCnh],
                        ["Vencimento CNH", profile.validadeCnh],
                        ["Pontuação ativa CNH", profile.pontuacaoCnh],
                        ["Status CNH", profile.statusCnh],
                        ["Placa do veículo", profile.placaVeiculo],
                      ]} />
                    </>
                  ) : (
                    <EstadoVazio icone="usuario" texto="Cadastro individual ainda não vinculado à conta." />
                  )}
                  {presenca ? (
                    <Texto>
                      {presenca.estado === "ativa"
                        ? `Localização ativa para a matrícula ${profile?.matricula || ""}${presenca.ultimaEnvioEm ? ` · último envio às ${new Date(presenca.ultimaEnvioEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""} (atualiza no máximo a cada 15 min, só se você se deslocar)`
                        : presenca.estado === "negada"
                          ? "Localização não autorizada neste aparelho. Ative a permissão para a operação acompanhar sua posição pela matrícula."
                          : "Localização indisponível no momento."}
                    </Texto>
                  ) : null}
                </Card>

                <SecaoTitulo>Todas as funções</SecaoTitulo>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                  {TABS.filter(([id]) => !["inicio", "consulta"].includes(id)).map(([id, label, icone, descricao]) => (
                    <Atalho key={id} icone={icone} titulo={label} descricao={descricao} onPress={() => irPara(id)} />
                  ))}
                </View>

                <Botao secundario icone="sair" onPress={sair}>Sair da conta</Botao>
              </>
            )}
          </>
        ) : null}
      </ScrollView>
      </KeyboardAvoidingView>

      {user ? (
        <View style={s.bottomBar}>
          {[["inicio", "Home", "inicio"], ["mais", "Perfil", "usuario"], ["consulta", "Carro", "veiculo"], ["checklist", "Checklist", "checklist"], ["reservas", "Agenda", "calendario"], ["mensagens", "Mensagens", "mensagem"], ["sair", "Sair", "sair"]].map(([id, label, icone]) => {
            const ativo = abaPrincipal === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: ativo }}
                onPress={() => id === "sair" ? sair() : id === "mensagens" ? setSinalAbrirAlerta((n) => n + 1) : irPara(id)}
                style={({ pressed }) => [s.bottomItem, pressed && { opacity: 0.8 }]}
              >
                <View style={[s.bottomIcone, ativo && s.bottomIconeAtivo]}>
                  <Icone nome={icone} tamanho={24} cor={ativo ? tema.cores.amarelo : "#8aa0b8"} />
                </View>
                <Text style={[s.bottomTexto, ativo && s.bottomTextoAtivo]} numberOfLines={1}>
                  {label}{id === "mensagens" && alertasPendentes > 0 ? ` (${alertasPendentes})` : ""}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {user && driverId ? (
        <AlertaCondutor db={db} driverId={driverId} sinalAbrir={sinalAbrirAlerta} aoMudarPendentes={aoMudarPendentes} />
      ) : null}
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: tema.cores.fundo },
  header: {
    backgroundColor: tema.cores.navy,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 18,
    gap: 8,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    ...tema.sombra,
  },
  headerLinha: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  logoPill: { backgroundColor: "#ffffff", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 },
  logo: { width: 132, height: 30 },
  headerTitulo: { color: "#ffffff", fontSize: 22, fontWeight: "800" },
  headerStatus: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  headerStatusTexto: { flex: 1, color: "#c7d2e8", fontSize: 13, lineHeight: 18 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1, gap: 14 },
  chips: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  placaBadge: {
    backgroundColor: tema.cores.navy,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1.5,
    borderColor: tema.cores.amarelo,
  },
  placaTexto: { color: "#ffffff", fontSize: 18, fontWeight: "800", letterSpacing: 1.5 },
  checkRow: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    minHeight: 52,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: tema.raio.medio,
    borderWidth: 1,
    borderColor: "#e6edf6",
    backgroundColor: "#fbfcfe",
  },
  checkRowAtivo: { borderColor: tema.cores.azul, backgroundColor: tema.cores.azulClaro },
  checkBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "#b8c7da",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
  },
  checkBoxAtivo: { backgroundColor: tema.cores.navy, borderColor: tema.cores.navy },
  draftRow: {
    backgroundColor: "#fbfcfe",
    padding: 14,
    borderRadius: tema.raio.medio,
    gap: 4,
    borderWidth: 1,
    borderColor: "#e6edf6",
  },
  perfilNome: { color: tema.cores.navy, fontSize: 19, fontWeight: "800" },
  bottomBar: {
    flexDirection: "row",
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderTopColor: tema.cores.borda,
    paddingHorizontal: 4,
    paddingTop: 8,
    paddingBottom: Platform.OS === "android" ? 16 : 10,
    ...tema.sombra,
  },
  bottomItem: { flex: 1, minWidth: 0, alignItems: "center", gap: 3, minHeight: 56, justifyContent: "center", paddingHorizontal: 2 },
  bottomIcone: {
    width: 52,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  bottomIconeAtivo: { backgroundColor: tema.cores.navy },
  bottomTexto: { color: "#64748b", fontSize: 11, fontWeight: "700", textAlign: "center" },
  bottomTextoAtivo: { color: tema.cores.navy, fontWeight: "800" },
});
