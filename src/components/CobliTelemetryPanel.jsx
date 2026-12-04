import { useEffect, useMemo, useState } from "react";
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { Activity, AlertTriangle, Gauge, RefreshCw, ShieldCheck } from "lucide-react";
import { db } from "../services/firebase";

const fmt = value => Number(value || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const dateFmt = value => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("pt-BR");
};

export default function CobliTelemetryPanel({ canEdit }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!db || !canEdit) {
      setEvents([]);
      setLoading(false);
      return undefined;
    }
    const eventsQuery = query(
      collection(db, "cobli_speed_events"),
      orderBy("receivedAt", "desc"),
      limit(150)
    );
    return onSnapshot(eventsQuery, snapshot => {
      setEvents(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
      setError("");
      setLoading(false);
    }, err => {
      console.error("Cobli telemetry load error", err);
      setError("Não foi possível consultar os eventos. Confira as regras do Firestore.");
      setLoading(false);
    });
  }, [canEdit]);

  const stats = useMemo(() => {
    const starts = events.filter(event => event.eventType === "alert_driven_over_speed");
    const ends = events.filter(event => event.eventType === "end_alert_driven_over_speed");
    const maxExcess = events.reduce((max, event) => Math.max(max, Number(event.excessInKmh || 0)), 0);
    const totalDuration = ends.reduce((sum, event) => sum + Number(event.durationAboveInMillis || 0), 0);
    return { starts: starts.length, ends: ends.length, maxExcess, totalDuration };
  }, [events]);

  return <section className="fleet-page">
    <div className="fleet-toolbar">
      <div>
        <span className="fleet-kicker"><Activity size={15}/> COBLI · TELEMETRIA</span>
        <h2>Eventos de excesso de velocidade</h2>
        <p>Eventos recebidos por webhook, com validação HMAC e deduplicação pelo identificador da Cobli.</p>
      </div>
      <span className="fleet-status"><ShieldCheck size={13}/> RECEPÇÃO PROTEGIDA</span>
    </div>

    <div className="fleet-metrics">
      <article><span>Alertas iniciados</span><b>{fmt(stats.starts)}</b><small>Últimos 150 eventos recebidos</small></article>
      <article><span>Alertas encerrados</span><b>{fmt(stats.ends)}</b><small>Eventos com duração final informada</small></article>
      <article><span>Maior excesso registrado</span><b>{fmt(stats.maxExcess)} km/h</b><small>Velocidade menos limite vigente</small></article>
      <article><span>Duração acumulada</span><b>{fmt(stats.totalDuration / 60000)} min</b><small>Soma dos eventos de encerramento</small></article>
    </div>

    <div className="panel fleet-table-panel">
      <div className="section-title">
        <div><h3>Histórico Cobli</h3><p>{fmt(events.length)} eventos carregados · limite de 150 registros recentes</p></div>
        <span className="fleet-pill"><RefreshCw size={12}/> Atualização automática</span>
      </div>
      {!canEdit ? <div className="document-empty"><ShieldCheck size={22}/><b>Acesso restrito</b><span>Entre com uma conta autorizada para consultar os eventos.</span></div> :
      loading ? <div className="document-empty"><Gauge size={22}/><b>Carregando telemetria…</b></div> :
      error ? <div className="fleet-pending-note"><AlertTriangle size={17}/><span>{error}</span></div> :
      events.length ? <div className="table-scroll"><table><thead><tr>
        <th>Data/hora</th><th>Placa</th><th>Condutor (ID Cobli)</th><th>Velocidade</th><th>Limite</th><th>Excesso</th><th>Duração</th><th>Evento</th>
      </tr></thead><tbody>{events.map(event => <tr key={event.id}>
        <td>{dateFmt(event.eventTime)}</td>
        <td><b>{event.licensePlate || "—"}</b></td>
        <td>{event.driverId || "Não informado"}</td>
        <td>{fmt(event.speedInKmh)} km/h</td>
        <td>{fmt(event.speedLimitInKmh)} km/h</td>
        <td><span className="fleet-pill">{fmt(event.excessInKmh)} km/h</span></td>
        <td>{event.durationAboveInMillis == null ? "Em andamento" : fmt(event.durationAboveInMillis / 60000) + " min"}</td>
        <td>{event.eventType === "alert_driven_over_speed" ? "Início" : "Encerramento"}</td>
      </tr>)}</tbody></table></div> :
      <div className="document-empty"><Gauge size={22}/><b>Nenhum evento recebido ainda</b><span>Depois de cadastrar a URL do webhook na Cobli e ativar a assinatura speed, os eventos aparecerão aqui.</span></div>}
    </div>
    <div className="fleet-pending-note"><ShieldCheck size={17}/><span><b>Importante sobre a identificação</b>O webhook fornece o driverId da Cobli, não necessariamente o nome do condutor. O vínculo com nome/matrícula será uma etapa separada de conciliação com a base de condutores.</span></div>
  </section>;
}
