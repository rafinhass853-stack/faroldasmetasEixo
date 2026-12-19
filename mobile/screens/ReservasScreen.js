import React, { useEffect, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { Botao, Campo, Card, Chip, Mensagem, Texto, Titulo, s, EstadoVazio, CabecalhoTela } from "../components/ui";
import { plateId } from "../operationSchema";
import { pendenciasCadastro } from "../services/cadastro";
import { MENSAGEM_VEICULO_NAO_CADASTRADO, verificarVeiculoCadastrado } from "../services/veiculoCadastrado";

const SLOT_MINUTOS = 30;
const DURACAO_MAXIMA_MS = 72 * 60 * 60 * 1000;

function parseDataHora(data, hora) {
  const mData = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(data || "").trim());
  const mHora = /^(\d{2}):(\d{2})$/.exec(String(hora || "").trim());
  if (!mData || !mHora) return null;
  const resultado = new Date(
    Number(mData[3]),
    Number(mData[2]) - 1,
    Number(mData[1]),
    Number(mHora[1]),
    Number(mHora[2]),
    0,
    0
  );
  if (
    resultado.getDate() !== Number(mData[1]) ||
    resultado.getMonth() !== Number(mData[2]) - 1 ||
    resultado.getHours() !== Number(mHora[1])
  ) {
    return null;
  }
  return resultado;
}

