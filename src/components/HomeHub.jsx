import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarCheck2,
  CarFront,
  CheckCircle2,
  ClipboardCheck,
  Fuel,
  Gauge,
  History,
  MapPin,
  BellRing,
  Radar,
  Search,
  ShieldAlert,
  Target,
  Users,
  Wrench,
} from "lucide-react";

// Central de trabalho: primeiro a rotina do dia (tarefas mais frequentes,
// em linguagem simples), depois todos os módulos por grupo. A busca aceita
// sinônimos do dia a dia (multa, CNH, pool, abastecer...) e ignora acentos.

const rotinaDoDia = [
  ["Receber uma multa", "checklist:multas", ShieldAlert, "Registrar a multa recebida, identificar o infrator e acompanhar prazos, assinaturas e desconto."],
  ["Aprovar reservas do app", "checklist:compartilhamento_veiculo_pool", CalendarCheck2, "Aprovar ou recusar reservas de carro, conferir checklists e abastecimentos enviados pelos condutores."],
  ["Ver onde a frota está", "monitoramento_tempo_real", Radar, "Mapa ao vivo com as bases, cercas geográficas e a última posição dos condutores."],
  ["Condutores e pendências", "condutores", Users, "Cadastro, CNH, documentos e quem está liberado ou bloqueado para pegar carro."],
  ["Veículos e CRLV", "checklist:veiculo", CarFront, "Cadastro dos veículos, documento (CRLV) e vencimentos."],
  ["Abastecimento", "abastecimento:paineis:painel_abastecimento", Fuel, "Quanto foi abastecido, valores, transações do cartão e média de consumo."],
  ["Auditoria — quem fez o quê", "auditoria", History, "Ver quem fez cada alteração no sistema, com o login de quem fez e quando."],
  ["Quem está no app / tocar condutor", "acessos_app", BellRing, "Ver quem está no app agora, histórico de logins e enviar uma chamada personalizada que toca no celular do condutor."],
];

const groups = [
  {
    id: "gestao",
    label: "Gestão de Frotas",
    description: "Veículos, condutores, multas e mapa — o dia a dia da frota.",
    icon: CarFront,
    tone: "blue",
    items: [
      ["Objetivos", "objetivo", Target, "Acompanhar as metas do ciclo.", "meta metas objetivo"],
      ["Equipe", "equipe", Users, "Quem trabalha no sistema e suas funções.", "equipe pessoas usuarios"],
      ["Veículos", "checklist:veiculo", CarFront, "Cadastrar veículos e cuidar do CRLV e dos vencimentos.", "veiculo carro frota crlv documento licenciamento placa"],
      ["Multas", "checklist:multas", ShieldAlert, "Receber multas, achar o infrator, coletar assinaturas e acompanhar o desconto.", "multa infracao ait nic desconto folha rh boleto pontos"],
      ["Condutores", "condutores", Users, "Cadastro dos motoristas, CNH, documentos e pendências.", "condutor motorista cnh documento cadastro matricula ibutton pontos"],
      ["Bases Operacionais EIXO", "bases_operacionais", MapPin, "Cadastrar bases e cercas geográficas no mapa.", "base bases cerca geofence mapa localizacao"],
      ["Monitoramento em Tempo Real", "monitoramento_tempo_real", Radar, "Ver no mapa onde estão bases e condutores agora.", "mapa localizacao tempo real monitoramento gps posicao"],
      ["Mapa geral", "mapa_geral", Radar, "Malha Eixo, todos os veículos Cobli ao vivo, cercas das bases e condutores — controle total da frota.", "mapa geral malha eixo rodovia trecho concessao sp-225 sp-310 cerca satelite"],
      ["Auditoria — quem fez o quê", "auditoria", History, "Consultar quem fez cada alteração, com login, data e hora.", "auditoria historico quem fez login alteracao registro trilha"],
      ["Acessos ao app", "acessos_app", BellRing, "Quem está online no app, histórico de logins e toque personalizado para o condutor.", "app acesso login online condutor toque notificacao chamada alerta celular telefone"],
    ],
  },
  {
    id: "manutencao",
    label: "Gestão de Manutenção",
    description: "Revisões programadas e consertos — nada fica parado sem registro.",
    icon: Wrench,
    tone: "amber",
    items: [
      ["Manutenção", "checklist:manutencao", Wrench, "Programar revisões, abrir ordens de serviço e acompanhar prazos.", "manutencao oficina revisao preventiva corretiva os conserto"],
      ["Checklists", "checklist:checklist", ClipboardCheck, "Inspeções dos veículos e o que precisa de atenção.", "checklist inspecao vistoria avaria"],
      ["Pneus", "checklist:pneus", Target, "Controlar pneus, trocas, sulco e pressão.", "pneu pneus troca sulco pressao rodizio"],
    ],
  },
  {
    id: "operacao",
    label: "Operação e abastecimento",
    description: "Reservas de carro e combustível — a operação de todo dia.",
    icon: Gauge,
    tone: "green",
    items: [
      ["Reservas e app do condutor", "checklist:compartilhamento_veiculo_pool", CalendarCheck2, "Aprovar reservas e conferir o que os condutores enviaram pelo app.", "reserva pool carro compartilhado checklist abastecimento solicitacao app condutor"],
      ["Abastecimento", "abastecimento:paineis:painel_abastecimento", Gauge, "Ver abastecimentos, valores, cartão combustível e média dos veículos.", "abastecimento abastecer combustivel diesel gasolina cartao ticket media consumo"],
    ],
  },
];

