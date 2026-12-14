import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { collection, onSnapshot } from "firebase/firestore";
import {
  Activity,
  Clock3,
  LocateFixed,
  MapPin,
  MapPinned,
  Maximize2,
  Minimize2,
  Pentagon,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { db } from "../services/firebase";
import { googleHybrid } from "../services/googleHybrid";
import "./MonitoramentoTempoReal.css";

// Monitoramento somente leitura das cercas já cadastradas em
// `bases_operacionais` (mesma coleção do módulo Bases Operacionais) e da
// presença dos condutores em `presenca_condutores`, alimentada pelo
// aplicativo mobile (última posição por matrícula, no máximo 1 gravação a
// cada 15 min e somente após deslocamento). Nada é gravado neste módulo.

// Presença considerada atualizada por até 30 minutos (o app grava no
// máximo a cada 15 min quando o condutor se desloca).
const PRESENCE_FRESH_MS = 30 * 60 * 1000;

const normalize = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);

// Vértices válidos da cerca, no formato [lat, lng] do Leaflet.
function fencePoints(base) {
  return (Array.isArray(base?.vertices) ? base.vertices : [])
    .filter(
      (point) =>
        Number.isFinite(point?.lat) &&
        Number.isFinite(point?.lng) &&
        point.lat >= -90 &&
        point.lat <= 90 &&
        point.lng >= -180 &&
        point.lng <= 180,
    )
    .map((point) => [point.lat, point.lng]);
}

// Uma cerca só é desenhável/monitorável com pelo menos 3 vértices distintos,
// mesmo critério exigido no cadastro e nas regras do Firestore.
function hasValidFence(base) {
  const points = fencePoints(base);
  return points.length >= 3 && new Set(points.map(([lat, lng]) => `${lat},${lng}`)).size >= 3;
}

