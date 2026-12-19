import React, { useEffect, useState } from "react";
import { Image, Pressable, Text, useWindowDimensions, View } from "react-native";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { Atalho, AvatarIniciais, Botao, Card, Icone, SecaoTitulo, Selo, Texto, s } from "../components/ui";
import { tema } from "../theme";
import { pendenciasCadastro } from "../services/cadastro";
import MapaCercas from "../components/MapaCercas";

// Tela inicial do condutor: o que importa agora, em linguagem simples —
// cadastro liberado ou pendente, próxima reserva e atalhos grandes para
// as tarefas do dia a dia.
const ATALHOS = [
  ["reservas", "calendario", "Reservar carro", "Pedir um carro do pool", true],
  ["checklist", "checklist", "Checklist do carro", "Retirada e devolução com fotos", false],
  ["abastecimento", "combustivel", "Abastecer", "Registrar com foto do hodômetro", false],
  ["documentos", "documento", "Meus documentos", "CNH, extrato e termos", false],
  ["infracoes", "infracao", "Minhas multas", "Ver multas da minha matrícula", false],
  ["solicitacoes", "solicitacao", "Solicitações", "Sinistro, manutenção e atendimentos", false],
];

function fmtDataHora(ts) {
  const d = ts?.toDate ? ts.toDate() : null;
  return d
    ? d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : "";
}

