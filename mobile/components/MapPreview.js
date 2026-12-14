import React from "react";
import { Text, View } from "react-native";
import { WebView } from "react-native-webview";

// Mapa de conferência do ponto capturado (abastecimento/checklist).
// Usa o embed público do OpenStreetMap, sem chave de API.
export default function MapPreview({ latitude, longitude, height = 220 }) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return (
      <View style={{ height, justifyContent: "center", alignItems: "center", backgroundColor: "#243b60", borderRadius: 10 }}>
        <Text style={{ color: "#e2e8f0" }}>Localização ainda não capturada.</Text>
      </View>
    );
  }
  const d = 0.004; // ~400 m ao redor do ponto
  const bbox = [lng - d, lat - d, lng + d, lat + d].map((n) => n.toFixed(6)).join(",");
  const uri =
    "https://www.openstreetmap.org/export/embed.html?bbox=" +
    encodeURIComponent(bbox) +
    "&layer=mapnik&marker=" +
    encodeURIComponent(lat.toFixed(6) + "," + lng.toFixed(6));
  return (
    <View style={{ gap: 6 }}>
      <View style={{ height, borderRadius: 10, overflow: "hidden", backgroundColor: "#243b60" }}>
        <WebView source={{ uri }} style={{ flex: 1 }} javaScriptEnabled domStorageEnabled={false} />
      </View>
      <Text style={{ color: "#b8c5d9", fontSize: 13 }}>
        {lat.toFixed(6)}, {lng.toFixed(6)}
      </Text>
    </View>
  );
}
