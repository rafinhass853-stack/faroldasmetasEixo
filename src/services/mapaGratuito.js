// Mapa gratuito (decisão Rafael 29/12/2026: faturamento Google bloqueado).
// Satélite Esri World Imagery + rótulos/ruas CARTO sobre OpenStreetMap,
// sem chave e sem custo. A malha Eixo e as cercas são desenhadas por cima
// como antes. Se o satélite falhar, cai para o mapa de ruas OSM.
export function mapaGratuito(L, map) {
  const satelite = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
      maxZoom: 19,
      attribution:
        "Satélite © Esri, Maxar, Earthstar Geographics",
    },
  );
  const rotulos = L.tileLayer(
    "https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png",
    {
      maxZoom: 19,
      subdomains: "abcd",
      attribution: "© OpenStreetMap © CARTO",
    },
  );
  satelite.addTo(map);
  rotulos.addTo(map);

  let erros = 0;
  satelite.on("tileerror", () => {
    erros += 1;
    if (erros < 8) return;
    // Satélite indisponível: mapa de ruas gratuito mantém a operação.
    map.removeLayer(satelite);
    map.removeLayer(rotulos);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OpenStreetMap",
    }).addTo(map);
  });
  return Promise.resolve();
}
