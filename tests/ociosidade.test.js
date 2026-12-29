import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { episodiosOciosidade, normalizarEventoVelocidade } = createRequire(import.meta.url)("../functions/cobli.js");

describe("ociosidade barata (episódio fechado)", () => {
  test("só episódio >=15min, 1 doc, ID determinístico", () => {
    const { episodios, semPlaca } = episodiosOciosidade([
      { vehicle: { license_plate: "ABC-1D23" }, driver: { name: "João", registry_id: "00123" },
        end_time: "2026-12-28T15:00:00.000Z", idle_engine_duration_in_minutes: 47.9 },
      { vehicle: { license_plate: "XYZ9Z99" }, end_time: "2026-12-28T15:00:00.000Z",
        idle_engine_duration_in_minutes: 14 },
      { end_time: "2026-12-28T15:00:00.000Z", idle_engine_duration_in_minutes: 60 },
    ]);
    assert.equal(episodios.length, 1);
    assert.equal(semPlaca, 1);
    assert.equal(episodios[0].minutos, 47);
    assert.equal(episodios[0].motoristaMatricula, "123");
    assert.equal(episodios[0].fim, "2026-12-28T15:00:00.000Z");
    assert.equal(episodios[0].inicio, "2026-12-28T14:13:00.000Z");
    assert.match(episodios[0].docId, /^ABC1D23_ocioso_\d+$/);
  });
});

describe("velocidade direto da Cobli (sem Firestore)", () => {
  test("normaliza evento no formato dos painéis", () => {
    const e = normalizarEventoVelocidade({
      vehicle: { license_plate: "abc-1d23" }, driver: { name: "Maria" },
      event_time: "2026-12-29T12:00:00.000Z", speed_in_kmh: 121,
      speed_limit_in_kmh: 110, duration_above_speed_limit_in_seconds: 45,
      location: { latitude: -22.1, longitude: -47.9 },
    });
    assert.equal(e.placa, "ABC-1D23");
    assert.equal(e.placaId, "ABC1D23");
    assert.equal(e.motorista, "Maria");
    assert.equal(e.velocidadeKmh, 121);
    assert.equal(e.limiteKmh, 110);
    assert.equal(e.duracaoSegundos, 45);
    assert.equal(e.origem, "cobli-ao-vivo");
  });
});
