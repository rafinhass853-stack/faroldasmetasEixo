// Integração Cobli (telemetria) — localização dos veículos em tempo real.
//
// Documentação oficial: https://docs.cobli.co/reference
// Autenticação: header `cobli-api-key` com a chave guardada no cofre do
// Firebase (Secret Manager, nome COBLI_API_KEY). A chave nunca vai para o
// site, para o app nem para o repositório — o Rafael a cadastra no secret
// do GitHub e no cofre do Firebase.
//
// Fluxo a cada execução:
//   1. GET /public/v1/vehicles (paginado) — placa, modelo, device_id,
//      último motorista.
//   2. GET /public/v1/devices/{deviceId}/telemetry — latitude, longitude,
//      velocidade, ignição, direção, precisão e horário da última posição.
//   3. Grava em `posicoes_cobli/{placaId}` (placa sem símbolos, maiúscula),
//      que o Mapa geral e o Monitoramento leem ao vivo.
//
// Limite da API Cobli: 50 requisições/segundo por IP. Trocar a chave no
// Secret Manager exige republicar as Functions (a versão é fixada no deploy);
// confira no painel da Cobli se a coluna "Último uso" da chave atualiza.
// (republicado em 2026-12-17 22:42 após nova chave do Rafael) As chamadas de
// telemetria rodam em lotes pequenos para ficar bem abaixo disso.

const BASE = "https://api.cobli.co";
const CLIENTE_COBLI_REVISAO = "2026-12-18.2";
const LIMITE_PAGINA = 2000;
const LOTE_TELEMETRIA = 10;
const ESPERA_RETRY_MS = 500;

