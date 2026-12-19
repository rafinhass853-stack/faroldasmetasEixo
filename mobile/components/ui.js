import React, { useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { tema } from "../theme";

// Componentes compartilhados do app do condutor (design system EIXO:
// azul-marinho + amarelo, cards brancos com sombra suave, alvos de
// toque grandes e texto de alto contraste para uso em campo/sol).

const C = tema.cores;

// ---------- Ícones SVG (traço consistente, sem dependência nova) ----------
const TRACOS = {
  inicio: ["M3 11.5 12 4l9 7.5", "M5.5 9.5V20h13V9.5", "M9.5 20v-5h5v5"],
  calendario: ["M5 5h14v15H5z", "M5 10h14", "M9 3v4M15 3v4"],
  checklist: ["M7 4h10v17H7z", "M10 4a2 2 0 0 1 4 0", "m9.5 13 2 2 3.5-4"],
  combustivel: ["M6 21V5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v16", "M4 21h13", "M8.5 7h4v4h-4z", "M15 9l3 3v6a2 2 0 0 0 4 0v-7l-3-3"],
  documento: ["M7 3h7l4 4v14H7z", "M14 3v4h4", "M10 12h5M10 16h5"],
  solicitacao: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z", "m5.6 5.6 3.2 3.2M15.2 15.2l3.2 3.2M18.4 5.6l-3.2 3.2M8.8 15.2l-3.2 3.2"],
  viagem: ["M6 19a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z", "M18 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z", "M6 14v-3a3 3 0 0 1 3-3h6"],
  pneu: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M12 3v5M12 16v5M3 12h5M16 12h5"],
  infracao: ["M12 4 2.8 20h18.4Z", "M12 10v4.5", "M12 17.4v.1"],
  veiculo: ["M4 16 5.6 9.5A2 2 0 0 1 7.5 8h9a2 2 0 0 1 1.9 1.5L20 16", "M3 16h18v4h-2.5M3 20h2.5", "M7 20a1.8 1.8 0 1 0 0-.01M17 20a1.8 1.8 0 1 0 0-.01", "M5.5 13h13"],
  localizacao: ["M12 21s-6.5-5.4-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.6 12 21 12 21Z", "M12 13a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"],
  manutencao: ["M14.5 6.5a4 4 0 0 1 5.2-3.8l-3 3 1 2.5 2.5 1 3-3a4 4 0 0 1-5.4 4.6L8 20.7a2 2 0 0 1-2.8-2.8l9.3-11.4Z"],
  sair: ["M14 4h-7a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h7", "M10 12h10", "m16.5 7.5 4.5 4.5-4.5 4.5"],
  seta: ["m9 5 7 7-7 7"],
  check: ["m4.5 12.5 5 5 10-11"],
  alerta: ["M12 4 2.8 20h18.4Z", "M12 10v4.5", "M12 17.4v.1"],
  relogio: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 7v5l3.5 2"],
  usuario: ["M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M4.5 20.5c1.2-3.4 4-5 7.5-5s6.3 1.6 7.5 5"],
  busca: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z", "m16.2 16.2 4.3 4.3"],
  mais: ["M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"],
  bases: ["M4 21V8l8-5 8 5v13", "M9.5 21v-6h5v6", "M4 21h16"],
  pendencias: ["M6 4h12v17H6z", "M9 9h6M9 13h6M9 17h4"],
  mensagem: ["M4 5h16v11H9l-5 4Z", "M8 9.5h8M8 13h5"],
  escudo: ["M12 3 5 5.5v6c0 4.4 3 7.6 7 9.5 4-1.9 7-5.1 7-9.5v-6Z", "m9 12 2.2 2.2L15.5 10"],
};

export function Icone({ nome, tamanho = 24, cor = C.navy, largura = 1.9 }) {
  const tracos = TRACOS[nome] || TRACOS.documento;
  return (
    <Svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none">
      {tracos.map((d, i) => (
        <Path
          key={i}
          d={d}
          stroke={cor}
          strokeWidth={largura}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  );
}

// ---------- Base ----------
export function Card({ children, style }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Titulo({ children, style }) {
  return (
    <View style={s.tituloLinha}>
      <View style={s.tituloBarra} />
      <Text style={[s.cardTitle, style]}>{children}</Text>
    </View>
  );
}

export function SecaoTitulo({ children }) {
  return <Text style={s.secaoTitulo}>{children}</Text>;
}

export function Texto({ children, style }) {
  return <Text style={[s.text, style]}>{children}</Text>;
}

export function CabecalhoTela({ icone, titulo, subtitulo }) {
  return (
    <View style={s.cabecalho}>
      {icone ? (
        <View style={s.cabecalhoIcone}>
          <Icone nome={icone} tamanho={26} cor={C.amarelo} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={s.cabecalhoTitulo}>{titulo}</Text>
        {subtitulo ? <Text style={s.cabecalhoSub}>{subtitulo}</Text> : null}
      </View>
    </View>
  );
}

export function Campo({ label, style, ...props }) {
  const [focado, setFocado] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput
        style={[s.input, focado && s.inputFocado, style]}
        placeholderTextColor="#8aa0b8"
        onFocus={(e) => {
          setFocado(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocado(false);
          props.onBlur?.(e);
        }}
        {...props}
      />
    </View>
  );
}

export function Botao({ children, onPress, disabled, secundario, icone }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        secundario ? s.buttonSecundario : s.button,
        disabled && s.disabled,
        pressed && !disabled && { opacity: 0.88, transform: [{ scale: 0.99 }] },
      ]}
    >
      {icone ? <Icone nome={icone} tamanho={20} cor={secundario ? C.navy : C.amarelo} /> : null}
      <Text style={secundario ? s.buttonSecundarioText : s.buttonText}>{children}</Text>
    </Pressable>
  );
}

export function Chip({ children, ativo, onPress }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!ativo }}
      onPress={onPress}
      style={({ pressed }) => [s.chip, ativo && s.chipActive, pressed && { opacity: 0.85 }]}
    >
      <Text style={[s.chipText, ativo && s.chipTextActive]}>{children}</Text>
    </Pressable>
  );
}

export function Mensagem({ texto, erro }) {
  if (!texto) return null;
  return (
    <View style={[s.mensagem, erro ? s.mensagemErro : s.mensagemOk]}>
      <Icone nome={erro ? "alerta" : "check"} tamanho={20} cor={erro ? C.erro : C.sucesso} />
      <Text accessibilityRole={erro ? "alert" : undefined} style={[s.mensagemTexto, erro && { color: C.erro }]}>
        {texto}
      </Text>
    </View>
  );
}

// ---------- Status / selos ----------
export function tomDoStatus(status) {
  const t = String(status || "").toLowerCase();
  if (/(aprovad|conclu|liberad|regular|conforme|paga|devolvid|em uso|ativa|ativo|assinad)/.test(t)) return "sucesso";
  if (/(recusad|cancelad|vencid|reprovad|bloquead|critic|crític)/.test(t)) return "erro";
  if (/(solicitad|aguardando|pendente|confer|vencendo|coletando|recebid)/.test(t)) return "atencao";
  return "info";
}

const TONS = {
  sucesso: { fundo: C.sucessoFundo, texto: C.sucesso },
  atencao: { fundo: C.atencaoFundo, texto: C.atencao },
  erro: { fundo: C.erroFundo, texto: C.erro },
  info: { fundo: C.infoFundo, texto: C.info },
  navy: { fundo: C.navy, texto: "#ffffff" },
  amarelo: { fundo: C.amarelo, texto: C.navy },
};

export function Selo({ children, tom }) {
  const cores = TONS[tom || tomDoStatus(children)] || TONS.info;
  return (
    <View style={[s.selo, { backgroundColor: cores.fundo }]}>
      <Text style={[s.seloTexto, { color: cores.texto }]}>{children}</Text>
    </View>
  );
}

// ---------- Listas, atalhos, vazios ----------
export function ItemLista({ icone, titulo, descricao, selo, onPress, children }) {
  const conteudo = (
    <>
      {icone ? (
        <View style={s.itemIcone}>
          <Icone nome={icone} tamanho={22} cor={C.navy} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        {titulo ? <Text style={s.itemTitulo}>{titulo}</Text> : null}
        {descricao ? <Text style={s.itemDescricao}>{descricao}</Text> : null}
        {children}
      </View>
      {selo ? <Selo>{selo}</Selo> : null}
      {onPress ? <Icone nome="seta" tamanho={20} cor="#8aa0b8" /> : null}
    </>
  );
  if (!onPress) return <View style={s.item}>{conteudo}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [s.item, pressed && { backgroundColor: C.azulClaro }]}
    >
      {conteudo}
    </Pressable>
  );
}

export function Atalho({ icone, titulo, descricao, onPress, destaque }) {
  const { width } = useWindowDimensions();
  // Grade responsiva: 2 colunas em celular estreito, 3 em tela larga,
  // 1 coluna em aparelhos muito estreitos (nada fica cortado/sem toque).
  const flexBasis = width >= 560 ? "31%" : width >= 320 ? "47%" : "100%";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titulo}
      onPress={onPress}
      style={({ pressed }) => [
        s.atalho,
        { flexBasis },
        destaque && s.atalhoDestaque,
        pressed && { opacity: 0.88, transform: [{ scale: 0.98 }] },
      ]}
    >
      <View style={[s.atalhoIcone, destaque && s.atalhoIconeDestaque]}>
        <Icone nome={icone} tamanho={26} cor={destaque ? C.amarelo : C.navy} />
      </View>
      <Text style={[s.atalhoTitulo, destaque && { color: "#ffffff" }]}>{titulo}</Text>
      {descricao ? (
        <Text style={[s.atalhoDescricao, destaque && { color: "#c7d2e8" }]}>{descricao}</Text>
      ) : null}
    </Pressable>
  );
}