function formatarDataHora(valor) {
  const data = valor && valor.toDate ? valor.toDate() : new Date(valor);
  if (Number.isNaN(data.getTime())) return "—";
  return data.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Slots de 30 min (epoch em minutos) que cobrem [inicio, fim).
function slotsDoPeriodo(inicio, fim) {
  const primeiro = Math.floor(inicio.getTime() / 60000 / SLOT_MINUTOS) * SLOT_MINUTOS;
  const slots = [];
  for (let slot = primeiro; slot * 60000 < fim.getTime(); slot += SLOT_MINUTOS) {
    slots.push(slot);
  }
  return slots;
}

function icsData(data) {
  return data.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
}

function escaparIcs(texto) {
  return String(texto || "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}


// Busca direcionada por placa (escala: nunca baixa a frota inteira).
// Prefixo no campo placa com limit(8); fallback por id normalizado
// (placa sem hífen) quando o prefixo não encontra — cobre placas
// gravadas com hífen/caixa variada.
async function buscarVeiculosPorPlaca(db, termoBruto) {
  const termo = plateId(termoBruto);
  if (termo.length < 3) return [];
  const [snapMin, snapCap] = await Promise.all([
    getDocs(query(collection(db, "documentacao_veiculos"),
      where("placa", ">=", termo), where("placa", "<=", termo + "\uf8ff"), limit(8))),
    getDocs(query(collection(db, "documentacao_veiculos"),
      where("Placa", ">=", termo), where("Placa", "<=", termo + "\uf8ff"), limit(8))),
  ]);
  const vistos = new Set();
  let lista = [...snapMin.docs, ...snapCap.docs]
    .map((d) => ({ id: d.id, ...d.data(), placa: d.data().placa || d.data().Placa || d.id }))
    .filter((v) => { if (vistos.has(v.id)) return false; vistos.add(v.id);
      return plateId(v.placa).startsWith(termo); });
  if (!lista.length || termo.length >= 7) {
    const direto = await getDoc(doc(db, "documentacao_veiculos", termo));
    if (direto.exists() && !lista.some((v) => v.id === direto.id)) {
      lista = [{ id: direto.id, ...direto.data(), placa: direto.data().placa || direto.data().Placa || direto.id }, ...lista].slice(0, 8);
    }
  }
  return lista.sort((a, b) => String(a.placa).localeCompare(String(b.placa)));
}

function useBuscaPlaca(db, busca, setErro) {
  const [resultados, setResultados] = useState([]);
  const [buscando, setBuscando] = useState(false);
  useEffect(() => {
    const termo = plateId(busca);
    if (termo.length < 3) {
      setResultados([]);
      setBuscando(false);
      return undefined;
    }
    let ativo = true;
    setBuscando(true);
    const timer = setTimeout(() => {
      buscarVeiculosPorPlaca(db, termo)
        .then((lista) => {
          if (ativo) setResultados(lista);
        })
        .catch(() => {
          if (ativo) setErro("Não foi possível buscar a placa. Verifique a conexão.");
        })
        .finally(() => {
          if (ativo) setBuscando(false);
        });
    }, 400);
    return () => {
      ativo = false;
      clearTimeout(timer);
    };
  }, [db, busca, setErro]);
  return { resultados, buscando };
}

export default function ReservasScreen({ db, storage, driverId, profile }) {
  const [busca, setBusca] = useState("");
  const [selecionado, setSelecionado] = useState(null);
  const [dataInicio, setDataInicio] = useState("");
  const [horaInicio, setHoraInicio] = useState("");
  const [dataFim, setDataFim] = useState("");
  const [horaFim, setHoraFim] = useState("");
  const [destino, setDestino] = useState("");
  const [localRetirada, setLocalRetirada] = useState("");
  const [categoria, setCategoria] = useState("");
  const [passageiros, setPassageiros] = useState("");
  const [motivo, setMotivo] = useState("");
  const [reservas, setReservas] = useState([]);
  const [busy, setBusy] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [pendencias, setPendencias] = useState(null);
  const [cercas, setCercas] = useState([]);
  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const [bases, parceiros] = await Promise.all([
          getDocs(collection(db, "bases_operacionais")),
          getDocs(collection(db, "postos_combustivel")),
        ]);
        if (!ativo) return;
        setCercas([
          ...bases.docs.map((d) => d.data().nome).filter(Boolean),
          ...parceiros.docs.map((d) => d.data().nome).filter(Boolean),
        ]);
      } catch (e) { /* origem continua digitável */ }
    })();
    return () => { ativo = false; };
  }, [db]);

  // Trava: só reserva com cadastro completo e anexos conferidos.
  useEffect(() => {
    let ativo = true;
    async function verificar() {
      try {
        const [condutorSnap, docsSnap] = await Promise.all([
          getDoc(doc(db, "condutores", driverId)),
          getDocs(collection(db, "condutores", driverId, "documentos")),
        ]);
        if (!ativo) return;
        setPendencias(pendenciasCadastro(
          condutorSnap.exists() ? condutorSnap.data() : null,
          docsSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
        ));
      } catch (e) {
        if (ativo) setPendencias(["Não foi possível verificar seu cadastro. Verifique a conexão."]);
      }
    }
    verificar();
    return () => { ativo = false; };
  }, [db, driverId]);

  const { resultados: filtrados, buscando } = useBuscaPlaca(db, busca, setErro);

  useEffect(() => {
    const cancelar = onSnapshot(
      query(collection(db, "reservas"), where("driverId", "==", driverId)),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        lista.sort(
          (a, b) =>
            (a.inicio?.toMillis ? a.inicio.toMillis() : 0) -
            (b.inicio?.toMillis ? b.inicio.toMillis() : 0)
        );
        setReservas(lista);
      },
      () => setErro("Não foi possível consultar suas reservas. Verifique a conexão.")
    );
    return () => {
      cancelar();
    };
  }, [db, driverId]);

  async function solicitar() {
    setMensagem("");
    setErro("");
    if (pendencias === null) {
      setErro("Verificando seu cadastro… tente novamente em instantes.");
      return;
    }
    if (pendencias.length) {
      setErro("Cadastro incompleto — complete na aba Meus documentos: " + pendencias.join("; ") + ".");
      return;
    }
    if (!selecionado) {
      setErro("Selecione um veículo cadastrado pela placa. " + MENSAGEM_VEICULO_NAO_CADASTRADO);
      return;
    }
    const inicio = parseDataHora(dataInicio, horaInicio);
    const fim = parseDataHora(dataFim, horaFim);
    if (!inicio || !fim) {
      setErro("Confira as datas e horários no formato DD/MM/AAAA e HH:mm.");
      return;
    }
    if (fim <= inicio) {
      setErro("O término precisa ser depois do início da reserva.");
      return;
    }
    if (fim.getTime() - inicio.getTime() > DURACAO_MAXIMA_MS) {
      setErro("A reserva pode ter no máximo 72 horas.");
      return;
    }
    if (inicio.getTime() < Date.now() - 15 * 60 * 1000) {
      setErro("O início da reserva não pode estar no passado.");
      return;
    }
    if (!localRetirada.trim() || !destino.trim() || !motivo.trim()) {
      setErro("Informe o local de retirada, o destino e o motivo da reserva.");
      return;
    }

    setBusy(true);
    try {
      // Só carros cadastrados: confere a placa na base antes de solicitar.
      const veiculo = await verificarVeiculoCadastrado(db, selecionado.placa);
      // Disponibilidade: slots de 30 min das reservas já aprovadas.
      const idPlaca = plateId(selecionado.placa);
      const slots = slotsDoPeriodo(inicio, fim);
      const consultas = await Promise.all(
        slots.map((slot) => getDoc(doc(db, "reservas_slots", idPlaca + "_" + slot)))
      );
      if (consultas.some((snap) => snap.exists())) {
        setErro(
          "Este veículo já tem reserva aprovada em parte do período escolhido. Escolha outro horário ou outro carro."
        );
        return;
      }
      await addDoc(collection(db, "reservas"), {
        driverId,
        matricula: String(profile?.matricula || ""),
        nomeCondutor: String(profile?.nome || ""),
        placa: String(selecionado.placa).toUpperCase(),
        placaId: veiculo.id,
        modelo: String(selecionado.veiculo?.modelo || ""),
        inicio: Timestamp.fromDate(inicio),
        fim: Timestamp.fromDate(fim),
        localRetirada: localRetirada.trim().slice(0, 200),
        categoria: categoria.trim(),
        passageiros: Number(passageiros) || 0,
        destino: destino.trim().slice(0, 300),
        motivo: motivo.trim().slice(0, 300),
        status: "Solicitada",
        criadoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp(),
      });
      setMensagem("Reserva solicitada. Aguarde a aprovação do gestor; você acompanha o status abaixo.");
      setDestino("");
      setLocalRetirada("");
      setCategoria("");
      setPassageiros("");
      setMotivo("");
    } catch (e) {
      setErro(e?.message?.includes("não cadastrado") ? e.message : "Não foi possível solicitar a reserva. Verifique a conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelar(reserva) {
    setBusy(true);
    setMensagem("");
    setErro("");
    try {
      await updateDoc(doc(db, "reservas", reserva.id), {
        status: "Cancelada",
        atualizadoEm: serverTimestamp(),
      });
      setMensagem("Reserva cancelada.");
    } catch (e) {
      setErro("Não foi possível cancelar a reserva. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  async function adicionarAoOutlook(reserva) {
    setMensagem("");
    setErro("");
    try {
      const inicio = reserva.inicio.toDate();
      const fim = reserva.fim.toDate();
      const linhas = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//EIXO SP//Farol das Metas//PT-BR",
        "BEGIN:VEVENT",
        "UID:reserva-" + reserva.id + "@faroldasmetaseixo",
        "DTSTAMP:" + icsData(new Date()),
        "DTSTART:" + icsData(inicio),
        "DTEND:" + icsData(fim),
        "SUMMARY:" + escaparIcs("Reserva de veículo " + reserva.placa + " — EIXO SP"),
        "LOCATION:" + escaparIcs(reserva.destino || ""),
        "DESCRIPTION:" +
          escaparIcs(
            "Destino: " +
              (reserva.destino || "") +
              "\nMotivo: " +
              (reserva.motivo || "") +
              "\nMatrícula: " +
              (reserva.matricula || profile?.matricula || "") +
              "\nFaça o checklist do carro no aplicativo a partir de 2 horas antes da retirada."
          ),
        "BEGIN:VALARM",
        "TRIGGER:-PT2H",
        "ACTION:DISPLAY",
        "DESCRIPTION:" + escaparIcs("Checklist do veículo " + reserva.placa + " liberado no aplicativo"),
        "END:VALARM",
        "END:VEVENT",
        "END:VCALENDAR",
      ];
      const caminho = FileSystem.cacheDirectory + "reserva-" + reserva.placa + ".ics";
      await FileSystem.writeAsStringAsync(caminho, linhas.join("\r\n"), {
        encoding: FileSystem.EncodingType.UTF8,
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(caminho, {
          mimeType: "text/calendar",
          dialogTitle: "Salvar reserva no Outlook",
          UTI: "com.apple.ical.ics",
        });
        setMensagem("Arquivo da reserva gerado. Escolha o Outlook para salvar na agenda.");
      } else {
        // Alternativa: composição de evento no Outlook na web.
        const url =
          "https://outlook.office.com/calendar/0/deeplink/compose?path=/calendar/action/compose&rru=addevent" +
          "&subject=" +
          encodeURIComponent("Reserva de veículo " + reserva.placa + " — EIXO SP") +
          "&startdt=" +
          encodeURIComponent(inicio.toISOString()) +
          "&enddt=" +
          encodeURIComponent(fim.toISOString()) +
          "&location=" +
          encodeURIComponent(reserva.destino || "") +
          "&body=" +
          encodeURIComponent("Motivo: " + (reserva.motivo || ""));
        await Linking.openURL(url);
      }
    } catch (e) {
      setErro("Não foi possível gerar o compromisso do Outlook. Tente novamente.");
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="calendario" titulo="Pool · Reserva" subtitulo="Reserve um carro do pool" />
      <Card>
        <Titulo>Reservar carro</Titulo>
        {pendencias === null ? <Texto>Verificando se seu cadastro está completo…</Texto> : null}
        {pendencias && pendencias.length ? (
          <Texto>
            Para pegar carro, seu cadastro precisa estar completo. Pendências:{" "}
            {pendencias.join("; ")}. Complete na aba Meus documentos (celular e gestor imediato
            você informa lá; os demais dados e anexos o gestor confere).
          </Texto>
        ) : null}
        {pendencias && !pendencias.length ? (
          <Texto>Cadastro completo e conferido — você está liberado para reservar.</Texto>
        ) : null}
        <Campo
          label="Buscar placa"
          placeholder="Ex.: ABC1234"
          autoCapitalize="characters"
          value={busca}
          onChangeText={setBusca}
        />
        <Texto>
          {plateId(busca).length < 3
            ? "Digite ao menos 3 caracteres da placa para buscar."
            : buscando
              ? "Buscando placa…"
              : filtrados.length
                ? "Toque na placa para selecionar o veículo."
                : "Veículo não cadastrado para essa placa. Procure a equipe de Frotas."}
        </Texto>
        <View style={s.chips}>
          {filtrados.map((veiculo) => (
            <Chip
              key={veiculo.id}
              ativo={selecionado && selecionado.id === veiculo.id}
              onPress={() => setSelecionado(veiculo)}
            >
              {veiculo.placa}
            </Chip>
          ))}
        </View>
        {selecionado ? (
          <Texto>
            {selecionado.placa}
            {selecionado.veiculo?.modelo ? " · " + selecionado.veiculo.modelo : ""}
          </Texto>
        ) : null}
        <Campo
          label="Data de início (DD/MM/AAAA)"
          placeholder="Ex.: 20/12/2026"
          keyboardType="numeric"
          value={dataInicio}
          onChangeText={setDataInicio}
        />
        <Campo
          label="Hora de início (HH:mm)"
          placeholder="Ex.: 08:00"
          keyboardType="numeric"
          value={horaInicio}
          onChangeText={setHoraInicio}
        />
        <Campo
          label="Data de término (DD/MM/AAAA)"
          placeholder="Ex.: 20/12/2026"
          keyboardType="numeric"
          value={dataFim}
          onChangeText={setDataFim}
        />
        <Campo
          label="Hora de término (HH:mm)"
          placeholder="Ex.: 18:00"
          keyboardType="numeric"
          value={horaFim}
          onChangeText={setHoraFim}
        />
        <Campo label="Origem (cerca/base cadastrada)*" placeholder="Toque numa cerca abaixo ou digite" value={localRetirada} onChangeText={setLocalRetirada} />
        {cercas.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {cercas.slice(0, 12).map((nome) => (
              <Pressable key={nome} onPress={() => setLocalRetirada(nome)}
                style={{ backgroundColor: localRetirada === nome ? "#101d42" : "#eef3ff", borderRadius: 999, paddingVertical: 7, paddingHorizontal: 14 }}>
                <Text style={{ color: localRetirada === nome ? "#FACC15" : "#101d42", fontWeight: "700", fontSize: 13 }}>{nome}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <Campo label="Categoria" placeholder="Ex.: passeio, utilitário, caminhão" value={categoria} onChangeText={setCategoria} />
        <Campo label="Quantidade de passageiros" placeholder="Ex.: 4" keyboardType="numeric" value={passageiros} onChangeText={setPassageiros} />
        <Campo label="Destino" placeholder="Para onde você vai" value={destino} onChangeText={setDestino} />
        <Campo label="Motivo" placeholder="Motivo da utilização" value={motivo} onChangeText={setMotivo} />
        <Botao disabled={busy} onPress={solicitar}>
          {busy ? "Verificando disponibilidade…" : "Solicitar reserva"}
        </Botao>
        <Mensagem texto={mensagem} />
        <Mensagem texto={erro} erro />
      </Card>

      <Card>
        <Titulo>Minhas reservas</Titulo>
        {reservas.length === 0 ? <EstadoVazio icone="calendario" texto="Nenhuma reserva solicitada ainda." /> : null}
        {reservas.map((reserva) => (
          <View key={reserva.id} style={{ gap: 8 }}>
            <View style={s.separador} />
            <Texto>
              {reserva.placa}
              {reserva.modelo ? " · " + reserva.modelo : ""} — {reserva.status}
            </Texto>
            <Texto>
              {formatarDataHora(reserva.inicio)} até {formatarDataHora(reserva.fim)}
            </Texto>
            <Texto>
              Local de retirada: {reserva.localRetirada || "—"} · Destino: {reserva.destino || "—"} · Motivo: {reserva.motivo || "—"}
            </Texto>
            {reserva.status === "Recusada" && reserva.motivoRecusa ? (
              <Texto>Motivo da recusa: {reserva.motivoRecusa}</Texto>
            ) : null}
            {reserva.status === "Solicitada" ? (
              <Botao secundario disabled={busy} onPress={() => cancelar(reserva)}>
                Cancelar solicitação
              </Botao>
            ) : null}
            {reserva.status === "Aprovada" ? (
              <View style={{ gap: 8 }}>
                <Texto>
                  Reserva aprovada. O checklist do carro libera 2 horas antes da retirada, na aba
                  Checklist.
                </Texto>
                <Botao disabled={busy} onPress={() => adicionarAoOutlook(reserva)}>
                  Adicionar ao Outlook
                </Botao>
              </View>
            ) : null}
          </View>
        ))}
      </Card>
    </View>
  );
}
