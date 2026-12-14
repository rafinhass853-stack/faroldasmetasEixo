// Lógica pura das cercas (geofences) das bases operacionais para a tela
// "Mapa e cercas" do app do condutor. Sem dependência de React Native,
// Firestore ou GPS — testável em Node (tests/cercas.test.js).
//
// Formato real gravado na web (BasesOperacionais): vertices é uma lista
// de objetos { lat, lng }. Aceitamos também pares [lat, lng] por
// tolerância, mas o cadastro oficial é { lat, lng }.
//
// Nada aqui grava no Firestore: a posição ao vivo da tela é só local.
// O envio à operação continua sendo a presença (services/presenca.js),
// na regra aprovada de no máximo 1 gravação/15 min e só se deslocou.

const RAIO_TERRA_M = 6371000;
const rad = (graus) => (graus * Math.PI) / 180;

export function verticesValidos(vertices) {
  if (!Array.isArray(vertices)) return [];
  const pontos = [];
  for (const v of vertices) {
    const lat = Array.isArray(v) ? v[0] : v?.lat;
    const lng = Array.isArray(v) ? v[1] : v?.lng;
    if (Number.isFinite(lat) && Number.isFinite(lng)) pontos.push({ lat, lng });
  }
  return pontos;
}

// Distância haversine em metros entre {lat,lng} (aceita também
// {latitude,longitude}, formato do expo-location/presença).
export function distanciaMetros(a, b) {
  const latA = a?.lat ?? a?.latitude;
  const lngA = a?.lng ?? a?.longitude;
  const latB = b?.lat ?? b?.latitude;
  const lngB = b?.lng ?? b?.longitude;
  if (![latA, lngA, latB, lngB].every(Number.isFinite)) return Infinity;
  const dLat = rad(latB - latA);
  const dLng = rad(lngB - lngA);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rad(latA)) * Math.cos(rad(latB)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return RAIO_TERRA_M * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function centroide(vertices) {
  const pontos = verticesValidos(vertices);
  if (!pontos.length) return null;
  const soma = pontos.reduce(
    (acc, p) => ({ lat: acc.lat + p.lat, lng: acc.lng + p.lng }),
    { lat: 0, lng: 0 }
  );
  return { lat: soma.lat / pontos.length, lng: soma.lng / pontos.length };
}

// Ponto sobre o segmento (borda da cerca conta como dentro). Tolerância
// em graus (~1 m) para não oscilar com o ruído do GPS na divisa.
function sobreSegmento(p, a, b) {
  const cruz = (p.lng - a.lng) * (b.lat - a.lat) - (p.lat - a.lat) * (b.lng - a.lng);
  const comprimento = Math.hypot(b.lat - a.lat, b.lng - a.lng);
  if (comprimento === 0) return p.lat === a.lat && p.lng === a.lng;
  if (Math.abs(cruz) / comprimento > 1e-5) return false;
  const escalar = (p.lat - a.lat) * (b.lat - a.lat) + (p.lng - a.lng) * (b.lng - a.lng);
  return escalar >= -1e-10 && escalar <= comprimento * comprimento + 1e-10;
}

// Ray casting clássico; borda/vértice = dentro da cerca.
export function pontoNaCerca(lat, lng, vertices) {
  const pontos = verticesValidos(vertices);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || pontos.length < 3) return false;
  const p = { lat, lng };
  let dentro = false;
  for (let i = 0, j = pontos.length - 1; i < pontos.length; j = i++) {
    const a = pontos[i];
    const b = pontos[j];
    if (sobreSegmento(p, a, b)) return true;
    const cruza =
      a.lat > lat !== b.lat > lat &&
      lng < ((b.lng - a.lng) * (lat - a.lat)) / (b.lat - a.lat) + a.lng;
    if (cruza) dentro = !dentro;
  }
  return dentro;
}

// Distância aproximada até a cerca: 0 se dentro; senão, até o vértice
// mais próximo (aproximação declarada na tela — não é distância exata
// até a borda do polígono).
export function distanciaAteCercaMetros(lat, lng, vertices) {
  const pontos = verticesValidos(vertices);
  if (!pontos.length || !Number.isFinite(lat) || !Number.isFinite(lng)) return Infinity;
  if (pontoNaCerca(lat, lng, pontos)) return 0;
  return Math.min(...pontos.map((v) => distanciaMetros({ lat, lng }, v)));
}

// Avalia a posição do condutor contra todas as cercas cadastradas.
// Retorna { dentro: base|null, maisProxima: { base, distancia }|null }.
export function avaliarPosicao(lat, lng, bases) {
  const lista = (Array.isArray(bases) ? bases : []).filter(
    (b) => verticesValidos(b?.vertices).length >= 3
  );
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !lista.length) {
    return { dentro: null, maisProxima: null };
  }
  let dentro = null;
  let maisProxima = null;
  for (const base of lista) {
    const distancia = distanciaAteCercaMetros(lat, lng, base.vertices);
    if (distancia === 0 && !dentro) dentro = base;
    if (!maisProxima || distancia < maisProxima.distancia) {
      maisProxima = { base, distancia };
    }
  }
  return { dentro, maisProxima };
}

export function formatarDistancia(metros) {
  if (!Number.isFinite(metros)) return "—";
  if (metros < 1000) return `${Math.round(metros)} m`;
  const km = metros / 1000;
  return `${km.toLocaleString("pt-BR", { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;
}