const placaId = (placa) =>
  String(placa || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

const numero = (valor) => {
  const n = typeof valor === "number" ? valor : Number(String(valor ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

async function cobliGet(apiKey, caminho) {
  if (!String(apiKey || "").trim()) throw new Error("COBLI_API_KEY não configurada no cofre");
  for (let tentativa = 0; tentativa < 3; tentativa += 1) {
    const resposta = await fetch(`${BASE}${caminho}`, {
      headers: { "cobli-api-key": String(apiKey).trim(), accept: "application/json" },
    });
    if (resposta.ok) return resposta.json();
    const corpo = (await resposta.text().catch(() => "")).slice(0, 240);
    if (![429, 500, 502, 503, 504].includes(resposta.status) || tentativa === 2) {
      const motivo = resposta.status === 401 || resposta.status === 403
        ? "chave inválida, revogada, sem acesso à frota ou não publicada no secret correto"
        : corpo;
      throw new Error(`Cobli ${caminho}: HTTP ${resposta.status} (${motivo})`.trim());
    }
    const retryAfter = Number(resposta.headers.get("retry-after"));
    await new Promise((resolve) => setTimeout(
      resolve,
      Number.isFinite(retryAfter) ? retryAfter * 1000 : ESPERA_RETRY_MS * (tentativa + 1),
    ));
  }
}

// Lista paginada completa (vehicles/devices usam { data, pagination }).
async function listarTudo(apiKey, caminho) {
  const itens = [];
  let pagina = 1;
  for (;;) {
    const separador = caminho.includes("?") ? "&" : "?";
    const corpo = await cobliGet(
      apiKey,
      `${caminho}${separador}limit=${LIMITE_PAGINA}&page=${pagina}`,
    );
    const dados = Array.isArray(corpo) ? corpo : (Array.isArray(corpo?.data) ? corpo.data : []);
    itens.push(...dados);
    const totalPaginas = Number(corpo?.pagination?.total_pages ?? corpo?.pagination?.totalPages) || 0;
    if (!dados.length || (totalPaginas && pagina >= totalPaginas)) break;
    if (!totalPaginas && dados.length < LIMITE_PAGINA) break;
    pagina += 1;
    if (pagina > 50) break; // trava de segurança
  }
  return itens;
}

function posicaoValida(t) {
  const latitude = numero(t?.latitude);
  const longitude = numero(t?.longitude);
  return (
    latitude !== null && longitude !== null &&
    Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}

// Busca veículos + telemetria e grava as posições no Firestore.
// Retorna um resumo para o log da Function (sem dados sensíveis).
async function sincronizarPosicoesCobli(db, apiKey, FieldValue) {
  if (!apiKey) throw new Error("COBLI_API_KEY não configurada no cofre");
  const veiculos = await listarTudo(apiKey, "/public/v1/vehicles");
  // Condutores da Cobli são cadastrados pela matrícula (registry_id):
  // mapa id -> matrícula para amarrar o veículo ao condutor do app.
  let motoristaPorId = {};
  try {
    const motoristas = await listarTudo(apiKey, "/public/v1/drivers");
    motoristaPorId = Object.fromEntries(
      motoristas.filter((m) => m?.id).map((m) => [String(m.id), {
        nome: String(m.name || ""),
        matricula: m.registry_id
          ? String(m.registry_id).replace(/^0+(?=\d)/, "")
          : "",
      }]),
    );
  } catch (e) {
    console.error("Cobli motoristas:", e?.message || e);
  }
  const comDispositivo = veiculos.filter((v) => v?.device_id && placaId(v.license_plate));

  // Veículo cadastrado na Cobli já entra no cadastro de veículos do
  // Farol, pendente apenas de anexar o CRLV. Não sobrescreve dados do
  // CRLV já anexado: só cria o esqueleto quando ainda não existe.
  for (let i = 0; i < veiculos.length; i += 400) {
    const lote = veiculos.slice(i, i + 400).filter((v) => placaId(v.license_plate));
    if (!lote.length) continue;
    const refs = lote.map((v) => db.collection("veiculos").doc(placaId(v.license_plate)));
    const snaps = await db.getAll(...refs);
    const batch = db.batch();
    let novos = 0;
    lote.forEach((v, idx) => {
      if (snaps[idx].exists) return;
      batch.set(refs[idx], {
        placa: placaId(v.license_plate),
        modelo: String(v.model || ""),
        marca: String(v.brand || ""),
        anoModelo: v.year ? String(v.year) : "",
        combustivel: String(v.fuel || ""),
        especieTipo: String(v.vehicle_type || ""),
        porteCobli: String(v.size || ""),
        origemCadastro: "Cobli",
        pendenteCrlv: true,
        atualizadoEm: new Date().toISOString(),
      });
      batch.set(db.collection("documentacao_veiculos").doc(placaId(v.license_plate)), {
        placa: placaId(v.license_plate),
        modelo: String(v.model || ""),
        marca: String(v.brand || ""),
        combustivel: String(v.fuel || ""),
        origemCadastro: "Cobli",
        pendenteCrlv: true,
        atualizadoEm: new Date().toISOString(),
      }, { merge: true });
      novos += 1;
    });
    if (novos) await batch.commit();
  }

  let gravados = 0;
  let semPosicao = 0;
  let erros = 0;
  let amostraErro = "";

  for (let i = 0; i < comDispositivo.length; i += LOTE_TELEMETRIA) {
    const lote = comDispositivo.slice(i, i + LOTE_TELEMETRIA);
    const resultados = await Promise.allSettled(
      lote.map(async (veiculo) => {
        const corpo = await cobliGet(
          apiKey,
          `/public/v1/devices/${encodeURIComponent(veiculo.device_id)}/telemetry`,
        );
        return { veiculo, telemetria: corpo?.data || corpo };
      }),
    );

    const batch = db.batch();
    let noBatch = 0;
    for (const resultado of resultados) {
      if (resultado.status !== "fulfilled") {
        erros += 1;
        if (!amostraErro) amostraErro = String(resultado.reason?.message || resultado.reason).slice(0, 200);
        continue;
      }
      const { veiculo, telemetria } = resultado.value;
      if (!posicaoValida(telemetria)) {
        semPosicao += 1;
        continue;
      }
      const id = placaId(veiculo.license_plate);
      const referenciaMotorista = veiculo.last_driver;
      const motoristaId = typeof referenciaMotorista === "object"
        ? referenciaMotorista?.id
        : referenciaMotorista;
      const cadastroMotorista = motoristaPorId[String(motoristaId || "")] || {};
      const nomeMotorista = String(
        (typeof referenciaMotorista === "object" ? referenciaMotorista?.name : "")
          || cadastroMotorista.nome || "",
      );
      batch.set(
        db.collection("posicoes_cobli").doc(id),
        {
          placa: String(veiculo.license_plate || "").toUpperCase(),
          placaId: id,
          modelo: String(veiculo.model || ""),
          marca: String(veiculo.brand || ""),
          cobliVehicleId: String(veiculo.id || ""),
          cobliDeviceId: String(veiculo.device_id || ""),
          ultimoMotorista: nomeMotorista,
          motoristaIdentificado: Boolean(nomeMotorista),
          motoristaMatricula: cadastroMotorista.matricula || "",
          porteCobli: String(veiculo.size || ""),
          tipoVeiculo: String(veiculo.vehicle_type || ""),
          limiteVelocidadeKmh: numero(veiculo.speed_limit_in_kmh),
          latitude: numero(telemetria.latitude),
          longitude: numero(telemetria.longitude),
          velocidadeKmh: numero(telemetria.speed),
          ignicaoLigada: telemetria.ignition_on === true,
          direcaoGraus: numero(telemetria.heading),
          precisaoMetros: numero(telemetria.precision_in_meters),
          gpsStatus: String(telemetria.gps_status || ""),
          posicaoEm: telemetria.updated_at || null,
          sincronizadoEm: FieldValue.serverTimestamp(),
          origem: "cobli",
        },
        { merge: true },
      );
      noBatch += 1;
      if (telemetria.ignition_on === true && Number(telemetria.speed) > 5) {
        batch.set(
          db.collection("posicoes_cobli").doc(id)
            .collection("historico").doc(String(Date.now())),
          {
            latitude: telemetria.latitude,
            longitude: telemetria.longitude,
            velocidadeKmh: numero(telemetria.speed),
            ignicaoLigada: true,
            motorista: nomeMotorista,
            posicaoEm: telemetria.updated_at || null,
            registradoEm: FieldValue.serverTimestamp(),
          },
        );
      }
    }
    if (noBatch) {
      await batch.commit();
      gravados += noBatch;
    }
  }

  // Registro da última sincronização para a tela mostrar "atualizado às".
  await db.collection("integracoes").doc("cobli").set(
    {
      ultimaSincronizacaoEm: FieldValue.serverTimestamp(),
      clienteCobliRevisao: CLIENTE_COBLI_REVISAO,
      veiculosNaCobli: veiculos.length,
      posicoesGravadas: gravados,
      semPosicao,
      erros,
      amostraErroTelemetria: amostraErro,
    },
    { merge: true },
  );

  return { veiculos: veiculos.length, gravados, semPosicao, erros };
}

// Sincroniza os dados de frota que não precisam rodar a cada dois minutos:
// odômetro atual por veículo e transações de combustível dos últimos 30 dias.
// As transações usam o ID Cobli como chave do documento, portanto uma nova
// execução atualiza o registro em vez de duplicá-lo. Lançamentos manuais ficam
// intactos em `fleet_operacoes` porque só documentos `cobli_...` são escritos.
async function sincronizarDadosFrotaCobli(db, apiKey, FieldValue) {
  if (!apiKey) throw new Error("COBLI_API_KEY não configurada no cofre");
  const veiculos = await listarTudo(apiKey, "/public/v1/vehicles");
  const elegiveis = veiculos.filter((v) => v?.id && placaId(v.license_plate));
  const hodometros = [];
  let errosHodometro = 0;
  const concorrencia = 10;

  for (let i = 0; i < elegiveis.length; i += concorrencia) {
    const resultados = await Promise.allSettled(elegiveis.slice(i, i + concorrencia).map(async (veiculo) => {
      const corpo = await cobliGet(
        apiKey,
        `/public/v1/vehicles/${encodeURIComponent(veiculo.id)}/odometer?timezone=America%2FSao_Paulo`,
      );
      return { veiculo, odometro: corpo?.data || corpo };
    }));
    for (const resultado of resultados) {
      if (resultado.status === "fulfilled") hodometros.push(resultado.value);
      else errosHodometro += 1;
    }
  }

  let odometrosGravados = 0;
  // Cada veículo gera três documentos; 150 veículos = no máximo 450 writes.
  for (let i = 0; i < hodometros.length; i += 150) {
    const batch = db.batch();
    let noBatch = 0;
    for (const { veiculo, odometro } of hodometros.slice(i, i + 150)) {
      const km = numero(odometro?.odometer_in_km);
      if (km === null) continue;
      const id = placaId(veiculo.license_plate);
      const atualizadoEm = odometro?.updated_at || null;
      const dados = {
        hodometroCobli: km,
        odometroCobli: km,
        odometroAtualizadoEm: atualizadoEm,
        odometroCadastradoEm: odometro?.created_at || null,
        odometroDataReferencia: odometro?.odometer_date_at || null,
        cobliVehicleId: String(veiculo.id || ""),
        origemHodometro: "Cobli",
        atualizadoEm: FieldValue.serverTimestamp(),
      };
      batch.set(db.collection("veiculos").doc(id), { placa: id, ...dados }, { merge: true });
      batch.set(db.collection("documentacao_veiculos").doc(id), { placa: id, ...dados }, { merge: true });
      batch.set(db.collection("posicoes_cobli").doc(id), dados, { merge: true });
      noBatch += 3;
      odometrosGravados += 1;
    }
    if (noBatch) await batch.commit();
  }

  const agora = new Date();
  const inicio = new Date(agora.getTime() - 30 * 24 * 60 * 60 * 1000);
  const fmtData = (data) => data.toISOString().slice(0, 10);
  const transacoes = await listarTudo(
    apiKey,
    `/public/v1/fuel/transactions?start_date=${fmtData(inicio)}&end_date=${fmtData(agora)}&timezone=America%2FSao_Paulo`,
  );
  let transacoesGravadas = 0;
  const ultimoAbastecimentoPorPlaca = new Map();
  for (let i = 0; i < transacoes.length; i += 400) {
    const batch = db.batch();
    for (const transacao of transacoes.slice(i, i + 400)) {
      const cobliId = String(transacao?.id || "").trim();
      const placa = String(transacao?.vehicle?.license_plate || "");
      if (!cobliId || !placaId(placa)) continue;
      const id = `cobli_${cobliId.replace(/[^A-Za-z0-9_-]/g, "_")}`;
      const odometro = numero(transacao?.cobli?.odometer ?? transacao?.source?.odometer);
      const litros = numero(transacao?.quantity_in_liters);
      const valorTotal = numero(transacao?.total_cost);
      const resumoAbastecimento = {
        ultimoAbastecimentoCobliEm: transacao?.transaction_time || transacao?.created_at || null,
        ultimoAbastecimentoCobliLitros: litros,
        ultimoAbastecimentoCobliValor: valorTotal,
        ultimoAbastecimentoCobliCombustivel: String(transacao?.fuel_type || ""),
        ultimoAbastecimentoCobliPosto: String(transacao?.merchant?.name || ""),
        ultimoAbastecimentoCobliHodometro: odometro,
      };
      const chavePlaca = placaId(placa);
      const anterior = ultimoAbastecimentoPorPlaca.get(chavePlaca);
      if (!anterior || String(resumoAbastecimento.ultimoAbastecimentoCobliEm) > String(anterior.ultimoAbastecimentoCobliEm)) {
        ultimoAbastecimentoPorPlaca.set(chavePlaca, resumoAbastecimento);
      }
      batch.set(db.collection("fleet_operacoes").doc(id), {
        tipo: "abastecimento",
        placa: placa.toUpperCase(),
        placaId: placaId(placa),
        condutor: String(transacao?.driver_name || ""),
        data: transacao?.transaction_time || transacao?.created_at || null,
        hodometro: odometro,
        hodometroCobli: odometro,
        litros,
        valorTotal,
        combustivel: String(transacao?.fuel_type || ""),
        fornecedor: String(transacao?.merchant?.name || ""),
        cidade: String(transacao?.merchant?.city || ""),
        uf: String(transacao?.merchant?.state || ""),
        cnpjFornecedor: String(transacao?.merchant?.cnpj || ""),
        distanciaDesdeAbastecimentoKm: numero(transacao?.cobli?.driven_km),
        consumoLitrosPorKm: numero(transacao?.cobli?.fuel_consumption_per_km),
        custoPorKm: numero(transacao?.cobli?.cost_per_driven_km),
        provedorCartao: String(transacao?.source?.name || ""),
        status: "Ativo",
        origem: "Cobli",
        cobliTransactionId: cobliId,
        dadosOriginais: transacao,
        atualizadoEm: FieldValue.serverTimestamp(),
      }, { merge: true });
      transacoesGravadas += 1;
    }
    await batch.commit();
  }

  for (const [id, resumo] of ultimoAbastecimentoPorPlaca) {
    const batch = db.batch();
    batch.set(db.collection("veiculos").doc(id), resumo, { merge: true });
    batch.set(db.collection("documentacao_veiculos").doc(id), resumo, { merge: true });
    await batch.commit();
  }

  await db.collection("integracoes").doc("cobli_combustivel").set({
    ultimaSincronizacaoEm: FieldValue.serverTimestamp(),
    periodoInicio: fmtData(inicio),
    periodoFim: fmtData(agora),
    veiculosConsultados: elegiveis.length,
    odometrosGravados,
    errosHodometro,
    transacoesGravadas,
  }, { merge: true });
  return { veiculos: elegiveis.length, odometros: odometrosGravados, transacoes: transacoesGravadas, errosHodometro };
}

module.exports = { sincronizarPosicoesCobli, sincronizarDadosFrotaCobli, placaId };

// Eventos de velocidade da Cobli (GET /public/v1/vehicle-speed-events):
// cada evento já traz velocidade, limite do veículo, duração acima do
// limite, severidade, motorista e local. Sincroniza os últimos 8 dias
// para `eventos_velocidade_cobli` (ID determinístico, sem duplicar) e o
// Mapa geral monta o top 10 de leves (limite 110 km/h) e pesados (90).
async function sincronizarEventosVelocidade(db, apiKey, FieldValue) {
  if (!apiKey) throw new Error("COBLI_API_KEY não configurada no cofre");
  const fim = new Date();
  const inicio = new Date(fim.getTime() - 8 * 24 * 60 * 60 * 1000);
  const fmt = (d) => d.toISOString().slice(0, 10);
  const eventos = await listarTudo(
    apiKey,
    `/public/v1/vehicle-speed-events?start_date=${fmt(inicio)}&end_date=${fmt(fim)}&timezone=America/Sao_Paulo`,
  );
  let gravados = 0;
  for (let i = 0; i < eventos.length; i += 400) {
    const batch = db.batch();
    for (const e of eventos.slice(i, i + 400)) {
      const placa = String(e.vehicle?.license_plate || e.vehicle?.plate || "");
      const id = [
        placaId(placa) || String(e.vehicle?.id || "veiculo"),
        String(e.event_time || "").replace(/[^0-9]/g, ""),
        String(e.speed_in_kmh || ""),
      ].join("_");
      batch.set(db.collection("eventos_velocidade_cobli").doc(id), {
        placa: placa.toUpperCase(),
        placaId: placaId(placa),
        motorista: String(e.driver?.name || e.driver || ""),
        eventoEm: e.event_time || null,
        latitude: numero(e.location?.latitude),
        longitude: numero(e.location?.longitude),
        velocidadeKmh: numero(e.speed_in_kmh),
        limiteKmh: numero(e.speed_limit_in_kmh),
        duracaoSegundos: numero(e.duration_above_speed_limit_in_seconds),
        severidade: String(e.severity || ""),
        sincronizadoEm: FieldValue.serverTimestamp(),
        origem: "cobli",
      }, { merge: true });
      gravados += 1;
    }
    await batch.commit();
  }
  await db.collection("integracoes").doc("cobli_velocidade").set({
    ultimaSincronizacaoEm: FieldValue.serverTimestamp(),
    eventosGravados: gravados,
    periodoInicio: fmt(inicio),
    periodoFim: fmt(fim),
  }, { merge: true });
  return { eventos: gravados };
}

module.exports.sincronizarEventosVelocidade = sincronizarEventosVelocidade;

// Histórico completo do veículo num período, direto da API Cobli:
// trajetos e paradas individuais (POST /public/v1/trips-and-stops) +
// eventos de velocidade do período. Traz motorista de cada trajeto
// (troca de motorista aparece na sequência), locais/cidades de saída e
// chegada, distância, duração, parada e motor ocioso.
async function historicoVeiculoCobli(apiKey, { cobliVehicleId, inicio, fim }) {
  if (!apiKey) throw new Error("COBLI_API_KEY não configurada no cofre");
  const corpoTrajetos = {
    start_date: `${inicio}T00:00:00-03:00`,
    end_date: `${fim}T23:59:59-03:00`,
    timezone: "America/Sao_Paulo",
    vehicle_ids: cobliVehicleId ? [cobliVehicleId] : undefined,
  };
  const resposta = await fetch(`${BASE}/public/v1/trips-and-stops`, {
    method: "POST",
    headers: {
      "cobli-api-key": String(apiKey).trim(),
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(corpoTrajetos),
  });
  if (!resposta.ok) {
    const corpo = (await resposta.text().catch(() => "")).slice(0, 180);
    throw new Error(`Cobli trajetos: HTTP ${resposta.status} ${corpo}`.trim());
  }
  const dados = await resposta.json();
  const linhas = Array.isArray(dados?.data) ? dados.data : [];
  const local = (l) => ({
    endereco: String(l?.address || l?.formatted_address || l?.name || ""),
    cidade: String(l?.city || l?.municipality || ""),
    latitude: numero(l?.latitude),
    longitude: numero(l?.longitude),
  });
  const trajetos = linhas.map((r) => ({
    motorista: String(r.driver?.name || r.driver || ""),
    inicio: r.start_time || null,
    fim: r.end_time || null,
    saida: local(r.start_location),
    chegada: local(r.end_location),
    distanciaKm: numero(r.driven_distance_in_kms),
    duracaoMin: numero(r.trip_duration_in_minutes),
    paradaMin: numero(r.stop_duration_in_minutes),
    ociosoMin: numero(r.idle_engine_duration_in_minutes),
    cercaParada: String(r.stop_geofence?.name || r.stop_geofence || ""),
  })).sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)));

  const eventos = await listarTudo(
    apiKey,
    `/public/v1/vehicle-speed-events?start_date=${inicio}&end_date=${fim}&timezone=America/Sao_Paulo`
      + (cobliVehicleId ? `&vehicle_ids=${encodeURIComponent(cobliVehicleId)}` : ""),
  ).catch(() => []);

  return {
    trajetos,
    eventosVelocidade: eventos.map((e) => ({
      motorista: String(e.driver?.name || e.driver || ""),
      eventoEm: e.event_time || null,
      velocidadeKmh: numero(e.speed_in_kmh),
      limiteKmh: numero(e.speed_limit_in_kmh),
      duracaoSegundos: numero(e.duration_above_speed_limit_in_seconds),
      severidade: String(e.severity || ""),
    })),
  };
}

module.exports.historicoVeiculoCobli = historicoVeiculoCobli;
