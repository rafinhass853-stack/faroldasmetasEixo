import React, { useState } from "react";
import { View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { Botao, Campo, Card, Chip, Mensagem, Texto, Titulo, s, CabecalhoTela } from "../components/ui";
import { verificarVeiculoCadastrado } from "../services/veiculoCadastrado";

const TIPOS = ["CRLV", "Tacógrafo", "Fumaça preta", "Seguro", "Outros"];
const MAX_BYTES = 15 * 1024 * 1024;
const MIME_OK = ["application/pdf", "image/jpeg", "image/png"];

function placaId(placa) {
  return String(placa || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// Carregar Documentos do Veículo + Baixar CRLV.
export default function DocumentosVeiculoScreen({ db, storage, driverId, profile }) {
  const [placa, setPlaca] = useState("");
  const [tipoDocumento, setTipoDocumento] = useState("CRLV");
  const [tipoLivre, setTipoLivre] = useState("");
  const [arquivo, setArquivo] = useState(null);
  const [crlvInfo, setCrlvInfo] = useState(null);
  const [busy, setBusy] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  async function escolherArquivo() {
    setErro("");
    const resultado = await DocumentPicker.getDocumentAsync({
      type: MIME_OK,
      copyToCacheDirectory: true,
    });
    if (resultado.canceled || !resultado.assets?.[0]) return;
    const asset = resultado.assets[0];
    if (asset.size && asset.size >= MAX_BYTES) {
      setErro("Arquivo muito grande. Envie PDF, JPG ou PNG com menos de 15 MB.");
      return;
    }
    setArquivo({ uri: asset.uri, nome: asset.name || "documento", mime: asset.mimeType || "application/pdf" });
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
    setArquivo({ uri: resultado.assets[0].uri, nome: "foto-documento.jpg", mime: "image/jpeg" });
  }

  async function enviar() {
    setMensagem("");
    setErro("");
    if (placaId(placa).length < 5) {
      setErro("Informe a placa do veículo.");
      return;
    }
    if (!arquivo) {
      setErro("Selecione um arquivo ou fotografe o documento.");
      return;
    }
    const tipoFinal = tipoDocumento === "Outros" && tipoLivre.trim() ? tipoLivre.trim() : tipoDocumento;
    setBusy("enviar");
    try {
      const veiculo = await verificarVeiculoCadastrado(db, placa);
      const referencia = doc(collection(db, "documentos_veiculo_mobile"));
      const path = "veiculos-mobile/" + driverId + "/" + referencia.id;
      const blob = await (await fetch(arquivo.uri)).blob();
      await uploadBytes(ref(storage, path), blob, { contentType: arquivo.mime });
      await setDoc(referencia, {
        driverId,
        matricula: String(profile?.matricula || ""),
        nomeCondutor: String(profile?.nome || ""),
        placa: placa.trim().toUpperCase(),
        placaId: veiculo.id,
        tipoDocumento: tipoFinal,
        nome: arquivo.nome,
        path,
        status: "Aguardando conferência",
        criadoEm: serverTimestamp(),
        criadoEmLocal: Date.now(),
      });
      setMensagem("Documento do veículo enviado. Ele fica como “Aguardando conferência” até a equipe de Frotas validar.");
      setArquivo(null);
    } catch (e) {
      setErro(e?.message?.includes("não cadastrado") ? e.message : "Não foi possível enviar o documento. Verifique a conexão e tente novamente.");
    } finally {
      setBusy("");
    }
  }

  async function baixarCrlv() {
    setMensagem("");
    setErro("");
    setCrlvInfo(null);
    const id = placaId(placa);
    if (id.length < 5) {
      setErro("Informe a placa para baixar o CRLV.");
      return;
    }
    setBusy("crlv");
    try {
      const snap = await getDoc(doc(db, "documentacao_veiculos", id));
      const dados = snap.exists() ? snap.data() : {}; const crlv = dados.crlv || (dados.crlvStoragePath ? { storagePath: dados.crlvStoragePath, updatedAt: dados.crlvAtualizadoEm } : null);
      if (!crlv?.storagePath) {
        setErro("CRLV ainda não anexado para esta placa na versão web. Avise a equipe de Frotas.");
        return;
      }
      setCrlvInfo({
        placa: dados.placa || dados.Placa || id,
        carregadoEm: crlv.updatedAt
          ? new Date(crlv.updatedAt).toLocaleString("pt-BR")
          : "",
      });
      const url = await getDownloadURL(ref(storage, crlv.storagePath));
      const destino = FileSystem.cacheDirectory + "CRLV-" + id + ".pdf";
      const download = await FileSystem.downloadAsync(url, destino);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(download.uri);
      } else {
        setMensagem("CRLV baixado para o aparelho.");
      }
    } catch (e) {
      setErro("Não foi possível baixar o CRLV. Verifique a placa e a conexão.");
    } finally {
      setBusy("");
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="escudo" titulo="Docs do veículo" subtitulo="CRLV e documentos do carro" />
      <Card>
        <Titulo>Carrega Documentos</Titulo>
        <Campo label="Placa do veículo*" placeholder="Ex.: ABC1234" autoCapitalize="characters" value={placa} onChangeText={setPlaca} />
        <Texto>Tipo Documento*</Texto>
        <View style={s.chips}>
          {TIPOS.map((tipo) => (
            <Chip key={tipo} ativo={tipoDocumento === tipo} onPress={() => setTipoDocumento(tipo)}>
              {tipo}
            </Chip>
          ))}
        </View>
        {tipoDocumento === "Outros" ? (
          <Campo label="Qual documento?" placeholder="Descreva o tipo" value={tipoLivre} onChangeText={setTipoLivre} />
        ) : null}
        <Texto>Anexos (PDF, JPG ou PNG até 15 MB)</Texto>
        <Botao secundario disabled={busy !== ""} onPress={escolherArquivo}>
          Selecionar arquivos
        </Botao>
        <Botao secundario disabled={busy !== ""} onPress={fotografar}>
          Fotografar documento
        </Botao>
        <Texto>{arquivo ? "Selecionado: " + arquivo.nome : "Nenhum arquivo selecionado."}</Texto>
        <Botao disabled={busy !== ""} onPress={enviar}>
          {busy === "enviar" ? "Enviando…" : "Enviar"}
        </Botao>
        <Mensagem texto={mensagem} />
        <Mensagem texto={erro} erro />
      </Card>

      <Card>
        <Titulo>Baixar Documentos do Veículo</Titulo>
        <Texto>Documento: CRLV — DOCUMENTO VEÍCULO</Texto>
        {crlvInfo ? (
          <Texto>
            Placa {crlvInfo.placa}
            {crlvInfo.carregadoEm ? " · Data de Carregamento: " + crlvInfo.carregadoEm : ""}
          </Texto>
        ) : null}
        <Botao disabled={busy !== ""} onPress={baixarCrlv}>
          {busy === "crlv" ? "Baixando CRLV…" : "Baixar CRLV da placa acima"}
        </Botao>
      </Card>
    </View>
  );
}
