import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  alertasPendentes,
  estaOnline as estaOnlineMobile,
  montarEventoAcesso,
  proximoAlerta,
  validarMensagemAlerta,
} from "../mobile/services/acessosLogica.js";
import {
  estaOnline,
  montarRoster,
  resumirAcessos,
  rotuloStatusAlerta,
  validarAlerta,
} from "../src/utils/acessosApp.js";

const agora = new Date("2026-12-14T20:00:00-03:00").getTime();
const ts = (ms) => ({ toMillis: () => ms });

describe("online pelo heartbeat", () => {
  test("heartbeat de menos de 3 min e online=true", () => {
    assert.equal(estaOnline({ online: true, ultimoHeartbeat: ts(agora - 60_000) }, agora), true);
    assert.equal(estaOnlineMobile({ online: true, ultimoHeartbeat: ts(agora - 179_000) }, agora), true);
  });
  test("heartbeat velho, offline ou ausente não está online", () => {
    assert.equal(estaOnline({ online: true, ultimoHeartbeat: ts(agora - 180_000) }, agora), false);
    assert.equal(estaOnline({ online: false, ultimoHeartbeat: ts(agora - 10_000) }, agora), false);
    assert.equal(estaOnline(null, agora), false);
    assert.equal(estaOnline({ online: true }, agora), false);
  });
});

describe("evento de acesso", () => {
  test("monta payload validado e limita tamanhos", () => {
    const evento = montarEventoAcesso({
      driverId: "abc",
      profile: { matricula: "7964", nome: "Rafael" },
      tipo: "login",
      plataforma: "android",
      versaoSistema: 34,
    });
    assert.deepEqual(evento, {
      driverId: "abc",
      matricula: "7964",
      nome: "Rafael",
      tipo: "login",
      plataforma: "android",
      versaoSistema: "34",
    });
    assert.equal(montarEventoAcesso({ tipo: "outro" }).tipo, "abertura");
  });
});

describe("alertas pendentes no app", () => {
  const alertas = [
    { id: "2", status: "visto", criadoEm: ts(agora - 1000) },
    { id: "1", status: "enviado", criadoEm: ts(agora - 5000) },
    { id: "3", status: "confirmado", criadoEm: ts(agora - 9000) },
  ];
  test("ordena do mais antigo e ignora confirmado", () => {
    assert.deepEqual(alertasPendentes(alertas).map((a) => a.id), ["1", "2"]);
    assert.equal(proximoAlerta(alertas).id, "1");
    assert.equal(proximoAlerta(alertas, new Set(["1"])).id, "2");
    assert.equal(proximoAlerta(alertas, new Set(["1", "2"])), null);
  });
  test("valida mensagem 1–500", () => {
    assert.equal(validarMensagemAlerta("  Entre em contato. ").ok, true);
    assert.equal(validarMensagemAlerta("   ").ok, false);
    assert.equal(validarMensagemAlerta("x".repeat(501)).ok, false);
    assert.equal(validarAlerta({ driverId: "", mensagem: "oi" }).ok, false);
    assert.equal(validarAlerta({ driverId: "a", mensagem: "oi" }).ok, true);
  });
});

describe("roster e resumo do painel web", () => {
  const condutores = [
    { id: "a", Nome: "Ana Online", "Matrícula": "1001", Status: "ATIVO" },
    { id: "b", Nome: "Bruno Offline", "Matrícula": "1002", Status: "ATIVO" },
    { id: "c", Nome: "Carla Nunca", "Matrícula": "1003", Status: "ATIVO" },
  ];
  const sessoes = [
    {
      id: "a",
      driverId: "a",
      nome: "Ana Online",
      matricula: "1001",
      online: true,
      ultimoHeartbeat: ts(agora - 30_000),
      ultimoAcessoEm: ts(agora - 10 * 60_000),
      ultimoTipoAcesso: "login",
      plataforma: "android",
      expoPushToken: "ExponentPushToken[x]",
    },
    {
      id: "b",
      driverId: "b",
      nome: "Bruno Offline",
      matricula: "1002",
      online: false,
      ultimoHeartbeat: ts(agora - 60 * 60_000),
      ultimoAcessoEm: ts(agora - 2 * 60 * 60_000),
      ultimoTipoAcesso: "logout",
      plataforma: "android",
    },
    {
      id: "z",
      driverId: "z",
      nome: "Zeca Fora Da Lista",
      matricula: "9999",
      online: true,
      ultimoHeartbeat: ts(agora - 20_000),
      ultimoAcessoEm: ts(agora - 5 * 60_000),
      ultimoTipoAcesso: "abertura",
    },
  ];
  const acessos = [
    { driverId: "a", tipo: "login", criadoEm: ts(agora - 10 * 60_000) },
    { driverId: "a", tipo: "abertura", criadoEm: ts(agora - 5 * 60_000) },
    { driverId: "b", tipo: "logout", criadoEm: ts(agora - 2 * 60 * 60_000) },
    { driverId: "b", tipo: "login", criadoEm: ts(agora - 26 * 60 * 60_000) },
  ];
  const alertas = [
    { id: "1", status: "enviado" },
    { id: "2", status: "confirmado" },
  ];

  test("cruza cadastro, sessões e acessos; online primeiro", () => {
    const roster = montarRoster({ condutores, sessoes, acessos, agora });
    assert.equal(roster.length, 4);
    assert.deepEqual(roster.slice(0, 2).map((r) => r.driverId).sort(), ["a", "z"]);
    assert.equal(roster.find((r) => r.driverId === "c").nuncaAcessou, true);
    assert.equal(roster.find((r) => r.driverId === "b").online, false);
    assert.equal(roster.find((r) => r.driverId === "a").temPushToken, true);
  });

  test("resumo: online, hoje distintos, nunca e pendentes", () => {
    const roster = montarRoster({ condutores, sessoes, acessos, agora });
    assert.deepEqual(resumirAcessos({ roster, acessos, alertas, agora }), {
      onlineAgora: 2,
      acessaramHoje: 1,
      nuncaAcessaram: 1,
      alertasPendentes: 1,
    });
    assert.match(rotuloStatusAlerta("confirmado"), /Confirmado/);
  });
});
