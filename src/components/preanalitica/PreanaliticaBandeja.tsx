"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ControlCard } from "@/components/ui/ControlCard";
import { ResponsableSelector } from "@/components/preanalitica/ResponsableSelector";
import { FiltroCadeteBubbles, type CadeteBubble } from "@/components/preanalitica/FiltroCadeteBubbles";
import { BolsasCadete } from "@/components/preanalitica/BolsasCadete";
import { toast } from "@/components/ui/ToastNotification";
import { todayISO } from "@/lib/utils/dates";
import { leerRespGuardado, guardarResp } from "@/lib/preanalitica/responsableLocal";
import { esVeterinariaUrgente } from "@/lib/preanalitica/veterinariasUrgentes";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

// Etapa de cada ficha según los datos (no depende de qué pestaña se mire).
type EtapaDato = "c1" | "c2";
// Pestaña elegida: las dos de siempre, más "ambos" (misma persona hace
// Control 1 y Control 2 de una, ej. llegaron todos los cadetes juntos).
// Usa el mismo pool que "Control 1" — ahí es donde arrancan las fichas.
type EtapaTab = EtapaDato | "ambos";

// Urgente por el flag del retiro/etiqueta, o porque es una de las
// veterinarias que Dirección pidió tratar siempre como prioritarias.
const esUrgente = (c: AnyRecord) =>
  c.urgente || c.retiro?.urgente || esVeterinariaUrgente(c.retiro?.codigo_original ?? c.retiro?.veterinaria?.codigo);

// Etapa de cada control, derivada de control_1/control_2 (sin estados nuevos).
//   c1 → todavía no tiene el Control 1 en OK
//   c2 → Control 1 en OK, falta el Control 2
function etapaDe(c: AnyRecord): EtapaDato {
  return c.control_1 === "ok" ? "c2" : "c1";
}

// "¿Quién controló?" (Control 1 y Control 2): con cada persona de
// preanalítica teniendo su propia cuenta (1 tablet = 1 persona), el
// responsable de la etapa que se está marcando se toma directo del login —
// ver ControlCard (usuarioNombre / esCuentaFija). Ya no hace falta elegir
// nombre ficha por ficha, ni fijar de antemano "hoy son estos 2" para
// Control 1: da igual cuánta gente ayude, cada una queda su propia marca.
//
// El botón de abajo ("aplicar en lote") y el selector manual de
// ResponsableSelector quedan como respaldo para cuando quien mira la ficha
// NO es una cuenta fija (ej. Dirección corrigiendo un caso puntual) o para
// corregir registros viejos en banda.

