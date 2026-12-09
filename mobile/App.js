import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Network from "expo-network";
import * as ImagePicker from "expo-image-picker";
import { toByteArray } from "base64-js";
import {
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from "firebase/firestore";
import { auth, db, storage } from "./firebase";
import { ref, uploadBytes } from "firebase/storage";
import { theme } from "./theme";
import {
  buildChecklistOperation,
  checklistKinds,
  conditions,
  documentConditions,
  emptyChecklist,
  checklistPhotos,
  mobileModules,
  validateChecklist,
} from "./operationSchema";

const C = theme.colors;
const functionsBase = (
  process.env.EXPO_PUBLIC_FIREBASE_FUNCTIONS_BASE_URL ||
  "https://us-central1-faroldasmetaseixo.cloudfunctions.net"
).replace(/\/+$/, "");
const storageKey = (uid, name) => `@eixosp/${uid}/${name}`;

function Status({ children, kind = "neutral" }) {
  const tones = {
    success: [C.successBg, C.success],
    warning: [C.warningBg, C.warning],
    danger: [C.dangerBg, C.danger],
    neutral: [C.surfaceAlt, C.muted],
  };
  const [backgroundColor, color] = tones[kind] || tones.neutral;
  return (
    <View style={[styles.status, { backgroundColor }]}>
      <Text style={[styles.statusText, { color }]}>{children}</Text>
    </View>
  );
}

function Action({ title, onPress, disabled = false, secondary = false }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        secondary ? styles.secondaryAction : styles.primaryAction,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Text style={[styles.actionText, secondary && styles.secondaryActionText]}>{title}</Text>
    </Pressable>
  );
}

