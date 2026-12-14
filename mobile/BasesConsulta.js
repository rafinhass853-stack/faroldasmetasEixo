import React, { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { collection, onSnapshot } from "firebase/firestore";
import { CabecalhoTela, Campo, Card, EstadoVazio, Icone, Mensagem } from "./components/ui";
import { tema } from "./theme";

const norm = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function BasesConsulta({ db }) {
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const web = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => onSnapshot(collection(db, "bases_operacionais"),
    (s) => setRows(s.docs.map((d) => ({ ...d.data(), id: d.id }))),
    (e) => setError(e.message)), [db]);
  useEffect(() => {
    if (ready) web.current?.postMessage(JSON.stringify({
      type: "bases",
      rows: rows.map((b) => ({ id: b.id, nome: b.nome, vertices: b.vertices || [] })),
      selected,
    }));
  }, [ready, rows, selected]);

  const visiveis = rows.filter((b) => norm([b.nome, b.cidade, b.bairro].join(" ")).includes(norm(query)));

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="bases" titulo="Bases operacionais" subtitulo="Consulta de bases e cercas cadastradas da operação EIXO SP" />
      <Card>
        <Campo label="Buscar base" placeholder="Nome, cidade ou bairro" value={query} onChangeText={setQuery} />
        <Mensagem erro texto={error} />
        <View style={{ height: 380, borderRadius: tema.raio.grande, overflow: "hidden", borderWidth: 1, borderColor: tema.cores.borda }}>
          <WebView
            ref={web}
            source={{ uri: "https://faroldasmetaseixo.web.app/mobile-bases.html" }}
            originWhitelist={["https://faroldasmetaseixo.web.app"]}
            javaScriptEnabled
            onMessage={(e) => { if (e.nativeEvent.data === "ready") setReady(true); }}
            onError={() => setError("Não foi possível carregar o mapa.")}
          />
        </View>
        {visiveis.length === 0 ? (
          <EstadoVazio icone="bases" texto="Nenhuma base encontrada para essa busca." />
        ) : visiveis.map((b) => {
          const ativo = selected === b.id;
          return (
            <Pressable
              key={b.id}
              accessibilityRole="button"
              accessibilityState={{ selected: ativo }}
              onPress={() => setSelected(b.id)}
              style={({ pressed }) => [{
                flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, padding: 14,
                borderRadius: tema.raio.medio, borderWidth: 1.5,
                borderColor: ativo ? tema.cores.amarelo : "#e6edf6",
                backgroundColor: ativo ? tema.cores.navy : "#fbfcfe",
              }, pressed && { opacity: 0.88 }]}
            >
              <Icone nome="localizacao" tamanho={24} cor={ativo ? tema.cores.amarelo : tema.cores.navy} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: ativo ? "#ffffff" : tema.cores.texto, fontSize: 16, fontWeight: "800" }}>{b.nome}</Text>
                <Text style={{ color: ativo ? "#c7d2e8" : tema.cores.textoSuave, fontSize: 14 }}>
                  {[b.cidade, b.bairro].filter(Boolean).join(" · ")}
                </Text>
              </View>
              {ativo ? <Icone nome="check" tamanho={22} cor={tema.cores.amarelo} /> : null}
            </Pressable>
          );
        })}
      </Card>
    </View>
  );
}
