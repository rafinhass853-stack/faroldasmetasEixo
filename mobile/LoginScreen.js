import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

// Tela de entrada do condutor: identidade EIXO (azul-marinho + amarelo),
// foto da operação como banner e formulário em cartão sobreposto.
// Matrícula só aceita números; senha tem mostrar/ocultar.
export default function LoginScreen({ matricula, setMatricula, password, setPassword, login, busy, error }) {
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState("");
  const passwordRef = useRef(null);
  const canSubmit = !busy && matricula.trim().length > 0 && password.length > 0;

  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor="#101d42" />
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={s.content}
        >
          <View style={s.hero}>
            <View style={s.heroTop}>
              <View style={s.brand}>
                <Image
                  source={require("./assets/logo-eixo.png")}
                  style={s.logo}
                  resizeMode="contain"
                  accessibilityLabel="EIXO SP"
                />
              </View>
              <View style={s.badge}>
                <Text style={s.badgeText}>CONDUTOR</Text>
              </View>
            </View>

            <Text style={s.title}>Gestão de Frotas</Text>
            <Text style={s.subtitle}>
              Reserva, checklist, abastecimento e seus documentos — tudo pelo celular, vinculado à sua matrícula.
            </Text>

            <View style={s.banner}>
              <Image
                source={require("./assets/eixo-operacao.jpg")}
                style={s.bannerImage}
                resizeMode="cover"
                accessibilityLabel="Fotografia da operação Eixo SP"
              />
              <View style={s.bannerChip}>
                <View style={s.bannerDot} />
                <Text style={s.bannerChipText}>OPERAÇÃO EIXO SP</Text>
              </View>
            </View>
          </View>

          <View style={s.card}>
            <View style={s.accentBar} />
            <Text style={s.welcome}>Bem-vindo</Text>
            <Text style={s.hint}>Entre com a matrícula cadastrada e a senha definida pela equipe de Frotas.</Text>

            <Text style={s.label}>Matrícula</Text>
            <TextInput
              style={[s.input, focused === "matricula" && s.inputFocused]}
              accessibilityLabel="Matrícula"
              placeholder="Ex.: 123456"
              placeholderTextColor="#94a3b8"
              keyboardType="number-pad"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              returnKeyType="next"
              value={matricula}
              onChangeText={(v) => setMatricula(v.replace(/\D/g, "").slice(0, 20))}
              onFocus={() => setFocused("matricula")}
              onBlur={() => setFocused("")}
              onSubmitEditing={() => passwordRef.current?.focus()}
              editable={!busy}
            />

            <Text style={s.label}>Senha</Text>
            <View style={[s.passwordRow, focused === "senha" && s.inputFocused]}>
              <TextInput
                ref={passwordRef}
                style={s.passwordInput}
                accessibilityLabel="Senha"
                placeholder="Senha de 6 dígitos"
                placeholderTextColor="#94a3b8"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                keyboardType="number-pad"
                maxLength={6}
                returnKeyType="done"
                value={password}
                onChangeText={setPassword}
                onFocus={() => setFocused("senha")}
                onBlur={() => setFocused("")}
                editable={!busy}
                onSubmitEditing={() => { if (canSubmit) login(); }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPassword ? "Ocultar senha" : "Mostrar senha"}
                hitSlop={10}
                onPress={() => setShowPassword((v) => !v)}
                style={s.showButton}
              >
                <Text style={s.showButtonText}>{showPassword ? "Ocultar" : "Mostrar"}</Text>
              </Pressable>
            </View>

            {error ? (
              <View style={s.errorBox}>
                <Text accessibilityRole="alert" style={s.errorText}>{error}</Text>
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSubmit, busy }}
              disabled={!canSubmit}
              onPress={login}
              style={({ pressed }) => [s.button, !canSubmit && s.buttonDisabled, pressed && canSubmit && s.buttonPressed]}
            >
              {busy ? (
                <>
                  <ActivityIndicator color="#facc15" />
                  <Text style={s.buttonText}>Entrando…</Text>
                </>
              ) : (
                <Text style={s.buttonText}>Entrar  →</Text>
              )}
            </Pressable>

            <Text style={s.help}>
              Esqueceu a senha ou ainda não tem acesso? Procure a equipe de Frotas para definir sua senha individual.
            </Text>
          </View>

          <Text style={s.footer}>EIXO SP · Uso interno · Acesso protegido</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const NAVY = "#101d42";
const NAVY_LIGHT = "#1b2a5e";
const YELLOW = "#facc15";
const INK = "#102a43";
const MUTED = "#64748b";

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: NAVY },
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingBottom: 28 },

  hero: {
    backgroundColor: NAVY,
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 56,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brand: {
    backgroundColor: "#ffffff",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  logo: { width: 132, height: 30 },
  badge: {
    borderWidth: 1,
    borderColor: YELLOW,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  badgeText: { color: YELLOW, fontSize: 11, fontWeight: "800", letterSpacing: 1.6 },
  title: {
    color: "#ffffff",
    fontSize: 34,
    fontWeight: "800",
    letterSpacing: -0.5,
    marginTop: 26,
  },
  subtitle: {
    color: "#b9c6e8",
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
    maxWidth: 420,
  },
  banner: {
    marginTop: 22,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#2c3d78",
    backgroundColor: NAVY_LIGHT,
  },
  bannerImage: { width: "100%", height: 148 },
  bannerChip: {
    position: "absolute",
    left: 12,
    bottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "rgba(16,29,66,0.88)",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  bannerDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: YELLOW },
  bannerChipText: { color: "#ffffff", fontSize: 10, fontWeight: "800", letterSpacing: 1.4 },

  card: {
    alignSelf: "center",
    width: "92%",
    maxWidth: 460,
    marginTop: -38,
    backgroundColor: "#ffffff",
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 22,
    paddingBottom: 24,
    shadowColor: "#0b1533",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
    elevation: 8,
  },
  accentBar: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: YELLOW,
    marginBottom: 16,
  },
  welcome: { color: INK, fontSize: 27, fontWeight: "800", letterSpacing: -0.3 },
  hint: { color: MUTED, fontSize: 14, lineHeight: 20, marginTop: 6, marginBottom: 22 },
  label: { color: "#29445f", fontSize: 13, fontWeight: "700", marginBottom: 8 },
  input: {
    color: INK,
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#dbe3ef",
    borderRadius: 14,
    minHeight: 56,
    paddingHorizontal: 16,
    fontSize: 17,
    fontWeight: "600",
    marginBottom: 18,
  },
  inputFocused: { borderColor: "#283593", backgroundColor: "#ffffff" },
  passwordRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#dbe3ef",
    borderRadius: 14,
    minHeight: 56,
    paddingLeft: 16,
    paddingRight: 8,
    marginBottom: 6,
  },
  passwordInput: {
    flex: 1,
    color: INK,
    fontSize: 17,
    fontWeight: "600",
    paddingVertical: 14,
  },
  showButton: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: "#eef2ff",
  },
  showButtonText: { color: "#283593", fontSize: 13, fontWeight: "800" },

  errorBox: {
    backgroundColor: "#fff1f2",
    borderLeftWidth: 4,
    borderLeftColor: "#e11d48",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 14,
  },
  errorText: { color: "#9f1239", fontSize: 14, lineHeight: 20, fontWeight: "600" },

  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: NAVY_LIGHT,
    borderRadius: 16,
    minHeight: 58,
    marginTop: 20,
    shadowColor: NAVY,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 5,
  },
  buttonDisabled: { opacity: 0.45, shadowOpacity: 0, elevation: 0 },
  buttonPressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },
  buttonText: { color: "#ffffff", fontSize: 16, fontWeight: "800", letterSpacing: 0.2 },
  help: {
    color: MUTED,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 18,
  },
  footer: {
    color: "#8fa0c9",
    fontSize: 11.5,
    fontWeight: "600",
    letterSpacing: 0.4,
    textAlign: "center",
    marginTop: 22,
  },
});
