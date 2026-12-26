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
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { ref, uploadBytes } from "firebase/storage";
import MapPreview from "../components/MapPreview";
import { Botao, Campo, Card, Chip, Mensagem, Texto, Titulo, s, EstadoVazio, CabecalhoTela } from "../components/ui";
import { capturarLocalizacaoExata } from "../services/presenca";
import { plateId } from "../operationSchema";

const COMBUSTIVEIS = ["Diesel", "Gasolina", "Etanol", "GNV"];

function numero(texto) {
  const valor = Number(String(texto || "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(valor) ? valor : NaN;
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

export default function AbastecimentoScreen({ db, storage, driverId, profile }) {
  const [busca, setBusca] = useState("");
  const [selecionado, setSelecionado] = useState(null);
  const [fotoUri, setFotoUri] = useState("");
  const [hodometro, setHodometro] = useState("");
  const [litros, setLitros] = useState("");
  const [precoLitro, setPrecoLitro] = useState("");
  const [combustivel, setCombustivel] = useState("Diesel");
  const [posto, setPosto] = useState("");
  const [localizacao, setLocalizacao] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [meus, setMeus] = useState([]);
  const [postos, setPostos] = useState([]);
  useEffect(() => {
    let ativo = true;
    getDocs(collection(db, "postos_combustivel"))
      .then((snap) => { if (ativo) setPostos(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); })
      .catch(() => {});
    return () => { ativo = false; };
  }, [db]);
  const precoDe = (p) => {
    const chave = { Diesel: "precoDieselS10", Gasolina: "precoGasolina", Etanol: "precoEtanol" }[combustivel] || "precoDieselS10";
    return Number(p[chave] || 0);
  };
  const postoSugerido = postos.filter((p) => precoDe(p) > 0).sort((a, b) => precoDe(a) - precoDe(b))[0];
  const mediaReal = (() => {
    const daPlaca = meus.filter((m) => selecionado && m.placaId === selecionado.id && Number(m.hodometro) > 0 && Number(m.litros) > 0)
      .sort((a, b) => Number(a.hodometro) - Number(b.hodometro));
    if (daPlaca.length < 2) return null;
    const km = Number(daPlaca[daPlaca.length - 1].hodometro) - Number(daPlaca[0].hodometro);
    const litrosTotal = daPlaca.slice(1).reduce((s, m) => s + Number(m.litros), 0);
    return km > 0 && litrosTotal > 0 ? km / litrosTotal : null;
  })();
  const autonomiaKm = Math.round((numero(litros) || 0) * (mediaReal || 10));

  const { resultados: filtrados, buscando } = useBuscaPlaca(db, busca, setErro);

  useEffect(() => {
    const cancelar = onSnapshot(
      query(collection(db, "abastecimentos_mobile"), where("driverId", "==", driverId)),
      (snap) => {
        const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        lista.sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0));
        setMeus(lista.slice(0, 20));
      },
      () => {}
    );
    return () => {
      cancelar();
    };
  }, [db, driverId]);

  const kmAtual = selecionado ? Number(selecionado.kmAtual || 0) : 0;
  const hodometroValor = numero(hodometro);
  const kmValido =
    Number.isInteger(hodometroValor) && hodometroValor > 0 && hodometroValor >= kmAtual;

  async function fotografarHodometro() {
    setErro("");
    const permissao = await ImagePicker.requestCameraPermissionsAsync();
    if (!permissao.granted) {
      setErro("Permissão de câmera negada. Ative a câmera do aplicativo nas configurações do celular.");
      return;
    }
    const resultado = await ImagePicker.launchCameraAsync({ quality: 0.6 });
    if (resultado.canceled || !resultado.assets || !resultado.assets[0]) return;
    setFotoUri(resultado.assets[0].uri);
  }

  function validarFormulario() {
    if (!selecionado) return "Selecione o veículo pela placa.";
    if (!fotoUri) return "Fotografe o hodômetro: a foto é obrigatória.";
    if (!Number.isInteger(hodometroValor) || hodometroValor <= 0) {
      return "Informe o hodômetro em km, somente números inteiros.";
    }
    if (hodometroValor < kmAtual) {
      return (
        "Hodômetro menor que o km atual do carro (" +
        kmAtual.toLocaleString("pt-BR") +
        " km). Confira a foto e o valor digitado."
      );
    }
    const litrosValor = numero(litros);
    if (!Number.isFinite(litrosValor) || litrosValor <= 0) return "Informe os litros abastecidos.";
    if (litrosValor > 1000) return "Litros acima do limite de 1.000 L. Confira o valor digitado.";
    const precoValor = numero(precoLitro);
    if (precoLitro && (!Number.isFinite(precoValor) || precoValor < 0)) {
      return "Confira o preço por litro.";
    }
    return "";
  }

  // Clique em "Registrar abastecimento": captura a localização exata
  // naquele momento e mostra o mapa para conferência antes do envio.
  async function registrar() {
    const problema = validarFormulario();
    setMensagem("");
    if (problema) {
      setErro(problema);
      return;
    }
    setErro("");
    setBusy(true);
    try {
      const local = await capturarLocalizacaoExata();
      setLocalizacao(local);
    } catch (e) {
      setErro(e.message || "Não foi possível obter a localização exata.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmarEnvio() {
    if (!localizacao) return;
    const problema = validarFormulario();
    if (problema) {
      setErro(problema);
      return;
    }
    setBusy(true);
    setErro("");
    setMensagem("");
    try {
      const placa = String(selecionado.placa).toUpperCase();
      const idPlaca = plateId(placa);
      const fotoPath = "abastecimentos/" + driverId + "/" + Date.now() + ".jpg";
      const blob = await (await fetch(fotoUri)).blob();
      await uploadBytes(ref(storage, fotoPath), blob, { contentType: "image/jpeg" });

      const litrosValor = numero(litros);
      const precoValor = precoLitro ? numero(precoLitro) : 0;
      const valorTotal = Math.round(litrosValor * precoValor * 100) / 100;
      // Referência criada antes da transação para o vínculo atômico com o
      // km atual do veículo (kmUltimoAbastecimentoId).
      const abastecimentoRef = doc(collection(db, "abastecimentos_mobile"));
      const veiculoRef = doc(db, "documentacao_veiculos", idPlaca);

      await runTransaction(db, async (tx) => {
        const veiculoSnap = await tx.get(veiculoRef);
        if (!veiculoSnap.exists()) {
          throw new Error("Veículo não cadastrado. Procure a equipe de Frotas.");
        }
        const kmRegistrado = veiculoSnap.exists() ? Number(veiculoSnap.data().kmAtual || 0) : 0;
        if (hodometroValor < kmRegistrado) {
          throw new Error(
            "Hodômetro menor que o km atual do carro (" +
              kmRegistrado.toLocaleString("pt-BR") +
              " km). O registro foi bloqueado."
          );
        }
        tx.set(abastecimentoRef, {
          driverId,
          matricula: String(profile?.matricula || ""),
          nomeCondutor: String(profile?.nome || ""),
          placa,
          placaId: idPlaca,
          hodometro: hodometroValor,
          litros: litrosValor,
          precoLitro: precoValor,
          valorTotal,
          combustivel,
          posto: posto.trim(),
          fotoHodometroPath: fotoPath,
          latitude: localizacao.latitude,
          longitude: localizacao.longitude,
          precisao: localizacao.precisao,
          status: "Aguardando conferência",
          criadoEm: serverTimestamp(),
        });
        tx.update(veiculoRef, {
          kmAtual: hodometroValor,
          kmAtualizadoEm: serverTimestamp(),
          kmOrigem: "abastecimento_mobile",
          kmUltimoAbastecimentoId: abastecimentoRef.id,
        });
      });

      setMensagem(
        "Abastecimento registrado e aguardando conferência. Km atual do carro atualizado para " +
          hodometroValor.toLocaleString("pt-BR") +
          " km."
      );
      setFotoUri("");
      setHodometro("");
      setLitros("");
      setPrecoLitro("");
      setPosto("");
      setLocalizacao(null);
      setSelecionado((atual) => (atual ? { ...atual, kmAtual: hodometroValor } : atual));
    } catch (e) {
      setErro(
        e && e.message && e.message.includes("km atual")
          ? e.message
          : "Não foi possível enviar o abastecimento. Verifique a conexão e tente novamente."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="combustivel" titulo="Abastecimento" subtitulo="Registre com foto do hodômetro e localização" />
      <Card>
        <Titulo>Registrar abastecimento</Titulo>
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
              onPress={() => {
                setSelecionado(veiculo);
                setLocalizacao(null);
              }}
            >
              {veiculo.placa}
            </Chip>
          ))}
        </View>
        {selecionado ? (
          <Texto>
            {selecionado.placa}
            {selecionado.veiculo?.modelo ? " · " + selecionado.veiculo.modelo : ""} · km atual:{" "}
            {kmAtual.toLocaleString("pt-BR")} km
          </Texto>
        ) : (
          <Texto>Selecione o veículo para ver o km atual. Não é permitido lançar km menor.</Texto>
        )}

        <Botao secundario disabled={busy} onPress={fotografarHodometro}>
          {fotoUri ? "Refazer foto do hodômetro" : "Fotografar hodômetro (obrigatório)"}
        </Botao>
        {fotoUri ? (
          <Image
            source={{ uri: fotoUri }}
            style={{ width: "100%", height: 180, borderRadius: 10 }}
            resizeMode="cover"
            accessibilityLabel="Foto do hodômetro"
          />
        ) : null}

        <Campo
          label="Hodômetro (km)"
          placeholder="Somente números inteiros"
          keyboardType="numeric"
          value={hodometro}
          onChangeText={setHodometro}
        />
        {selecionado && hodometro && !kmValido ? (
          <Mensagem
            erro
            texto={
              "Trava de km: o valor precisa ser inteiro e maior ou igual ao km atual (" +
              kmAtual.toLocaleString("pt-BR") +
              " km)."
            }
          />
        ) : null}
        <Campo
          label="Litros"
          placeholder="Ex.: 40,5"
          keyboardType="decimal-pad"
          value={litros}
          onChangeText={setLitros}
        />
        <Campo
          label="Preço por litro (R$) — opcional"
          placeholder="Ex.: 5,89"
          keyboardType="decimal-pad"
          value={precoLitro}
          onChangeText={setPrecoLitro}
        />
        {autonomiaKm > 0 ? <Texto>Com {litros} L você roda cerca de {autonomiaKm} km {mediaReal ? `(média real do veículo: ${mediaReal.toFixed(1)} km/l)` : "(estimativa 10 km/l até ter média real)"}.</Texto> : null}
        {postoSugerido ? <Texto>Posto sugerido pelo preço do dia: {postoSugerido.nome} — R$ {precoDe(postoSugerido).toFixed(2)}/L{postoSugerido.cidade ? ` (${postoSugerido.cidade})` : ""}{Number(postoSugerido.precoArla) > 0 ? ` · Arla R$ ${Number(postoSugerido.precoArla).toFixed(2)}/L` : ""}. Toque para usar.</Texto> : null}
        <Texto>Combustível</Texto>
        <View style={s.chips}>
          {COMBUSTIVEIS.map((item) => (
            <Chip key={item} ativo={combustivel === item} onPress={() => setCombustivel(item)}>
              {item}
            </Chip>
          ))}
        </View>
        <Campo
          label="Posto / fornecedor — opcional"
          placeholder="Nome do posto"
          value={posto}
          onChangeText={setPosto}
        />

        {!localizacao ? (
          <Botao disabled={busy} onPress={registrar}>
            {busy ? "Capturando localização…" : "Registrar abastecimento"}
          </Botao>
        ) : (
          <View style={{ gap: 12 }}>
            <Texto>
              Localização exata capturada ao registrar
              {localizacao.precisao != null ? " (precisão de ±" + localizacao.precisao + " m)" : ""}.
              Confira o ponto no mapa:
            </Texto>
            <MapPreview latitude={localizacao.latitude} longitude={localizacao.longitude} />
            <Botao disabled={busy} onPress={confirmarEnvio}>
              {busy ? "Enviando…" : "Confirmar e enviar"}
            </Botao>
            <Botao secundario disabled={busy} onPress={registrar}>
              Refazer localização
            </Botao>
          </View>
        )}
        <Mensagem texto={mensagem} />
        <Mensagem texto={erro} erro />
      </Card>
      <Card>
        <Titulo>Meus abastecimentos</Titulo>
        <Texto>Aqui ficam os abastecimentos registrados neste app, com o status da conferência do gestor.</Texto>
        {meus.length === 0 ? <EstadoVazio icone="combustivel" texto="Nenhum abastecimento registrado ainda." /> : meus.map((item) => (
          <View key={item.id} style={{ gap: 2 }}>
            <View style={s.separador} />
            <Texto>{item.placa} · {item.criadoEm?.toDate ? item.criadoEm.toDate().toLocaleString("pt-BR") : "—"}</Texto>
            <Texto>{Number(item.litros || 0).toLocaleString("pt-BR")} L de {item.combustivel || ""} · hodômetro {Number(item.hodometro || 0).toLocaleString("pt-BR")} km · {item.status}</Texto>
          </View>
        ))}
      </Card>
    </View>
  );
}
