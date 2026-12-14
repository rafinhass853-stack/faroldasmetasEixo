import React, { useEffect, useState } from "react";
import { View } from "react-native";
import {
  addDoc,
  collection,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { Botao, Campo, Card, Chip, Mensagem, Texto, Titulo, s, EstadoVazio, Selo, CabecalhoTela } from "../components/ui";
import { verificarVeiculoCadastrado } from "../services/veiculoCadastrado";

// Grade de solicitações das telas de referência EIXO SP.
const TIPOS = [
  ["sinistro", "Suporte a Sinistro"],
  ["manutencao_corretiva", "Manutenção Corretiva"],
  ["manutencao_preventiva", "Manutenção Preventiva"],
  ["agendamento_manutencao", "Agendamento de Manutenção"],
  ["atendimento", "Novo Atendimento"],
];
const TIPOS_AGENDAMENTO = ["Novo Agendamento", "Reagendar", "Cancelar"];

function formatarData(valor) {
  const data = valor && valor.toDate ? valor.toDate() : null;
  return data
    ? data.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
}

export default function SolicitacoesScreen({ db, driverId, profile }) {
  const [tipo, setTipo] = useState("atendimento");
  const [tipoAgendamento, setTipoAgendamento] = useState("Novo Agendamento");
  const [placa, setPlaca] = useState("");
  const [descricao, setDescricao] = useState("");
  const [dataPreferida, setDataPreferida] = useState("");
  const [solicitacoes, setSolicitacoes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  useEffect(() => {
    const cancelar = onSnapshot(
      query(collection(db, "solicitacoes_mobile"), where("driverId", "==", driverId)),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        lista.sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0));
        setSolicitacoes(lista);
      },
      () => setErro("Não foi possível consultar suas solicitações. Verifique a conexão.")
    );
    return cancelar;
  }, [db, driverId]);

  async function enviar() {
    setMensagem("");
    setErro("");
    const titulo = TIPOS.find(([id]) => id === tipo)?.[1] || tipo;
    const descricaoFinal =
      tipo === "agendamento_manutencao"
        ? tipoAgendamento + (descricao.trim() ? " — " + descricao.trim() : "")
        : descricao.trim().slice(0, 1000);
    if (!descricaoFinal) {
      setErro("Descreva a solicitação para a equipe de Frotas entender o pedido.");
      return;
    }
    if (dataPreferida && !/^\d{2}\/\d{2}\/\d{4}$/.test(dataPreferida.trim())) {
      setErro("Data preferida no formato DD/MM/AAAA.");
      return;
    }
    setBusy(true);
    try {
      // Placa informada precisa ser de veículo cadastrado.
      const veiculo = placa.trim() ? await verificarVeiculoCadastrado(db, placa) : null;
      await addDoc(collection(db, "solicitacoes_mobile"), {
        driverId,
        matricula: String(profile?.matricula || ""),
        nomeCondutor: String(profile?.nome || ""),
        placa: placa.trim().toUpperCase(),
        placaId: veiculo ? veiculo.id : "",
        tipo,
        titulo,
        descricao: descricaoFinal,
        dataPreferida: dataPreferida.trim(),
        status: "Solicitada",
        criadoEm: serverTimestamp(),
      });
      setMensagem("Solicitação registrada. Acompanhe o andamento abaixo.");
      setDescricao("");
      setDataPreferida("");
    } catch (e) {
      setErro(e?.message?.includes("não cadastrado") ? e.message : "Não foi possível enviar a solicitação. Verifique a conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="solicitacao" titulo="Solicitações" subtitulo="Sinistro, manutenção e atendimentos" />
      <Card>
        <Titulo>Selecione uma Nova Solicitação</Titulo>
        <View style={s.chips}>
          {TIPOS.map(([id, rotulo]) => (
            <Chip key={id} ativo={tipo === id} onPress={() => setTipo(id)}>
              {rotulo}
            </Chip>
          ))}
        </View>
        {tipo === "agendamento_manutencao" ? (
          <>
            <Texto>Tipo de agendamento*</Texto>
            <View style={s.chips}>
              {TIPOS_AGENDAMENTO.map((opcao) => (
                <Chip key={opcao} ativo={tipoAgendamento === opcao} onPress={() => setTipoAgendamento(opcao)}>
                  {opcao}
                </Chip>
              ))}
            </View>
            <Campo
              label="Qual a melhor data para agendar sua manutenção?"
              placeholder="DD/MM/AAAA"
              keyboardType="numeric"
              value={dataPreferida}
              onChangeText={setDataPreferida}
            />
          </>
        ) : null}
        <Campo label="Placa do veículo" placeholder="Ex.: ABC1234" autoCapitalize="characters" value={placa} onChangeText={setPlaca} />
        <Campo
          label="Descrição*"
          placeholder="Descreva o que você precisa"
          multiline
          value={descricao}
          onChangeText={setDescricao}
        />
        {tipo !== "agendamento_manutencao" ? (
          <Campo
            label="Data preferida (opcional)"
            placeholder="DD/MM/AAAA"
            keyboardType="numeric"
            value={dataPreferida}
            onChangeText={setDataPreferida}
          />
        ) : null}
        <Botao disabled={busy} onPress={enviar}>
          {busy ? "Enviando…" : "Enviar solicitação"}
        </Botao>
        <Mensagem texto={mensagem} />
        <Mensagem texto={erro} erro />
      </Card>

      <Card>
        <Titulo>Minhas solicitações</Titulo>
        {solicitacoes.length === 0 ? (
          <EstadoVazio icone="solicitacao" texto="Nenhuma solicitação registrada ainda." />
        ) : (
          solicitacoes.slice(0, 20).map((item) => (
            <View key={item.id} style={{ gap: 4 }}>
              <View style={s.separador} />
              <Texto>
                {item.titulo || item.tipo}
                {item.placa ? " · " + item.placa : ""} · {formatarData(item.criadoEm)}
              </Texto>
              <Texto>{item.descricao}</Texto>
              {item.dataPreferida ? <Texto>Data preferida: {item.dataPreferida}</Texto> : null}
              <Selo>{item.status || "Solicitada"}</Selo>
            </View>
          ))
        )}
      </Card>
    </View>
  );
}
