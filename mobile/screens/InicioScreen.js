import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { Botao, Card, Texto, Titulo, s } from "../components/ui";
import { pendenciasCadastro } from "../services/cadastro";

// Tela inicial do condutor: o que importa agora, em linguagem simples —
// cadastro liberado ou pendente, próxima reserva e atalhos grandes para
// as tarefas do dia a dia.
const ATALHOS = [
  ["reservas", "Reservar carro", "Pedir um carro do pool"],
  ["checklist", "Checklist do carro", "Retirada e devolução com fotos"],
  ["abastecimento", "Abastecer", "Registrar com foto do hodômetro"],
  ["documentos", "Meus documentos", "CNH, extrato e termos"],
  ["infracoes", "Minhas multas", "Ver multas da minha matrícula"],
  ["solicitacoes", "Solicitações", "Sinistro, manutenção e atendimentos"],
];

function fmtDataHora(ts) {
  const d = ts?.toDate ? ts.toDate() : null;
  return d
    ? d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : "";
}

export default function InicioScreen({ db, driverId, profile, irPara }) {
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

  const primeiroNome = String(profile?.nome || "").trim().split(" ")[0];

  return (
    <View style={{ gap: 14 }}>
      <Card>
        <Titulo>{primeiroNome ? `Olá, ${primeiroNome}` : "Olá"}</Titulo>
        <Texto>Matrícula {profile?.matricula || "—"} · o que você precisa fazer agora?</Texto>
        {pendencias === null ? (
          <Texto>Verificando seu cadastro…</Texto>
        ) : pendencias.length ? (
          <>
            <Texto>
              Seu cadastro tem {pendencias.length} pendência(s) e a reserva de carro fica
              bloqueada até completar: {pendencias.join("; ")}.
            </Texto>
            <Botao onPress={() => irPara("documentos")}>Completar meu cadastro</Botao>
          </>
        ) : (
          <Texto>Cadastro completo — você está liberado para pegar carro.</Texto>
        )}
        {proxima ? (
          <>
            <View style={s.separador} />
            <Texto>
              Sua reserva: {proxima.placa} · {fmtDataHora(proxima.inicio)} até {fmtDataHora(proxima.fim)} ·{" "}
              {proxima.status}
              {proxima.status === "Aprovada" ? " — faça o checklist de retirada ao pegar o carro." : ""}
              {proxima.status === "Em uso" ? " — faça o checklist de devolução ao entregar." : ""}
            </Texto>
            <Botao secundario onPress={() => irPara(proxima.status === "Solicitada" ? "reservas" : "checklist")}>
              {proxima.status === "Solicitada" ? "Ver minha reserva" : "Fazer checklist"}
            </Botao>
          </>
        ) : null}
        {multasAbertas ? (
          <>
            <View style={s.separador} />
            <Texto>Você tem {multasAbertas} multa(s) em processo na sua matrícula.</Texto>
            <Botao secundario onPress={() => irPara("infracoes")}>Ver minhas multas</Botao>
          </>
        ) : null}
      </Card>

      <Card>
        <Titulo>Atalhos</Titulo>
        <View style={{ gap: 10 }}>
          {ATALHOS.map(([id, titulo, descricao]) => (
            <Pressable
              key={id}
              onPress={() => irPara(id)}
              accessibilityRole="button"
              accessibilityLabel={titulo}
              style={{
                borderWidth: 1,
                borderColor: "#bfdbfe",
                backgroundColor: "#eff6ff",
                borderRadius: 12,
                paddingVertical: 14,
                paddingHorizontal: 16,
              }}
            >
              <Texto>{titulo}</Texto>
              <Texto>{descricao}</Texto>
            </Pressable>
          ))}
        </View>
        <Texto>As demais funções ficam nas abas acima: veículo, viagem, pneus, bases e manutenção.</Texto>
      </Card>
    </View>
  );
}
