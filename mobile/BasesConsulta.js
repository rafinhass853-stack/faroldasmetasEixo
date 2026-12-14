import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { WebView } from "react-native-webview";
import * as Location from "expo-location";
import { collection, onSnapshot } from "firebase/firestore";
import { Botao, CabecalhoTela, Campo, Card, EstadoVazio, Icone, Mensagem, Selo } from "./components/ui";
import { avaliarPosicao, distanciaAteCercaMetros, formatarDistancia } from "./services/cercas";
import { tema } from "./theme";

// Tela "Mapa e cercas": mapa com as cercas cadastradas das bases
// operacionais e a localização ao vivo do próprio condutor enquanto a
// tela está aberta (watchPositionAsync, só exibição local).
//
// IMPORTANTE: esta posição ao vivo NÃO é gravada no Firestore. O envio
// à operação continua sendo a presença (services/presenca.js), na regra
// aprovada de no máximo 1 gravação/15 min e só se o condutor se deslocou.

const norm = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function BasesConsulta({ db }) {
  const { height } = useWindowDimensions();
  const alturaMapa = Math.max(320, Math.min(560, Math.round(height * 0.55)));

  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [posicao, setPosicao] = useState(null);
  // pendente | concedida | negada | gps-desligado | erro
  const [permissao, setPermissao] = useState("pendente");
  const [tentativa, setTentativa] = useState(0);
  const web = useRef(null);
  const centralizarPendente = useRef(true);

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

  // Localização ao vivo só enquanto a tela está aberta.
  useEffect(() => {
    let cancelado = false;
    let assinatura = null;
    (async () => {
      try {
        const atual = await Location.getForegroundPermissionsAsync();
        const pedido = atual.status === "granted"
          ? atual
          : await Location.requestForegroundPermissionsAsync();
        if (cancelado) return;
        if (pedido.status !== "granted") {
          setPermissao("negada");
          return;
        }
        const servicoAtivo = await Location.hasServicesEnabledAsync();
        if (cancelado) return;
        if (!servicoAtivo) {
          setPermissao("gps-desligado");
          return;
        }
        setPermissao("concedida");
        assinatura = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            distanceInterval: 5,
            timeInterval: 3000,
          },
          (loc) => {
            if (cancelado) return;
            setPosicao({
              lat: loc.coords.latitude,
              lng: loc.coords.longitude,
              precisao: loc.coords.accuracy != null ? Math.round(loc.coords.accuracy) : null,
            });
          }
        );
        if (cancelado) assinatura?.remove();
      } catch {
        if (!cancelado) setPermissao("erro");
      }
    })();
    return () => {
      cancelado = true;
      assinatura?.remove();
    };
  }, [tentativa]);

  // Marcador no mapa sem recarregar o WebView.
  useEffect(() => {
    if (!ready || !posicao) return;
    web.current?.postMessage(JSON.stringify({
      type: "localizacao",
      lat: posicao.lat,
      lng: posicao.lng,
      precisao: posicao.precisao,
      centralizar: centralizarPendente.current,
    }));
    centralizarPendente.current = false;
  }, [ready, posicao]);

  const centralizarEmMim = () => {
    if (!posicao) {
      centralizarPendente.current = true;
      return;
    }
    web.current?.postMessage(JSON.stringify({
      type: "localizacao",
      lat: posicao.lat,
      lng: posicao.lng,
      precisao: posicao.precisao,
      centralizar: true,
    }));
  };

  const avaliacao = useMemo(
    () => (posicao ? avaliarPosicao(posicao.lat, posicao.lng, rows) : { dentro: null, maisProxima: null }),
    [posicao, rows]
  );

  const visiveis = rows.filter((b) => norm([b.nome, b.cidade, b.bairro].join(" ")).includes(norm(query)));

  const avisoPermissao = {
    negada: "Localização não autorizada neste aparelho. Ative a permissão de localização do aplicativo para ver onde você está no mapa.",
    "gps-desligado": "O GPS do celular está desligado. Ative a localização do aparelho para ver onde você está no mapa.",
    erro: "Não foi possível obter sua localização agora. Verifique o sinal de GPS e tente novamente.",
  }[permissao];

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela
        icone="localizacao"
        titulo="Mapa e cercas"
        subtitulo="Sua localização e as cercas cadastradas das bases da operação EIXO SP"
      />
      <Card>
        {posicao ? (
          avaliacao.dentro ? (
            <View style={{
              flexDirection: "row", alignItems: "center", gap: 10, padding: 14,
              borderRadius: tema.raio.medio, backgroundColor: tema.cores.sucessoFundo,
            }}>
              <Icone nome="check" tamanho={24} cor={tema.cores.sucesso} />
              <Text style={{ flex: 1, color: tema.cores.sucesso, fontSize: 16, fontWeight: "800" }}>
                Você está dentro da cerca: {avaliacao.dentro.nome}
              </Text>
            </View>
          ) : (
            <View style={{
              flexDirection: "row", alignItems: "center", gap: 10, padding: 14,
              borderRadius: tema.raio.medio, backgroundColor: tema.cores.infoFundo,
            }}>
              <Icone nome="localizacao" tamanho={24} cor={tema.cores.info} />
              <Text style={{ flex: 1, color: tema.cores.texto, fontSize: 15, fontWeight: "700" }}>
                Fora das cercas cadastradas
                {avaliacao.maisProxima
                  ? `. Base mais próxima: ${avaliacao.maisProxima.base.nome} (a aprox. ${formatarDistancia(avaliacao.maisProxima.distancia)})`
                  : ""}
              </Text>
            </View>
          )
        ) : avisoPermissao ? (
          <>
            <Mensagem erro texto={avisoPermissao} />
            <Botao secundario icone="localizacao" onPress={() => setTentativa((t) => t + 1)}>
              Tentar novamente
            </Botao>
          </>
        ) : (
          <Text style={{ color: tema.cores.textoSuave, fontSize: 15 }}>
            Obtendo sua localização…
          </Text>
        )}

        <View style={{
          height: alturaMapa, borderRadius: tema.raio.grande, overflow: "hidden",
          borderWidth: 1, borderColor: tema.cores.borda,
        }}>
          <WebView
            ref={web}
            source={{ uri: "https://faroldasmetaseixo.web.app/mobile-bases.html" }}
            originWhitelist={["https://faroldasmetaseixo.web.app"]}
            javaScriptEnabled
            onMessage={(e) => { if (e.nativeEvent.data === "ready") setReady(true); }}
            onError={() => setError("Não foi possível carregar o mapa. Verifique sua conexão com a internet.")}
          />
        </View>

        <Botao icone="localizacao" disabled={!posicao} onPress={centralizarEmMim}>
          Centralizar em mim
        </Botao>
        <Text style={{ color: tema.cores.textoSuave, fontSize: 13, lineHeight: 18 }}>
          Sua posição no mapa é só para você; o envio à operação segue a regra de presença
          (no máximo a cada 15 min e só se você se deslocar).
          {posicao?.precisao ? ` Precisão atual do GPS: aprox. ${posicao.precisao} m.` : ""}
        </Text>

        <Campo label="Buscar base" placeholder="Nome, cidade ou bairro" value={query} onChangeText={setQuery} />
        <Mensagem erro texto={error} />
        {visiveis.length === 0 ? (
          <EstadoVazio icone="bases" texto="Nenhuma base encontrada para essa busca." />
        ) : visiveis.map((b) => {
          const ativo = selected === b.id;
          const dentroDesta = avaliacao.dentro?.id === b.id;
          const distancia = posicao
            ? distanciaAteCercaMetros(posicao.lat, posicao.lng, b.vertices || [])
            : null;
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
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: ativo ? "#ffffff" : tema.cores.texto, fontSize: 16, fontWeight: "800" }}>{b.nome}</Text>
                <Text style={{ color: ativo ? "#c7d2e8" : tema.cores.textoSuave, fontSize: 14 }}>
                  {[b.cidade, b.bairro].filter(Boolean).join(" · ")}
                  {distancia != null && Number.isFinite(distancia)
                    ? `${b.cidade || b.bairro ? " · " : ""}${distancia === 0 ? "você está aqui" : `a aprox. ${formatarDistancia(distancia)}`}`
                    : ""}
                </Text>
                {dentroDesta ? <Selo tom="sucesso">Você está nesta cerca</Selo> : null}
              </View>
              {ativo ? <Icone nome="check" tamanho={22} cor={tema.cores.amarelo} /> : null}
            </Pressable>
          );
        })}
      </Card>
    </View>
  );
}
