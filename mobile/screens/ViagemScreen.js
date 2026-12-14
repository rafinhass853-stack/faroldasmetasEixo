import React, { useEffect, useState } from "react";
import { Image, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { ref, uploadBytes } from "firebase/storage";
import { Botao, Campo, Card, Chip, Mensagem, Texto, Titulo, s, EstadoVazio, CabecalhoTela } from "../components/ui";
import { verificarVeiculoCadastrado } from "../services/veiculoCadastrado";
import { capturarLocalizacaoExata } from "../services/presenca";

const OPERACOES = ["Saída", "Retorno", "Check-in hodômetro", "SPOT check-in", "SPOT check-out"];

function placaId(placa) {
  return String(placa || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}
function formatarData(valor) {
  const data = valor && valor.toDate ? valor.toDate() : null;
  return data
    ? data.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
}

// Registro de Viagem + Check-in Hodômetro + Veículo SPOT Check-in/out.
export default function ViagemScreen({ db, storage, driverId, profile }) {
  const [operacao, setOperacao] = useState("Saída");
  const [placa, setPlaca] = useState("");
  const [hodometro, setHodometro] = useState("");
  const [usoServico, setUsoServico] = useState("Sim");
  const [destino, setDestino] = useState("");
  const [fotoUri, setFotoUri] = useState("");
  const [kmAtual, setKmAtual] = useState(null);
  const [registros, setRegistros] = useState([]);
  const [busy, setBusy] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  const fotoObrigatoria = operacao === "Check-in hodômetro";

  useEffect(() => {
    const cancelar = onSnapshot(
      query(collection(db, "registros_viagem"), where("driverId", "==", driverId)),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        lista.sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0));
        setRegistros(lista);
      },
      () => setErro("Não foi possível consultar seus registros de viagem.")
    );
    return cancelar;
  }, [db, driverId]);

  async function consultarKmAtual(textoPlaca) {
    const id = placaId(textoPlaca);
    if (id.length < 5) {
      setKmAtual(null);
      return null;
    }
    try {
      const snap = await getDoc(doc(db, "documentacao_veiculos", id));
      const km = snap.exists() ? Number(snap.data().kmAtual || 0) : null;
      setKmAtual(km);
      return km;
    } catch (e) {
      setKmAtual(null);
      return null;
    }
  }

  async function fotografar() {
    setErro("");
    const permissao = await ImagePicker.requestCameraPermissionsAsync();
    if (!permissao.granted) {
      setErro("Permissão de câmera negada. Ative a câmera do aplicativo nas configurações do celular.");
      return;
    }
    const resultado = await ImagePicker.launchCameraAsync({ quality: 0.6 });
    if (resultado.canceled || !resultado.assets?.[0]) return;
    setFotoUri(resultado.assets[0].uri);
  }

  async function registrar() {
    setMensagem("");
    setErro("");
    const id = placaId(placa);
    if (id.length < 5) {
      setErro("Informe a placa do veículo.");
      return;
    }
    const hodometroValor = Number(String(hodometro).replace(/\./g, "").replace(",", "."));
    if (!Number.isInteger(hodometroValor) || hodometroValor <= 0) {
      setErro("Informe o hodômetro em km, somente números inteiros.");
      return;
    }
    if (fotoObrigatoria && !fotoUri) {
      setErro("No check-in de hodômetro a foto é obrigatória.");
      return;
    }
    setBusy(true);
    try {
      const veiculo = await verificarVeiculoCadastrado(db, placa);
      const kmRegistrado = await consultarKmAtual(placa);
      if (kmRegistrado && hodometroValor < kmRegistrado) {
        setErro(
          "Hodômetro menor que o km atual do carro (" +
            kmRegistrado.toLocaleString("pt-BR") +
            " km). Confira o painel e tente novamente."
        );
        return;
      }
      let localizacao = { latitude: 0, longitude: 0, precisao: 0 };
      let avisoLocalizacao = "";
      try {
        localizacao = await capturarLocalizacaoExata();
      } catch (e) {
        avisoLocalizacao = " Localização não capturada (permissão/GPS indisponível).";
      }
      let fotoPath = "";
      if (fotoUri) {
        fotoPath = "viagens/" + driverId + "/" + Date.now() + ".jpg";
        const blob = await (await fetch(fotoUri)).blob();
        await uploadBytes(ref(storage, fotoPath), blob, { contentType: "image/jpeg" });
      }
      await addDoc(collection(db, "registros_viagem"), {
        driverId,
        matricula: String(profile?.matricula || ""),
        nomeCondutor: String(profile?.nome || ""),
        placa: placa.trim().toUpperCase(),
        placaId: veiculo.id,
        operacao,
        hodometro: hodometroValor,
        usoServico,
        destino: destino.trim(),
        fotoPath,
        latitude: localizacao.latitude,
        longitude: localizacao.longitude,
        precisao: localizacao.precisao,
        criadoEm: serverTimestamp(),
      });
      setMensagem("Registro de viagem enviado." + avisoLocalizacao);
      setHodometro("");
      setDestino("");
      setFotoUri("");
    } catch (e) {
      setErro(e?.message?.includes("não cadastrado") ? e.message : "Não foi possível registrar a viagem. Verifique a conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  const hodometroValor = Number(String(hodometro).replace(/\./g, "").replace(",", "."));
  const kmInvalido = kmAtual && Number.isInteger(hodometroValor) && hodometroValor > 0 && hodometroValor < kmAtual;

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="viagem" titulo="Registro de viagem" subtitulo="Check-in, hodômetro e SPOT" />
      <Card>
        <Titulo>Registro de Viagem</Titulo>
        <Texto>Selecione a operação*</Texto>
        <View style={s.chips}>
          {OPERACOES.map((opcao) => (
            <Chip key={opcao} ativo={operacao === opcao} onPress={() => setOperacao(opcao)}>
              {opcao}
            </Chip>
          ))}
        </View>
        <Campo
          label="Placa*"
          placeholder="Ex.: ABC1234"
          autoCapitalize="characters"
          value={placa}
          onChangeText={(texto) => {
            setPlaca(texto);
            consultarKmAtual(texto);
          }}
        />
        {kmAtual ? (
          <Texto>Km atual registrado do veículo: {kmAtual.toLocaleString("pt-BR")} km. Não lance km menor.</Texto>
        ) : null}
        <Campo
          label="Hodômetro (KM)*"
          placeholder="Somente números inteiros"
          keyboardType="numeric"
          value={hodometro}
          onChangeText={setHodometro}
        />
        {kmInvalido ? (
          <Mensagem erro texto={"Trava de km: valor menor que o km atual (" + kmAtual.toLocaleString("pt-BR") + " km)."} />
        ) : null}
        <Texto>Uso a serviço?*</Texto>
        <View style={s.chips}>
          {["Sim", "Não"].map((opcao) => (
            <Chip key={opcao} ativo={usoServico === opcao} onPress={() => setUsoServico(opcao)}>
              {opcao}
            </Chip>
          ))}
        </View>
        <Campo label="Destino" placeholder="Para onde você vai" value={destino} onChangeText={setDestino} />
        <Botao secundario disabled={busy} onPress={fotografar}>
          {fotoUri
            ? "Refazer foto"
            : fotoObrigatoria
              ? "Fotografar hodômetro (obrigatório)"
              : "Adicionar imagem (opcional)"}
        </Botao>
        {fotoUri ? (
          <Image source={{ uri: fotoUri }} style={{ width: "100%", height: 180, borderRadius: 12 }} resizeMode="cover" accessibilityLabel="Foto do registro de viagem" />
        ) : null}
        <Botao disabled={busy} onPress={registrar}>
          {busy ? "Registrando…" : "Registrar viagem"}
        </Botao>
        <Mensagem texto={mensagem} />
        <Mensagem texto={erro} erro />
      </Card>

      <Card>
        <Titulo>Meus últimos registros</Titulo>
        {registros.length === 0 ? (
          <EstadoVazio icone="viagem" texto="Nenhum registro de viagem ainda." />
        ) : (
          registros.slice(0, 20).map((item) => (
            <View key={item.id} style={{ gap: 4 }}>
              <View style={s.separador} />
              <Texto>
                {item.operacao} · {item.placa} · {formatarData(item.criadoEm)}
              </Texto>
              <Texto>
                Hodômetro: {Number(item.hodometro || 0).toLocaleString("pt-BR")} km
                {item.destino ? " · Destino: " + item.destino : ""}
              </Texto>
            </View>
          ))
        )}
      </Card>
    </View>
  );
}
