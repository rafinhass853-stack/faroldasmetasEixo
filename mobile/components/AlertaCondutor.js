import React, { useEffect, useMemo, useState } from "react";
import { Image, Modal, ScrollView, Text, TextInput, Vibration, View } from "react-native";
import { collection, doc, limit, onSnapshot, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { Botao, Icone, Selo, Texto } from "./ui";
import { tema } from "../theme";
import { PADRAO_VIBRACAO_TOQUE, TITULO_ALERTA_PADRAO, alertasPendentes, proximoAlerta } from "../services/acessosLogica";
import { confirmarAlerta, marcarAlertaVisto } from "../services/acessosAlertas";

// Chamada da equipe de Frotas: o gestor envia um alerta personalizado
// pela web e o celular do condutor "toca" — tela cheia EIXO, vibração
// em padrão de toque repetindo até confirmar ou ver depois. Alerta não
// confirmado continua pendente no Início e reaparece ao reabrir o app.

function fmtHora(valor) {
  const d = valor?.toDate ? valor.toDate() : null;
  return d
    ? d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : "";
}

export default function AlertaCondutor({ db, driverId, sinalAbrir = 0, aoMudarPendentes }) {
  const [alertas, setAlertas] = useState([]);
  const [adiados, setAdiados] = useState(() => new Set());
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [resposta, setResposta] = useState("");

  useEffect(() => {
    if (!db || !driverId) return undefined;
    const consulta = query(
      collection(db, "alertas_condutor"),
      where("driverId", "==", driverId),
      where("status", "in", ["enviado", "visto"]),
      limit(20),
    );
    return onSnapshot(
      consulta,
      (snap) => {
        // Online no app, o toque é só aqui dentro (tela cheia +
        // vibração), sem notificação duplicada. Push é só para quem
        // está offline, decidido pela Cloud Function pelo heartbeat.
        setAlertas(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      () => setErro("Não foi possível verificar chamadas da equipe de Frotas."),
    );
  }, [db, driverId]);

  const pendentes = useMemo(() => alertasPendentes(alertas), [alertas]);
  const ativo = proximoAlerta(alertas, adiados);

  useEffect(() => {
    aoMudarPendentes?.(pendentes.length);
  }, [pendentes.length, aoMudarPendentes]);

  // Botão "Ver chamada" do Início reabre alertas adiados nesta sessão.
  useEffect(() => {
    if (sinalAbrir > 0) setAdiados(new Set());
  }, [sinalAbrir]);

  // Vibração em padrão de toque repetindo enquanto a chamada está na tela.
  useEffect(() => {
    if (!ativo) return undefined;
    Vibration.vibrate(PADRAO_VIBRACAO_TOQUE, true);
    return () => Vibration.cancel();
  }, [ativo?.id]);

  async function confirmar() {
    if (!ativo || ocupado) return;
    setOcupado(true);
    setErro("");
    try {
      Vibration.cancel();
      await confirmarAlerta(db, ativo);
    } catch {
      setErro("Não foi possível confirmar agora. Verifique a conexão e toque de novo.");
    } finally {
      setOcupado(false);
    }
  }

  async function verDepois() {
    if (!ativo || ocupado) return;
    setOcupado(true);
    setErro("");
    try {
      Vibration.cancel();
      await marcarAlertaVisto(db, ativo);
      setAdiados((antes) => new Set([...antes, ativo.id]));
    } catch {
      setErro("Não foi possível registrar agora. Verifique a conexão e tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  if (!ativo) return null;

  return (
    <Modal visible animationType="slide" onRequestClose={verDepois} accessibilityViewIsModal>
      <View style={{ flex: 1, backgroundColor: tema.cores.navy }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 22, gap: 18, justifyContent: "center" }}>
          <View style={{ alignItems: "center", gap: 14 }}>
            <View style={{ backgroundColor: "#ffffff", borderRadius: 14, paddingHorizontal: 16, paddingVertical: 8 }}>
              <Image
                source={require("../assets/logo-eixo.png")}
                style={{ width: 168, height: 38 }}
                resizeMode="contain"
                accessibilityLabel="EIXO SP"
              />
            </View>
            <View
              style={{
                width: 84,
                height: 84,
                borderRadius: 42,
                backgroundColor: tema.cores.amarelo,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icone nome="alerta" tamanho={44} cor={tema.cores.navy} largura={2.2} />
            </View>
            <Selo tom="amarelo">CHAMADA DA EQUIPE DE FROTAS</Selo>
            <Text style={{ color: "#ffffff", fontSize: 27, fontWeight: "800", textAlign: "center", lineHeight: 34 }}>
              {ativo.titulo || TITULO_ALERTA_PADRAO}
            </Text>
          </View>

          <View
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 20,
              padding: 20,
              gap: 10,
              borderWidth: 2,
              borderColor: tema.cores.amarelo,
            }}
          >
            <Text style={{ color: tema.cores.texto, fontSize: 20, fontWeight: "700", lineHeight: 28 }}>
              {ativo.mensagem}
            </Text>
            <Texto>
              Enviado por {ativo.criadoPor || "equipe de Frotas"}
              {fmtHora(ativo.criadoEm) ? ` · ${fmtHora(ativo.criadoEm)}` : ""}
            </Texto>
            {pendentes.length > 1 ? (
              <Texto>Você tem {pendentes.length} chamadas pendentes. Esta é a mais antiga.</Texto>
            ) : null}
          </View>

          {erro ? (
            <View style={{ backgroundColor: tema.cores.erroFundo, borderRadius: 14, padding: 14 }}>
              <Text style={{ color: tema.cores.erro, fontSize: 15, fontWeight: "700" }}>{erro}</Text>
            </View>
          ) : null}

          <TextInput value={resposta} onChangeText={setResposta} multiline
            placeholder="Responder ao gestor (opcional)…"
            style={{ backgroundColor: "#fff", borderRadius: 14, padding: 14, fontSize: 16, minHeight: 56 }} />
          <Botao icone="mensagem" disabled={ocupado || !resposta.trim()} onPress={async () => {
            setOcupado(true);
            try {
              Vibration.cancel();
              await updateDoc(doc(db, "alertas_condutor", ativo.id), {
                resposta: resposta.trim().slice(0, 500),
                respondidoEm: serverTimestamp(),
                status: "respondido",
              });
              setResposta("");
            } catch { setErro("Não foi possível enviar a resposta. Verifique a conexão."); }
            finally { setOcupado(false); }
          }}>Enviar resposta</Botao>
          <Botao icone="check" disabled={ocupado} onPress={confirmar}>
            {ocupado ? "Registrando…" : "Entendi — vou entrar em contato"}
          </Botao>
          <Botao secundario disabled={ocupado} onPress={verDepois}>
            Ver depois
          </Botao>
          <Text style={{ color: "#c7d2e8", fontSize: 13, textAlign: "center", lineHeight: 19 }}>
            Se tocar em “Ver depois”, a chamada continua pendente no Início até você confirmar.
          </Text>
        </ScrollView>
      </View>
    </Modal>
  );
}
