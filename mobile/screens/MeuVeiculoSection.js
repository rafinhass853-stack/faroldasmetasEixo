import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { getAuth } from "firebase/auth";
import { Card, Mensagem, Texto, Titulo } from "../components/ui";

// Meu veículo (Cobli): o condutor logado por matrícula vê somente o
// veículo em que está identificado na telemetria Cobli. A consulta vai
// direto à Cobli pela Function proxy autenticada (cobliAoVivo), que
// filtra pela matrícula do token — sem ler posicoes_cobli do Firestore
// (decisão Rafael 29/12/2026). Atualiza a cada 60s com a tela aberta.
export default function MeuVeiculoSection({ profile }) {
  const [veiculos, setVeiculos] = useState([]);
  const [erro, setErro] = useState("");
  const matricula = String(profile?.matricula || "").replace(/^0+(?=\d)/, "");

  useEffect(() => {
    if (!matricula) return undefined;
    let vivo = true;
    const carregar = async () => {
      try {
        const token = await getAuth().currentUser?.getIdToken();
        const r = await fetch(
          "https://us-central1-faroldasmetaseixo.cloudfunctions.net/cobliAoVivo",
          { headers: token ? { Authorization: `Bearer ${token}` } : {} },
        );
        const dados = await r.json().catch(() => ({}));
        if (!vivo) return;
        if (!r.ok) throw new Error(dados.error || `HTTP ${r.status}`);
        setVeiculos(Array.isArray(dados.veiculos) ? dados.veiculos : []);
        setErro("");
      } catch {
        if (vivo) setErro("Não foi possível carregar seu veículo agora.");
      }
    };
    carregar();
    const timer = setInterval(carregar, 60000);
    return () => { vivo = false; clearInterval(timer); };
  }, [matricula]);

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