export function EstadoVazio({ icone = "documento", texto }) {
  return (
    <View style={s.vazio}>
      <View style={s.vazioIcone}>
        <Icone nome={icone} tamanho={28} cor="#8aa0b8" />
      </View>
      <Text style={s.vazioTexto}>{texto}</Text>
    </View>
  );
}

export function AvatarIniciais({ nome, tamanho = 56, fotoUrl }) {
  if (fotoUrl) {
    return (
      <Image
        source={{ uri: fotoUrl }}
        style={{ width: tamanho, height: tamanho, borderRadius: tamanho / 2, borderWidth: 2, borderColor: C.amarelo }}
        resizeMode="cover"
        accessibilityLabel="Foto de perfil"
      />
    );
  }
  const partes = String(nome || "?").trim().split(/\s+/).filter(Boolean);
  const iniciais = (partes[0]?.[0] || "?") + (partes.length > 1 ? partes[partes.length - 1][0] : "");
  return (
    <View
      style={[
        s.avatar,
        { width: tamanho, height: tamanho, borderRadius: tamanho / 2 },
      ]}
    >
      <Text style={[s.avatarTexto, { fontSize: tamanho * 0.36 }]}>{iniciais.toUpperCase()}</Text>
    </View>
  );
}

// Grade de dados rotulados (perfil, veículo, resumo)
export function GradeDados({ itens }) {
  const { width } = useWindowDimensions();
  const flexBasis = width >= 560 ? "31%" : width >= 320 ? "47%" : "100%";
  const validos = (itens || []).filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "");
  if (!validos.length) return null;
  return (
    <View style={s.grade}>
      {validos.map(([rotulo, valor]) => (
        <View key={rotulo} style={[s.gradeItem, { flexBasis }]}>
          <Text style={s.gradeRotulo}>{rotulo}</Text>
          <Text style={s.gradeValor}>{String(valor)}</Text>
        </View>
      ))}
    </View>
  );
}