function formatDateTime(value) {
  if (!value) return "Não informado";
  const date = value?.toDate ? value.toDate() : new Date(value);
  if (Number.isNaN(date.getTime())) return "Não informado";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function presenceDate(person) {
  const value = person?.atualizadoEm;
  if (!value) return null;
  const date = value?.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function hasValidPosition(person) {
  return (
    Number.isFinite(person?.latitude) &&
    Number.isFinite(person?.longitude) &&
    person.latitude >= -90 &&
    person.latitude <= 90 &&
    person.longitude >= -180 &&
    person.longitude <= 180
  );
}

function formatTime(date) {
  if (!date) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function KpiCard({ icon: Icon, label, value, hint, tone = "", unavailable = false }) {
  return (
    <article className={`mrt-kpi ${tone}${unavailable ? " is-unavailable" : ""}`}>
      <span className="mrt-kpi-icon"><Icon size={19} /></span>
      <span className="mrt-kpi-copy">
        <small>{label}</small>
        <strong>{value}</strong>
        <em>{hint}</em>
      </span>
    </article>
  );
}

export default function MonitoramentoTempoReal({ canEdit, onNavigate }) {
  const mapHostRef = useRef(null);
  const mapShellRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const presenceLayerRef = useRef(null);
  const tilesLoadedRef = useRef(false);
  const initialFitRef = useRef(false);

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dataError, setDataError] = useState("");
  const [mapError, setMapError] = useState("");
  const [fromCache, setFromCache] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  const [search, setSearch] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [fenceFilter, setFenceFilter] = useState("todas");
  const [selectedId, setSelectedId] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [tileNonce, setTileNonce] = useState(0);
  const [presence, setPresence] = useState([]);
  const [presenceLoaded, setPresenceLoaded] = useState(false);
  const [presenceError, setPresenceError] = useState("");
  const [mapReady, setMapReady] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Reavalia o selo atualizado/desatualizado sem nova leitura no Firestore.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  // Atualização em tempo real: mesma coleção do cadastro de bases,
  // sem duplicar cercas e sem gravar nada neste módulo.
  useEffect(() => {
    if (!canEdit) {
      setLoading(false);
      return undefined;
    }
    if (!db) {
      setLoading(false);
      setDataError("Firebase não configurado.");
      return undefined;
    }
    const unsubscribe = onSnapshot(
      collection(db, "bases_operacionais"),
      (snapshot) => {
        const next = snapshot.docs
          .map((item) => ({ ...item.data(), id: item.id }))
          .sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR"));
        setRows(next);
        setFromCache(snapshot.metadata.fromCache);
        setLastSync(new Date());
        setDataError("");
        setLoading(false);
      },
      (error) => {
        setDataError(error.message || "Não foi possível carregar as bases operacionais.");
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [canEdit, refreshNonce]);

  // Presença dos condutores: somente leitura da última posição por
  // matrícula gravada pelo aplicativo. Falha aqui não derruba as bases.
  useEffect(() => {
    if (!canEdit || !db) return undefined;
    const unsubscribe = onSnapshot(
      collection(db, "presenca_condutores"),
      (snapshot) => {
        const next = snapshot.docs
          .map((item) => ({ ...item.data(), id: item.id }))
          .filter(hasValidPosition)
          .sort(
            (a, b) =>
              (presenceDate(b)?.getTime() || 0) - (presenceDate(a)?.getTime() || 0),
          );
        setPresence(next);
        setPresenceLoaded(true);
        setPresenceError("");
      },
      (error) => {
        setPresenceLoaded(true);
        setPresenceError(error.message || "Não foi possível carregar a presença dos condutores.");
      },
    );
    return unsubscribe;
  }, [canEdit, refreshNonce]);

  // Mapa Leaflet (mesma base do módulo de Bases Operacionais).
  useEffect(() => {
    if (!canEdit || !mapHostRef.current) return undefined;
    const map = L.map(mapHostRef.current, { zoomControl: false }).setView([-22.1, -48.1], 7);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    // Camada própria da presença: limpar/redesenhar condutores nunca
    // apaga as cercas das bases, e vice-versa.
    presenceLayerRef.current = L.layerGroup().addTo(map);
    setMapReady(true);
    const resizeObserver = new ResizeObserver(() => map.invalidateSize());
    resizeObserver.observe(mapHostRef.current);
    return () => {
      resizeObserver.disconnect();
      setMapReady(false);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      presenceLayerRef.current = null;
      tilesLoadedRef.current = false;
      initialFitRef.current = false;
    };
  }, [canEdit]);

  // Google Maps Satellite Hybrid pela integração já existente.
  useEffect(() => {
    if (!canEdit || !mapRef.current || tilesLoadedRef.current) return;
    let cancelled = false;
    googleHybrid(L, mapRef.current)
      .then(() => {
        if (!cancelled) {
          tilesLoadedRef.current = true;
          setMapError("");
        }
      })
      .catch((error) => {
        if (!cancelled) setMapError(error.message || "Não foi possível carregar o mapa híbrido.");
      });
    return () => {
      cancelled = true;
    };
  }, [canEdit, tileNonce]);

  const cities = useMemo(
    () =>
      [...new Set(rows.map((base) => String(base.cidade || "").trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    [rows],
  );

  const filtered = useMemo(() => {
    const term = normalize(search);
    return rows.filter((base) => {
      if (cityFilter && String(base.cidade || "").trim() !== cityFilter) return false;
      if (fenceFilter === "com-cerca" && !hasValidFence(base)) return false;
      if (fenceFilter === "sem-cerca" && hasValidFence(base)) return false;
      if (!term) return true;
      return normalize([base.nome, base.cidade, base.bairro, base.endereco].join(" ")).includes(term);
    });
  }, [rows, search, cityFilter, fenceFilter]);

  const isFreshPresence = (person) => {
    const date = presenceDate(person);
    return Boolean(date) && now - date.getTime() <= PRESENCE_FRESH_MS;
  };
  const freshPresenceCount = presence.filter(isFreshPresence).length;

  const selected = rows.find((base) => base.id === selectedId) || null;
  const validFenceCount = useMemo(() => rows.filter(hasValidFence).length, [rows]);
  const hasActiveFilter = Boolean(search || cityFilter || fenceFilter !== "todas");

  // Se a base selecionada for excluída no cadastro, limpa a seleção.
  useEffect(() => {
    if (selectedId && !loading && !rows.some((base) => base.id === selectedId)) {
      setSelectedId(null);
    }
  }, [rows, selectedId, loading]);

  function fitBases(bases) {
    const points = bases.flatMap(fencePoints);
    if (!points.length || !mapRef.current) return false;
    mapRef.current.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 17 });
    return true;
  }

  function selectBase(base, { zoom = true } = {}) {
    setSelectedId(base.id);
    if (zoom && hasValidFence(base)) fitBases([base]);
  }

  // Desenha as cercas filtradas, com nome da base sobre o mapa.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    filtered.forEach((base) => {
      if (!hasValidFence(base)) return;
      const isSelected = base.id === selectedId;
      const polygon = L.polygon(fencePoints(base), {
        color: isSelected ? "#ffcf00" : "#38bdf8",
        weight: isSelected ? 3.5 : 2.5,
        fillColor: isSelected ? "#facc15" : "#2563eb",
        fillOpacity: isSelected ? 0.22 : 0.16,
      }).addTo(layer);
      polygon.on("click", () => selectBase(base));
      polygon.on("mouseover", () => polygon.setStyle({ weight: isSelected ? 4 : 3.5 }));
      polygon.on("mouseout", () => polygon.setStyle({ weight: isSelected ? 3.5 : 2.5 }));
      if (isSelected) polygon.bringToFront();
      L.marker(polygon.getBounds().getCenter(), {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: "mrt-map-label-wrap",
          html: `<span class="mrt-map-label${isSelected ? " is-selected" : ""}">${escapeHtml(base.nome || "Base sem nome")}</span>`,
          iconSize: [0, 0],
        }),
      }).addTo(layer);
    });
    // Enquadra todas as cercas apenas na primeira carga.
    if (!initialFitRef.current && !loading && filtered.some(hasValidFence)) {
      if (fitBases(filtered)) initialFitRef.current = true;
    }
    // selectBase/fitBases usam apenas refs e setState estáveis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, selectedId, loading]);

  // Marcadores dos condutores na camada própria de presença.
  useEffect(() => {
    const layer = presenceLayerRef.current;
    if (!layer || !mapReady) return;
    layer.clearLayers();
    presence.forEach((person) => {
      const fresh = isFreshPresence(person);
      const marker = L.circleMarker([person.latitude, person.longitude], {
        radius: 9,
        color: fresh ? "#14532d" : "#92400e",
        weight: 2,
        dashArray: fresh ? undefined : "4 3",
        fillColor: fresh ? "#22c55e" : "#f59e0b",
        fillOpacity: 0.9,
      }).addTo(layer);
      marker.bindPopup(
        `<strong>${escapeHtml(person.nome || "Condutor")}</strong><br/>` +
          `Matrícula: ${escapeHtml(person.matricula || "não informada")}<br/>` +
          `Última atualização: ${escapeHtml(formatDateTime(person.atualizadoEm))}` +
          `${fresh ? "" : " (desatualizado)"}<br/>` +
          `Precisão: ${Number.isFinite(person.precisao) ? `±${Math.round(person.precisao)} m` : "não informada"}`,
      );
      marker.bindTooltip(person.nome || person.matricula || "Condutor", {
        direction: "top",
        offset: [0, -10],
      });
    });
    // isFreshPresence depende apenas de `now`, já listado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presence, mapReady, now]);

  function focusPresence(person) {
    if (!mapRef.current || !hasValidPosition(person)) return;
    mapRef.current.flyTo([person.latitude, person.longitude], Math.max(mapRef.current.getZoom(), 15));
  }

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      window.setTimeout(() => mapRef.current?.invalidateSize(), 120);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (mapShellRef.current?.requestFullscreen) {
        await mapShellRef.current.requestFullscreen();
      } else {
        setMapError("Tela cheia não é suportada neste navegador.");
      }
    } catch {
      setMapError("Não foi possível expandir o mapa para tela cheia.");
    }
  }

  function clearFilters() {
    setSearch("");
    setCityFilter("");
    setFenceFilter("todas");
    setSelectedId(null);
  }

  function showAllBases() {
    clearFilters();
    fitBases(rows);
  }

  if (!canEdit) {
    return (
      <section className="panel mrt-restricted">
        <ShieldCheck size={30} />
        <h2>Monitoramento restrito</h2>
        <p>Este módulo é exclusivo dos administradores autorizados da EIXO SP. Entre com uma conta administrativa para acompanhar as bases e cercas geográficas.</p>
      </section>
    );
  }

  const liveLabel = dataError
    ? "Sem conexão com os dados"
    : loading
      ? "Conectando ao Firestore…"
      : fromCache
        ? "Dados do cache local"
        : "Ao vivo · Firestore";

  return (
    <section className="mrt">
      <div className="mrt-kpis" aria-label="Indicadores do monitoramento">
        <KpiCard
          icon={MapPinned}
          label="Total de bases cadastradas"
          value={loading ? "—" : rows.length}
          hint="registros em Bases Operacionais"
          tone="is-blue"
        />
        <KpiCard
          icon={Pentagon}
          label="Total de cercas geográficas"
          value={loading ? "—" : validFenceCount}
          hint="polígonos carregados no mapa"
          tone="is-sky"
        />
        <KpiCard
          icon={Activity}
          label="Bases operacionais ativas"
          value={loading ? "—" : validFenceCount}
          hint="com cerca válida no monitoramento"
          tone="is-green"
        />
        <KpiCard
          icon={Users}
          label="Condutores com presença atualizada"
          value={!presenceLoaded || presence.length === 0 ? "Indisponível" : freshPresenceCount}
          hint={
            !presenceLoaded
              ? "carregando presença do aplicativo…"
              : presence.length === 0
                ? "nenhuma presença recebida do aplicativo"
                : `de ${presence.length} com posição · atualizados há até 30 min`
          }
          tone={freshPresenceCount > 0 ? "is-green" : ""}
          unavailable={!presenceLoaded || presence.length === 0}
        />
        <KpiCard
          icon={Clock3}
          label="Última atualização dos dados"
          value={formatTime(lastSync)}
          hint="última sincronização em tempo real"
          tone="is-amber"
        />
      </div>

      {(dataError || mapError) && (
        <div className="mrt-alert" role="alert">
          <span>{dataError || mapError}</span>
          {dataError && (
            <button type="button" onClick={() => setRefreshNonce((value) => value + 1)}>
              <RefreshCw size={14} /> Tentar novamente
            </button>
          )}
          {!dataError && mapError && (
            <button type="button" onClick={() => setTileNonce((value) => value + 1)}>
              <RefreshCw size={14} /> Recarregar mapa
            </button>
          )}
        </div>
      )}

      <div className="mrt-workspace">
        <aside className="panel mrt-side">
          <div className="mrt-side-head">
            <div>
              <h3><Radar size={17} /> Bases monitoradas</h3>
              <p>{loading ? "Carregando…" : `${filtered.length} de ${rows.length} bases`}</p>
            </div>
            <button
              type="button"
              className="mrt-icon-btn"
              title="Atualizar agora"
              aria-label="Atualizar agora"
              onClick={() => setRefreshNonce((value) => value + 1)}
            >
              <RefreshCw size={16} />
            </button>
          </div>

          <label className="mrt-search">
            <Search size={16} />
            <input
              aria-label="Pesquisar base operacional"
              placeholder="Nome, cidade, bairro ou endereço"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setSelectedId(null);
              }}
            />
            {search && (
              <button type="button" aria-label="Limpar pesquisa" onClick={() => setSearch("")}>
                <X size={14} />
              </button>
            )}
          </label>

          <div className="mrt-filters">
            <label>
              <span>Cidade</span>
              <select
                value={cityFilter}
                onChange={(event) => {
                  setCityFilter(event.target.value);
                  setSelectedId(null);
                }}
              >
                <option value="">Todas as cidades</option>
                {cities.map((city) => (
                  <option key={city} value={city}>{city}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Cerca geográfica</span>
              <select
                value={fenceFilter}
                onChange={(event) => {
                  setFenceFilter(event.target.value);
                  setSelectedId(null);
                }}
              >
                <option value="todas">Todas as bases</option>
                <option value="com-cerca">Com cerca válida</option>
                <option value="sem-cerca">Sem cerca válida</option>
              </select>
            </label>
          </div>

          <div className="mrt-side-actions">
            <button type="button" className="outline-btn" onClick={() => fitBases(filtered)} disabled={!filtered.some(hasValidFence)}>
              <LocateFixed size={15} /> Enquadrar resultados
            </button>
            {hasActiveFilter && (
              <button type="button" className="outline-btn" onClick={showAllBases}>
                Ver todas
              </button>
            )}
          </div>

          <div className="mrt-list" aria-label="Lista de bases operacionais">
            {loading && <p className="mrt-empty">Carregando bases e cercas…</p>}
            {!loading && rows.length === 0 && !dataError && (
              <div className="mrt-empty">
                <MapPin size={22} />
                <p>Nenhuma base cadastrada ainda. Cadastre a primeira cerca no módulo Bases Operacionais.</p>
                {onNavigate && (
                  <button type="button" className="solid-btn" onClick={() => onNavigate("bases_operacionais")}>
                    Abrir Bases Operacionais
                  </button>
                )}
              </div>
            )}
            {!loading && rows.length > 0 && filtered.length === 0 && (
              <div className="mrt-empty">
                <p>Nenhuma base encontrada para os filtros atuais.</p>
                <button type="button" className="outline-btn" onClick={showAllBases}>Limpar filtros</button>
              </div>
            )}
            {filtered.map((base) => {
              const valid = hasValidFence(base);
              return (
                <button
                  key={base.id}
                  type="button"
                  className={`mrt-item${selectedId === base.id ? " is-active" : ""}`}
                  aria-pressed={selectedId === base.id}
                  onClick={() => selectBase(base)}
                >
                  <span className="mrt-item-main">
                    <strong>{base.nome || "Base sem nome"}</strong>
                    <small>
                      {[base.cidade, base.bairro].filter(Boolean).join(" · ") || "Localidade não informada"}
                    </small>
                  </span>
                  <span className={`mrt-badge${valid ? " is-valid" : " is-invalid"}`}>
                    {valid ? "Cerca ativa" : "Sem cerca válida"}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ marginTop: 16 }}>
            <h3 style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 4px" }}>
              <Users size={17} /> Condutores (presença)
            </h3>
            <p style={{ margin: "0 0 10px", color: "#64748b", fontSize: 13 }}>
              Última posição enviada pelo aplicativo, por matrícula. Atualizado = até 30 min.
            </p>
            {presenceError && (
              <p className="mrt-empty" role="alert">
                Presença indisponível: {presenceError}
              </p>
            )}
            {!presenceError && !presenceLoaded && <p className="mrt-empty">Carregando presença…</p>}
            {!presenceError && presenceLoaded && presence.length === 0 && (
              <p className="mrt-empty">
                Nenhum condutor enviou localização ainda. A presença aparece quando o condutor
                entra no aplicativo e autoriza a localização.
              </p>
            )}
            <div className="mrt-list" aria-label="Lista de condutores com presença">
              {presence.map((person) => {
                const fresh = isFreshPresence(person);
                return (
                  <button
                    key={person.id}
                    type="button"
                    className="mrt-item"
                    onClick={() => focusPresence(person)}
                    title="Centralizar no mapa"
                  >
                    <span className="mrt-item-main">
                      <strong>{person.nome || "Condutor"}</strong>
                      <small>
                        {person.matricula ? `Matrícula ${person.matricula} · ` : ""}
                        {formatDateTime(person.atualizadoEm)}
                        {Number.isFinite(person.precisao)
                          ? ` · ±${Math.round(person.precisao)} m`
                          : ""}
                      </small>
                    </span>
                    <span className={`mrt-badge${fresh ? " is-valid" : " is-invalid"}`}>
                      {fresh ? "Atualizado" : "Desatualizado"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        <div className="mrt-map-shell" ref={mapShellRef}>
          <div className="mrt-map" ref={mapHostRef} aria-label="Mapa híbrido com as cercas das bases operacionais" />

          <div className={`mrt-live${dataError ? " is-error" : ""}`} role="status">
            <i />
            <span>{liveLabel}</span>
            {lastSync && !dataError && <small>{formatTime(lastSync)}</small>}
          </div>

          <div className="mrt-map-tools">
            <button
              type="button"
              title="Enquadrar todas as cercas"
              aria-label="Enquadrar todas as cercas"
              onClick={() => fitBases(rows)}
              disabled={!rows.some(hasValidFence)}
            >
              <LocateFixed size={17} />
            </button>
            <button
              type="button"
              title={isFullscreen ? "Sair da tela cheia" : "Expandir mapa para tela cheia"}
              aria-label={isFullscreen ? "Sair da tela cheia" : "Expandir mapa para tela cheia"}
              onClick={toggleFullscreen}
            >
              {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
          </div>

          <div className="mrt-legend" aria-label="Legenda do mapa">
            <strong>Legenda</strong>
            <span><i className="mrt-swatch is-fence" /> Cerca operacional</span>
            <span><i className="mrt-swatch is-selected" /> Base selecionada</span>
            <span>
              <i
                className="mrt-swatch"
                style={{ border: "2px solid #14532d", background: "#22c55e", borderRadius: "50%" }}
              />{" "}
              Condutor atualizado (≤30 min)
            </span>
            <span>
              <i
                className="mrt-swatch"
                style={{ border: "2px dashed #92400e", background: "#f59e0b", borderRadius: "50%" }}
              />{" "}
              Condutor desatualizado
            </span>
          </div>

          {selected && (
            <article className="mrt-detail">
              <button
                type="button"
                className="mrt-detail-close"
                aria-label="Fechar detalhes da base"
                onClick={() => setSelectedId(null)}
              >
                <X size={15} />
              </button>
              <small>BASE SELECIONADA</small>
              <h3>{selected.nome || "Base sem nome"}</h3>
              <p>
                {[selected.endereco, selected.bairro, selected.cidade].filter(Boolean).join(" · ") ||
                  "Endereço não informado"}
              </p>
              <dl>
                <div>
                  <dt>Cerca geográfica</dt>
                  <dd>{hasValidFence(selected) ? `${fencePoints(selected).length} vértices` : "Sem cerca válida"}</dd>
                </div>
                <div>
                  <dt>Atualizada em</dt>
                  <dd>{formatDateTime(selected.atualizadoEm)}</dd>
                </div>
                <div>
                  <dt>Condutores atualizados</dt>
                  <dd>
                    {presence.length === 0
                      ? "Sem presença recebida"
                      : `${freshPresenceCount} de ${presence.length} (até 30 min)`}
                  </dd>
                </div>
              </dl>
            </article>
          )}
        </div>
      </div>
    </section>
  );
}
