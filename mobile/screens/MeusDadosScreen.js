import React, { useEffect, useState } from "react";
import { Image, Pressable, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { doc, getDoc, serverTimestamp } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { AvatarIniciais, Botao, CabecalhoTela, Campo, Card, Mensagem, Texto, Titulo } from "../components/ui";
import { salvarAlteracoesApp, validarMeusDados } from "../services/meusDados";
import { tema } from "../theme";

// "Meus dados": o funcionário altera celular, e-mail, foto de perfil,
// gestor imediato e centro de custo pelo app. Cada salvamento grava o
// registro imutável da alteração (histórico) e o ADM vê na web o selo
// "Atualizado pelo app" com o de → para de cada campo.
export default function MeusDadosScreen({ db, storage, driverId, profile, aoSalvar }) {
  const [atual, setAtual] = useState(null);
  const [celular, setCelular] = useState("");
  const [email, setEmail] = useState("");
  const [gestor, setGestor] = useState("");
  const [centroCusto, setCentroCusto] = useState("");
  const [fotoUri, setFotoUri] = useState(""); // foto nova escolhida (ainda não salva)
  const [fotoAtualUrl, setFotoAtualUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  useEffect(() => {
    let ativo = true;
    getDoc(doc(db, "condutores", driverId))
      .then(async (snap) => {
        if (!ativo || !snap.exists()) return;
        const dados = snap.data();
        setAtual(dados);
        setCelular(String(dados.Telefone || ""));
        setEmail(String(dados.Email || ""));
        setGestor(String(dados["Responsável Imediato"] || ""));
        setCentroCusto(String(dados["Centro Custo"] || ""));
        if (dados.fotoPerfil?.storagePath) {
          try {
            const url = await getDownloadURL(ref(storage, dados.fotoPerfil.storagePath));
            if (ativo) setFotoAtualUrl(url);
          } catch (e) { /* sem foto exibível: fica o avatar de iniciais */ }
        }
      })
      .catch(() => { if (ativo) setErro("Não foi possível carregar seus dados. Verifique a conexão."); });
    return () => { ativo = false; };
  }, [db, storage, driverId]);

  async function escolherFoto(origem) {
    setErro("");
    const permissao = origem === "camera"
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissao.granted) {
      setErro(origem === "camera"
        ? "Permissão de câmera negada. Ative a câmera do aplicativo nas configurações do celular."
        : "Permissão de fotos negada. Ative o acesso às fotos nas configurações do celular.");
      return;
    }
    const opcoes = { quality: 0.7, allowsEditing: true, aspect: [1, 1] };
    const resultado = origem === "camera"
      ? await ImagePicker.launchCameraAsync(opcoes)
      : await ImagePicker.launchImageLibraryAsync(opcoes);
    if (resultado.canceled || !resultado.assets?.[0]) return;
    setFotoUri(resultado.assets[0].uri);
  }

  async function salvar() {
    setMensagem("");
    setErro("");
    const valores = {
      Telefone: celular,
      Email: email,
      "Responsável Imediato": gestor,
      "Centro Custo": centroCusto,
    };
    const problema = validarMeusDados(valores);
    if (problema) { setErro(problema); return; }
    setBusy(true);
    try {
      const novos = { ...valores };
      if (fotoUri) {
        // Cada foto é um arquivo novo (histórico preservado no Storage);
        // o cadastro aponta para a mais recente.
        const storagePath = "condutores/" + driverId + "/foto_perfil/" + Date.now() + ".jpg";
        const blob = await (await fetch(fotoUri)).blob();
        await uploadBytes(ref(storage, storagePath), blob, { contentType: "image/jpeg" });
        novos.fotoPerfil = { storagePath, origem: "app", atualizadoEm: serverTimestamp() };
      }
      const alteracoes = await salvarAlteracoesApp({
        db,
        driverId,
        matricula: profile?.matricula,
        atual,
        novos,
      });
      if (!alteracoes.length) {
        setMensagem("Nenhuma alteração para salvar.");
        return;
      }
      setAtual((antes) => ({ ...(antes || {}), ...novos }));
      if (fotoUri) { setFotoAtualUrl(fotoUri); setFotoUri(""); }
      setMensagem(
        "Dados atualizados: " + alteracoes.map((a) => a.rotulo.toLowerCase()).join(", ") +
        ". A alteração fica registrada e a equipe de Frotas consegue ver que foi feita pelo app."
      );
      aoSalvar?.();
    } catch (e) {
      setErro("Não foi possível salvar. Verifique a conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  const fotoExibida = fotoUri || fotoAtualUrl;

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="usuario" titulo="Meus dados" subtitulo="Celular, e-mail, foto, gestor e centro de custo" />
      <Card>
        <View style={{ alignItems: "center", gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Alterar foto de perfil"
            onPress={() => escolherFoto("galeria")}
            style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}
          >
            {fotoExibida ? (
              <Image
                source={{ uri: fotoExibida }}
                style={{ width: 104, height: 104, borderRadius: 52, borderWidth: 3, borderColor: tema.cores.amarelo }}
                resizeMode="cover"
                accessibilityLabel="Foto de perfil"
              />
            ) : (
              <AvatarIniciais nome={profile?.nome} tamanho={104} />
            )}
          </Pressable>
          <Texto>{fotoUri ? "Foto nova escolhida — toque em Salvar para confirmar." : "Toque na foto para trocar."}</Texto>
          <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
            <Botao secundario disabled={busy} onPress={() => escolherFoto("camera")}>Tirar foto</Botao>
            <Botao secundario disabled={busy} onPress={() => escolherFoto("galeria")}>Escolher da galeria</Botao>
          </View>
        </View>

        <Titulo>Dados de contato e trabalho</Titulo>
        <Campo label="Celular*" placeholder="Ex.: (11) 99999-9999" keyboardType="phone-pad" value={celular} onChangeText={setCelular} />
        <Campo label="E-mail" placeholder="Ex.: nome@empresa.com.br" keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} />
        <Campo label="Gestor imediato*" placeholder="Nome do seu gestor" value={gestor} onChangeText={setGestor} />
        <Campo label="Centro de custo" placeholder="Ex.: 1234 - Operação" value={centroCusto} onChangeText={setCentroCusto} />
        <Texto>
          Nome, matrícula, CPF, CNH e iButton são do cadastro da empresa — para corrigir
          algum deles, procure a equipe de Frotas.
        </Texto>
        <Botao icone="check" disabled={busy || !atual} onPress={salvar}>
          {busy ? "Salvando…" : "Salvar meus dados"}
        </Botao>
        <Mensagem texto={mensagem} />
        <Mensagem texto={erro} erro />
      </Card>
    </View>
  );
}
