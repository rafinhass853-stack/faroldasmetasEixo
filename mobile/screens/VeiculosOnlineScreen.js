import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { collection, getDocs } from "firebase/firestore";
import { Botao, Card, Mensagem, Texto, Titulo, s, EstadoVazio, CabecalhoTela } from "../components/ui";
import MapPreview from "../components/MapPreview";
import { capturarLocalizacaoExata } from "../services/presenca";

// Veículos Online: por privacidade, o condutor não lê a presença dos outros.
// A tela mostra a própria posição e as bases operacionais; o mapa completo
// da frota fica com o gestor no Monitoramento em Tempo Real da web.
export default function VeiculosOnlineScreen({ db, profile }) {
  const [posicao, setPosicao] = useState(null);
  const [bases, setBases] = useState([]);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let ativo = true;
    getDocs(collection(db, "bases_operacionais"))
      .then((snap) => {
        if (!ativo) return;
        const lista = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((b) => b.nome)
          .sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
        setBases(lista);
      })
      .catch(() => {
        if (ativo) setErro("Não foi possível consultar as bases operacionais.");
      });
    return () => {
      ativo = false;
    };
  }, [db]);

  async function atualizarPosicao() {
    setErro("");
    setBusy(true);
    try {
      setPosicao(await capturarLocalizacaoExata());
    } catch (e) {
      setErro(e?.message || "Não foi possível obter sua localização. Verifique a permissão e o GPS.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    atualizarPosicao();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="localizacao" titulo="Veículos online" subtitulo="Posição dos veículos da operação" />
      <Card>
        <Titulo>Veículos Online</Titulo>
        <Texto>
          Sua posição é vinculada à matrícula {profile?.matricula || "—"} e enviada no máximo a
          cada 15 minutos, somente se você se deslocar. O mapa completo da frota é acompanhado
          pelo gestor no Monitoramento em Tempo Real da versão web.
        </Texto>
        {posicao ? (
          <>
            <MapPreview latitude={posicao.latitude} longitude={posicao.longitude} />
            <Texto>
              Você está aqui · precisão aproximada de {Math.round(posicao.precisao || 0)} m
            </Texto>
          </>
        ) : (
          <Texto>Obtendo sua posição…</Texto>
        )}
        <Botao disabled={busy} onPress={atualizarPosicao}>
          {busy ? "Localizando…" : "Atualizar minha posição"}
        </Botao>
        <Mensagem texto={erro} erro />
      </Card>

      <Card>
        <Titulo>Bases operacionais</Titulo>
        {bases.length === 0 ? (
          <EstadoVazio icone="bases" texto="Nenhuma base operacional cadastrada ainda." />
        ) : (
          bases.map((base) => (
            <View key={base.id} style={{ gap: 4 }}>
              <View style={s.separador} />
              <Texto>
                {base.nome}
                {base.cidade ? " · " + base.cidade : ""}
              </Texto>
              {Array.isArray(base.vertices) && base.vertices.length ? (
                <Texto>Cerca operacional cadastrada ({base.vertices.length} pontos).</Texto>
              ) : null}
            </View>
          ))
        )}
      </Card>
    </View>
  );
}
