import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { Card, Mensagem, Texto, Titulo } from "../components/ui";

// Meu veículo (Cobli): o condutor logado por matrícula vê somente o
// veículo em que está identificado na telemetria Cobli — a amarração é
// pela matrícula (registry_id na Cobli), gravada pela sincronização em
// posicoes_cobli.motoristaMatricula. A regra do Firestore só libera a
// leitura desse veículo; a frota inteira fica com o gestor na web.
export default function MeuVeiculoSection({ db, profile }) {
  const [veiculos, setVeiculos] = useState([]);
  const [erro, setErro] = useState("");
  const matricula = String(profile?.matricula || "").replace(/^0+(?=\d)/, "");

  useEffect(() => {
    if (!matricula) return undefined;
    const un = onSnapshot(
      query(collection(db, "posicoes_cobli"), where("motoristaMatricula", "==", matricula)),
      (snap) => setVeiculos(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setErro("Não foi possível carregar seu veículo agora."),
    );
    return un;
  }, [db, matricula]);

  return (
    <Card>
      <Titulo>Meu veículo</Titulo>
      {erro ? <Mensagem texto={erro} erro /> : null}
      {veiculos.length ? veiculos.map((v) => (
        <View key={v.id} style={{ gap: 2, marginTop: 6 }}>
          <Texto>
            {v.placa || v.id}
            {[v.marca, v.modelo].filter(Boolean).length
              ? ` · ${[v.marca, v.modelo].filter(Boolean).join(" ")}` : ""}
          </Texto>
          <Texto>
            {v.ignicaoLigada ? "Ignição ligada" : "Ignição desligada"}
            {Number.isFinite(v.velocidadeKmh) ? ` · ${Math.round(v.velocidadeKmh)} km/h` : ""}
          </Texto>
          <Texto>
            Posição {v.posicaoEm ? new Date(v.posicaoEm).toLocaleString("pt-BR") : "não informada"}
            {Number.isFinite(v.latitude) && Number.isFinite(v.longitude)
              ? ` · ${v.latitude.toFixed(5)}, ${v.longitude.toFixed(5)}` : ""}
          </Texto>
        </View>
      )) : (
        <Texto>
          Você não está identificado em nenhum veículo na telemetria agora.
          Ao se identificar com seu iButton/chaveiro, seu veículo aparece aqui —
          somente o seu, ninguém vê o dos outros pelo app.
        </Texto>
      )}
    </Card>
  );
}
