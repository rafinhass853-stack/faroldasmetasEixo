import React from "react";
import { View } from "react-native";
import { CabecalhoTela } from "./components/ui";
import MapaCercas from "./components/MapaCercas";

// Tela "Mapa e cercas": mapa compartilhado (components/MapaCercas) com
// as cercas cadastradas e a localização ao vivo do próprio condutor.
export default function BasesConsulta({ db }) {
  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela
        icone="localizacao"
        titulo="Mapa e cercas"
        subtitulo="Sua localização e as cercas cadastradas das bases da operação EIXO SP"
      />
      <MapaCercas
        db={db}
        textoPrivacidade="Sua posição no mapa é só para você; o envio à operação segue a regra de presença (no máximo a cada 15 min e só se você se deslocar)."
      />
    </View>
  );
}