export default function InicioScreen({ db, driverId, profile, irPara, alertasPendentes = 0, abrirAlertas }) {
  const [pendencias, setPendencias] = useState(null);
  const [proxima, setProxima] = useState(null);
  const [multasAbertas, setMultasAbertas] = useState(null);

  useEffect(() => {
    let ativo = true;
    async function carregar() {
      try {
        const [condutorSnap, docsSnap, reservasSnap, multasSnap] = await Promise.all([
          getDoc(doc(db, "condutores", driverId)),
          getDocs(collection(db, "condutores", driverId, "documentos")),
          getDocs(query(collection(db, "reservas"), where("driverId", "==", driverId))),
          getDocs(query(collection(db, "fleet_operacoes"), where("tipo", "==", "modulo_multas"), where("dados.condutorId", "==", driverId))),
        ]);
        if (!ativo) return;
        setPendencias(
          pendenciasCadastro(
            condutorSnap.exists() ? condutorSnap.data() : null,
            docsSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
          )
        );
        const agora = Date.now();
        const futuras = reservasSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((r) => ["Solicitada", "Aprovada", "Em uso"].includes(r.status))
          .filter((r) => (r.fim?.toMillis ? r.fim.toMillis() : 0) >= agora)
          .sort((a, b) => (a.inicio?.toMillis?.() || 0) - (b.inicio?.toMillis?.() || 0));
        setProxima(futuras[0] || null);
        setMultasAbertas(
          multasSnap.docs.filter(
            (d) => d.data().tipo === "modulo_multas" && !["Concluída", "Cancelada"].includes(d.data().status)
          ).length
        );
      } catch (e) {
        if (ativo) setPendencias(["Não foi possível conferir seu cadastro agora. Verifique a conexão e abra o app de novo."]);
      }
    }
    carregar();
    return () => {
      ativo = false;
    };
  }, [db, driverId]);

  const { width: larguraTela } = useWindowDimensions();
  const primeiroNome = String(profile?.nome || "").trim().split(" ")[0];

  const liberado = pendencias !== null && pendencias.length === 0;
  return (
    <View style={{ gap: 14 }}>
      <MapaCercas db={db} textoPrivacidade="Sua localização atual neste aparelho. O envio para a gestão é no máximo a cada 15 minutos, só se você se deslocar." />
      <View style={{ borderRadius: 20, overflow: "hidden", backgroundColor: tema.cores.navy, ...tema.sombra }}>
        <Image
          source={require("../assets/eixo-operacao.jpg")}
          style={{ width: "100%", height: larguraTela < 360 ? 110 : 150 }}
          resizeMode="cover"
          accessibilityLabel="Fotografia da operação Eixo SP"
        />
        <View style={{ padding: 18, gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Alterar foto de perfil em Meus dados" onPress={() => irPara("meusDados")} style={{ minWidth: 56, minHeight: 56, alignItems: "center", justifyContent: "center" }}>
              <AvatarIniciais nome={profile?.nome} tamanho={56} fotoUrl={profile?.fotoUrl} />
            </Pressable>
            <Text style={{ color: tema.cores.amarelo, fontSize: 12, fontWeight: "800", letterSpacing: 1, flex: 1 }}>
              OPERAÇÃO EIXO SP
            </Text>
          </View>
          <Text style={{ color: "#ffffff", fontSize: 24, fontWeight: "800" }}>
            {primeiroNome ? `Olá, ${primeiroNome}` : "Olá"}
          </Text>
          <Text style={{ color: "#c7d2e8", fontSize: 15 }}>
            Matrícula {profile?.matricula || "—"} · o que você precisa fazer agora?
          </Text>
        </View>
      </View>

      {alertasPendentes > 0 ? (
        <Card style={{ backgroundColor: tema.cores.navy, borderColor: tema.cores.amarelo, borderWidth: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: tema.cores.amarelo, alignItems: "center", justifyContent: "center" }}>
              <Icone nome="alerta" tamanho={30} cor={tema.cores.navy} largura={2.2} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: "#ffffff", fontSize: 18, fontWeight: "800" }}>
                Chamada da equipe de Frotas
              </Text>
              <Text style={{ color: "#c7d2e8", fontSize: 15, lineHeight: 21 }}>
                Você tem {alertasPendentes} chamada(s) pendente(s) de confirmação.
              </Text>
            </View>
          </View>
          <Botao icone="alerta" onPress={abrirAlertas}>Ver chamada agora</Botao>
        </Card>
      ) : null}

      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View
            style={{
              width: 48,
              height: 48,
              borderRadius: 15,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: pendencias === null ? tema.cores.infoFundo : liberado ? tema.cores.sucessoFundo : tema.cores.atencaoFundo,
            }}
          >
            <Icone
              nome={pendencias === null ? "relogio" : liberado ? "check" : "alerta"}
              tamanho={26}
              cor={pendencias === null ? tema.cores.info : liberado ? tema.cores.sucesso : tema.cores.atencao}
            />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: tema.cores.navy, fontSize: 17, fontWeight: "800" }}>
              {pendencias === null ? "Verificando seu cadastro…" : liberado ? "Cadastro completo" : "Cadastro com pendências"}
            </Text>
            {pendencias !== null ? (
              <Selo tom={liberado ? "sucesso" : "atencao"}>
                {liberado ? "Liberado para pegar carro" : `${pendencias.length} pendência(s)`}
              </Selo>
            ) : null}
          </View>
        </View>
        {pendencias !== null && !liberado ? (
          <>
            <Texto>
              Seu cadastro tem {pendencias.length} pendência(s) e a reserva de carro fica
              bloqueada até completar: {pendencias.join("; ")}.
            </Texto>
            <Botao icone="documento" onPress={() => irPara("documentos")}>Completar meu cadastro</Botao>
          </>
        ) : null}
        {liberado ? <Texto>Você está liberado para pegar carro.</Texto> : null}
      </Card>

      {proxima ? (
        <Card style={{ borderColor: tema.cores.amarelo, borderWidth: 1.5 }}>
          <SecaoTitulo>Sua reserva</SecaoTitulo>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ width: 48, height: 48, borderRadius: 15, backgroundColor: tema.cores.amareloSuave, alignItems: "center", justifyContent: "center" }}>
              <Icone nome="veiculo" tamanho={26} cor={tema.cores.navy} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: tema.cores.navy, fontSize: 20, fontWeight: "800" }}>{proxima.placa}</Text>
              <Texto>{fmtDataHora(proxima.inicio)} até {fmtDataHora(proxima.fim)}</Texto>
              <Selo>{proxima.status}</Selo>
            </View>
          </View>
          {proxima.status === "Aprovada" ? <Texto>Faça o checklist de retirada ao pegar o carro.</Texto> : null}
          {proxima.status === "Em uso" ? <Texto>Faça o checklist de devolução ao entregar.</Texto> : null}
          <Botao
            icone={proxima.status === "Solicitada" ? "calendario" : "checklist"}
            onPress={() => irPara(proxima.status === "Solicitada" ? "reservas" : "checklist")}
          >
            {proxima.status === "Solicitada" ? "Ver minha reserva" : "Fazer checklist"}
          </Botao>
        </Card>
      ) : null}

      {multasAbertas ? (
        <Card style={{ backgroundColor: tema.cores.atencaoFundo, borderColor: "#f3d3a7" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Icone nome="infracao" tamanho={28} cor={tema.cores.atencao} />
            <Text style={{ flex: 1, color: tema.cores.texto, fontSize: 16, fontWeight: "700", lineHeight: 22 }}>
              Você tem {multasAbertas} multa(s) em processo na sua matrícula.
            </Text>
          </View>
          <Botao secundario icone="infracao" onPress={() => irPara("infracoes")}>Ver minhas multas</Botao>
        </Card>
      ) : null}

      <SecaoTitulo>Atalhos</SecaoTitulo>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {ATALHOS.map(([id, icone, titulo, descricao, destaque]) => (
          <Atalho
            key={id}
            icone={icone}
            titulo={titulo}
            descricao={descricao}
            destaque={destaque}
            onPress={() => irPara(id)}
          />
        ))}
      </View>
      <Texto>As demais funções ficam em “Mais”, na barra inferior: veículo, viagem, pneus, bases e manutenção.</Texto>
    </View>
  );
}
