import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { collection, getDocs, query, where } from "firebase/firestore";
import { Card, Mensagem, Texto, Titulo, s, EstadoVazio, Selo, CabecalhoTela } from "../components/ui";

function valor(item, chaves) {
  for (const chave of chaves) {
    const v = item[chave] ?? item.dados?.[chave] ?? item.dadosOriginais?.[chave];
    if (v !== undefined && v !== null && String(v).trim() !== "") return String(v);
  }
  return "";
}

export default function InfracoesScreen({ db, driverId, profile }) {
  const [infracoes, setInfracoes] = useState([]);
  const [multas, setMultas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let ativo = true;
    const nome = String(profile?.nome || "").trim();
    // Multas do processo de gestão vinculadas à matrícula (driverId):
    // o infrator acompanha etapa, prazo e desconto no app.
    if (driverId) {
      getDocs(query(collection(db, "fleet_operacoes"), where("tipo", "==", "modulo_multas"), where("dados.condutorId", "==", driverId)))
        .then((snap) => {
          if (ativo) {
            const lista = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .filter((m) => m.tipo === "modulo_multas");
            lista.sort((a, b) => String(b.dados?.dataInfracao || "").localeCompare(String(a.dados?.dataInfracao || "")));
            setMultas(lista);
          }
        })
        .catch(() => {});
    }
    if (nome) getDocs(query(collection(db, "multas_importadas"), where("condutor", "==", nome)))
      .then((snap) => {
        if (ativo) setInfracoes(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
      .catch(() => {
        if (ativo) setErro("Não foi possível consultar suas infrações. Verifique a conexão.");
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, [db, driverId, profile]);

  const cnh = [
    ["Categoria CNH", profile?.categoriaCnh],
    ["Vencimento CNH", profile?.validadeCnh],
    ["Pontuação Ativa CNH", profile?.pontuacaoCnh],
    ["Status CNH", profile?.statusCnh],
  ].filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "");

  return (
    <View style={{ gap: 14 }}>
      <CabecalhoTela icone="infracao" titulo="Minhas infrações" subtitulo="Multas vinculadas à sua matrícula" />
      <Card>
        <Titulo>Condutor</Titulo>
        <Texto>{profile?.nome || "—"}</Texto>
        <Texto>Matrícula: {profile?.matricula || "—"}</Texto>
        {cnh.length ? (
          cnh.map(([rotulo, v]) => (
            <Texto key={rotulo}>
              {rotulo}: {String(v)}
            </Texto>
          ))
        ) : (
          <Texto>
            Dados da CNH (categoria, vencimento e pontuação) ainda não sincronizados para o app.
            Para atualizar CNH ou extrato de pontuação, use a aba Meus documentos.
          </Texto>
        )}
      </Card>

      <Card>
        <Titulo>Minhas multas (processo)</Titulo>
        <Texto>Multas vinculadas à sua matrícula {profile?.matricula || ""}, com a etapa atual do processo.</Texto>
        {multas.length === 0 ? (
          <EstadoVazio icone="infracao" texto="Nenhuma multa em processo para a sua matrícula." />
        ) : (
          multas.map((multa) => {
            const d = multa.dados || {};
            return (
              <View key={multa.id} style={{ gap: 4 }}>
                <View style={s.separador} />
                <Texto>
                  {d.placa || "Placa não informada"}
                  {d.ait ? " · AIT " + d.ait : ""}
                  {d.dataInfracao ? " · " + d.dataInfracao.split("-").reverse().join("/") : ""}
                  {d.horaInfracao ? " " + d.horaInfracao : ""}
                </Texto>
                {d.descricao || d.codigo ? <Texto>{[d.codigo, d.descricao].filter(Boolean).join(" — ")}</Texto> : null}
                <Texto>
                  {[
                    d.gravidade && "Gravidade: " + d.gravidade,
                    d.pontos !== undefined && d.pontos !== "" && "Pontos: " + d.pontos,
                    d.valor !== undefined && d.valor !== "" && "Valor: R$ " + d.valor,
                    d.prazo && "Prazo apresentação: " + String(d.prazo).split("-").reverse().join("/"),
                  ].filter(Boolean).join(" · ")}
                </Texto>
                <Selo>{multa.status || "Recebida"}</Selo>
                {d.escolhaCondutor === "recusa_nic" ? (
                  <Texto>Recusa de indicação registrada — pontos não vão para a CNH, com aceite da NIC.</Texto>
                ) : null}
                {d.descontouRH ? <Texto>Desconto em folha: {d.descontouRH}{d.competenciaDesconto ? " · competência " + d.competenciaDesconto : ""}</Texto> : null}
              </View>
            );
          })
        )}
      </Card>

      <Card>
        <Titulo>Minhas Infrações</Titulo>
        {carregando ? (
          <Texto>Consultando infrações…</Texto>
        ) : infracoes.length === 0 ? (
          <Texto>
            Nenhuma infração encontrada para o seu nome na base importada. Se você recebeu uma
            notificação, procure a equipe de Frotas — a base pode ainda não ter sido importada.
          </Texto>
        ) : (
          infracoes.map((item) => (
            <View key={item.id} style={{ gap: 4 }}>
              <View style={s.separador} />
              <Texto>
                {valor(item, ["placa", "Placa"]) || "Placa não informada"}
                {valor(item, ["dataInfracao", "Data Infração", "data"]) ? " · " + valor(item, ["dataInfracao", "Data Infração", "data"]) : ""}
              </Texto>
              {valor(item, ["codigo", "Código", "descricao", "Descrição"]) ? (
                <Texto>{valor(item, ["codigo", "Código", "descricao", "Descrição"])}</Texto>
              ) : null}
              <Texto>
                {[
                  valor(item, ["gravidade", "Gravidade"]) && "Gravidade: " + valor(item, ["gravidade", "Gravidade"]),
                  valor(item, ["pontos", "Pontos"]) && "Pontos: " + valor(item, ["pontos", "Pontos"]),
                  valor(item, ["valor", "Valor"]) && "Valor: R$ " + valor(item, ["valor", "Valor"]),
                  valor(item, ["prazo", "Prazo", "vencimento"]) && "Prazo: " + valor(item, ["prazo", "Prazo", "vencimento"]),
                  valor(item, ["status", "Status"]) && "Status: " + valor(item, ["status", "Status"]),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Texto>
            </View>
          ))
        )}
        <Mensagem texto={erro} erro />
      </Card>
    </View>
  );
}
