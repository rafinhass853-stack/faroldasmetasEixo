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
import { Botao, Campo, Card, Chip, Mensagem, Texto, Titulo, s, EstadoVazio, CabecalhoTela } from "../components/ui";
import { verificarVeiculoCadastrado } from "../services/veiculoCadastrado";

const ACOES = [
  "Pneus em uso",
  "Troca de pneu",
  "Medir sulco",
  "Medir pressão",
  "Rodízio manual",
  "Rodízio automático",
];
const POSICOES = [
  "Dianteiro esquerdo",
  "Dianteiro direito",
  "Traseiro esquerdo",
  "Traseiro direito",
  "Estepe",
];

function numero(texto) {
  const valor = Number(String(texto || "").replace(",", "."));
  return Number.isFinite(valor) && valor > 0 ? valor : 0;
}
function formatarData(valor) {
  const data = valor && valor.toDate ? valor.toDate() : null;
  return data
    ? data.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
}

export default function PneusScreen({ db, driverId, profile }) {
  const [acao, setAcao] = useState("Pneus em uso");
  const [placa, setPlaca] = useState("");
  const [posicao, setPosicao] = useState("Dianteiro esquerdo");
  const [sulcoMm, setSulcoMm] = useState("");
  const [pressaoPsi, setPressaoPsi] = useState("");
  const [hodometro, setHodometro] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [registros, setRegistros] = useState([]);
  const [busy, setBusy] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  useEffect(() => {
    const cancelar = onSnapshot(
      query(collection(db, "pneus_registros"), where("driverId", "==", driverId)),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        lista.sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0));
        setRegistros(lista);
      },
      () => setErro("Não foi possível consultar seus registros de pneus.")
    );
    return cancelar;
  }, [db, driverId]);

  async function registrar() {
    setMensagem("");
    setErro("");
    if (placa.trim().length < 5) {
      setErro("Informe a placa do veículo.");
      return;
    }
    if (acao === "Medir sulco" && numero(sulcoMm) <= 0) {
      setErro("Informe a medida do sulco em milímetros.");
      return;
    }
    if (acao === "Medir pressão" && numero(pressaoPsi) <= 0) {
      setErro("Informe a pressão em PSI.");
      return;
    }
    setBusy(true);
    try {
      const veiculo = await verificarVeiculoCadastrado(db, placa);
      await addDoc(collection(db, "pneus_registros"), {
        driverId,
        matricula: String(profile?.matricula || ""),
        nomeCondutor: String(profile?.nome || ""),
        placa: placa.trim().toUpperCase(),
        placaId: veiculo.id,
        acao,
        posicao,
        sulcoMm: numero(sulcoMm),
        pressaoPsi: numero(pressaoPsi),
        hodometro: Math.round(numero(hodometro)),
        observacoes: observacoes.trim(),
        status: "Registrado",
        criadoEm: serverTimestamp(),
      });
      setMensagem("Registro de pneu enviado para a equipe de Frotas.");
      setSulcoMm("");
      setPressaoPsi("");
      setObservacoes("");
    } catch (e) {
      setErro(e?.message?.includes("não cadastrado") ? e.message : "Não foi possível registrar. Verifique a conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="pneu" titulo="Gestão de pneus" subtitulo="Troca, rodízio e estado dos pneus" />
      <Card>
        <Titulo>Gestão de Pneus</Titulo>
        <View style={s.chips}>
          {ACOES.map((opcao) => (
            <Chip key={opcao} ativo={acao === opcao} onPress={() => setAcao(opcao)}>
              {opcao}
            </Chip>
          ))}
        </View>
        <Campo label="Placa*" placeholder="Ex.: ABC1234" autoCapitalize="characters" value={placa} onChangeText={setPlaca} />
        <Texto>Posição do pneu</Texto>
        <View style={s.chips}>
          {POSICOES.map((opcao) => (
            <Chip key={opcao} ativo={posicao === opcao} onPress={() => setPosicao(opcao)}>
              {opcao}
            </Chip>
          ))}
        </View>
        {acao === "Medir sulco" ? (
          <Campo label="Sulco (mm)*" placeholder="Ex.: 4,5" keyboardType="decimal-pad" value={sulcoMm} onChangeText={setSulcoMm} />
        ) : null}
        {acao === "Medir pressão" ? (
          <Campo label="Pressão (PSI)*" placeholder="Ex.: 32" keyboardType="decimal-pad" value={pressaoPsi} onChangeText={setPressaoPsi} />
        ) : null}
        <Campo label="Hodômetro (km)" placeholder="Somente números" keyboardType="numeric" value={hodometro} onChangeText={setHodometro} />
        <Campo label="Observações" placeholder="Desgaste, dano, troca realizada…" multiline value={observacoes} onChangeText={setObservacoes} />
        <Botao disabled={busy} onPress={registrar}>
          {busy ? "Enviando…" : "Enviar registro"}
        </Botao>
        <Mensagem texto={mensagem} />
        <Mensagem texto={erro} erro />
      </Card>

      <Card>
        <Titulo>Meus últimos registros</Titulo>
        {registros.length === 0 ? (
          <EstadoVazio icone="pneu" texto="Nenhum registro de pneu ainda." />
        ) : (
          registros.slice(0, 20).map((item) => (
            <View key={item.id} style={{ gap: 4 }}>
              <View style={s.separador} />
              <Texto>
                {item.acao} · {item.placa} · {item.posicao} · {formatarData(item.criadoEm)}
              </Texto>
              <Texto>
                {item.sulcoMm ? "Sulco: " + item.sulcoMm + " mm · " : ""}
                {item.pressaoPsi ? "Pressão: " + item.pressaoPsi + " PSI · " : ""}
                {item.hodometro ? "Km: " + Number(item.hodometro).toLocaleString("pt-BR") : ""}
              </Texto>
            </View>
          ))
        )}
      </Card>
    </View>
  );
}