const exemplosBusca = ["multa", "CNH", "reserva", "abastecer", "CRLV", "mapa", "manutenção", "auditoria"];

const normalize = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function corresponde(item, busca) {
  const [name, , , description, keywords] = item;
  const texto = normalize(`${name} ${description} ${keywords || ""}`);
  return normalize(busca)
    .split(/\s+/)
    .filter(Boolean)
    .every((termo) => texto.includes(termo));
}

export default function HomeHub({ onNavigate }) {
  const [search, setSearch] = useState("");
  const searchRef = useRef(null);
  useEffect(() => {
    const handleShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);
  const [activeGroup, setActiveGroup] = useState("todos");
  const buscando = search.trim().length > 0;
  const filteredGroups = useMemo(
    () =>
      groups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) => !buscando || corresponde(item, search)),
        }))
        .filter((group) => activeGroup === "todos" || group.id === activeGroup)
        .filter((group) => !buscando || group.items.length > 0),
    [activeGroup, search, buscando],
  );
  const totalEncontrados = filteredGroups.reduce((soma, group) => soma + group.items.length, 0);

  return (
    <main className="home-dashboard">
      <section className="home-workspace-head">
        <div>
          <span className="home-section-kicker">CENTRAL DE TRABALHO</span>
          <h2>Central de operações</h2>
          <p>Acesse os módulos e as atividades da gestão de frotas em um único lugar.</p>
        </div>
        <label className="home-search">
          <Search size={18} aria-hidden="true" />
          <input
            ref={searchRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar: multa, CNH, reserva, abastecer…"
            aria-label="Buscar módulo ou tarefa"
            type="search"
          />
          <kbd>Ctrl K</kbd>
        </label>
      </section>

      {!buscando && (
        <section className="home-quick-panel" aria-label="Rotina do dia">
          <div>
            <span className="home-section-kicker">ROTINA DO DIA</span>
            <h2>Acesso rápido</h2>
          </div>
          <div className="home-quick-grid">
            {rotinaDoDia.map(([name, route, Icon, description]) => (
              <button
                key={route + name}
                type="button"
                onClick={() => onNavigate(route)}
                aria-label={`${name}. ${description}`}
              >
                <span aria-hidden="true"><Icon size={17} /></span>
                <b>{name}</b>
                <small>{description}</small>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      )}

      <nav className="home-filters" aria-label="Filtrar módulos">
        <button
          type="button"
          className={activeGroup === "todos" ? "active" : ""}
          aria-pressed={activeGroup === "todos"}
          onClick={() => setActiveGroup("todos")}
        >
          Todos os módulos
        </button>
        {groups.map((group) => (
          <button
            key={group.id}
            type="button"
            className={activeGroup === group.id ? "active" : ""}
            aria-pressed={activeGroup === group.id}
            onClick={() => setActiveGroup(group.id)}
          >
            <group.icon size={15} aria-hidden="true" />
            {group.label}
          </button>
        ))}
      </nav>

      {buscando && totalEncontrados === 0 ? (
        <section className="home-quick-panel" aria-label="Busca sem resultados">
          <div>
            <h2>Não encontrei nada para “{search.trim()}”</h2>
            <p style={{ margin: "4px 0 0", color: "var(--ux-muted)", fontSize: 11 }}>
              Tente uma destas palavras, ou limpe a busca para ver todos os módulos:
            </p>
          </div>
          <div className="home-filters" style={{ marginTop: 0 }}>
            {exemplosBusca.map((exemplo) => (
              <button key={exemplo} type="button" onClick={() => setSearch(exemplo)}>
                {exemplo}
              </button>
            ))}
            <button type="button" onClick={() => setSearch("")}>
              Limpar busca
            </button>
          </div>
        </section>
      ) : (
        <section className="home-module-grid" aria-label="Módulos">
          {filteredGroups.map((group) => (
            <article className={`home-module-section ${group.tone}`} key={group.id}>
              <div className="home-module-heading">
                <span className="home-module-icon" aria-hidden="true">
                  <group.icon size={19} />
                </span>
                <div>
                  <h3>{group.label}</h3>
                  <p>{group.description}</p>
                </div>
                <span className="home-module-count">{group.items.length} módulos</span>
              </div>
              <div className="home-module-cards">
                {group.items.map(([name, route, Icon, description]) => (
                  <button
                    className="home-module-card"
                    key={name}
                    type="button"
                    onClick={() => onNavigate(route)}
                    aria-label={`${name}. ${description}`}
                  >
                    <span className="home-card-icon" aria-hidden="true">
                      <Icon size={19} />
                    </span>
                    <span>
                      <b>{name}</b>
                      <small>{description}</small>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </article>
          ))}
        </section>
      )}

      <footer className="home-dashboard-footer">
        <span>
          <CheckCircle2 size={14} aria-hidden="true" /> Dados apresentados conforme a base carregada
        </span>
        <span>ERP DE FROTAS · EIXO SP</span>
      </footer>
    </main>
  );
}
