import React from "react";
import { View } from "react-native";
import { CabecalhoTela } from "../components/ui";
import MapaCercas from "../components/MapaCercas";
import MeuVeiculoSection from "./MeuVeiculoSection";

// Veículos Online: por privacidade, o condutor não lê a presença dos
// outros. A tela mostra a própria posição ao vivo e as cercas das bases
// operacionais no mesmo mapa de "Mapa e cercas" (components/MapaCercas);
// o mapa completo da frota fica com o gestor no Monitoramento em Tempo
// Real da web. A posição ao vivo é só exibição local — nenhuma gravação
// nova no Firestore; o envio continua sendo a presença (15 min/deslocou).
export default function VeiculosOnlineScreen({ db, profile }) {
  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela
        icone="veiculo"
        titulo="Veículos online"
        subtitulo="Sua posição ao vivo, a malha rodoviária da Eixo e as cercas das bases"
      />
      <MeuVeiculoSection db={db} profile={profile} />
      <MapaCercas
        db={db}
        textoPrivacidade={`Sua posição é vinculada à matrícula ${profile?.matricula || "—"} e enviada no máximo a cada 15 minutos, somente se você se deslocar. O mapa completo da frota é acompanhado pelo gestor no Monitoramento em Tempo Real da versão web.`}
      />
    </View>
  );
}
