import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { WebView } from "react-native-webview";
import * as Location from "expo-location";
import { collection, onSnapshot } from "firebase/firestore";
import { Botao, Campo, Card, EstadoVazio, Icone, Mensagem, SecaoTitulo, Selo } from "./ui";
import { avaliarPosicao, distanciaAteCercaMetros, formatarDistancia } from "../services/cercas";
import { tema } from "../theme";

// Mapa compartilhado do condutor: satélite híbrido (WebView para
// mobile-bases.html) com as cercas cadastradas das bases operacionais e
// a localização ao vivo do próprio condutor enquanto a tela está aberta
// (watchPositionAsync, só exibição local). Usado por "Mapa e cercas"
// (BasesConsulta) e "Veículos online" — um mapa só, sem duplicar lógica.
//
// IMPORTANTE: esta posição ao vivo NÃO é gravada no Firestore. O envio
// à operação continua sendo a presença (services/presenca.js), na regra
// aprovada de no máximo 1 gravação/15 min e só se o condutor se deslocou.

const norm = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const AVISOS_PERMISSAO = {
  negada: "Localização não autorizada neste aparelho. Ative a permissão de localização do aplicativo para ver onde você está no mapa.",
  "gps-desligado": "O GPS do celular está desligado. Ative a localização do aparelho para ver onde você está no mapa.",
  erro: "Não foi possível obter sua localização agora. Verifique o sinal de GPS e tente novamente.",
};

