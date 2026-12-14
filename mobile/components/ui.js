import React from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

// Componentes compartilhados das telas do condutor, no padrão visual claro
// azul/branco das telas de referência EIXO SP (cards brancos arredondados,
// título azul, botão azul claro em largura total).

export function Card({ children }) {
  return <View style={s.card}>{children}</View>;
}

export function Titulo({ children }) {
  return <Text style={s.cardTitle}>{children}</Text>;
}

export function Texto({ children, style }) {
  return <Text style={[s.text, style]}>{children}</Text>;
}

export function Campo({ label, ...props }) {
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput style={s.input} placeholderTextColor="#94a3b8" {...props} />
    </View>
  );
}

export function Botao({ children, onPress, disabled, secundario }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        secundario ? s.buttonSecundario : s.button,
        disabled && s.disabled,
        pressed && !disabled && { opacity: 0.85 },
      ]}
    >
      <Text style={secundario ? s.buttonSecundarioText : s.buttonText}>{children}</Text>
    </Pressable>
  );
}

export function Chip({ children, ativo, onPress }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[s.chip, ativo && s.chipActive]}
    >
      <Text style={[s.chipText, ativo && s.chipTextActive]}>{children}</Text>
    </Pressable>
  );
}

export function Mensagem({ texto, erro }) {
  if (!texto) return null;
  return (
    <Text accessibilityRole={erro ? "alert" : undefined} style={erro ? s.error : s.ok}>
      {texto}
    </Text>
  );
}

export const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#eaf4ff" },
  content: { padding: 20, flexGrow: 1, gap: 14 },
  title: { color: "#0077e6", fontSize: 24, fontWeight: "800", textAlign: "center" },
  text: { color: "#334155", fontSize: 16 },
  label: { color: "#64748b", fontSize: 13, fontWeight: "700" },
  error: { color: "#b42318", fontSize: 15 },
  ok: { color: "#067647", fontSize: 15 },
  input: { backgroundColor: "white", color: "#172b4d", padding: 16, borderRadius: 14, fontSize: 16, borderWidth: 1, borderColor: "#dbe7f5" },
  button: { backgroundColor: "#cfe7ff", padding: 16, borderRadius: 12 },
  buttonText: { color: "#0077e6", fontWeight: "800", textAlign: "center", fontSize: 16, textTransform: "uppercase" },
  buttonSecundario: {
    backgroundColor: "white",
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#bcd9f7",
  },
  buttonSecundarioText: { color: "#0077e6", fontWeight: "800", textAlign: "center", fontSize: 15 },
  disabled: { opacity: 0.5 },
  card: { backgroundColor: "white", padding: 16, borderRadius: 16, gap: 12, elevation: 2 },
  cardTitle: { color: "#0077e6", fontSize: 20, fontWeight: "800", textAlign: "center" },
  chips: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: { backgroundColor: "#eaf4ff", paddingVertical: 10, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: "#bcd9f7" },
  chipActive: { backgroundColor: "#0077e6" },
  chipText: { color: "#334155", fontWeight: "700" },
  chipTextActive: { color: "white" },
  linha: { flexDirection: "row", gap: 10, alignItems: "center", flexWrap: "wrap" },
  separador: { height: 1, backgroundColor: "#e2e8f0" },
});
