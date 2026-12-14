import React, { useEffect, useRef, useState } from "react";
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
  limit,
  query,
  where,
} from "firebase/firestore";
import { Botao, Campo, Card, Chip, Mensagem, Selo, Texto, Titulo, s } from "../components/ui";
import { plateId } from "../operationSchema";
import { termoBotonDesatualizado } from "../services/cadastro";
import { salvarAlteracoesApp } from "../services/meusDados";
import {
  CATEGORIAS_VEICULO_TERMO,
  bytesParaBase64,
  gerarPdfTermoBoton,
  gerarPdfTermoVeiculo,
  normalizarCodigoIbutton,
  validarCodigoIbutton,
} from "../services/termoPdf";
import { verificarVeiculoCadastrado } from "../services/veiculoCadastrado";

const TIPOS_ASSINATURA = [
  ["caneta", "Caneta"],
  ["govbr", "gov.br"],
  ["certificado_digital", "Certificado digital"],
];
const MIME_OK = ["application/pdf", "image/jpeg", "image/png"];

function ultimoDocumento(documentos, tipo) {
  return (documentos || [])
    .filter((d) => d.tipo === tipo)
    .sort((a, b) => Number(b.criadoEmLocal || 0) - Number(a.criadoEmLocal || 0))[0];
}

function rotuloStatus(documento) {
  if (!documento) return "Pendente — ainda não enviado";
  if (documento.status === "Regular") return "Conferido Regular";
  if (documento.status === "Reprovado") return "Reprovado — envie novamente";
  return "Aguardando conferência";
}

