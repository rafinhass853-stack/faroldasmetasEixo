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
const LOTE_TELEMETRIA = 10;

const placaId = (placa) =>
  String(placa || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function cobliGet(apiKey, caminho) {
  const resposta = await fetch(`${BASE}${caminho}`, {
    headers: { "cobli-api-key": String(apiKey).trim(), accept: "application/json" },
  });
  if (!resposta.ok) {
    // Corpo do erro (sem a chave) para o diagnóstico mostrar o motivo real:
    // o manual prevê 401 para chave inválida; 403 não está documentado.
    const corpo = (await resposta.text().catch(() => "")).slice(0, 180);
    throw new Error(`Cobli ${caminho}: HTTP ${resposta.status} ${corpo}`.trim());
  }
  return resposta.json();
}

// Lista paginada completa (vehicles/devices usam { data, pagination }).
async function listarTudo(apiKey, caminho) {
  const itens = [];
  let pagina = 1;
  for (;;) {
    const separador = caminho.includes("?") ? "&" : "?";
    const corpo = await cobliGet(
      apiKey,
      `${caminho}${separador}limit=100&page=${pagina}`,
    );
    const dados = Array.isArray(corpo?.data) ? corpo.data : [];
    itens.push(...dados);
    const totalPaginas = Number(corpo?.pagination?.total_pages || 0);
    if (!dados.length || (totalPaginas && pagina >= totalPaginas)) break;
    if (!totalPaginas && dados.length < 100) break;
    pagina += 1;
    if (pagina > 50) break; // trava de segurança
  }
  return itens;
}

function posicaoValida(t) {
  return (
    Number.isFinite(t?.latitude) &&
    Number.isFinite(t?.longitude) &&
    Math.abs(t.latitude) <= 90 &&
    Math.abs(t.longitude) <= 180 &&
    !(t.latitude === 0 && t.longitude === 0)
  );
}

// Busca veículos + telemetria e grava as posições no Firestore.
// Retorna um resumo para o log da Function (sem dados sensíveis).
async function sincronizarPosicoesCobli(db, apiKey, FieldValue) {
  if (!apiKey) throw new Error("COBLI_API_KEY não configurada no cofre");
  const veiculos = await listarTudo(apiKey, "/public/v1/vehicles");
  // Condutores da Cobli são cadastrados pela matrícula (registry_id):
  // mapa id -> matrícula para amarrar o veículo ao condutor do app.
  let matriculaPorMotorista = {};
  let codigoCurtoPorMotorista = {};
  let nomePorMotorista = {};
  try {
    const motoristas = await listarTudo(apiKey, "/public/v1/drivers");
    matriculaPorMotorista = Object.fromEntries(
      motoristas.filter((m) => m?.id && m?.registry_id)
        .map((m) => [String(m.id), String(m.registry_id).replace(/^0+(?=\d)/, "")]),
    );
    codigoCurtoPorMotorista = Object.fromEntries(
      motoristas.filter((m) => m?.id && (m.code || m.driver_code || m.short_code))
        .map((m) => [String(m.id), String(m.code || m.driver_code || m.short_code)]),
    );
    nomePorMotorista = Object.fromEntries(
      motoristas.filter((m) => m?.id && m?.name)
        .map((m) => [String(m.id), String(m.name)]),
    );
    // Código do iButton/dispositivo do condutor na Cobli -> cadastro Farol,
    // amarrado pela matrícula (registry_id). Aceita os nomes de campo
    // conhecidos; grava também o ID do motorista na Cobli.
    const codigoIbutton = (m) => String(
      m.ibutton || m.i_button || m.ibutton_code || m.rfid || m.tag_id
      || m.identification_code || m.driver_code || m.code || "",
    ).trim();
    const comCodigo = motoristas.filter((m) => m?.registry_id && (codigoIbutton(m) || m.id));
    if (comCodigo.length) {
      const condSnap = await db.collection("condutores").get();
      const porMatricula = new Map(condSnap.docs.map((d) => [
        String(d.data()["Matrícula"] || d.data().matricula || "").replace(/\D/g, "").replace(/^0+(?=\d)/, ""),
        { ref: d.ref, dados: d.data() },
      ]));
      let batch = db.batch(); let n = 0;
      for (const m of comCodigo) {
        const mat = String(m.registry_id).replace(/\D/g, "").replace(/^0+(?=\d)/, "");
        const alvo = porMatricula.get(mat);
        if (!alvo) continue;
        const patch = { cobliMotoristaId: String(m.id || "") };
        if (codigoIbutton(m)) {
          patch.codigoIbuttonCobli = codigoIbutton(m);
          // Não sobrescreve o Número Ibutton do cadastro (identificador
          // físico tipo S5G4, que a API pública não expõe).
        }
        // Sem mudança não grava: regravar todos a cada sync era a maior
        // fonte de escritas (custo) do Farol.
        if (alvo.dados.cobliMotoristaId === patch.cobliMotoristaId
          && (!patch.codigoIbuttonCobli || alvo.dados.codigoIbuttonCobli === patch.codigoIbuttonCobli)) continue;
        batch.set(alvo.ref, patch, { merge: true });
        if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
      }
      if (n % 400) await batch.commit();
    }
  } catch (e) {
    console.error("Cobli motoristas:", e?.message || e);
  }
  // last_driver da Cobli pode vir só com o ID: resolve o nome pela lista
  // de motoristas; nunca grava ID como se fosse nome.
  const nomeMotorista = (veiculo) => {
    const ld = veiculo.last_driver;
    if (!ld) return "";
    if (typeof ld === "object") return String(ld.name || nomePorMotorista[String(ld.id || "")] || "");
    return nomePorMotorista[String(ld)] || "";
  };
  const idMotorista = (veiculo) => {
    const ld = veiculo.last_driver;
    if (!ld) return "";
    return typeof ld === "object" ? String(ld.id || "") : String(ld);
  };
  const comDispositivo = veiculos.filter((v) => v?.device_id && placaId(v.license_plate));
  // Código curto do dispositivo (ex.: RWMD) vem da lista de devices.
  const codigoDispositivo = {};
  try {
    const devices = await listarTudo(apiKey, "/public/v1/devices");
    for (const d of devices) {
      const codigo = d.cobli_id || d.code || d.device_code || d.short_code || d.name || d.label || "";
      if (d.id && codigo) codigoDispositivo[String(d.id)] = String(codigo);
      if (d.imei && codigo) codigoDispositivo[String(d.imei)] = String(codigo);
    }
  } catch (e) { console.error("Cobli devices:", e?.message || e); }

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

    // Estado anterior para mensurar tempo parado com ignição ligada.
    const refsPosicao = lote.map((v) => db.collection("posicoes_cobli").doc(placaId(v.license_plate)));
    const anteriores = await db.getAll(...refsPosicao).catch(() => []);
    const anteriorPorPlaca = Object.fromEntries(
      anteriores.filter((s) => s.exists).map((s) => [s.id, s.data()]),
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
        // Mesmo sem posição, o veículo fica registrado para o controle
        // "sem posicionar há mais de 48 horas" (verificar dispositivo).
        const idSem = placaId(veiculo.license_plate);
        const antSem = anteriorPorPlaca[idSem];
        if (antSem?.semPosicaoAtual === true
          && (antSem.ultimoMotorista || "") === nomeMotorista(veiculo)) continue;
        batch.set(db.collection("posicoes_cobli").doc(idSem), {
          placa: String(veiculo.license_plate || "").toUpperCase(),
          placaId: idSem,
          modelo: String(veiculo.model || ""),
          marca: String(veiculo.brand || ""),
          cobliVehicleId: String(veiculo.id || ""),
          cobliDeviceId: String(veiculo.device_id || ""),
          codigoDispositivoCobli: codigoDispositivo[String(veiculo.device_id || "")] || "",
          ultimoMotorista: nomeMotorista(veiculo),
          motoristaMatricula: matriculaPorMotorista[idMotorista(veiculo)] || "",
          codigoCurtoMotorista: codigoCurtoPorMotorista[idMotorista(veiculo)] || "",
          semPosicaoAtual: true,
          ultimaTentativaEm: FieldValue.serverTimestamp(),
          origem: "cobli",
        }, { merge: true });
        noBatch += 1;
        continue;
      }
      const id = placaId(veiculo.license_plate);
      const ant = anteriorPorPlaca[id];
      const semMudanca = ant
        && ant.posicaoEm === (telemetria.updated_at || null)
        && ant.latitude === telemetria.latitude
        && ant.longitude === telemetria.longitude
        && ant.ignicaoLigada === (telemetria.ignition_on === true)
        && ant.velocidadeKmh === (Number.isFinite(telemetria.speed) ? telemetria.speed : null)
        && (ant.ultimoMotorista || "") === nomeMotorista(veiculo);
      if (semMudanca) { gravados += 1; continue; }
      batch.set(
        db.collection("posicoes_cobli").doc(id),
        {
          placa: String(veiculo.license_plate || "").toUpperCase(),
          placaId: id,
          modelo: String(veiculo.model || ""),
          marca: String(veiculo.brand || ""),
          cobliVehicleId: String(veiculo.id || ""),
          cobliDeviceId: String(veiculo.device_id || ""),
          codigoDispositivoCobli: codigoDispositivo[String(veiculo.device_id || "")] || "",
          ultimoMotorista: nomeMotorista(veiculo),
          motoristaIdentificado: Boolean(idMotorista(veiculo)),
          motoristaMatricula: matriculaPorMotorista[idMotorista(veiculo)] || "",
          codigoCurtoMotorista: codigoCurtoPorMotorista[idMotorista(veiculo)] || "",
          porteCobli: String(veiculo.size || ""),
          tipoVeiculo: String(veiculo.vehicle_type || ""),
          limiteVelocidadeKmh: Number.isFinite(veiculo.speed_limit_in_kmh)
            ? veiculo.speed_limit_in_kmh
            : null,
          latitude: telemetria.latitude,
          longitude: telemetria.longitude,
          velocidadeKmh: Number.isFinite(telemetria.speed) ? telemetria.speed : null,
          ignicaoLigada: telemetria.ignition_on === true,
          direcaoGraus: Number.isFinite(telemetria.heading) ? telemetria.heading : null,
          precisaoMetros: Number.isFinite(telemetria.precision_in_meters)
            ? telemetria.precision_in_meters
            : null,
          gpsStatus: String(telemetria.gps_status || ""),
          posicaoEm: telemetria.updated_at || null,
          // Parado com ignição ligada: marca desde quando (alerta >15 min
          // no Mapa geral). Zera ao mover ou desligar.
          paradoLigadoDesde: (() => {
            const paradoLigado = telemetria.ignition_on === true
              && !(Number(telemetria.speed) > 5);
            if (!paradoLigado) return null;
            const anterior = anteriorPorPlaca[id];
            const anteriorValido = anterior?.paradoLigadoDesde
              && Date.now() - new Date(anterior.paradoLigadoDesde).getTime() < 24 * 3600 * 1000
              ? anterior.paradoLigadoDesde : null;
            return anteriorValido || new Date().toISOString();
          })(),
          semPosicaoAtual: false,
          blocosOciosidadeGravados: (() => {
            const ant2 = anteriorPorPlaca[id];
            if (!ant2?.paradoLigadoDesde) return 0;
            if (!(telemetria.ignition_on === true && !(Number(telemetria.speed) > 5))) return 0;
            const ini = new Date(ant2.paradoLigadoDesde).getTime();
            return Math.max(Number(ant2.blocosOciosidadeGravados) || 0,
              Math.floor(Math.floor((Date.now() - ini) / 60000) / 15));
          })(),
          sincronizadoEm: FieldValue.serverTimestamp(),
          origem: "cobli",
        },
        { merge: true },
      );
      noBatch += 1;
      // Fim de episódio parado-ligado: registra ociosidade amarrada no
      // veículo E no condutor (comparar os dois históricos depois).
      const anterior = anteriorPorPlaca[id];
      const paradoAgora = telemetria.ignition_on === true && !(Number(telemetria.speed) > 5);
      if (anterior?.paradoLigadoDesde) {
        const inicioMs = new Date(anterior.paradoLigadoDesde).getTime();
        const minutosTotais = Math.floor((Date.now() - inicioMs) / 60000);
        // 1 evento a cada 15 min parado ligado no mesmo local.
        const blocos = Math.floor(minutosTotais / 15);
        const jaGravados = Number(anterior.blocosOciosidadeGravados) || 0;
        for (let b = jaGravados; b < blocos; b++) {
          const minutos = 15;
          batch.set(db.collection("eventos_ociosidade").doc(`${id}_${inicioMs}_${b}`), {
            placa: String(veiculo.license_plate || "").toUpperCase(),
            placaId: id,
            motorista: anterior.ultimoMotorista || nomeMotorista(veiculo),
            motoristaMatricula: anterior.motoristaMatricula || matriculaPorMotorista[idMotorista(veiculo)] || "",
            inicio: new Date(inicioMs + b * 15 * 60000).toISOString(),
            fim: new Date(inicioMs + (b + 1) * 15 * 60000).toISOString(),
            minutos,
            bloco15: b + 1,
            acimaDe15: true,
            criadoEm: FieldValue.serverTimestamp(),
            origem: "cobli",
          }, { merge: true });
        }
      }
      if (telemetria.ignition_on === true && Number(telemetria.speed) > 5) {
        batch.set(
          db.collection("posicoes_cobli").doc(id)
            .collection("historico").doc(String(Date.now())),
          {
            latitude: telemetria.latitude,
            longitude: telemetria.longitude,
            velocidadeKmh: Number.isFinite(telemetria.speed) ? telemetria.speed : null,
            ignicaoLigada: true,
            motorista: nomeMotorista(veiculo),
            posicaoEm: telemetria.updated_at || null,
          // Parado com ignição ligada: marca desde quando (alerta >15 min
          // no Mapa geral). Zera ao mover ou desligar.
          paradoLigadoDesde: (() => {
            const paradoLigado = telemetria.ignition_on === true
              && !(Number(telemetria.speed) > 5);
            if (!paradoLigado) return null;
            const anterior = anteriorPorPlaca[id];
            const anteriorValido = anterior?.paradoLigadoDesde
              && Date.now() - new Date(anterior.paradoLigadoDesde).getTime() < 24 * 3600 * 1000
              ? anterior.paradoLigadoDesde : null;
            return anteriorValido || new Date().toISOString();
          })(),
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

module.exports = { sincronizarPosicoesCobli, placaId };

// Eventos de velocidade da Cobli (GET /public/v1/vehicle-speed-events):
// cada evento já traz velocidade, limite do veículo, duração acima do
// limite, severidade, motorista e local. Sincroniza os últimos 8 dias
// para `eventos_velocidade_cobli` (ID determinístico, sem duplicar) e o
// Mapa geral monta o top 10 de leves (limite 110 km/h) e pesados (90).
async function sincronizarEventosVelocidade(db, apiKey, FieldValue) {
  if (!apiKey) throw new Error("COBLI_API_KEY não configurada no cofre");
  const fim = new Date();
  const inicio = new Date(fim.getTime() - 3 * 24 * 60 * 60 * 1000); // 3 dias: sync a cada 5h, overlap folgado sem regravar 8 dias
  const fmt = (d) => d.toISOString().slice(0, 10);
  const eventos = await listarTudo(
    apiKey,
    `/public/v1/vehicle-speed-events?start_date=${fmt(inicio)}&end_date=${fmt(fim)}&timezone=America/Sao_Paulo`,
  );
  let gravados = 0;
  for (let i = 0; i < eventos.length; i += 400) {
    const loteEv = eventos.slice(i, i + 400);
    const idsEv = loteEv.map((e) => [
      placaId(String(e.vehicle?.license_plate || e.vehicle?.plate || "")) || String(e.vehicle?.id || "veiculo"),
      String(e.event_time || "").replace(/[^0-9]/g, ""),
      String(e.speed_in_kmh || ""),
    ].join("_"));
    const existentes = await db.getAll(...idsEv.map((id) => db.collection("eventos_velocidade_cobli").doc(id))).catch(() => []);
    const jaExiste = new Set(existentes.filter((d) => d.exists).map((d) => d.id));
    const batch = db.batch();
    for (const e of loteEv) {
      const placa = String(e.vehicle?.license_plate || e.vehicle?.plate || "");
      const id = [
        placaId(placa) || String(e.vehicle?.id || "veiculo"),
        String(e.event_time || "").replace(/[^0-9]/g, ""),
        String(e.speed_in_kmh || ""),
      ].join("_");
      if (jaExiste.has(id)) continue; // evento ja gravado: nao paga escrita de novo
      batch.set(db.collection("eventos_velocidade_cobli").doc(id), {
        placa: placa.toUpperCase(),
        placaId: placaId(placa),
        motorista: String(e.driver?.name || e.driver || ""),
        eventoEm: e.event_time || null,
        latitude: Number.isFinite(e.location?.latitude) ? e.location.latitude : null,
        longitude: Number.isFinite(e.location?.longitude) ? e.location.longitude : null,
        velocidadeKmh: Number.isFinite(e.speed_in_kmh) ? e.speed_in_kmh : null,
        limiteKmh: Number.isFinite(e.speed_limit_in_kmh) ? e.speed_limit_in_kmh : null,
        duracaoSegundos: Number.isFinite(e.duration_above_speed_limit_in_seconds)
          ? e.duration_above_speed_limit_in_seconds
          : null,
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

// Consolidado sob demanda direto na Cobli (sem gravar no Firestore):
// busca eventos de velocidade do período em blocos de até 31 dias e
// agrega Top 10 condutores leves/pesados (evento válido: 30s+).
async function consolidadoVelocidadeCobli(apiKey,{inicio,fim}){
 if(!apiKey)throw new Error("COBLI_API_KEY não configurada no cofre");
 // Período em America/Sao_Paulo (UTC-3): início 00:00:00 e fim
 // 23:59:59 locais. Sem o horário/fuso, a Cobli interpretava a data
 // em UTC e trazia eventos da noite anterior (ex.: filtrar 20/12
 // mostrava 19/12 23:02 local = 20/12 02:02 UTC).
 const inicioMs=Date.parse(`${inicio}T00:00:00-03:00`);
 const fimMs=Date.parse(`${fim}T23:59:59-03:00`);
 const fmt=(d)=>d.toISOString().slice(0,10);
 let cursor=new Date(`${inicio}T12:00:00Z`);const fimD=new Date(`${fim}T12:00:00Z`);
 const porCondutor={};let total=0;
 while(cursor<=fimD){
  const blocoFim=new Date(Math.min(fimD.getTime(),cursor.getTime()+30*86400000));
  const eventos=await listarTudo(apiKey,
   `/public/v1/vehicle-speed-events?start_date=${encodeURIComponent(`${fmt(cursor)} 00:00:00`)}&end_date=${encodeURIComponent(`${fmt(blocoFim)} 23:59:59`)}&timezone=America/Sao_Paulo`);
  for(const e of eventos){
   // Filtro final: descarta qualquer evento fora do período local,
   // mesmo se a API devolver além do intervalo pedido.
   const eventoMs=Date.parse(e.event_time||"");
   if(!Number.isFinite(eventoMs)||eventoMs<inicioMs||eventoMs>fimMs)continue;
   const dur=Number.isFinite(e.duration_above_speed_limit_in_seconds)?e.duration_above_speed_limit_in_seconds:null;
   if(dur!==null&&dur<30)continue;
   total+=1;
   const nome=String(e.driver?.name||e.driver||"").trim()||"Sem identificação";
   const limite=Number.isFinite(e.speed_limit_in_kmh)?e.speed_limit_in_kmh:110;
   const classe=limite<=90?"Pesado":"Leve";
   const chave=`${classe}|${nome}`;
   const item=porCondutor[chave]||(porCondutor[chave]={nome,classe,eventos:0,maiorVelocidade:0,placas:new Set(),limite,listaEventos:[]});
   item.eventos+=1;
   const placa=String(e.vehicle?.license_plate||e.vehicle?.plate||"").toUpperCase();
   if(placa)item.placas.add(placa);
   if(Number.isFinite(e.speed_in_kmh))item.maiorVelocidade=Math.max(item.maiorVelocidade,e.speed_in_kmh);
   item.listaEventos.push({placa,eventoEm:e.event_time||null,
    velocidadeKmh:Number.isFinite(e.speed_in_kmh)?e.speed_in_kmh:null,limiteKmh:limite,
    duracaoSegundos:dur,latitude:Number.isFinite(e.location?.latitude)?e.location.latitude:null,
    longitude:Number.isFinite(e.location?.longitude)?e.location.longitude:null});
  }
  cursor=new Date(blocoFim.getTime()+86400000);
 }
 const top=(classe)=>Object.values(porCondutor).filter(i=>i.classe===classe)
  .sort((a,b)=>b.eventos-a.eventos||b.maiorVelocidade-a.maiorVelocidade).slice(0,10)
  .map(i=>({...i,placas:[...i.placas]}));
 return{inicio,fim,totalEventos:total,Leve:top("Leve"),Pesado:top("Pesado")};
}
module.exports.consolidadoVelocidadeCobli=consolidadoVelocidadeCobli;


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
    latitude: Number.isFinite(l?.latitude) ? l.latitude : null,
    longitude: Number.isFinite(l?.longitude) ? l.longitude : null,
  });
  const trajetos = linhas.map((r) => ({
    motorista: String(r.driver?.name || r.driver || ""),
    inicio: r.start_time || null,
    fim: r.end_time || null,
    saida: local(r.start_location),
    chegada: local(r.end_location),
    distanciaKm: Number.isFinite(r.driven_distance_in_kms) ? r.driven_distance_in_kms : null,
    duracaoMin: Number.isFinite(r.trip_duration_in_minutes) ? r.trip_duration_in_minutes : null,
    paradaMin: Number.isFinite(r.stop_duration_in_minutes) ? r.stop_duration_in_minutes : null,
    ociosoMin: Number.isFinite(r.idle_engine_duration_in_minutes) ? r.idle_engine_duration_in_minutes : null,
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
      velocidadeKmh: Number.isFinite(e.speed_in_kmh) ? e.speed_in_kmh : null,
      limiteKmh: Number.isFinite(e.speed_limit_in_kmh) ? e.speed_limit_in_kmh : null,
      duracaoSegundos: Number.isFinite(e.duration_above_speed_limit_in_seconds)
        ? e.duration_above_speed_limit_in_seconds : null,
      severidade: String(e.severity || ""),
    })),
  };
}

module.exports.historicoVeiculoCobli = historicoVeiculoCobli;

// Veículos ao vivo direto da Cobli (decisão Rafael 28/12/2026): o mapa
// lê pelo navegador via Function proxy com cache curto em memória, SEM
// gravar posições no Firestore — era a maior fonte de custo. Histórico
// continua direto na Cobli (historicoVeiculoCobli) e avisos de
// velocidade seguem gravados só os eventos novos.
let cacheAoVivo = { em: 0, dados: null, promessa: null };
async function buscarVeiculosAoVivo(apiKey) {
  if (!apiKey) throw new Error("COBLI_API_KEY não configurada no cofre");
  if (cacheAoVivo.dados && Date.now() - cacheAoVivo.em < 60000) return cacheAoVivo.dados;
  if (cacheAoVivo.promessa) return cacheAoVivo.promessa;
  cacheAoVivo.promessa = (async () => {
    const [veiculos, motoristas, devices] = await Promise.all([
      listarTudo(apiKey, "/public/v1/vehicles"),
      listarTudo(apiKey, "/public/v1/drivers").catch(() => []),
      listarTudo(apiKey, "/public/v1/devices").catch(() => []),
    ]);
    const matricula = {}, nome = {}, codigoMot = {}, codigoDisp = {};
    for (const m of motoristas) {
      if (!m?.id) continue;
      if (m.registry_id) matricula[String(m.id)] = String(m.registry_id).replace(/^0+(?=\d)/, "");
      if (m.name) nome[String(m.id)] = String(m.name);
      const c = m.code || m.driver_code || m.short_code;
      if (c) codigoMot[String(m.id)] = String(c);
    }
    for (const d of devices) {
      const c = d.cobli_id || d.code || d.device_code || d.short_code || d.name || d.label || "";
      if (d.id && c) codigoDisp[String(d.id)] = String(c);
      if (d.imei && c) codigoDisp[String(d.imei)] = String(c);
    }
    const idMot = (v) => !v.last_driver ? "" : typeof v.last_driver === "object" ? String(v.last_driver.id || "") : String(v.last_driver);
    const nomeMot = (v) => typeof v.last_driver === "object" && v.last_driver?.name ? String(v.last_driver.name) : nome[idMot(v)] || "";
    const comDisp = veiculos.filter((v) => v?.device_id && placaId(v.license_plate));
    const saida = [];
    for (let i = 0; i < comDisp.length; i += 25) {
      const lote = comDisp.slice(i, i + 25);
      const res = await Promise.allSettled(lote.map(async (v) => {
        const corpo = await cobliGet(apiKey, `/public/v1/devices/${encodeURIComponent(v.device_id)}/telemetry`);
        return { v, t: corpo?.data || corpo };
      }));
      for (const r of res) {
        if (r.status !== "fulfilled") continue;
        const { v, t } = r.value;
        const id = placaId(v.license_plate);
        const valida = posicaoValida(t);
        saida.push({
          id, placa: String(v.license_plate || "").toUpperCase(), placaId: id,
          modelo: String(v.model || ""), marca: String(v.brand || ""),
          cobliVehicleId: String(v.id || ""), cobliDeviceId: String(v.device_id || ""),
          codigoDispositivoCobli: codigoDisp[String(v.device_id || "")] || "",
          ultimoMotorista: nomeMot(v), motoristaIdentificado: Boolean(idMot(v)),
          motoristaMatricula: matricula[idMot(v)] || "",
          codigoCurtoMotorista: codigoMot[idMot(v)] || "",
          porteCobli: String(v.size || ""), tipoVeiculo: String(v.vehicle_type || ""),
          limiteVelocidadeKmh: Number.isFinite(v.speed_limit_in_kmh) ? v.speed_limit_in_kmh : null,
          latitude: valida ? t.latitude : null, longitude: valida ? t.longitude : null,
          velocidadeKmh: Number.isFinite(t?.speed) ? t.speed : null,
          ignicaoLigada: t?.ignition_on === true,
          direcaoGraus: Number.isFinite(t?.heading) ? t.heading : null,
          precisaoMetros: Number.isFinite(t?.precision_in_meters) ? t.precision_in_meters : null,
          gpsStatus: String(t?.gps_status || ""), posicaoEm: t?.updated_at || null,
          paradoLigadoDesde: t?.ignition_on === true && !(Number(t?.speed) > 5) ? (t?.updated_at || null) : null,
          semPosicaoAtual: !valida, origem: "cobli-ao-vivo",
        });
      }
    }
    const dados = { veiculos: saida, totalCobli: veiculos.length, geradoEm: new Date().toISOString() };
    cacheAoVivo = { em: Date.now(), dados, promessa: null };
    return dados;
  })().catch((e) => { cacheAoVivo.promessa = null; throw e; });
  return cacheAoVivo.promessa;
}
module.exports.buscarVeiculosAoVivo = buscarVeiculosAoVivo;

// Ociosidade barata (decisão Rafael 28/12/2026): na rodada de 5h, uma
// única chamada trips-and-stops traz o motor ocioso de cada parada já
// fechada. Grava 1 documento por episódio >=15 min em
// eventos_ociosidade (ID determinístico, existente não regrava) — sem
// varrer posições nem gravar telemetria no Firestore.
function episodiosOciosidade(linhas) {
  const episodios = [];
  let semPlaca = 0;
  for (const r of Array.isArray(linhas) ? linhas : []) {
    const minutos = Math.floor(Number(r?.idle_engine_duration_in_minutes) || 0);
    if (minutos < 15) continue;
    const placa = String(r.vehicle?.license_plate || r.vehicle?.plate
      || r.license_plate || r.vehicle_plate || r.plate || "").toUpperCase();
    const id = placaId(placa);
    if (!id) { semPlaca += 1; continue; }
    const fimMs = new Date(r.end_time || r.stop_end_time || "").getTime();
    if (!Number.isFinite(fimMs)) continue;
    const inicioMs = fimMs - minutos * 60000;
    episodios.push({
      docId: `${id}_ocioso_${inicioMs}`,
      placa, placaId: id,
      motorista: String(r.driver?.name || r.driver || ""),
      motoristaMatricula: String(r.driver?.registry_id || "").replace(/^0+(?=\d)/, ""),
      inicio: new Date(inicioMs).toISOString(),
      fim: new Date(fimMs).toISOString(),
      minutos, acimaDe15: true, origem: "cobli-trajetos",
    });
  }
  return { episodios, semPlaca };
}

async function sincronizarOciosidade(db, apiKey, FieldValue) {
  if (!apiKey) throw new Error("COBLI_API_KEY não configurada no cofre");
  const fim = new Date();
  const inicio = new Date(fim.getTime() - 26 * 3600 * 1000); // overlap folgado p/ rodada de 5h
  const resposta = await fetch(`${BASE}/public/v1/trips-and-stops`, {
    method: "POST",
    headers: {
      "cobli-api-key": String(apiKey).trim(),
      "content-type": "application/json", accept: "application/json",
    },
    body: JSON.stringify({
      start_date: inicio.toISOString(), end_date: fim.toISOString(),
      timezone: "America/Sao_Paulo",
    }),
  });
  if (!resposta.ok) {
    const corpo = (await resposta.text().catch(() => "")).slice(0, 180);
    throw new Error(`Cobli trajetos ociosidade: HTTP ${resposta.status} ${corpo}`.trim());
  }
  const dados = await resposta.json();
  const { episodios, semPlaca } = episodiosOciosidade(dados?.data);
  let gravados = 0;
  for (let i = 0; i < episodios.length; i += 400) {
    const lote = episodios.slice(i, i + 400);
    const existentes = await db.getAll(...lote.map((e) =>
      db.collection("eventos_ociosidade").doc(e.docId))).catch(() => []);
    const jaExiste = new Set(existentes.filter((d) => d.exists).map((d) => d.id));
    const batch = db.batch();
    for (const e of lote) {
      if (jaExiste.has(e.docId)) continue;
      const { docId, ...campos } = e;
      batch.set(db.collection("eventos_ociosidade").doc(docId),
        { ...campos, criadoEm: FieldValue.serverTimestamp() }, { merge: true });
      gravados += 1;
    }
    if (gravados) await batch.commit();
  }
  await db.collection("integracoes").doc("cobli_ociosidade").set({
    ultimaSincronizacaoEm: FieldValue.serverTimestamp(),
    episodiosGravados: gravados, episodiosSemPlaca: semPlaca,
  }, { merge: true });
  return { episodios: gravados, semPlaca };
}
module.exports.episodiosOciosidade = episodiosOciosidade;
module.exports.sincronizarOciosidade = sincronizarOciosidade;

// Consultas em tempo real direto na Cobli (decisão Rafael 29/12/2026):
// velocidade e ociosidade dos painéis NÃO leem mais coleções do
// Firestore. Cache curto compartilhado na Function (5 min) para vários
// gestores/link não multiplicarem chamadas; Firestore fica só com
// cadastro, avisos registrados e o histórico gravado na rodada de 5h.
function normalizarEventoVelocidade(e) {
  const placa = String(e?.vehicle?.license_plate || e?.vehicle?.plate || "").toUpperCase();
  return {
    id: `${placaId(placa) || "veiculo"}_${String(e?.event_time || "").replace(/[^0-9]/g, "")}_${e?.speed_in_kmh || ""}`,
    placa, placaId: placaId(placa),
    motorista: String(e?.driver?.name || e?.driver || ""),
    eventoEm: e?.event_time || null,
    latitude: Number.isFinite(e?.location?.latitude) ? e.location.latitude : null,
    longitude: Number.isFinite(e?.location?.longitude) ? e.location.longitude : null,
    velocidadeKmh: Number.isFinite(e?.speed_in_kmh) ? e.speed_in_kmh : null,
    limiteKmh: Number.isFinite(e?.speed_limit_in_kmh) ? e.speed_limit_in_kmh : null,
    duracaoSegundos: Number.isFinite(e?.duration_above_speed_limit_in_seconds)
      ? e.duration_above_speed_limit_in_seconds : null,
    severidade: String(e?.severity || ""), origem: "cobli-ao-vivo",
  };
}
const cacheConsulta = new Map();
async function comCacheConsulta(chave, ttlMs, buscar) {
  const atual = cacheConsulta.get(chave);
  if (atual?.dados && Date.now() - atual.em < ttlMs) return atual.dados;
  if (atual?.promessa) return atual.promessa;
  const promessa = buscar().then((dados) => {
    cacheConsulta.set(chave, { em: Date.now(), dados, promessa: null });
    return dados;
  }).catch((e) => { cacheConsulta.delete(chave); throw e; });
  cacheConsulta.set(chave, { em: atual?.em || 0, dados: atual?.dados || null, promessa });
  return promessa;
}
// inicio/fim: datas locais America/Sao_Paulo (yyyy-MM-dd), inclusivas.
async function eventosVelocidadeCobli(apiKey, { inicio, fim }) {
  if (!apiKey) throw new Error("COBLI_API_KEY não configurada no cofre");
  return comCacheConsulta(`vel:${inicio}:${fim}`, 5 * 60000, async () => {
    const eventos = await listarTudo(apiKey,
      `/public/v1/vehicle-speed-events?start_date=${encodeURIComponent(`${inicio} 00:00:00`)}&end_date=${encodeURIComponent(`${fim} 23:59:59`)}&timezone=America/Sao_Paulo`);
    const inicioMs = Date.parse(`${inicio}T00:00:00-03:00`);
    const fimMs = Date.parse(`${fim}T23:59:59-03:00`);
    return eventos.map(normalizarEventoVelocidade).filter((e) => {
      const ms = Date.parse(e.eventoEm || "");
      return Number.isFinite(ms) && ms >= inicioMs && ms <= fimMs;
    }).sort((a, b) => String(b.eventoEm).localeCompare(String(a.eventoEm)));
  });
}
async function ociosidadeCobli(apiKey, { dias = 30 } = {}) {
  if (!apiKey) throw new Error("COBLI_API_KEY não configurada no cofre");
  const janela = Math.min(30, Math.max(1, Number(dias) || 30));
  return comCacheConsulta(`ocio:${janela}`, 5 * 60000, async () => {
    const fim = new Date();
    const inicio = new Date(fim.getTime() - janela * 24 * 3600 * 1000);
    const resposta = await fetch(`${BASE}/public/v1/trips-and-stops`, {
      method: "POST",
      headers: { "cobli-api-key": String(apiKey).trim(), "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ start_date: inicio.toISOString(), end_date: fim.toISOString(), timezone: "America/Sao_Paulo" }),
    });
    if (!resposta.ok) {
      const corpo = (await resposta.text().catch(() => "")).slice(0, 180);
      throw new Error(`Cobli trajetos ociosidade: HTTP ${resposta.status} ${corpo}`.trim());
    }
    const dados = await resposta.json();
    return episodiosOciosidade(dados?.data).episodios
      .map(({ docId, ...e }) => ({ id: docId, ...e }))
      .sort((a, b) => String(b.fim).localeCompare(String(a.fim)));
  });
}
module.exports.normalizarEventoVelocidade = normalizarEventoVelocidade;
module.exports.eventosVelocidadeCobli = eventosVelocidadeCobli;
module.exports.ociosidadeCobli = ociosidadeCobli;