function Options({ label, value, values, onChange }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.options}>
        {values.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: value === option }}
            onPress={() => onChange(option)}
            style={[styles.option, value === option && styles.optionSelected]}
          >
            <Text style={[styles.optionText, value === option && styles.optionSelectedText]}>
              {option}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Data não informada"
    : date.toLocaleDateString("pt-BR");
}

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [profile, setProfile] = useState(null);
  const [driverId, setDriverId] = useState("");
  const [profileReady, setProfileReady] = useState(false);
  const [screen, setScreen] = useState("home");
  const [draft, setDraft] = useState(emptyChecklist());
  const [history, setHistory] = useState([]);
  const [pending, setPending] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [connection, setConnection] = useState("unknown");
  const [photoType, setPhotoType] = useState("hodometro");
  const [photoBusy, setPhotoBusy] = useState(false);
  const pendingRef = useRef([]);
  const syncLock = useRef(false);
  const userRef = useRef(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (current) => {
        userRef.current = current;
        setUser(current);
        setReady(true);
      },
      (error) => {
        setMessage(error.message || "Falha ao verificar autenticação.");
        setReady(true);
      }
    );
    return unsubscribe;
  }, []);

  async function loadHistory(id) {
    if (!id) return;
    try {
      const snapshot = await getDocs(query(
        collection(db, "fleet_operacoes"),
        where("condutorId", "==", id),
        limit(50)
      ));
      if (!userRef.current) return;
      const items = snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .filter((item) => item.tipo === "modulo_checklist")
        .sort((a, b) => String(b.criadoEm).localeCompare(String(a.criadoEm)));
      setHistory(items);
    } catch (error) {
      setMessage("Não foi possível consultar o histórico. Confira a conexão e as permissões.");
    }
  }

  async function saveQueue(uid, items) {
    await AsyncStorage.setItem(storageKey(uid, "checklists"), JSON.stringify(items));
    if (userRef.current?.uid === uid) {
      pendingRef.current = items;
      setPending(items);
    }
  }

  async function flushQueue(uid, id) {
    if (!uid || syncLock.current || !userRef.current || userRef.current.uid !== uid) return;
    syncLock.current = true;
    setSyncing(true);
    try {
      const state = await Network.getNetworkStateAsync();
      if (state.isConnected === false || state.isInternetReachable === false) {
        setConnection("offline");
        return;
      }
      setConnection("online");
      let queue = JSON.parse(await AsyncStorage.getItem(storageKey(uid, "checklists")) || "[]");
      for (const item of queue) {
        if (!userRef.current || userRef.current.uid !== uid) break;
        // IDs estáveis evitam duplicação caso a confirmação se perca após o envio.
        await setDoc(doc(db, "fleet_operacoes", item.id), item.payload);
        const remaining = queue.filter((row) => row.id !== item.id);
        await saveQueue(uid, remaining);
        queue = remaining;
      }
      if (userRef.current?.uid === uid && queue.length === 0) {
        setMessage("Checklist sincronizado e confirmado pelo Firebase.");
        await loadHistory(id);
      }
    } catch (error) {
      setMessage("Envio pendente. Os dados permanecem no aparelho para nova tentativa.");
    } finally {
      syncLock.current = false;
      setSyncing(false);
    }
  }

  useEffect(() => {
    let active = true;
    setProfile(null);
    setDriverId("");
    setHistory([]);
    setProfileReady(false);
    setScreen("home");
    setPending([]);
    pendingRef.current = [];
    if (!user) return;

    (async () => {
      try {
        const uid = user.uid;
        const savedQueue = JSON.parse(
          await AsyncStorage.getItem(storageKey(uid, "checklists")) || "[]"
        );
        if (!active) return;
        pendingRef.current = savedQueue;
        setPending(savedQueue);

        const cached = JSON.parse(
          await AsyncStorage.getItem(storageKey(uid, "profile")) || "null"
        );
        if (cached && active) {
          setProfile(cached.profile);
          setDriverId(cached.driverId);
        }

        const token = await user.getIdTokenResult();
        const id = typeof token.claims.driverId === "string" ? token.claims.driverId : "";
        const snap = await getDoc(doc(db, "mobile_profiles", uid));
        const currentProfile = snap.exists() ? snap.data() : null;
        if (!active) return;
        setProfile(currentProfile);
        setDriverId(id);
        if (currentProfile) {
          await AsyncStorage.setItem(storageKey(uid, "profile"), JSON.stringify({
            driverId: id,
            profile: currentProfile,
          }));
        }
        setProfileReady(true);
        if (id) {
          void loadHistory(id);
          if (savedQueue.length) void flushQueue(uid, id);
        }
      } catch (error) {
        if (active) {
          setProfileReady(true);
          setMessage("Perfil local carregado quando disponível. A atualização depende da conexão.");
        }
      }
    })();
    return () => { active = false; };
  }, [user?.uid]);

  useEffect(() => {
    const subscription = Network.addNetworkStateListener((state) => {
      const online = state.isConnected !== false && state.isInternetReachable !== false;
      setConnection(online ? "online" : "offline");
      if (online && userRef.current && pendingRef.current.length) {
        void flushQueue(userRef.current.uid, driverId);
      }
    });
    const appSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && userRef.current && pendingRef.current.length) {
        void flushQueue(userRef.current.uid, driverId);
      }
    });
    return () => {
      subscription.remove();
      appSubscription.remove();
    };
  }, [driverId]);

  async function login() {
    if (!loginId.trim() || !password) {
      setMessage("Informe matrícula ou e-mail e senha.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      if (loginId.includes("@")) {
        await signInWithEmailAndPassword(auth, loginId.trim().toLowerCase(), password);
      } else {
        const response = await fetch(`${functionsBase}/driverLogin`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ matricula: loginId.trim(), senha: password }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.token) {
          throw new Error(result.error || "Falha ao autenticar a matrícula.");
        }
        await signInWithCustomToken(auth, result.token);
      }
      setPassword("");
      setLoginId("");
    } catch (error) {
      setMessage(error.message || "Credenciais inválidas ou serviço indisponível.");
    } finally {
      setBusy(false);
    }
  }

  async function sendChecklist() {
    if (!user || !driverId || !profile || busy) return;
    const errors = validateChecklist(draft, profile.placaVeiculo);
    if (errors.length) {
      setMessage(errors[0]);
      return;
    }
    if (pendingRef.current.length >= 50) {
      setMessage("Limite de 50 checklists pendentes. Sincronize antes de continuar.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const payload = buildChecklistOperation({
        input: draft,
        profile,
        driverId,
        uid: user.uid,
      });
      const operationId = doc(collection(db, "fleet_operacoes")).id;
      const nextQueue = [...pendingRef.current, { id: operationId, payload }];
      await saveQueue(user.uid, nextQueue);
      setDraft(emptyChecklist());
      setScreen("home");
      setMessage("Checklist salvo no aparelho. O envio será confirmado após sincronizar.");
      await flushQueue(user.uid, driverId);
    } catch (error) {
      setMessage(error.message || "Não foi possível salvar o checklist localmente.");
    } finally {
      setBusy(false);
    }
  }

  async function addEvidence(operation) {
    if (!driverId || !user || photoBusy) return;
    setPhotoBusy(true);
    setMessage("");
    try {
      const state = await Network.getNetworkStateAsync();
      if (state.isConnected === false || state.isInternetReachable === false) {
        throw new Error("Conecte-se à internet para anexar imagens de um checklist sincronizado.");
      }
      const permissions = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissions.granted) throw new Error("Autorize o acesso às fotos para anexar evidências.");
      const image = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 0.7,
        base64: true,
      });
      if (image.canceled) return;
      const asset = image.assets?.[0];
      const mime = asset?.mimeType || "image/jpeg";
      if (!["image/jpeg", "image/png"].includes(mime) || !asset?.base64) {
        throw new Error("Escolha uma imagem JPG ou PNG.");
      }
      const bytes = toByteArray(asset.base64);
      if (bytes.length >= 5 * 1024 * 1024) throw new Error("A imagem deve ter menos de 5 MB.");
      const evidenceDoc = doc(collection(db, "fleet_operacoes", operation.id, "evidencias"));
      const extension = mime === "image/png" ? "png" : "jpg";
      const path = `checklists/${driverId}/${operation.id}/${evidenceDoc.id}.${extension}`;
      await uploadBytes(ref(storage, path), bytes, { contentType: mime });
      await setDoc(evidenceDoc, {
        condutorId: driverId,
        uid: user.uid,
        tipo: photoType,
        ext: extension,
        path,
        criadoEm: new Date().toISOString(),
      });
      setMessage("Evidência anexada ao checklist e disponível para conferência na Web.");
    } catch (error) {
      setMessage(error.message || "Falha ao anexar imagem.");
    } finally {
      setPhotoBusy(false);
    }
  }

  const canChecklist = Boolean(driverId && profile?.placaVeiculo);
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View style={styles.logoPanel}>
            <Image
              source={require("./assets/logo-eixo.png")}
              style={styles.logo}
              resizeMode="contain"
              accessibilityLabel="EIXO SP"
            />
          </View>
          <Text style={styles.eyebrow}>EIXO SP · OPERAÇÕES</Text>
          <Text style={styles.heading}>Gestão de Frotas</Text>
          <Text style={styles.headerText}>Informação confiável em qualquer operação.</Text>
        </View>

        {!ready ? (
          <View style={styles.card}><ActivityIndicator color={C.brand} /><Text style={styles.muted}>Carregando autenticação…</Text></View>
        ) : !user ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Acessar sistema</Text>
            <Text style={styles.muted}>Use a matrícula e senha individual do condutor ou um e-mail autorizado.</Text>
            <Text style={styles.fieldLabel}>Matrícula ou e-mail</Text>
            <TextInput
              style={styles.input}
              accessibilityLabel="Matrícula ou e-mail"
              placeholder="Digite sua matrícula ou e-mail"
              placeholderTextColor={C.muted}
              autoCapitalize="none"
              value={loginId}
              onChangeText={setLoginId}
            />
            <Text style={styles.fieldLabel}>Senha</Text>
            <TextInput
              style={styles.input}
              accessibilityLabel="Senha"
              placeholder="Sua senha"
              placeholderTextColor={C.muted}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
            <Action title={busy ? "Entrando…" : "Entrar"} disabled={busy} onPress={login} />
          </View>
        ) : (
          <>
            <View style={styles.profileCard}>
              <View style={styles.profileHeading}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.profileLabel}>CONDUTOR / USUÁRIO</Text>
                  <Text style={styles.profileName}>{profile?.nome || user.email || "Usuário autenticado"}</Text>
                  <Text style={styles.profileDescription}>Matrícula: {profile?.matricula || "Não vinculada"}</Text>
                </View>
                <Status kind={connection === "offline" ? "warning" : connection === "online" ? "success" : "neutral"}>
                  {connection === "offline" ? "Offline" : connection === "online" ? "Conectado" : "Verificando"}
                </Status>
              </View>
              <View style={styles.profileLine}>
                <Text style={styles.profileDescription}>Veículo: {profile?.placaVeiculo || "Não associado"}</Text>
                <Text style={styles.profileDescription}>Unidade: {profile?.unidade || "Não informada"}</Text>
              </View>
            </View>

            {pending.length > 0 && (
              <View style={styles.pendingCard}>
                <Text style={styles.pendingTitle}>{pending.length} checklist(s) aguardando envio</Text>
                <Text style={styles.muted}>Os registros locais não são considerados concluídos até o Firebase confirmar.</Text>
                <Action title={syncing ? "Sincronizando…" : "Sincronizar agora"} disabled={syncing} onPress={() => flushQueue(user.uid, driverId)} secondary />
              </View>
            )}

            {screen === "checklist" ? (
              <View style={styles.card}>
                <Text style={styles.eyebrowDark}>OPERAÇÃO / CHECKLIST</Text>
                <Text style={styles.cardTitle}>Novo checklist</Text>
                <Text style={styles.muted}>Veículo vinculado: {profile?.placaVeiculo || "Não cadastrado"}</Text>
                <Options
                  label="Tipo de inspeção"
                  values={checklistKinds}
                  value={draft.tipo}
                  onChange={(tipo) => setDraft((prev) => ({ ...prev, tipo }))}
                />
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Hodômetro (km) *</Text>
                  <TextInput
                    style={styles.input}
                    accessibilityLabel="Hodômetro em quilômetros"
                    keyboardType="numeric"
                    placeholder="Ex.: 85320"
                    placeholderTextColor={C.muted}
                    value={draft.hodometro}
                    onChangeText={(hodometro) => setDraft((prev) => ({ ...prev, hodometro }))}
                  />
                </View>
                <Options label="Pneus" values={conditions} value={draft.pneus} onChange={(pneus) => setDraft((prev) => ({ ...prev, pneus }))} />
                <Options label="Iluminação" values={conditions} value={draft.iluminacao} onChange={(iluminacao) => setDraft((prev) => ({ ...prev, iluminacao }))} />
                <Options label="Documentação" values={documentConditions} value={draft.documentos} onChange={(documentos) => setDraft((prev) => ({ ...prev, documentos }))} />
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Observações</Text>
                  <TextInput
                    style={[styles.input, styles.textarea]}
                    multiline
                    maxLength={2000}
                    textAlignVertical="top"
                    placeholder="Descreva eventuais ocorrências."
                    placeholderTextColor={C.muted}
                    value={draft.observacoes}
                    onChangeText={(observacoes) => setDraft((prev) => ({ ...prev, observacoes }))}
                  />
                </View>
                <Action title={busy ? "Salvando…" : "Registrar checklist"} disabled={busy || !canChecklist} onPress={sendChecklist} />
                <Action title="Cancelar" secondary onPress={() => setScreen("home")} />
              </View>
            ) : (
              <>
                <View style={styles.sectionHead}>
                  <Text style={styles.sectionTitle}>Módulos operacionais</Text>
                  <Text style={styles.muted}>Web + Mobile</Text>
                </View>
                <View style={styles.grid}>
                  {mobileModules.map((item) => {
                    const available = item.id === "checklist" && canChecklist;
                    return (
                      <Pressable
                        key={item.id}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: !available }}
                        disabled={!available}
                        onPress={() => {
                          setMessage("");
                          setScreen("checklist");
                        }}
                        style={({ pressed }) => [
                          styles.moduleCard,
                          available && styles.moduleActive,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.moduleTitle}>{item.title}</Text>
                        <Text style={styles.moduleDescription}>{item.description}</Text>
                        <Status kind={available ? "success" : "neutral"}>
                          {available ? "Disponível" : item.status === "active" ? "Vincule um veículo" : "Em desenvolvimento"}
                        </Status>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.sectionHead}>
                  <Text style={styles.sectionTitle}>Últimos checklists</Text>
                  <Pressable onPress={() => loadHistory(driverId)} disabled={!driverId}><Text style={styles.link}>Atualizar</Text></Pressable>
                </View>
                <View style={styles.card}>
                  {history.length ? history.slice(0, 10).map((item) => (
                    <View style={styles.historyRow} key={item.id}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.historyTitle}>{item.dados?.tipo || "Checklist"} · {item.dados?.placa}</Text>
                        <Text style={styles.muted}>{formatDate(item.criadoEm)} · {item.dados?.hodometro} km</Text>
                      </View>
                      <Status kind="neutral">{item.status || "Pendente"}</Status>
                      <View style={styles.evidenceArea}>
                        <Text style={styles.fieldLabel}>Anexar evidência fotográfica</Text>
                        <View style={styles.options}>
                          {checklistPhotos.map((option) => (
                            <Pressable key={option} onPress={() => setPhotoType(option)} style={[styles.option, photoType === option && styles.optionSelected]}>
                              <Text style={[styles.optionText, photoType === option && styles.optionSelectedText]}>{option}</Text>
                            </Pressable>
                          ))}
                        </View>
                        <Action title={photoBusy ? "Enviando imagem…" : "Selecionar foto"} disabled={photoBusy} secondary onPress={() => addEvidence(item)} />
                      </View>
                    </View>
                  )) : <Text style={styles.muted}>Nenhum checklist confirmado nesta consulta.</Text>}
                </View>
              </>
            )}
            <Action title="Sair da conta" secondary onPress={() => signOut(auth)} />
          </>
        )}

        {message ? <View style={styles.message}><Text style={styles.messageText}>{message}</Text></View> : null}
        {user && !profileReady && <ActivityIndicator color={C.brand} />}
        <Text style={styles.footer}>EIXO SP · GESTÃO DE FROTAS</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.background },
  scroll: { paddingBottom: 36, gap: 16 },
  header: { backgroundColor: C.brandDeep, paddingHorizontal: 22, paddingTop: 26, paddingBottom: 28, gap: 6 },
  logoPanel: { alignSelf: "flex-start", backgroundColor: C.surface, paddingHorizontal: 12, borderRadius: 10, marginBottom: 14 },
  logo: { width: 180, height: 50 },
  eyebrow: { color: C.accent, fontSize: 11, letterSpacing: 1.5, fontWeight: "800" },
  heading: { color: C.surface, fontSize: 28, fontWeight: "800" },
  headerText: { color: "#E1E7FF", fontSize: 14 },
  card: { marginHorizontal: 16, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 16, padding: 18, gap: 14, elevation: 2 },
  cardTitle: { color: C.text, fontSize: 21, fontWeight: "800" },
  muted: { color: C.muted, fontSize: 13, lineHeight: 19 },
  field: { gap: 8 },
  fieldLabel: { color: C.text, fontSize: 13, fontWeight: "700" },
  input: { paddingHorizontal: 12, paddingVertical: 12, backgroundColor: C.surfaceAlt, borderWidth: 1, borderColor: C.border, borderRadius: 10, color: C.text, minHeight: 46 },
  textarea: { height: 96 },
  action: { alignItems: "center", justifyContent: "center", borderRadius: 10, minHeight: 46, padding: 12 },
  primaryAction: { backgroundColor: C.accent },
  secondaryAction: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.border },
  actionText: { color: C.brandDark, fontWeight: "800", fontSize: 14 },
  secondaryActionText: { color: C.brandDeep },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: { borderWidth: 1, borderColor: C.border, borderRadius: 9, backgroundColor: C.surfaceAlt, paddingHorizontal: 12, paddingVertical: 9 },
  optionSelected: { backgroundColor: "#ECEEFA", borderColor: C.brand },
  optionText: { color: C.muted, fontSize: 12, fontWeight: "600" },
  optionSelectedText: { color: C.brandDeep },
  profileCard: { marginHorizontal: 16, backgroundColor: C.brandDark, borderRadius: 16, padding: 17, gap: 12 },
  profileHeading: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  profileLabel: { color: C.accent, fontWeight: "800", fontSize: 10, letterSpacing: 1.2 },
  profileName: { color: C.surface, fontWeight: "800", fontSize: 17, marginTop: 6 },
  profileDescription: { color: "#DCE6F5", fontSize: 12, lineHeight: 20 },
  profileLine: { borderTopWidth: 1, borderTopColor: "#445573", paddingTop: 10 },
  status: { alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  statusText: { fontSize: 10, fontWeight: "800" },
  pendingCard: { marginHorizontal: 16, padding: 16, borderRadius: 14, backgroundColor: C.warningBg, gap: 8 },
  pendingTitle: { color: C.warning, fontWeight: "800", fontSize: 15 },
  sectionHead: { marginHorizontal: 18, flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 4 },
  sectionTitle: { color: C.text, fontSize: 17, fontWeight: "800" },
  grid: { marginHorizontal: 16, flexDirection: "row", flexWrap: "wrap", gap: 10 },
  moduleCard: { width: "48%", minHeight: 140, backgroundColor: C.surface, borderColor: C.border, borderWidth: 1, borderRadius: 14, padding: 13, gap: 9, justifyContent: "space-between" },
  moduleActive: { borderColor: C.brand, borderWidth: 1.5 },
  moduleTitle: { color: C.brandDeep, fontWeight: "800", fontSize: 14 },
  moduleDescription: { color: C.muted, fontSize: 11, lineHeight: 16 },
  historyRow: { flexDirection: "row", alignItems: "flex-start", flexWrap: "wrap", gap: 8, borderBottomWidth: 1, borderBottomColor: C.border, paddingBottom: 12 },
  evidenceArea: { width: "100%", gap: 8, paddingTop: 8 },
  historyTitle: { color: C.text, fontWeight: "700", fontSize: 13 },
  link: { color: C.brand, fontSize: 13, fontWeight: "800" },
  eyebrowDark: { color: C.brand, fontSize: 10, letterSpacing: 1.1, fontWeight: "800" },
  message: { marginHorizontal: 16, backgroundColor: C.surface, padding: 14, borderRadius: 10, borderLeftWidth: 3, borderLeftColor: C.brand },
  messageText: { color: C.text, fontSize: 13 },
  footer: { color: C.muted, fontSize: 10, letterSpacing: 1, fontWeight: "800", textAlign: "center", paddingTop: 8 },
});