// Termos: o condutor escolhe o modelo PREENCHIDO automaticamente com
// os dados do cadastro ou o modelo EM BRANCO para preencher à mão.
// Nos dois casos BAIXA o PDF (com logo EIXO), assina a caneta (imprime,
// assina e fotografa/escaneia) ou com assinatura gov.br/digital no PDF
// baixado, e SOBE o arquivo assinado declarando o tipo de assinatura.
// Nada de assinar com o dedo na tela (sem validade jurídica). No termo
// de veículo, quem não tem veículo físico designado dispensa a placa.
export default function TermosSection({
  db,
  driverId,
  profile,
  condutor,
  documentos,
  busy,
  enviarArquivo,
  aoAtualizarCondutor,
}) {
  const [codigo, setCodigo] = useState("");
  const [cidade, setCidade] = useState("");
  const [endereco, setEndereco] = useState("");
  const [placaBusca, setPlacaBusca] = useState("");
  const [resultados, setResultados] = useState([]);
  const [veiculo, setVeiculo] = useState(null);
  const [marca, setMarca] = useState("");
  const [modelo, setModelo] = useState("");
  const [centroCusto, setCentroCusto] = useState("");
  const [categoria, setCategoria] = useState("");
  const [assinaturaBoton, setAssinaturaBoton] = useState("");
  const [assinaturaVeiculo, setAssinaturaVeiculo] = useState("");
  const [modoBoton, setModoBoton] = useState("automatico");
  const [modoVeiculo, setModoVeiculo] = useState("automatico");
  const [semVeiculoFisico, setSemVeiculoFisico] = useState(false);
  const [gerouBoton, setGerouBoton] = useState("");
  const [gerouVeiculo, setGerouVeiculo] = useState("");
  const [ocupado, setOcupado] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const inicializado = useRef(false);

  useEffect(() => {
    if (!condutor || inicializado.current) return;
    inicializado.current = true;
    setCodigo(normalizarCodigoIbutton(condutor["Número Ibutton"]));
    setCidade(String(condutor["Município"] || ""));
    const enderecoCadastro = [condutor["Endereço"], condutor["Município"], condutor.UF]
      .map((v) => String(v || "").trim())
      .filter(Boolean)
      .join(" — ");
    setEndereco(enderecoCadastro);
    setCentroCusto(String(condutor["Centro Custo"] || ""));
    if (condutor["Placa Veículo"]) setPlacaBusca(String(condutor["Placa Veículo"]));
  }, [condutor]);

  // Busca direcionada por placa (só veículos cadastrados, máx. 8).
  useEffect(() => {
    const termo = plateId(placaBusca);
    if (termo.length < 3 || (veiculo && plateId(veiculo.placa) === termo)) {
      setResultados([]);
      return undefined;
    }
    let ativo = true;
    const timer = setTimeout(async () => {
      try {
        const snap = await getDocs(
          query(
            collection(db, "documentacao_veiculos"),
            where("placa", ">=", termo),
            where("placa", "<=", termo + "\uf8ff"),
            limit(8)
          )
        );
        let lista = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((v) => v.placa && plateId(v.placa).startsWith(termo));
        if (!lista.length || termo.length >= 7) {
          const direto = await getDoc(doc(db, "documentacao_veiculos", termo));
          if (direto.exists() && direto.data().placa && !lista.some((v) => v.id === direto.id)) {
            lista = [{ id: direto.id, ...direto.data() }, ...lista].slice(0, 8);
          }
        }
        if (ativo) setResultados(lista);
      } catch (e) {
        if (ativo) setErro("Não foi possível buscar a placa. Verifique a conexão.");
      }
    }, 400);
    return () => {
      ativo = false;
      clearTimeout(timer);
    };
  }, [db, placaBusca, veiculo]);

  const codigoAtual = normalizarCodigoIbutton(condutor?.["Número Ibutton"]);
  const docBoton = ultimoDocumento(documentos, "termo_boton");
  const docVeiculo = ultimoDocumento(documentos, "termo_veiculo");
  const termoDesatualizado = termoBotonDesatualizado(condutor, documentos);
  const dadosBase = {
    nome: condutor?.Nome || profile?.nome || "",
    rg: condutor?.RG || "",
    cpf: condutor?.CPF || "",
    matricula: condutor?.["Matrícula"] || profile?.matricula || "",
    cidade: cidade.trim(),
    data: new Date(),
    geradoEm: new Date(),
  };

  async function salvarCodigo() {
    setMensagem("");
    setErro("");
    const problema = validarCodigoIbutton(codigo);
    if (problema) {
      setErro(problema);
      return;
    }
    const novo = normalizarCodigoIbutton(codigo);
    if (novo === codigoAtual) {
      setMensagem("O código do iButton já é " + novo + ".");
      return;
    }
    setOcupado("codigo");
    try {
      // Mesmo caminho de "Meus dados": histórico imutável + selo para o
      // ADM. Trocar o código cobra novo termo assinado (pendência).
      await salvarAlteracoesApp({
        db,
        driverId,
        matricula: profile?.matricula,
        atual: condutor,
        novos: { "Número Ibutton": novo },
      });
      aoAtualizarCondutor?.({ "Número Ibutton": novo, ibuttonAlteradoEm: new Date() });
      setCodigo(novo);
      setMensagem(
        "Código do iButton atualizado para " + novo +
          ". Agora baixe o novo termo, assine e envie o arquivo assinado."
      );
    } catch (e) {
      setErro("Não foi possível salvar o código. Verifique a conexão e tente novamente.");
    } finally {
      setOcupado("");
    }
  }

  async function baixarPdf(nomeArquivo, bytes, titulo, manual = false) {
    const destino = FileSystem.cacheDirectory + nomeArquivo;
    await FileSystem.writeAsStringAsync(destino, bytesParaBase64(bytes), {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(destino, { mimeType: "application/pdf", dialogTitle: titulo });
    }
    setMensagem(
      manual
        ? "Modelo em branco baixado. Preencha todos os campos à mão, assine a caneta " +
            "(fotografe/escaneie) ou assine com gov.br/assinatura digital, depois envie o " +
            "arquivo assinado abaixo."
        : "Termo preenchido baixado. Assine a caneta (imprima, assine e fotografe/escaneie) " +
            "ou assine com gov.br/assinatura digital no PDF, depois envie o arquivo assinado abaixo."
    );
  }

  async function baixarTermoBoton() {
    setMensagem("");
    setErro("");
    if (modoBoton === "manual") {
      setOcupado("pdf-boton");
      try {
        const bytes = gerarPdfTermoBoton({ modeloManual: true, geradoEm: new Date() });
        setGerouBoton("manual");
        await baixarPdf(
          "termo-boton-modelo-em-branco.pdf",
          bytes,
          "Termo de responsabilidade do iButton (Boton) — modelo em branco",
          true
        );
      } catch (e) {
        setErro("Não foi possível gerar o termo. Tente novamente.");
      } finally {
        setOcupado("");
      }
      return;
    }
    const problema = validarCodigoIbutton(codigo);
    if (problema) {
      setErro(problema);
      return;
    }
    if (normalizarCodigoIbutton(codigo) !== codigoAtual) {
      setErro("Salve o novo código do iButton antes de baixar o termo.");
      return;
    }
    setOcupado("pdf-boton");
    try {
      const bytes = gerarPdfTermoBoton({ ...dadosBase, ibuttonCodigo: codigoAtual });
      setGerouBoton("automatico");
      await baixarPdf(
        "termo-boton-" + codigoAtual + ".pdf",
        bytes,
        "Termo de responsabilidade do iButton (Boton)"
      );
    } catch (e) {
      setErro("Não foi possível gerar o termo. Tente novamente.");
    } finally {
      setOcupado("");
    }
  }

  function selecionarVeiculo(selecionado) {
    setVeiculo(selecionado);
    setPlacaBusca(selecionado.placa || selecionado.id);
    setResultados([]);
    setMarca(String(selecionado.veiculo?.marca || selecionado.marca || ""));
    setModelo(String(selecionado.veiculo?.modelo || selecionado.modelo || ""));
    const cc = selecionado.veiculo?.centroCusto || selecionado.centroCusto;
    if (cc) setCentroCusto(String(cc));
  }

  async function baixarTermoVeiculo() {
    setMensagem("");
    setErro("");
    if (modoVeiculo === "manual") {
      setOcupado("pdf-veiculo");
      try {
        const bytes = gerarPdfTermoVeiculo({ modeloManual: true, geradoEm: new Date() });
        setGerouVeiculo("manual");
        await baixarPdf(
          "termo-veiculo-modelo-em-branco.pdf",
          bytes,
          "Termo de responsabilidade de uso e guarda de veículo — modelo em branco",
          true
        );
      } catch (e) {
        setErro("Não foi possível gerar o termo. Tente novamente.");
      } finally {
        setOcupado("");
      }
      return;
    }
    if (!categoria) {
      setErro("Escolha a categoria do veículo para o termo.");
      return;
    }
    setOcupado("pdf-veiculo");
    try {
      if (semVeiculoFisico) {
        // Sem veículo físico designado: dispensa placa/marca/modelo.
        const bytes = gerarPdfTermoVeiculo({
          ...dadosBase,
          funcao: condutor?.Cargo || "",
          endereco: endereco.trim(),
          categoriaVeiculo: categoria,
          semVeiculoFisico: true,
        });
        setGerouVeiculo("sem-veiculo");
        await baixarPdf(
          "termo-veiculo-sem-veiculo-fisico.pdf",
          bytes,
          "Termo de responsabilidade de uso e guarda de veículo"
        );
        return;
      }
      // Só carros cadastrados: reconfere a placa na base antes de gerar.
      const cadastrado = await verificarVeiculoCadastrado(db, placaBusca);
      const bytes = gerarPdfTermoVeiculo({
        ...dadosBase,
        funcao: condutor?.Cargo || "",
        endereco: endereco.trim(),
        categoriaVeiculo: categoria,
        marca: marca.trim(),
        modelo: modelo.trim(),
        placa: cadastrado.placa || cadastrado.id,
        centroCusto: centroCusto.trim(),
      });
      setGerouVeiculo("automatico");
      await baixarPdf(
        "termo-veiculo-" + plateId(cadastrado.placa || cadastrado.id) + ".pdf",
        bytes,
        "Termo de responsabilidade de uso e guarda de veículo"
      );
    } catch (e) {
      setErro(e.message || "Não foi possível gerar o termo. Tente novamente.");
    } finally {
      setOcupado("");
    }
  }

  async function enviarAssinado(tipo, arquivo, metadados) {
    await enviarArquivo(tipo, arquivo, metadados);
  }

  async function escolherAssinado(tipo, metadados) {
    setErro("");
    const resultado = await DocumentPicker.getDocumentAsync({
      type: MIME_OK,
      copyToCacheDirectory: true,
    });
    if (resultado.canceled || !resultado.assets?.[0]) return;
    const asset = resultado.assets[0];
    await enviarAssinado(
      tipo,
      {
        uri: asset.uri,
        nome: String(asset.name || tipo + "-assinado.pdf").slice(0, 200),
        mime: asset.mimeType || "application/pdf",
        tamanho: asset.size || 0,
      },
      metadados
    );
  }

  async function fotografarAssinado(tipo, metadados) {
    setErro("");
    const permissao = await ImagePicker.requestCameraPermissionsAsync();
    if (!permissao.granted) {
      setErro("Permissão de câmera negada. Ative a câmera do aplicativo nas configurações do celular.");
      return;
    }
    const resultado = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (resultado.canceled || !resultado.assets?.[0]) return;
    const asset = resultado.assets[0];
    await enviarAssinado(
      tipo,
      {
        uri: asset.uri,
        nome: tipo + "-assinado-" + Date.now() + ".jpg",
        mime: "image/jpeg",
        tamanho: asset.fileSize || 0,
      },
      metadados
    );
  }

  function blocoEnvio({ tipo, tipoAssinatura, setTipoAssinatura, metadados, validarExtra }) {
    const validar = () => {
      if (!tipoAssinatura) {
        setErro("Declare como você assinou: caneta, gov.br ou certificado digital.");
        return false;
      }
      if (validarExtra) return validarExtra();
      return true;
    };
    return (
      <View style={{ gap: 8 }}>
        <Texto>Como você assinou?</Texto>
        <View style={s.chips}>
          {TIPOS_ASSINATURA.map(([chave, rotulo]) => (
            <Chip
              key={chave}
              ativo={tipoAssinatura === chave}
              onPress={() => setTipoAssinatura(chave)}
            >
              {rotulo}
            </Chip>
          ))}
        </View>
        <View style={s.linha}>
          <View style={{ flex: 1 }}>
            <Botao
              disabled={busy !== "" || ocupado !== ""}
              onPress={() => validar() && escolherAssinado(tipo, metadados)}
            >
              {busy === tipo ? "Enviando…" : "Enviar assinado"}
            </Botao>
          </View>
          <View style={{ flex: 1 }}>
            <Botao
              secundario
              disabled={busy !== "" || ocupado !== ""}
              onPress={() => validar() && fotografarAssinado(tipo, metadados)}
            >
              Fotografar assinado
            </Botao>
          </View>
        </View>
      </View>
    );
  }

  function seletorModo(modo, setModo) {
    return (
      <View style={{ gap: 8 }}>
        <Texto>Como você quer o termo?</Texto>
        <View style={s.chips}>
          <Chip ativo={modo === "automatico"} onPress={() => setModo("automatico")}>
            Preenchido automaticamente
          </Chip>
          <Chip ativo={modo === "manual"} onPress={() => setModo("manual")}>
            Modelo em branco (preencher à mão)
          </Chip>
        </View>
        <Texto>
          {modo === "manual"
            ? "Você baixa o modelo em branco, preenche todos os campos à mão, assina e envia o arquivo assinado."
            : "O sistema preenche o termo com os dados do seu cadastro. Você só baixa, assina e envia o arquivo assinado."}
        </Texto>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <Card>
        <Titulo>Termo do iButton (Boton)</Titulo>
        <View style={s.linha}>
          <Selo>{rotuloStatus(docBoton)}</Selo>
          {docBoton?.ibuttonCodigo ? <Texto>Código do termo: {docBoton.ibuttonCodigo}</Texto> : null}
        </View>
        {termoDesatualizado.desatualizado ? (
          <Texto>
            ⚠️ Termo desatualizado: seu iButton atual é {termoDesatualizado.codigoAtual}
            {termoDesatualizado.codigoTermo
              ? " e o termo conferido é do código " + termoDesatualizado.codigoTermo
              : ""}
            . Baixe o novo termo, assine e envie — sem isso a reserva fica bloqueada.
          </Texto>
        ) : null}
        <Texto>
          Confira o código do seu iButton, baixe o termo, assine a caneta ou pelo
          gov.br/assinatura digital e envie o arquivo assinado. Se trocar o iButton, o
          sistema cobra um novo termo assinado.
        </Texto>
        {seletorModo(modoBoton, setModoBoton)}
        <Campo
          label="Código do iButton"
          placeholder="Ex.: TKUA"
          autoCapitalize="characters"
          value={codigo}
          onChangeText={(v) => setCodigo(v.toUpperCase())}
        />
        <Botao secundario disabled={ocupado !== ""} onPress={salvarCodigo}>
          {ocupado === "codigo" ? "Salvando…" : "Salvar código do iButton"}
        </Botao>
        {modoBoton === "automatico" ? (
          <Campo label="Cidade (para a data do termo)" placeholder="Ex.: São Paulo" value={cidade} onChangeText={setCidade} />
        ) : null}
        <Botao disabled={ocupado !== ""} onPress={baixarTermoBoton}>
          {ocupado === "pdf-boton"
            ? "Gerando…"
            : modoBoton === "manual"
              ? "Baixar modelo em branco (PDF)"
              : "Baixar termo preenchido (PDF)"}
        </Botao>
        {blocoEnvio({
          tipo: "termo_boton",
          tipoAssinatura: assinaturaBoton,
          setTipoAssinatura: setAssinaturaBoton,
          metadados: {
            ibuttonCodigo: codigoAtual,
            geradoPeloApp: gerouBoton === modoBoton,
            modeloManual: modoBoton === "manual",
            tipoAssinatura: assinaturaBoton,
          },
          validarExtra: () => {
            if (!codigoAtual) {
              setErro("Salve o código do seu iButton antes de enviar o termo assinado.");
              return false;
            }
            return true;
          },
        })}
      </Card>

      <Card>
        <Titulo>Termo de uso e guarda do veículo</Titulo>
        <View style={s.linha}>
          <Selo>{rotuloStatus(docVeiculo)}</Selo>
          {docVeiculo?.placa ? <Texto>Placa do termo: {docVeiculo.placa}</Texto> : null}
          {docVeiculo?.semVeiculoFisico ? <Texto>Sem veículo físico designado</Texto> : null}
          {docVeiculo?.modeloManual ? <Texto>Modelo em branco preenchido à mão</Texto> : null}
        </View>
        <Texto>
          Baixe o termo, assine a caneta ou pelo gov.br/assinatura digital e envie o arquivo
          assinado. Nem todos têm veículo físico: se esse é o seu caso, marque a opção abaixo
          e não precisa informar placa.
        </Texto>
        {seletorModo(modoVeiculo, setModoVeiculo)}
        {modoVeiculo === "automatico" ? (
          <View style={s.chips}>
            <Chip ativo={semVeiculoFisico} onPress={() => setSemVeiculoFisico(!semVeiculoFisico)}>
              {semVeiculoFisico ? "✓ " : ""}Não tenho veículo físico designado
            </Chip>
          </View>
        ) : null}
        {modoVeiculo === "automatico" && semVeiculoFisico ? (
          <Texto>
            Sem veículo físico, o termo sai com “Não se aplica — sem veículo físico designado
            no momento” nos dados do veículo. Escolha só a categoria de uso abaixo.
          </Texto>
        ) : null}
        {modoVeiculo === "automatico" && !semVeiculoFisico ? (
          <>
        <Campo
          label="Placa do veículo cadastrado"
          placeholder="Ex.: ABC1234"
          autoCapitalize="characters"
          value={placaBusca}
          onChangeText={(v) => {
            setPlacaBusca(v.toUpperCase());
            setVeiculo(null);
          }}
        />
        {resultados.length > 0 ? (
          <View style={s.chips}>
            {resultados.map((item) => (
              <Chip key={item.id} ativo={veiculo?.id === item.id} onPress={() => selecionarVeiculo(item)}>
                {item.placa}
                {item.veiculo?.modelo ? " · " + item.veiculo.modelo : ""}
              </Chip>
            ))}
          </View>
        ) : null}
        <Campo label="Marca" placeholder="Marca do veículo" value={marca} onChangeText={setMarca} />
        <Campo label="Modelo" placeholder="Modelo do veículo" value={modelo} onChangeText={setModelo} />
        <Campo label="Centro de custo" placeholder="Centro de custo" value={centroCusto} onChangeText={setCentroCusto} />
          </>
        ) : null}
        {modoVeiculo === "automatico" ? (
          <>
        <Campo
          label="Endereço residencial (para o termo)"
          placeholder="Rua, número, bairro, cidade/UF"
          value={endereco}
          onChangeText={setEndereco}
        />
        <Texto>Categoria de uso:</Texto>
        <View style={s.chips}>
          {CATEGORIAS_VEICULO_TERMO.map(([chave, rotulo]) => (
            <Chip key={chave} ativo={categoria === chave} onPress={() => setCategoria(chave)}>
              {rotulo}
            </Chip>
          ))}
        </View>
          </>
        ) : null}
        <Botao disabled={ocupado !== ""} onPress={baixarTermoVeiculo}>
          {ocupado === "pdf-veiculo"
            ? "Gerando…"
            : modoVeiculo === "manual"
              ? "Baixar modelo em branco (PDF)"
              : "Baixar termo preenchido (PDF)"}
        </Botao>
        {blocoEnvio({
          tipo: "termo_veiculo",
          tipoAssinatura: assinaturaVeiculo,
          setTipoAssinatura: setAssinaturaVeiculo,
          metadados: {
            placa:
              modoVeiculo === "manual" || semVeiculoFisico ? "" : plateId(placaBusca),
            ...(modoVeiculo === "automatico" && categoria
              ? { categoriaVeiculo: categoria }
              : {}),
            geradoPeloApp:
              modoVeiculo === "manual"
                ? gerouVeiculo === "manual"
                : semVeiculoFisico
                  ? gerouVeiculo === "sem-veiculo"
                  : gerouVeiculo === "automatico",
            modeloManual: modoVeiculo === "manual",
            semVeiculoFisico: modoVeiculo === "automatico" && semVeiculoFisico,
            tipoAssinatura: assinaturaVeiculo,
          },
          validarExtra: () => {
            if (modoVeiculo === "manual") return true;
            if (!semVeiculoFisico && plateId(placaBusca).length < 5) {
              setErro("Informe a placa do veículo do termo antes de enviar o assinado.");
              return false;
            }
            if (!categoria) {
              setErro("Escolha a categoria de uso antes de enviar o termo assinado.");
              return false;
            }
            return true;
          },
        })}
      </Card>

      <Mensagem texto={mensagem} />
      <Mensagem texto={erro} erro />
    </View>
  );
}
