import React, { useEffect, useState } from "react";
import { Image, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { ref, uploadBytes } from "firebase/storage";
import { Botao, Campo, Card, Chip, Mensagem, Texto, Titulo, s, EstadoVazio, Selo, CabecalhoTela } from "../components/ui";
import { capturarLocalizacaoExata } from "../services/presenca";
import { verificarVeiculoCadastrado } from "../services/veiculoCadastrado";
import { plateId } from "../operationSchema";

const FOTOS = [
  ["frente", "Frente", true],
  ["traseira", "Traseira", true],
  ["lateralDireita", "Lateral direita", true],
  ["lateralEsquerda", "Lateral esquerda", true],
  ["hodometro", "Hodômetro", true],
  ["painel", "Painel / combustível", true],
  ["crlv", "Documento do veículo (CRLV)", true],
  ["avaria", "Avaria (se houver)", false],
];

// Motivos de checklist usados na operação (telas de referência EIXO SP).
const MOTIVOS = [
  "AUDITORIA",
  "DEVOLUÇÃO VEÍCULO LOCADORA",
  "DEVOLUÇÃO VEÍCULO PELO CONDUTOR",
  "ENTRADA VEÍCULO EM OFICINA",
  "MOVIMENTAÇÃO VEÍCULO",
  "NOVO VEÍCULO",
  "PERIÓDICO DIÁRIO",
  "RECEBIMENTO VEÍCULO LOCADORA",
  "RECEBIMENTO VEÍCULO PELO CONDUTOR",
  "SAÍDA VEÍCULO EM OFICINA",
  "TROCA CONDUTOR",
];

// [chave, pergunta, critica] — "Não" em pergunta crítica bloqueia a liberação.
const SO_DEVOLUCAO = ["limpador", "limpeza", "estepe", "fluidos"];
const PERGUNTAS = [
  ["pneus", "Pneus em bom estado e calibrados?", true],
  ["iluminacao", "Iluminação e sinalização funcionando?", true],
  ["freios", "Freios funcionando normalmente?", true],
  ["fluidos", "Nível de óleo e fluidos conferido?", false],
  ["documentos", "Documentos do veículo a bordo?", true],
  ["itensSeguranca", "Itens de segurança presentes (triângulo, extintor, macaco)?", true],
  ["semAvariasNovas", "Veículo sem avarias novas além das fotografadas?", false],
  ["cintos", "Cintos de segurança funcionando?", true],
  ["limpador", "Limpador de para-brisa e água do reservatório ok?", false],
  ["semVazamento", "Sem vazamento visível (óleo, água, combustível)?", true],
  ["painelSemAlerta", "Painel sem luz de alerta acesa?", true],
  ["limpeza", "Interior limpo e sem objetos esquecidos?", false],
  ["estepe", "Estepe presente e em condições de uso?", false],
];

function formatarDataHora(data) {
  return data.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Janela do checklist: retirada libera 2h antes do início e vale até o fim;
// devolução vale até 12h depois do fim da reserva.
function janela(reserva, tipo, agora) {
  const inicio = reserva.inicio.toDate();
  const fim = reserva.fim.toDate();
  if (tipo === "retirada") {
    const libera = new Date(inicio.getTime() - 2 * 60 * 60 * 1000);
    return { libera, encerra: fim, aberta: agora >= libera && agora <= fim };
  }
  const encerra = new Date(fim.getTime() + 12 * 60 * 60 * 1000);
  return { libera: inicio, encerra, aberta: agora >= inicio && agora <= encerra };
}

export default function ChecklistScreen({ db, storage, driverId, profile }) {
  const [reservas, setReservas] = useState([]);
  const [reservaId, setReservaId] = useState("");
  const [placaAvulsa, setPlacaAvulsa] = useState("");
  const [sugestoesPlaca, setSugestoesPlaca] = useState([]);
  const [tipo, setTipo] = useState("retirada");
  const [motivoChecklist, setMotivoChecklist] = useState("RECEBIMENTO VEÍCULO PELO CONDUTOR");
  const [fotos, setFotos] = useState({});
  // Foto de confirmação do check-in (retirada) / check-out (devolução):
  // tirada na hora, só pela câmera — sem ela não conclui.
  const [fotoConfirmacao, setFotoConfirmacao] = useState("");
  const [respostas, setRespostas] = useState({});
  const [hodometro, setHodometro] = useState("");
  const [combustivelPct, setCombustivelPct] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [meusChecklists, setMeusChecklists] = useState([]);
  const [busy, setBusy] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  useEffect(() => {
    const cancelar = onSnapshot(
      query(collection(db, "reservas"), where("driverId", "==", driverId)),
      (snap) => {
        const lista = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((r) => r.status === "Aprovada" || r.status === "Em uso")
          .sort(
            (a, b) =>
              (a.inicio?.toMillis ? a.inicio.toMillis() : 0) -
              (b.inicio?.toMillis ? b.inicio.toMillis() : 0)
          );
        setReservas(lista);
      },
      () => setErro("Não foi possível consultar suas reservas aprovadas. Verifique a conexão.")
    );
    const cancelarMeus = onSnapshot(
      query(collection(db, "checklists_reserva"), where("driverId", "==", driverId)),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        lista.sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0));
        setMeusChecklists(lista.slice(0, 20));
      },
      () => {}
    );
    return () => { cancelar(); cancelarMeus(); };
  }, [db, driverId]);

  const reserva = reservas.find((r) => r.id === reservaId) || null;
  const agora = new Date();
  const janelaAtual = reserva ? janela(reserva, tipo, agora) : null;
  const critico = PERGUNTAS.some(
    ([chave, , critica]) => critica && respostas[chave] === "Não"
  );

  async function fotografar(chave) {
    setErro("");
    const permissao = await ImagePicker.requestCameraPermissionsAsync();
    if (!permissao.granted) {
      setErro("Permissão de câmera negada. Ative a câmera do aplicativo nas configurações do celular.");
      return;
    }
    const resultado = await ImagePicker.launchCameraAsync({ quality: 0.6 });
    if (resultado.canceled || !resultado.assets || !resultado.assets[0]) return;
    setFotos((atual) => ({ ...atual, [chave]: resultado.assets[0].uri }));
  }

  async function fotografarConfirmacao() {
    setErro("");
    const permissao = await ImagePicker.requestCameraPermissionsAsync();
    if (!permissao.granted) {
      setErro("Permissão de câmera negada. Ative a câmera do aplicativo nas configurações do celular.");
      return;
    }
    const resultado = await ImagePicker.launchCameraAsync({ quality: 0.6 });
    if (resultado.canceled || !resultado.assets || !resultado.assets[0]) return;
    setFotoConfirmacao(resultado.assets[0].uri);
  }

  async function enviar() {
    setMensagem("");
    setErro("");
    const placaChecklist = reserva?.placa || placaAvulsa.trim().toUpperCase();
    if (!placaChecklist) {
      setErro("Informe a placa do veículo.");
      return;
    }
    if (reserva && !janelaAtual.aberta) {
      setErro(
        "Checklist fora da janela permitida. Libera em " +
          formatarDataHora(janelaAtual.libera) +
          " e encerra em " +
          formatarDataHora(janelaAtual.encerra) +
          "."
      );
      return;
    }
    if (!fotoConfirmacao) {
      setErro(
        tipo === "retirada"
          ? "Tire a foto do seu rosto para iniciar/concluir o checklist de retirada."
          : "Tire a foto do seu rosto para concluir o checklist de devolução."
      );
      return;
    }
    const fotoFaltando = FOTOS.find(([chave, , obrigatoria]) => obrigatoria && !fotos[chave]);
    if (fotoFaltando) {
      setErro("Foto obrigatória faltando: " + fotoFaltando[1] + ".");
      return;
    }
    if (!respostas.estadoGeral) { setErro("Informe o estado geral do veículo."); return; }
    const perguntaFaltando = PERGUNTAS.filter(([chave]) => tipo === "devolucao" || !SO_DEVOLUCAO.includes(chave)).find(([chave]) => !respostas[chave]);
    if (perguntaFaltando) {
      setErro("Responda todas as perguntas. Falta: " + perguntaFaltando[1]);
      return;
    }
    const hodometroValor = Number(String(hodometro).replace(/\./g, "").replace(",", "."));
    if (!Number.isInteger(hodometroValor) || hodometroValor <= 0) {
      setErro("Informe o hodômetro em km, somente números inteiros.");
      return;
    }
    const combustivelValor = Number(String(combustivelPct).replace(",", "."));
    if (!Number.isFinite(combustivelValor) || combustivelValor < 0 || combustivelValor > 100) {
      setErro("Informe o nível de combustível entre 0 e 100%.");
      return;
    }

    setBusy(true);
    try {
      // Só carros cadastrados: a placa da reserva precisa existir na base.
      const veiculo = await verificarVeiculoCadastrado(db, placaChecklist);
      const kmAtualVeiculo = Number(veiculo?.kmAtual) || 0;
      if (kmAtualVeiculo > 0 && hodometroValor < kmAtualVeiculo) {
        setErro("Hodômetro menor que o km atual do veículo (" + kmAtualVeiculo.toLocaleString("pt-BR") + " km). Confira o painel.");
        setBusy(false);
        return;
      }
      const localizacao = await capturarLocalizacaoExata();
      const carimbo = Date.now();
      const fotosPaths = {};
      for (const [chave] of FOTOS) {
        if (!fotos[chave]) continue;
        const path =
          "checklists/" + driverId + "/" + (reserva?.id || "avulso") + "/" + chave + "/" + carimbo + ".jpg";
        const blob = await (await fetch(fotos[chave])).blob();
        await uploadBytes(ref(storage, path), blob, { contentType: "image/jpeg" });
        fotosPaths[chave] = path;
      }
      const tipoConfirmacao = tipo === "retirada" ? "checkin" : "checkout";
      const fotoConfirmacaoPath =
        "checklists/" + driverId + "/" + (reserva?.id || "avulso") + "/" +
        (tipo === "retirada" ? "confirmacaoCheckin" : "confirmacaoCheckout") +
        "/" + carimbo + ".jpg";
      const blobConfirmacao = await (await fetch(fotoConfirmacao)).blob();
      await uploadBytes(ref(storage, fotoConfirmacaoPath), blobConfirmacao, { contentType: "image/jpeg" });
      const checklistRef = doc(collection(db, "checklists_reserva"));
      const batch = writeBatch(db);
      batch.set(checklistRef, {
        reservaId: reserva?.id || "",
        driverId,
        matricula: String(profile?.matricula || ""),
        placa: placaChecklist,
        placaId: veiculo.id || plateId(placaChecklist),
        fotoConfirmacaoPath,
        fotoConfirmacaoTipo: tipoConfirmacao,
        fotoConfirmacaoEmLocal: carimbo,
        tipo,
        motivoChecklist,
        respostas,
        fotos: fotosPaths,
        hodometro: hodometroValor,
        combustivelPct: combustivelValor,
        observacoes: observacoes.trim(),
        critico,
        status: critico ? "Bloqueado — item crítico" : "Concluído",
        latitude: localizacao.latitude,
        longitude: localizacao.longitude,
        precisao: localizacao.precisao,
        criadoEm: serverTimestamp(),
      });
      // Confirmação ligada à reserva: a web mostra a foto e só marca
      // em uso/devolvida com ela presente (checklist antigo, sem foto,
      // continua válido com selo de anterior).
      if (reserva) batch.update(doc(db, "reservas", reserva.id), {
        [tipo === "retirada" ? "confirmacaoCheckin" : "confirmacaoCheckout"]: {
          fotoPath: fotoConfirmacaoPath,
          checklistId: checklistRef.id,
          em: serverTimestamp(),
          emLocal: carimbo,
          latitude: localizacao.latitude,
          longitude: localizacao.longitude,
        },
        atualizadoEm: serverTimestamp(),
      });
      await batch.commit();
      if (critico) {
        setErro(
          "Checklist enviado com item crítico: o veículo está BLOQUEADO para liberação até a revisão do gestor. Não saia com o carro e avise a equipe de Frotas."
        );
      } else {
        setMensagem(
          tipo === "retirada"
            ? "Checklist de retirada concluído. Boa viagem — não use o celular ao dirigir."
            : "Checklist de devolução concluído. Obrigado."
        );
      }
      setFotos({});
      setFotoConfirmacao("");
      setRespostas({});
      setHodometro("");
      setCombustivelPct("");
      setObservacoes("");
    } catch (e) {
      setErro(
        e && e.message && (e.message.includes("localização") || e.message.includes("GPS") || e.message.includes("não cadastrado"))
          ? e.message
          : "Não foi possível enviar o checklist. Verifique a conexão e tente novamente."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="checklist" titulo="Checklist do carro" subtitulo="Retirada e devolução com fotos" />
      <Card>
        <Titulo>Checklist do carro</Titulo>
        <Texto>
          Escolha a placa de qualquer veículo do banco de dados e faça o checklist.
          Se tiver reserva aprovada, pode selecionar abaixo.
        </Texto>
        <Campo label="Pesquisar placa do veículo" value={placaAvulsa}
          onChangeText={async (v) => {
            const termo = v.toUpperCase().replace(/[^A-Z0-9]/g, "");
            setPlacaAvulsa(termo);
            if (termo.length < 3) { setSugestoesPlaca([]); return; }
            try {
              const [a, b] = await Promise.all([
                getDocs(query(collection(db, "documentacao_veiculos"),
                  where("placa", ">=", termo), where("placa", "<=", termo + "\uf8ff"), limit(8))),
                getDocs(query(collection(db, "documentacao_veiculos"),
                  where("Placa", ">=", termo), where("Placa", "<=", termo + "\uf8ff"), limit(8))),
              ]);
              const vistos = new Set();
              setSugestoesPlaca([...a.docs, ...b.docs]
                .map((d) => ({ id: d.id, placa: d.data().placa || d.data().Placa || d.id,
                  modelo: d.data().modelo || d.data().Modelo || d.data()["Modelo Completo"] || "" }))
                .filter((x) => !vistos.has(x.id) && vistos.add(x.id)));
            } catch (e) { setSugestoesPlaca([]); }
          }}
          placeholder="Digite 3 letras/números da placa" autoCapitalize="characters" />
        {sugestoesPlaca.length ? (
          <View style={s.chips}>
            {sugestoesPlaca.map((v) => (
              <Chip key={v.id} ativo={placaAvulsa === v.id}
                onPress={() => { setPlacaAvulsa(v.id); setSugestoesPlaca([]); }}>
                {v.placa}{v.modelo ? ` · ${v.modelo}` : ""}
              </Chip>
            ))}
          </View>
        ) : null}
        {reservas.length === 0 ? (
          <Texto>Nenhuma reserva aprovada no momento. Solicite e aguarde a aprovação na aba Reservas.</Texto>
        ) : (
          <View style={s.chips}>
            {reservas.map((item) => (
              <Chip
                key={item.id}
                ativo={reservaId === item.id}
                onPress={() => { setReservaId(item.id); setFotoConfirmacao(""); }}
              >
                {item.placa} · {formatarDataHora(item.inicio.toDate())}
              </Chip>
            ))}
          </View>
        )}
        {(reserva || placaAvulsa.trim().length >= 7) ? (
          <View style={{ gap: 12 }}>
            <View style={s.chips}>
              <Chip ativo={tipo === "retirada"} onPress={() => { setTipo("retirada"); setFotoConfirmacao(""); setMotivoChecklist("RECEBIMENTO VEÍCULO PELO CONDUTOR"); }}>
                Retirada (check-in)
              </Chip>
              <Chip ativo={tipo === "devolucao"} onPress={() => { setTipo("devolucao"); setFotoConfirmacao(""); setMotivoChecklist("DEVOLUÇÃO VEÍCULO PELO CONDUTOR"); }}>
                Devolução
              </Chip>
            </View>
            <Texto>Tipo de checklist*</Texto>
            <View style={s.chips}>
              {MOTIVOS.map((motivo) => (
                <Chip key={motivo} ativo={motivoChecklist === motivo} onPress={() => setMotivoChecklist(motivo)}>
                  {motivo}
                </Chip>
              ))}
            </View>
            <Texto>
              {reserva.placa} · {formatarDataHora(reserva.inicio.toDate())} até{" "}
              {formatarDataHora(reserva.fim.toDate())}
            </Texto>
            {janelaAtual.aberta ? (
              <Texto>
                Janela aberta até {formatarDataHora(janelaAtual.encerra)}. Fotografe e responda
                abaixo.
              </Texto>
            ) : (
              <Mensagem
                erro
                texto={
                  "Fora da janela do checklist. Libera em " +
                  formatarDataHora(janelaAtual.libera) +
                  " e encerra em " +
                  formatarDataHora(janelaAtual.encerra) +
                  "."
                }
              />
            )}

            <Titulo>{tipo === "retirada" ? "Confirmação do check-in" : "Confirmação do check-out"}</Titulo>
            <Texto>
              {tipo === "retirada"
                ? "Para confirmar a retirada, tire agora uma foto do veículo (só câmera, sem galeria). Sem essa foto o check-in não conclui."
                : "Para confirmar a devolução, tire agora uma foto do veículo (só câmera, sem galeria). Sem essa foto o check-out não conclui."}
            </Texto>
            <Botao disabled={busy} onPress={fotografarConfirmacao}>
              {fotoConfirmacao
                ? "Refazer foto de confirmação"
                : tipo === "retirada"
                  ? "Confirmar retirada com foto"
                  : "Confirmar devolução com foto"}
            </Botao>
            {fotoConfirmacao ? (
              <Image
                source={{ uri: fotoConfirmacao }}
                style={{ width: "100%", height: 180, borderRadius: 10 }}
                resizeMode="cover"
                accessibilityLabel="Foto de confirmação"
              />
            ) : null}

            <Titulo>Fotos</Titulo>
            {FOTOS.map(([chave, rotulo, obrigatoria]) => (
              <View key={chave} style={{ gap: 8 }}>
                <Botao secundario disabled={busy} onPress={() => fotografar(chave)}>
                  {fotos[chave] ? "Refazer foto: " : "Fotografar: "}
                  {rotulo}
                  {obrigatoria ? " *" : ""}
                </Botao>
                {fotos[chave] ? (
                  <Image
                    source={{ uri: fotos[chave] }}
                    style={{ width: "100%", height: 150, borderRadius: 10 }}
                    resizeMode="cover"
                    accessibilityLabel={"Foto " + rotulo}
                  />
                ) : null}
              </View>
            ))}

            <Titulo>Perguntas</Titulo>
            {PERGUNTAS.filter(([chave]) => tipo === "devolucao" || !SO_DEVOLUCAO.includes(chave)).map(([chave, pergunta, critica]) => (
              <View key={chave} style={{ gap: 8 }}>
                <Texto>
                  {pergunta}
                  {critica ? " (item crítico)" : ""}
                </Texto>
                <View style={s.chips}>
                  <Chip
                    ativo={respostas[chave] === "Sim"}
                    onPress={() => setRespostas((atual) => ({ ...atual, [chave]: "Sim" }))}
                  >
                    Sim
                  </Chip>
                  <Chip
                    ativo={respostas[chave] === "Não"}
                    onPress={() => setRespostas((atual) => ({ ...atual, [chave]: "Não" }))}
                  >
                    Não
                  </Chip>
                </View>
              </View>
            ))}
            {critico ? (
              <Mensagem
                erro
                texto="Item crítico marcado como “Não”: ao enviar, o veículo fica bloqueado até a revisão do gestor."
              />
            ) : null}

            <Campo
              label="Hodômetro (km)"
              placeholder="Somente números inteiros"
              keyboardType="numeric"
              value={hodometro}
              onChangeText={setHodometro}
            />
            <Texto>Nível do tanque de combustível*</Texto>
            <View style={s.chips}>
              {[1,2,3,4,5,6,7,8].map((oitavo) => {
                const pct = oitavo * 12.5;
                return (
                  <Chip key={oitavo} ativo={Number(combustivelPct) === pct} onPress={() => setCombustivelPct(String(pct))}>
                    {oitavo}/8 ou {String(pct).replace(".", ",")}%
                  </Chip>
                );
              })}
            </View>
            <Texto>Estado geral do veículo*</Texto>
            <View style={s.chips}>
              {["Ruim", "Regular", "Bom"].map((estado) => (
                <Chip key={estado} ativo={respostas.estadoGeral === estado} onPress={() => setRespostas((atual) => ({ ...atual, estadoGeral: estado }))}>
                  {estado}
                </Chip>
              ))}
            </View>
            <Campo
              label="Observações"
              placeholder="Avarias, ocorrências ou detalhes"
              multiline
              value={observacoes}
              onChangeText={setObservacoes}
            />
            <Botao disabled={busy || !janelaAtual.aberta} onPress={enviar}>
              {busy ? "Enviando checklist…" : "Enviar checklist"}
            </Botao>
          </View>
        ) : null}
        <Mensagem texto={mensagem} />
        <Mensagem texto={erro} erro />
      </Card>
      <Card>
        <Titulo>Últimos 20 checklists</Titulo>
        {meusChecklists.length === 0 ? <EstadoVazio icone="checklist" texto="Nenhum checklist enviado ainda." /> : meusChecklists.map((item) => (
          <View key={item.id} style={{ gap: 2 }}>
            <View style={s.separador} />
            <Texto>{item.motivoChecklist || (item.tipo === "devolucao" ? "DEVOLUÇÃO VEÍCULO PELO CONDUTOR" : "RECEBIMENTO VEÍCULO PELO CONDUTOR")}</Texto>
            <Texto>{item.placa} · {item.criadoEm?.toDate ? formatarDataHora(item.criadoEm.toDate()) : "—"} · hodômetro {Number(item.hodometro || 0).toLocaleString("pt-BR")} km</Texto>
            <Selo>{item.status}</Selo>
          </View>
        ))}
      </Card>
    </View>
  );
}
