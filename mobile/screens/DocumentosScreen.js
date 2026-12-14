import React, { useEffect, useState } from "react";
import { View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { Botao, Campo, Card, Mensagem, Texto, Titulo, s, EstadoVazio, CabecalhoTela } from "../components/ui";
import { plateId } from "../operationSchema";
import { pendenciasCadastro } from "../services/cadastro";
import { salvarAlteracoesApp } from "../services/meusDados";
import TermosSection from "./TermosSection";

// CNH e extrato seguem envio direto; os termos têm fluxo próprio
// automático (TermosSection): baixar preenchido, assinar a caneta ou
// gov.br/digital e subir assinado declarando o tipo de assinatura.
const TIPOS = [
  ["cnh", "CNH"],
  ["extrato_pontuacao", "Extrato de pontos da CNH"],
];
const MAX_BYTES = 15 * 1024 * 1024;
const MIME_OK = ["application/pdf", "image/jpeg", "image/png"];

function statusAtual(documentos, tipo) {
  const doTipo = documentos
    .filter((d) => d.tipo === tipo)
    .sort((a, b) => Number(b.criadoEmLocal || 0) - Number(a.criadoEmLocal || 0));
  return doTipo[0] ? doTipo[0].status || "Aguardando conferência" : "Pendente";
}

export default function DocumentosScreen({ db, storage, driverId, profile }) {
  const [modelos, setModelos] = useState([]);
  const [documentos, setDocumentos] = useState([]);
  const [busy, setBusy] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [placaCrlv, setPlacaCrlv] = useState("");
  const [crlvInfo, setCrlvInfo] = useState(null);
  const [condutor, setCondutor] = useState(null);
  const [celular, setCelular] = useState("");
  const [gestor, setGestor] = useState("");

  useEffect(() => {
    let ativo = true;
    getDocs(collection(db, "modelos_documentos"))
      .then((snap) => {
        if (ativo) setModelos(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
      .catch(() => {
        if (ativo) setErro("Não foi possível consultar os modelos de termos. Verifique a conexão.");
      });
    getDoc(doc(db, "condutores", driverId))
      .then((snap) => {
        if (!ativo || !snap.exists()) return;
        const dados = snap.data();
        setCondutor(dados);
        setCelular(String(dados.Telefone || ""));
        setGestor(String(dados["Responsável Imediato"] || ""));
      })
      .catch(() => {});
    const cancelar = onSnapshot(
      collection(db, "condutores", driverId, "documentos"),
      (snap) => setDocumentos(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setErro("Não foi possível consultar seus documentos. Verifique a conexão.")
    );
    return () => {
      ativo = false;
      cancelar();
    };
  }, [db, driverId]);

  async function baixarModelo(modelo) {
    setBusy("baixar-" + modelo.id);
    setMensagem("");
    setErro("");
    try {
      const url = await getDownloadURL(ref(storage, modelo.path));
      const nomeSeguro = String(modelo.nome || modelo.id + ".pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
      const destino = FileSystem.cacheDirectory + nomeSeguro;
      const baixado = await FileSystem.downloadAsync(url, destino);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(baixado.uri, {
          dialogTitle: modelo.titulo || "Termo para assinatura",
        });
      } else {
        setMensagem("Termo baixado para o aparelho: " + nomeSeguro);
      }
    } catch (e) {
      setErro("Não foi possível baixar o termo. Verifique a conexão e tente novamente.");
    } finally {
      setBusy("");
    }
  }

  async function enviarArquivo(tipo, arquivo, metadados = {}) {
    // arquivo: {uri, nome, mime, tamanho}
    if (!MIME_OK.includes(arquivo.mime)) {
      setErro("Formato não permitido. Envie PDF, JPG ou PNG.");
      return;
    }
    if (arquivo.tamanho && arquivo.tamanho >= MAX_BYTES) {
      setErro("O arquivo deve ter menos de 15 MB.");
      return;
    }
    setBusy(tipo);
    setMensagem("");
    setErro("");
    try {
      const referencia = doc(collection(db, "condutores", driverId, "documentos"));
      const path = "condutores/" + driverId + "/" + tipo + "/" + referencia.id;
      const blob = await (await fetch(arquivo.uri)).blob();
      await uploadBytes(ref(storage, path), blob, { contentType: arquivo.mime });
      await setDoc(referencia, {
        tipo,
        nome: String(arquivo.nome || "documento").slice(0, 200),
        path,
        status: "Aguardando conferência",
        origem: "mobile",
        ...metadados,
        criadoEm: serverTimestamp(),
        criadoEmLocal: Date.now(),
      });
      setMensagem("Documento enviado. Ele fica como “Aguardando conferência” até a equipe de Frotas validar.");
    } catch (e) {
      setErro("Não foi possível enviar o documento. Verifique a conexão e tente novamente.");
    } finally {
      setBusy("");
    }
  }

  async function escolherArquivo(tipo) {
    setErro("");
    const resultado = await DocumentPicker.getDocumentAsync({
      type: MIME_OK,
      copyToCacheDirectory: true,
    });
    if (resultado.canceled || !resultado.assets || !resultado.assets[0]) return;
    const asset = resultado.assets[0];
    await enviarArquivo(tipo, {
      uri: asset.uri,
      nome: String(asset.name || tipo + ".pdf").slice(0, 200),
      mime: asset.mimeType || "application/pdf",
      tamanho: asset.size || 0,
    });
  }

  async function fotografar(tipo) {
    setErro("");
    const permissao = await ImagePicker.requestCameraPermissionsAsync();
    if (!permissao.granted) {
      setErro("Permissão de câmera negada. Ative a câmera do aplicativo nas configurações do celular.");
      return;
    }
    const resultado = await ImagePicker.launchCameraAsync({ quality: 0.6 });
    if (resultado.canceled || !resultado.assets || !resultado.assets[0]) return;
    const asset = resultado.assets[0];
    await enviarArquivo(tipo, {
      uri: asset.uri,
      nome: tipo + "-" + Date.now() + ".jpg",
      mime: "image/jpeg",
      tamanho: asset.fileSize || 0,
    });
  }

  async function salvarCadastro() {
    if (celular.trim().length < 8 || celular.trim().length > 20) {
      setErro("Informe o celular com DDD (8 a 20 caracteres).");
      return;
    }
    if (gestor.trim().length < 3 || gestor.trim().length > 120) {
      setErro("Informe o nome do gestor imediato.");
      return;
    }
    setBusy("cadastro"); setMensagem(""); setErro("");
    try {
      // Mesmo caminho de "Meus dados": alteração registrada no histórico
      // e visível para o ADM como feita pelo app.
      await salvarAlteracoesApp({
        db,
        driverId,
        matricula: profile?.matricula,
        atual: condutor,
        novos: { Telefone: celular.trim(), "Responsável Imediato": gestor.trim() },
      });
      setCondutor((atual) => ({ ...(atual || {}), Telefone: celular.trim(), "Responsável Imediato": gestor.trim() }));
      setMensagem("Celular e gestor imediato salvos no seu cadastro.");
    } catch (e) {
      setErro("Não foi possível salvar. Verifique a conexão e tente novamente.");
    } finally { setBusy(""); }
  }

  async function baixarCrlv() {
    const id = plateId(placaCrlv);
    if (!id) { setErro("Informe a placa para baixar o CRLV."); return; }
    setBusy("crlv"); setMensagem(""); setErro(""); setCrlvInfo(null);
    try {
      const snap = await getDoc(doc(db, "documentacao_veiculos", id));
      const dados = snap.exists() ? snap.data() : null;
      const path = dados?.crlv?.storagePath;
      if (!path) { setErro("CRLV ainda não anexado para a placa " + id + " na versão web."); return; }
      setCrlvInfo({ placa: dados.placa || id, atualizadoEm: dados.crlv.updatedAt || "" });
      const url = await getDownloadURL(ref(storage, path));
      const destino = FileSystem.cacheDirectory + "CRLV-" + id + ".pdf";
      const download = await FileSystem.downloadAsync(url, destino);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(download.uri);
      setMensagem("CRLV da placa " + id + " baixado.");
    } catch (e) {
      setErro("Não foi possível baixar o CRLV. Verifique a placa e a conexão.");
    } finally { setBusy(""); }
  }

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="documento" titulo="Meus documentos" subtitulo="CNH, extrato de pontos e termos" />
      <Card>
        <Titulo>Cadastro obrigatório para pegar carro</Titulo>
        <Texto>
          Sem cadastro completo e anexos conferidos, a reserva fica bloqueada. Informe seu
          celular e seu gestor imediato; CPF, RG, CNH, categoria, vencimento e iButton são
          do cadastro da empresa — se faltar algum, procure a equipe de Frotas.
        </Texto>
        <Campo label="Celular*" placeholder="Ex.: (11) 99999-9999" keyboardType="phone-pad" value={celular} onChangeText={setCelular} />
        <Campo label="Gestor imediato*" placeholder="Nome do seu gestor" value={gestor} onChangeText={setGestor} />
        <Botao disabled={busy !== ""} onPress={salvarCadastro}>
          {busy === "cadastro" ? "Salvando…" : "Salvar celular e gestor"}
        </Botao>
        {condutor ? (
          pendenciasCadastro(condutor, documentos).length ? (
            <Texto>Pendências: {pendenciasCadastro(condutor, documentos).join("; ")}.</Texto>
          ) : (
            <Texto>Cadastro completo e conferido — liberado para reservar carro.</Texto>
          )
        ) : (
          <Texto>Carregando seu cadastro…</Texto>
        )}
      </Card>

      <TermosSection
        db={db}
        driverId={driverId}
        profile={profile}
        condutor={condutor}
        documentos={documentos}
        busy={busy}
        enviarArquivo={enviarArquivo}
        aoAtualizarCondutor={(campos) =>
          setCondutor((atual) => ({ ...(atual || {}), ...campos }))
        }
      />

      <Card>
        <Titulo>Modelos em branco (alternativa)</Titulo>
        <Texto>
          Se preferir, baixe o modelo em branco publicado pelo gestor, preencha, assine a
          caneta ou pelo gov.br e envie o arquivo assinado nos termos automáticos acima.
        </Texto>
        {modelos.length === 0 ? (
          <EstadoVazio icone="documento" texto="Nenhum modelo em branco publicado pelo gestor. Use os termos automáticos acima." />
        ) : (
          modelos.map((modelo) => (
            <View key={modelo.id} style={{ gap: 8 }}>
              <Texto>{modelo.titulo || modelo.nome || modelo.id}</Texto>
              <Botao
                secundario
                disabled={busy !== ""}
                onPress={() => baixarModelo(modelo)}
              >
                {busy === "baixar-" + modelo.id ? "Baixando…" : "Baixar termo"}
              </Botao>
            </View>
          ))
        )}
      </Card>

      <Card>
        <Titulo>Baixar documentos do veículo</Titulo>
        <Texto>CRLV — documento do veículo, conforme anexado pelo gestor na versão web.</Texto>
        <Campo label="Placa" placeholder="Ex.: ABC1234" autoCapitalize="characters" value={placaCrlv} onChangeText={setPlacaCrlv} />
        {crlvInfo ? <Texto>{crlvInfo.placa}{crlvInfo.atualizadoEm ? " · data de carregamento " + new Date(crlvInfo.atualizadoEm).toLocaleString("pt-BR") : ""}</Texto> : null}
        <Botao disabled={busy !== ""} onPress={baixarCrlv}>{busy === "crlv" ? "Baixando…" : "Baixar CRLV"}</Botao>
      </Card>

      <Card>
        <Titulo>Meus documentos</Titulo>
        <Texto>
          Matrícula {profile?.matricula || "—"}. Envie os documentos pendentes; a conferência é
          feita pela equipe de Frotas na versão web.
        </Texto>
        {TIPOS.map(([tipo, rotulo]) => (
          <View key={tipo} style={{ gap: 8 }}>
            <View style={s.separador} />
            <Texto>
              {rotulo}: {statusAtual(documentos, tipo)}
            </Texto>
            <View style={s.linha}>
              <View style={{ flex: 1 }}>
                <Botao disabled={busy !== ""} onPress={() => escolherArquivo(tipo)}>
                  {busy === tipo ? "Enviando…" : "Enviar arquivo"}
                </Botao>
              </View>
              <View style={{ flex: 1 }}>
                <Botao secundario disabled={busy !== ""} onPress={() => fotografar(tipo)}>
                  Fotografar
                </Botao>
              </View>
            </View>
          </View>
        ))}
        <Mensagem texto={mensagem} />
        <Mensagem texto={erro} erro />
      </Card>
    </View>
  );
}