export function PreanaliticaBandeja({ controles, usuarioId, usuarioNombre }: { controles: AnyRecord[]; usuarioId: string; usuarioNombre?: string }) {
  const router = useRouter();
  const [etapa, setEtapa] = useState<EtapaTab>("c1");
  // qCadeteId identifica por id (no por nombre): hay cadetes distintos con
  // el mismo nombre (ej. dos "Franco"), y filtrar por nombre los mezclaba a
  // los dos. El buscador de veterinaria/código se combina con el cadete
  // elegido (acumulativos): el texto queda siempre visible, así nunca se
  // "pierde" un filtro al aplicar el otro.
  const [qCadeteId, setQCadeteId] = useState("");
  const [qVete, setQVete] = useState("");

  // Responsables de Control 1 (lote, para todo el día). Arranca vacío en el
  // render del servidor y se completa apenas monta (localStorage no existe
  // en el servidor) con lo último aplicado desde esta cuenta, solo para no
  // tener que re-tipear los mismos 2 nombres cada vez que se entra.
  const [respC1, setRespC1] = useState<string | null>(null);
  useEffect(() => { setRespC1(leerRespGuardado("c1", usuarioId)); }, [usuarioId]);
  const [aplicandoC1, setAplicandoC1] = useState(false);

  // Refresco automático: sin esto, cuando Control 1 termina una ficha no
  // aparece en Control 2 hasta que alguien recargue a mano (F5) o toque
  // "Actualizar". router.refresh() vuelve a pedir los datos frescos del
  // servidor sin perder el estado de esta pantalla (filtros, selección, etc).
  useEffect(() => {
    const id = setInterval(() => router.refresh(), 15000);
    return () => clearInterval(id);
  }, [router]);

  async function aplicarResponsableC1() {
    if (!(respC1 ?? "").trim()) { toast("error", "Marcá quién controla en Control 1"); return; }
    setAplicandoC1(true);
    const res = await fetch("/api/preanalitica/responsable-masivo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ responsable: respC1 }),
    });
    const json = await res.json().catch(() => ({}));
    setAplicandoC1(false);
    if (!res.ok) { toast("error", json.error ?? "No se pudo aplicar"); return; }
    toast("success", `Aplicado a ${json.actualizados ?? 0} ficha(s) de Control 1 — se va a repetir solo en lo que entre durante el día ✓`);
    router.refresh();
  }

  function cambiarRespC1(v: string | null) {
    setRespC1(v);
    guardarResp("c1", usuarioId, v);
  }

  // En la bandeja solo se trabajan los pendientes; los observados tienen su
  // propia pantalla. Se reparten en dos solapas según la etapa del control.
  const pendientes = useMemo(() => controles.filter((c) => c.estado === "pendiente"), [controles]);
  const c1Count = useMemo(() => pendientes.filter((c) => etapaDe(c) === "c1").length, [pendientes]);
  const c2Count = useMemo(() => pendientes.filter((c) => etapaDe(c) === "c2").length, [pendientes]);

  // Base de la etapa actual, antes de aplicar los buscadores — de acá sale
  // la lista de cadetes disponibles para las burbujas (siempre los que
  // tienen algo pendiente ahora, sin repetidos, orden alfabético).
  // "ambos" mira el mismo pool que Control 1 (ahí arrancan las fichas); la
  // ficha misma decide con qué botones trabajar según la pestaña.
  const baseEtapa = useMemo(
    () => pendientes.filter((c) => etapaDe(c) === (etapa === "ambos" ? "c1" : etapa)),
    [pendientes, etapa]
  );
  // Lista de cadetes (burbujas), deduplicada por id — no por nombre, porque
  // dos cadetes distintos pueden llamarse igual (ver nota de arriba).
  const cadetesDisponibles = useMemo(() => {
    const porId = new Map<string, CadeteBubble>();
    for (const c of baseEtapa) {
      const id = c.retiro?.personal_id;
      const nombre = c.retiro?.personal?.nombre;
      if (id && nombre && !porId.has(id)) {
        porId.set(id, { id, nombre, zona: c.retiro?.personal?.zona?.nombre ?? null });
      }
    }
    return Array.from(porId.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [baseEtapa]);
  const cadeteSeleccionado = cadetesDisponibles.find((p) => p.id === qCadeteId);

  // Lo que falta marcar del cadete elegido en la burbuja (ignora el buscador
  // de veterinaria: aunque esté acotando la vista, la alerta de abajo
  // necesita ver TODO lo pendiente de ese cadete para no tapar un caso).
  const pendientesCadete = useMemo(() => {
    if (!qCadeteId) return [];
    return baseEtapa.filter((c) => c.retiro?.personal_id === qCadeteId);
  }, [baseEtapa, qCadeteId]);

  const filtrados = useMemo(() => {
    const qv = qVete.trim().toLowerCase();
    const base = baseEtapa;
    if (!qCadeteId && !qv) return base;
    return base.filter((c) => {
      const r = c.retiro ?? {};
      const okCadete = !qCadeteId || r.personal_id === qCadeteId;
      const etiquetas = Array.isArray(c.etiquetas) ? c.etiquetas : [];
      const okVete = !qv || [r.veterinaria_texto_original, r.codigo_original, ...etiquetas]
        .some((v) => String(v ?? "").toLowerCase().includes(qv));
      return okCadete && okVete;
    });
  }, [baseEtapa, qCadeteId, qVete]);

  // Lista única, siempre con lo urgente primero (sort estable: entre
  // urgentes, o entre no urgentes, se mantiene el orden que ya traían).
  // Antes había que elegir "Urgentes primero" entre varios modos de orden;
  // ahora es lo único que hay, así que se aplica siempre.
  const planos = useMemo(() => {
    return [...filtrados].sort((a, b) => Number(esUrgente(b)) - Number(esUrgente(a)));
  }, [filtrados]);

  return (
    <div className="space-y-4">
      {/* Solapas por etapa: primero Control 1, después Control 2 */}
      <div className="flex gap-2 items-center">
        {([
          { id: "c1" as EtapaTab, label: "Control 1", icon: "ti-clipboard-list", count: c1Count },
          { id: "c2" as EtapaTab, label: "Control 2", icon: "ti-clipboard-check", count: c2Count },
          // Mismo pool que Control 1: es para cuando la misma persona hace
          // los dos controles de una (ej. llegaron todos los cadetes juntos).
          { id: "ambos" as EtapaTab, label: "Control 1 y 2", icon: "ti-stack-2", count: c1Count },
        ]).map((t) => (
          <button key={t.id} onClick={() => setEtapa(t.id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-[10px] border text-[13px] font-semibold transition-all ${etapa === t.id ? "bg-g800 text-white border-g800 shadow-sm" : "bg-white text-gy600 border-gy200 hover:border-g400 hover:text-g700"}`}>
            <i className={`ti ${t.icon} text-[16px]`} />
            {t.label}
            <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${etapa === t.id ? "bg-white/20 text-white" : "bg-gy100 text-gy600"}`}>{t.count}</span>
          </button>
        ))}
        {/* Refresco de un toque: trae los pendientes frescos del servidor. */}
        <button onClick={() => router.refresh()} title="Actualizar la bandeja"
          className="ml-auto flex items-center gap-1.5 px-3 py-2 rounded-[10px] border border-gy200 bg-white text-gy600 text-[12px] font-medium hover:border-g400 hover:text-g700">
          <i className="ti ti-refresh text-[15px]" /> Actualizar
        </button>
      </div>

      {/* Solo Control 1: 2 personas fijas para todo el día, aplicado en lote
          a lo pendiente + heredado automáticamente por lo que vaya entrando. */}
      {etapa === "c1" && (
        <div className="bg-g50/60 border border-g700/20 rounded-[12px] p-3.5 space-y-2.5">
          <div className="flex items-center gap-2">
            <i className="ti ti-users text-g700 text-[15px]" />
            <span className="text-[13px] font-semibold text-g800">¿Quiénes controlan en Control 1 hoy?</span>
            <span className="text-[11px] text-gy500">se aplica a toda la bandeja y se repite solo en lo que vaya entrando</span>
          </div>
          <ResponsableSelector value={respC1} onChange={cambiarRespC1} />
          <button type="button" onClick={aplicarResponsableC1} disabled={aplicandoC1}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-g800 text-white text-[12px] font-semibold rounded-[8px] hover:bg-g700 disabled:opacity-50">
            {aplicandoC1
              ? <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
              : <i className="ti ti-users-group text-[14px]" />}
            Aplicar a Control 1
          </button>
        </div>
      )}

      {/* Burbujas de cadetes: un toque filtra por ese cadete (tocar de nuevo
          lo saca), sin tener que escribir ni mover nada — todos a la vista,
          se acomodan en varias filas en vez de haber que scrollear. */}
      <FiltroCadeteBubbles personal={cadetesDisponibles} activo={qCadeteId} onSelect={setQCadeteId} />

      {/* Bolsas: carga rápida acá, al lado de la burbuja del cadete elegido —
          la tabla de arriba de toda la página quedaba lejos y no se usaba. */}
      {cadeteSeleccionado && (
        <BolsasCadete personalId={cadeteSeleccionado.id} nombre={cadeteSeleccionado.nombre} fecha={todayISO()} />
      )}

      {/* Alerta: mientras se está controlando por cadete (siempre así), avisa
          si queda alguna ficha suya sin marcar — para resolverlo en el
          momento antes de pasar a la burbuja de otro cadete. */}
      {cadeteSeleccionado && pendientesCadete.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-[10px] border-2 border-red-300 bg-red-50 px-3.5 py-3">
          <i className="ti ti-alert-triangle text-red-600 text-[18px] mt-0.5" />
          <div className="text-[12px] text-red-700 leading-relaxed">
            <span className="font-bold">
              Todavía falta marcar {pendientesCadete.length} ficha{pendientesCadete.length > 1 ? "s" : ""} de {cadeteSeleccionado.nombre}{cadeteSeleccionado.zona ? ` (${cadeteSeleccionado.zona})` : ""}:
            </span>{" "}
            {pendientesCadete
              .map((c) => c.retiro?.codigo_original ?? c.retiro?.veterinaria?.codigo ?? "—")
              .join(", ")}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[170px] max-w-[320px]">
          <i className="ti ti-building-store absolute left-3 top-1/2 -translate-y-1/2 text-gy400 text-[14px]" />
          <input
            type="text"
            value={qVete}
            onChange={(e) => setQVete(e.target.value)}
            placeholder="Veterinaria, código o etiqueta…"
            className="w-full pl-8 pr-8 py-1.5 border-2 border-gy200 rounded-[8px] text-[12px] bg-gy50 focus:outline-none focus:border-g500 focus:bg-white"
          />
          {qVete && (
            <button type="button" onClick={() => setQVete("")} title="Limpiar"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gy400 hover:text-gy700">
              <i className="ti ti-x text-[13px]" />
            </button>
          )}
        </div>
      </div>

      {/* Indicador de filtros combinados (acumulativos): muestra ambos a la vez
          y permite limpiarlos juntos. */}
      {(cadeteSeleccionado || qVete.trim()) && (
        <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
          <span className="text-gy400">Filtrando</span>
          {cadeteSeleccionado && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-g50 text-g700 border border-g700/30">
              <i className="ti ti-user text-[11px]" />{cadeteSeleccionado.nombre}{cadeteSeleccionado.zona ? ` (${cadeteSeleccionado.zona})` : ""}
            </span>
          )}
          {cadeteSeleccionado && qVete.trim() && <span className="text-gy400">+</span>}
          {qVete.trim() && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-g50 text-g700 border border-g700/30">
              <i className="ti ti-building-store text-[11px]" />{qVete.trim()}
            </span>
          )}
          <button onClick={() => { setQCadeteId(""); setQVete(""); }}
            className="ml-1 text-gy500 hover:text-gy800 underline">Limpiar todo</button>
        </div>
      )}

      {!filtrados.length && (
        <div className="py-12 text-center text-gy400">
          {cadeteSeleccionado || qVete.trim() ? "Sin resultados para la búsqueda" : "Sin retiros pendientes de control"}
        </div>
      )}

      <div className="space-y-3.5">
        {planos.map((c: AnyRecord) => (
          <ControlCard key={c.id} control={c} tipo="pre" etapa={etapa} usuarioId={usuarioId} usuarioNombre={usuarioNombre} />
        ))}
      </div>
    </div>
  );
}