function horaDe(timestamp) {
  if (!timestamp) return null;
  return new Date(timestamp).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function MapaCercas({ db, textoPrivacidade }) {
  const { height } = useWindowDimensions();
  const alturaMapa = Math.max(340, Math.min(620, Math.round(height * 0.6)));

  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [posicao, setPosicao] = useState(null);
  // pendente | concedida | negada | gps-desligado | erro
  const [permissao, setPermissao] = useState("pendente");
  const [tentativa, setTentativa] = useState(0);
  const [atualizando, setAtualizando] = useState(false);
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

  const registrarPosicao = (loc) => {
    setPosicao({
      lat: loc.coords.latitude,
      lng: loc.coords.longitude,
      precisao: loc.coords.accuracy != null ? Math.round(loc.coords.accuracy) : null,
      atualizadoEm: loc.timestamp || Date.now(),
    });
  };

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
            if (!cancelado) registrarPosicao(loc);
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

  // Botão "Atualizar posição": leitura nova do GPS e recentraliza.
  // Se a permissão estava negada/GPS desligado, reinicia o watch.
  const atualizarPosicao = async () => {
    if (permissao !== "concedida") {
      centralizarPendente.current = true;
      setTentativa((t) => t + 1);
      return;
    }
    setAtualizando(true);
    try {
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      centralizarPendente.current = true;
      registrarPosicao(loc);
    } catch {
      setPermissao("erro");
    } finally {
      setAtualizando(false);
    }
  };

  const avaliacao = useMemo(
    () => (posicao ? avaliarPosicao(posicao.lat, posicao.lng, rows) : { dentro: null, maisProxima: null }),
    [posicao, rows]
  );

  const visiveis = useMemo(() => {
    const filtradas = rows.filter((b) =>
      norm([b.nome, b.cidade, b.bairro].join(" ")).includes(norm(query)));
    const comDistancia = filtradas.map((b) => ({
      base: b,
      distancia: posicao
        ? distanciaAteCercaMetros(posicao.lat, posicao.lng, b.vertices || [])
        : null,
    }));
    comDistancia.sort((a, b) => {
      const da = a.distancia != null && Number.isFinite(a.distancia) ? a.distancia : Infinity;
      const dbb = b.distancia != null && Number.isFinite(b.distancia) ? b.distancia : Infinity;
      if (da !== dbb) return da - dbb;
      return String(a.base.nome || "").localeCompare(String(b.base.nome || ""));
    });
    return comDistancia;
  }, [rows, query, posicao]);

  const avisoPermissao = AVISOS_PERMISSAO[permissao];
  const dentro = !!avaliacao.dentro;

  return (
    <View style={{ gap: 14 }}>
      {/* Mapa grande com cartão de status sobreposto */}
      <View style={{
        height: alturaMapa, borderRadius: tema.raio.grande, overflow: "hidden",
        borderWidth: 1, borderColor: tema.cores.borda, backgroundColor: tema.cores.navy,
        ...tema.sombra,
      }}>
        <WebView
          ref={web}
          source={{ uri: "https://faroldasmetaseixo.web.app/mobile-bases.html" }}
          originWhitelist={["https://faroldasmetaseixo.web.app"]}
          javaScriptEnabled
          onMessage={(e) => { if (e.nativeEvent.data === "ready") setReady(true); }}
          onError={() => setError("Não foi possível carregar o mapa. Verifique sua conexão com a internet.")}
        />
        <View
          pointerEvents="none"
          style={{
            position: "absolute", left: 12, right: 12, bottom: 12,
            flexDirection: "row", alignItems: "center", gap: 10,
            paddingVertical: 12, paddingHorizontal: 14,
            borderRadius: tema.raio.grande,
            backgroundColor: "rgba(255,255,255,0.96)",
            borderWidth: 1.5,
            borderColor: posicao ? (dentro ? tema.cores.sucesso : tema.cores.amarelo) : tema.cores.borda,
            ...tema.sombra,
          }}
        >
          <View style={{
            width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
            backgroundColor: posicao
              ? (dentro ? tema.cores.sucessoFundo : tema.cores.atencaoFundo)
              : tema.cores.azulClaro,
          }}>
            <Icone
              nome={posicao ? (dentro ? "check" : "localizacao") : "localizacao"}
              tamanho={24}
              cor={posicao ? (dentro ? tema.cores.sucesso : tema.cores.atencao) : tema.cores.info}
            />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: tema.cores.texto, fontSize: 16, fontWeight: "800", lineHeight: 21 }}>
              {posicao
                ? dentro
                  ? `Você está dentro da cerca: ${avaliacao.dentro.nome}`
                  : "Fora das cercas cadastradas"
                : avisoPermissao
                  ? "Localização indisponível"
                  : "Obtendo sua localização…"}
            </Text>
            <Text style={{ color: tema.cores.textoSuave, fontSize: 13, lineHeight: 18 }}>
              {posicao
                ? [
                    !dentro && avaliacao.maisProxima
                      ? `Base mais próxima: ${avaliacao.maisProxima.base.nome} (a aprox. ${formatarDistancia(avaliacao.maisProxima.distancia)})`
                      : null,
                    posicao.precisao ? `Precisão do GPS: aprox. ${posicao.precisao} m` : null,
                    horaDe(posicao.atualizadoEm) ? `Atualizado às ${horaDe(posicao.atualizadoEm)}` : null,
                  ].filter(Boolean).join(" · ")
                : avisoPermissao || "Aguardando o sinal de GPS do aparelho."}
            </Text>
          </View>
        </View>
      </View>

      {/* Legenda */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14, paddingHorizontal: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <View style={{
            width: 16, height: 16, borderRadius: 8, backgroundColor: "#2563eb",
            borderWidth: 3, borderColor: "#ffffff",
            shadowColor: "#101d42", shadowOpacity: 0.35, shadowRadius: 3, elevation: 2,
          }} />
          <Text style={{ color: tema.cores.textoSuave, fontSize: 13, fontWeight: "700" }}>Você</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <View style={{
            width: 20, height: 14, borderRadius: 3,
            backgroundColor: "rgba(16,29,66,0.25)",
            borderWidth: 2, borderColor: tema.cores.navy,
          }} />
          <Text style={{ color: tema.cores.textoSuave, fontSize: 13, fontWeight: "700" }}>Cerca da base</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <View style={{
            width: 20, height: 14, borderRadius: 3,
            backgroundColor: "rgba(250,204,21,0.35)",
            borderWidth: 2, borderColor: tema.cores.amarelo,
          }} />
          <Text style={{ color: tema.cores.textoSuave, fontSize: 13, fontWeight: "700" }}>Base selecionada</Text>
        </View>
      </View>

      {/* Ações grandes */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        <View style={{ flex: 1, minWidth: 160 }}>
          <Botao icone="localizacao" disabled={!posicao} onPress={centralizarEmMim}>
            Centralizar em mim
          </Botao>
        </View>
        <View style={{ flex: 1, minWidth: 160 }}>
          <Botao secundario icone="relogio" disabled={atualizando} onPress={atualizarPosicao}>
            {atualizando ? "Localizando…" : "Atualizar posição"}
          </Botao>
        </View>
      </View>

      {textoPrivacidade ? (
        <Text style={{ color: tema.cores.textoSuave, fontSize: 13, lineHeight: 19, paddingHorizontal: 4 }}>
          {textoPrivacidade}
        </Text>
      ) : null}

      <Mensagem erro texto={error} />

      {/* Bases e cercas */}
      <Card>
        <SecaoTitulo>Bases e cercas ({rows.length})</SecaoTitulo>
        <Campo label="Buscar base" placeholder="Nome, cidade ou bairro" value={query} onChangeText={setQuery} />
        {visiveis.length === 0 ? (
          <EstadoVazio
            icone="bases"
            texto={rows.length === 0
              ? "Nenhuma base operacional cadastrada ainda."
              : "Nenhuma base encontrada para essa busca."}
          />
        ) : visiveis.map(({ base: b, distancia }) => {
          const ativo = selected === b.id;
          const dentroDesta = avaliacao.dentro?.id === b.id;
          const temCerca = Array.isArray(b.vertices) && b.vertices.length >= 3;
          return (
            <Pressable
              key={b.id}
              accessibilityRole="button"
              accessibilityState={{ selected: ativo }}
              accessibilityLabel={`Centralizar na base ${b.nome || ""}`}
              onPress={() => setSelected(ativo ? null : b.id)}
              style={({ pressed }) => [{
                flexDirection: "row", alignItems: "center", gap: 12, minHeight: 68, padding: 14,
                borderRadius: tema.raio.medio, borderWidth: 1.5,
                borderColor: ativo ? tema.cores.amarelo : "#e6edf6",
                backgroundColor: ativo ? tema.cores.navy : "#fbfcfe",
              }, pressed && { opacity: 0.88 }]}
            >
              <View style={{
                width: 44, height: 44, borderRadius: 13, alignItems: "center", justifyContent: "center",
                backgroundColor: ativo ? tema.cores.navyClaro : tema.cores.azulClaro,
              }}>
                <Icone nome="bases" tamanho={23} cor={ativo ? tema.cores.amarelo : tema.cores.navy} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ color: ativo ? "#ffffff" : tema.cores.texto, fontSize: 16, fontWeight: "800" }}>
                  {b.nome}
                </Text>
                <Text style={{ color: ativo ? "#c7d2e8" : tema.cores.textoSuave, fontSize: 14, lineHeight: 19 }}>
                  {[
                    [b.cidade, b.bairro].filter(Boolean).join(" · ") || null,
                    temCerca ? "Cerca cadastrada" : "Sem cerca cadastrada",
                    distancia != null && Number.isFinite(distancia)
                      ? (distancia === 0 ? "você está aqui" : `a aprox. ${formatarDistancia(distancia)}`)
                      : null,
                  ].filter(Boolean).join(" · ")}
                </Text>
                {dentroDesta ? <Selo tom="sucesso">Você está nesta cerca</Selo> : null}
              </View>
              <Icone nome={ativo ? "check" : "seta"} tamanho={22} cor={ativo ? tema.cores.amarelo : "#8aa0b8"} />
            </Pressable>
          );
        })}
      </Card>
    </View>
  );
}