export const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.fundo },
  content: { padding: 16, paddingBottom: 28, flexGrow: 1, gap: 14 },
  title: { color: C.navy, fontSize: 24, fontWeight: "800" },
  text: { color: "#29415f", fontSize: tema.fonte.corpo, lineHeight: 22 },
  label: { color: C.textoSuave, fontSize: tema.fonte.rotulo, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase" },
  error: { color: C.erro, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  ok: { color: C.sucesso, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  input: {
    backgroundColor: "#fbfcfe",
    color: C.texto,
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: tema.raio.medio,
    fontSize: 16,
    borderWidth: 1.5,
    borderColor: C.borda,
  },
  inputFocado: { borderColor: C.azul, backgroundColor: "#ffffff" },
  button: {
    backgroundColor: C.navy,
    minHeight: 54,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: tema.raio.medio,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    ...tema.sombra,
  },
  buttonText: { color: "#ffffff", fontWeight: "800", textAlign: "center", fontSize: 16, flexShrink: 1 },
  buttonSecundario: {
    backgroundColor: "#ffffff",
    minHeight: 52,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: tema.raio.medio,
    borderWidth: 1.5,
    borderColor: C.navy,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  buttonSecundarioText: { color: C.navy, fontWeight: "800", textAlign: "center", fontSize: 15, flexShrink: 1 },
  disabled: { opacity: 0.45 },
  card: {
    backgroundColor: C.superficie,
    padding: 18,
    borderRadius: tema.raio.grande,
    gap: 12,
    borderWidth: 1,
    borderColor: C.borda,
    ...tema.sombra,
  },
  tituloLinha: { flexDirection: "row", alignItems: "center", gap: 10 },
  tituloBarra: { width: 5, height: 24, borderRadius: 3, backgroundColor: C.amarelo },
  cardTitle: { color: C.navy, fontSize: 19, fontWeight: "800", flexShrink: 1 },
  secaoTitulo: {
    color: C.textoSuave,
    fontSize: tema.fonte.rotulo,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginTop: 4,
  },
  cabecalho: {
    backgroundColor: C.navy,
    borderRadius: tema.raio.grande,
    padding: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    ...tema.sombra,
  },
  cabecalhoIcone: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: C.navyClaro,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: C.navySuave,
  },
  cabecalhoTitulo: { color: "#ffffff", fontSize: 20, fontWeight: "800" },
  cabecalhoSub: { color: "#c7d2e8", fontSize: 14, lineHeight: 20, marginTop: 2 },
  chips: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: {
    backgroundColor: "#ffffff",
    minHeight: 48,
    justifyContent: "center",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: tema.raio.pilula,
    borderWidth: 1.5,
    borderColor: C.borda,
  },
  chipActive: { backgroundColor: C.navy, borderColor: C.navy },
  chipText: { color: "#29415f", fontWeight: "700", fontSize: 15, flexShrink: 1 },
  chipTextActive: { color: "#ffffff" },
  linha: { flexDirection: "row", gap: 10, alignItems: "center", flexWrap: "wrap" },
  separador: { height: 1, backgroundColor: "#e6edf6" },
  mensagem: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
    padding: 14,
    borderRadius: tema.raio.medio,
    borderWidth: 1,
  },
  mensagemOk: { backgroundColor: C.sucessoFundo, borderColor: "#a6d8bc" },
  mensagemErro: { backgroundColor: C.erroFundo, borderColor: "#f2b8b5" },
  mensagemTexto: { flex: 1, color: C.sucesso, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  selo: {
    alignSelf: "flex-start",
    paddingVertical: 5,
    paddingHorizontal: 11,
    borderRadius: tema.raio.pilula,
  },
  seloTexto: { fontSize: 13, fontWeight: "800" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: tema.raio.medio,
    backgroundColor: "#fbfcfe",
    borderWidth: 1,
    borderColor: "#e6edf6",
  },
  itemIcone: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: C.azulClaro,
    alignItems: "center",
    justifyContent: "center",
  },
  itemTitulo: { color: C.texto, fontSize: 16, fontWeight: "700" },
  itemDescricao: { color: C.textoSuave, fontSize: 14, lineHeight: 20 },
  atalho: {
    flexBasis: "47%",
    flexGrow: 1,
    minHeight: 118,
    backgroundColor: "#ffffff",
    borderRadius: tema.raio.grande,
    borderWidth: 1,
    borderColor: C.borda,
    padding: 16,
    gap: 6,
    ...tema.sombra,
  },
  atalhoDestaque: { backgroundColor: C.navy, borderColor: C.navy },
  atalhoIcone: {
    width: 48,
    height: 48,
    borderRadius: 15,
    backgroundColor: C.amareloSuave,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  atalhoIconeDestaque: { backgroundColor: C.navyClaro },
  atalhoTitulo: { color: C.navy, fontSize: 16, fontWeight: "800" },
  atalhoDescricao: { color: C.textoSuave, fontSize: 13, lineHeight: 18 },
  vazio: { alignItems: "center", gap: 10, paddingVertical: 22, paddingHorizontal: 16 },
  vazioIcone: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "#f1f5fa",
    alignItems: "center",
    justifyContent: "center",
  },
  vazioTexto: { color: C.textoSuave, fontSize: 15, lineHeight: 21, textAlign: "center" },
  avatar: {
    backgroundColor: C.navy,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: C.amarelo,
  },
  avatarTexto: { color: "#ffffff", fontWeight: "800" },
  grade: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  gradeItem: {
    flexBasis: "47%",
    flexGrow: 1,
    backgroundColor: "#fbfcfe",
    borderWidth: 1,
    borderColor: "#e6edf6",
    borderRadius: tema.raio.medio,
    padding: 12,
    gap: 3,
  },
  gradeRotulo: { color: C.textoSuave, fontSize: 11, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase" },
  gradeValor: { color: C.texto, fontSize: 15, fontWeight: "700" },
});
