import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  avaliarPosicao,
  centroide,
  distanciaAteCercaMetros,
  distanciaMetros,
  formatarDistancia,
  pontoNaCerca,
  verticesValidos,
} from "../mobile/services/cercas.js";

// Lógica pura da tela "Mapa e cercas": point-in-polygon, distância
// aproximada até a cerca e base mais próxima. Vértices no formato real
// gravado pela web: { lat, lng }.

// Quadrado de ~1,1 km de lado perto de São Paulo.
const cerca = [
  { lat: -23.5500, lng: -46.6400 },
  { lat: -23.5500, lng: -46.6300 },
  { lat: -23.5600, lng: -46.6300 },
  { lat: -23.5600, lng: -46.6400 },
];

describe("verticesValidos", () => {
  test("aceita {lat,lng} e descarta inválidos", () => {
    assert.equal(verticesValidos(cerca).length, 4);
    assert.equal(verticesValidos([{ lat: -23.5, lng: -46.6 }, { lat: "x" }, null]).length, 1);
    assert.deepEqual(verticesValidos(undefined), []);
    assert.deepEqual(verticesValidos("nada"), []);
  });
});

describe("pontoNaCerca", () => {
  test("dentro do polígono", () => {
    assert.equal(pontoNaCerca(-23.555, -46.635, cerca), true);
  });
  test("fora do polígono", () => {
    assert.equal(pontoNaCerca(-23.540, -46.635, cerca), false);
    assert.equal(pontoNaCerca(-23.555, -46.620, cerca), false);
  });
  test("na borda e no vértice conta como dentro", () => {
    assert.equal(pontoNaCerca(-23.5500, -46.635, cerca), true);
    assert.equal(pontoNaCerca(-23.5500, -46.6400, cerca), true);
  });
  test("cerca inválida ou posição inválida = fora", () => {
    assert.equal(pontoNaCerca(-23.555, -46.635, cerca.slice(0, 2)), false);
    assert.equal(pontoNaCerca(NaN, -46.635, cerca), false);
    assert.equal(pontoNaCerca(-23.555, -46.635, []), false);
  });
  test("polígono côncavo", () => {
    const concavo = [
      { lat: 0, lng: 0 }, { lat: 0, lng: 10 }, { lat: 5, lng: 5 },
      { lat: 10, lng: 10 }, { lat: 10, lng: 0 },
    ];
    assert.equal(pontoNaCerca(2, 5, concavo), true);
    assert.equal(pontoNaCerca(8, 5, concavo), true);
    assert.equal(pontoNaCerca(8, 9, concavo), false); // no entalhe do polígono
  });
});

describe("distancias", () => {
  test("haversine: 0,01 grau de latitude ≈ 1.112 m", () => {
    const d = distanciaMetros({ lat: -23.55, lng: -46.64 }, { lat: -23.56, lng: -46.64 });
    assert.ok(Math.abs(d - 1112) < 5, `distância ${d}`);
    assert.equal(distanciaMetros({ lat: 0, lng: 0 }, { lat: 0, lng: 0 }), 0);
    assert.equal(distanciaMetros(null, { lat: 0, lng: 0 }), Infinity);
  });
  test("aceita formato latitude/longitude do expo-location", () => {
    const d = distanciaMetros(
      { latitude: -23.55, longitude: -46.64 },
      { latitude: -23.56, longitude: -46.64 }
    );
    assert.ok(Math.abs(d - 1112) < 5);
  });
  test("distância até a cerca: 0 dentro, vértice mais próximo fora", () => {
    assert.equal(distanciaAteCercaMetros(-23.555, -46.635, cerca), 0);
    const fora = distanciaAteCercaMetros(-23.540, -46.635, cerca);
    assert.ok(fora > 1000 && fora < 1300, `distância ${fora}`);
    assert.equal(distanciaAteCercaMetros(-23.555, -46.635, []), Infinity);
  });
  test("centroide e formatação", () => {
    const c = centroide(cerca);
    assert.ok(Math.abs(c.lat - -23.555) < 1e-9);
    assert.ok(Math.abs(c.lng - -46.635) < 1e-9);
    assert.equal(centroide([]), null);
    assert.equal(formatarDistancia(350.4), "350 m");
    assert.equal(formatarDistancia(1500), "1,5 km");
    assert.equal(formatarDistancia(12345), "12 km");
    assert.equal(formatarDistancia(Infinity), "—");
  });
});

describe("avaliarPosicao", () => {
  const bases = [
    { id: "a", nome: "Base A", vertices: cerca },
    {
      id: "b",
      nome: "Base B",
      vertices: cerca.map((v) => ({ lat: v.lat - 0.1, lng: v.lng })),
    },
    { id: "c", nome: "Sem cerca", vertices: [] },
  ];
  test("dentro de uma cerca", () => {
    const r = avaliarPosicao(-23.555, -46.635, bases);
    assert.equal(r.dentro?.id, "a");
    assert.equal(r.maisProxima.base.id, "a");
    assert.equal(r.maisProxima.distancia, 0);
  });
  test("fora: aponta a base mais próxima", () => {
    const r = avaliarPosicao(-23.60, -46.635, bases);
    assert.equal(r.dentro, null);
    assert.equal(r.maisProxima.base.id, "a");
    assert.ok(r.maisProxima.distancia > 4000);
  });
  test("sem bases com cerca ou sem posição", () => {
    assert.deepEqual(avaliarPosicao(-23.555, -46.635, []), { dentro: null, maisProxima: null });
    assert.deepEqual(avaliarPosicao(NaN, NaN, bases), { dentro: null, maisProxima: null });
  });
});
