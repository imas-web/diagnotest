"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toast } from "@/components/ui/ToastNotification";
import { PillStatus } from "@/components/ui/PillStatus";
import { fmtMoneySign } from "@/lib/utils/format";
import { formatDateTime } from "@/lib/utils/dates";
import { ResponsableSelector } from "@/components/preanalitica/ResponsableSelector";
import { AdjuntosPreanalitica } from "@/components/preanalitica/AdjuntosPreanalitica";
import { leerRespGuardado, guardarResp } from "@/lib/preanalitica/responsableLocal";
import { RESPONSABLES_PREANALITICA } from "@/lib/preanalitica/responsables";
import { esVeterinariaUrgente } from "@/lib/preanalitica/veterinariasUrgentes";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

// etapa: en qué solapa de preanalítica se está mostrando la tarjeta.
//   "c1"    → Control 1 (primer paso)
//   "c2"    → Control 2 (ve el Control 1 en solo lectura, marca el segundo)
//   "ambos" → Control 1 y 2 juntos: la misma persona hace los dos de una
//             (ej. llegaron todos los cadetes juntos), un solo responsable
//             para ambos y "Todo bien" los cierra los dos de un toque.
//   "obs"   → Observados (edición completa para resolver)
type Etapa = "c1" | "c2" | "ambos" | "obs";

interface Props {
  control: AnyRecord;
  tipo: "pre" | "cob";
  etapa?: Etapa;
  // Cuenta logueada: permite que el selector de "¿quién controló?" de esta
  // ficha arranque con lo último que ESTA cuenta eligió (ver
  // responsableLocal.ts) en vez de depender del botón de lote de la bandeja.
  usuarioId?: string;
  // Nombre del perfil logueado. En Control 2, si es una de las cuentas fijas
  // de preanalítica (1 tablet = 1 persona = 1 cuenta, ver
  // lib/preanalitica/responsables.ts), responsable_2 se toma directo de acá
  // — ya no hace falta elegir nombre, es quien tiene la sesión abierta.
  usuarioNombre?: string;
}

// Etiquetas que preanalítica puede marcar al controlar una muestra.
const ETIQUETAS_PRE = [
  "Tiene citología",
  "Tiene AMF",
  "Tiene cross match",
  "Tiene VITEK",
  "Tiene histopatología",
  "Tiene progesterona",
  "Urgente",
  "Es del mismo paciente",
  "Plata en bolsa",
  "Propietario",
  "Autovacuna",
  "Hemocultivo",
  "Anula",
  "Sin orden",
  "Muestra volcada",
] as const;

// Medio de pago lo define logística al cargar el retiro; cobranzas solo lo ve.
const METODO_PAGO_LABEL: Record<string, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  mercado_pago: "Mercado Pago",
  mercadopago: "Mercado Pago",
};

export function ControlCard({ control, tipo, etapa = "obs", usuarioId, usuarioNombre }: Props) {
  const router = useRouter();
  const retiro = control.retiro as AnyRecord;
  const personal = retiro?.personal as AnyRecord;
  const isUrgente = control.urgente || retiro?.urgente;
  // Veterinaria de la lista fija que Dirección pidió tratar siempre como
  // prioritaria (independiente del flag "urgente" de arriba, que es el que
  // marcó el cadete/logística en este retiro puntual).
  const esVetPrioritaria = esVeterinariaUrgente(retiro?.codigo_original ?? retiro?.veterinaria?.codigo);
  // Indicaciones que jefe_logistica cargó al asignar el pedido de retiro —
  // preanalítica solo las lee, no las puede editar (eso se edita desde
  // Pedidos). retiros.pedido_id no tiene FK declarada, así que el server
  // resuelve esto a mano (no vía embed de PostgREST) y lo deja en este campo
  // plano.
  const indicacionesPedido = retiro?.pedido_detalle as string | null | undefined;

  const [ctrl1, setCtrl1] = useState(control.control_1 ?? "");
  const [ctrl2, setCtrl2] = useState(control.control_2 ?? "");
  // Valores ya persistidos en la base, para marcar en verde lo que está guardado.
  const [savedCtrl1, setSavedCtrl1] = useState(control.control_1 ?? "");
  const [savedCtrl2, setSavedCtrl2] = useState(control.control_2 ?? "");
  const [estado, setEstado] = useState(control.estado ?? "pendiente");
  const [detalle, setDetalle] = useState(control.detalle ?? "");
  const [detalle2, setDetalle2] = useState(control.detalle_2 ?? "");
  const [etiquetas, setEtiquetas] = useState<string[]>(control.etiquetas ?? []);
  const [responsable1, setResponsable1] = useState<string | null>(control.responsable_1 ?? null);
  const [responsable2, setResponsable2] = useState<string | null>(control.responsable_2 ?? null);

  // Misma razón que ya se resolvió para responsable_1/2 (ver más abajo):
  // la bandeja se refresca sola (router.refresh()) y, al ser el mismo
  // componente (misma key), React no vuelve a correr el useState inicial
  // con el prop nuevo. Sin este efecto, una tablet que tiene la ficha
  // abierta hace rato no se entera de que OTRA persona ya marcó Control 1/2
  // o cambió las etiquetas — su propio clic, con el valor viejo todavía en
  // pantalla, termina pisando lo que la otra ya guardó. Confirmado en
  // auditoría real: un "Controlado OK" revertido a los pocos segundos por
  // alguien que tenía la ficha abierta desde antes. Se resincroniza solo
  // cuando el registro cambió de verdad en el servidor (updated_at distinto
  // al último que vimos), no en cada refresco de rutina.
  const ultimoUpdatedAtVisto = useRef(control.updated_at);
  useEffect(() => {
    if (control.updated_at === ultimoUpdatedAtVisto.current) return;
    ultimoUpdatedAtVisto.current = control.updated_at;
    setCtrl1(control.control_1 ?? "");
    setCtrl2(control.control_2 ?? "");
    setSavedCtrl1(control.control_1 ?? "");
    setSavedCtrl2(control.control_2 ?? "");
    setEtiquetas(control.etiquetas ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control.updated_at]);

  // Cuenta fija de preanalítica (1 tablet = 1 persona = 1 cuenta): en la
  // etapa que esté viendo (Control 1 o Control 2), el responsable de esa
  // etapa ya no se elige — es directamente quien está logueado. Soluciona a
  // la vez el caso de Control 2 (antes: elegir de a una ficha) y el de
  // Control 1 (antes: 2 personas "fijas del día" aplicadas en lote — un
  // problema cuando se suma gente extra a ayudar y hay que ir togglenado
  // nombres). Si quien mira la ficha NO es una cuenta fija (ej. Dirección
  // revisando un caso puntual), se mantiene el selector manual de siempre.
  const miResponsableFijo = usuarioNombre && (RESPONSABLES_PREANALITICA as readonly string[]).includes(usuarioNombre)
    ? usuarioNombre : null;
  const esCuentaFija = (etapa === "c1" || etapa === "c2" || etapa === "ambos") && !!miResponsableFijo;
  // "ambos": un solo efecto que fija LOS DOS responsables a la vez — si cada
  // uno se tocara desde su propio efecto (como c1/c2 por separado), el
  // segundo pisaría al primero con el valor todavía viejo del otro campo
  // (los dos correrían en el mismo render, antes de que el estado del otro
  // se actualice).
  useEffect(() => {
    if (!(esCuentaFija && etapa === "ambos")) return;
    if (control.responsable_1 !== miResponsableFijo || control.responsable_2 !== miResponsableFijo) {
      guardarResponsableYa(miResponsableFijo, miResponsableFijo);
    }
    setResponsable1(miResponsableFijo);
    setResponsable2(miResponsableFijo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control.responsable_1, control.responsable_2, usuarioId, esCuentaFija, etapa, miResponsableFijo]);
  useEffect(() => {
    if (esCuentaFija && etapa === "c1") {
      if (control.responsable_1 !== miResponsableFijo) guardarResponsableYa(miResponsableFijo, responsable2);
      setResponsable1(miResponsableFijo);
      return;
    }
    // Si el servidor ya trae un responsable para esta ficha (ej. el lote de
    // Control 1, o lo que haya guardado otra cuenta), se sigue ESE valor —
    // en un efecto, no solo en el useState inicial, porque la bandeja se
    // refresca sola cada 15s (router.refresh()) y, al ser el mismo componente
    // (misma key), React no vuelve a correr el useState inicial con el prop
    // nuevo: sin este efecto, el valor recién aplicado en lote no se veía
    // hasta recargar a mano (F5). Si todavía no hay nada marcado, se precarga
    // con lo último que ESTA cuenta eligió en otra ficha (localStorage, por
    // usuarioId), para no tener que volver a elegir el nombre cada vez.
    if (control.responsable_1) setResponsable1(control.responsable_1);
    else if (usuarioId) {
      const guardado = leerRespGuardado("c1", usuarioId);
      if (guardado) setResponsable1(guardado);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control.responsable_1, usuarioId, esCuentaFija, etapa, miResponsableFijo]);
  useEffect(() => {
    if (esCuentaFija && etapa === "c2") {
      if (control.responsable_2 !== miResponsableFijo) guardarResponsableYa(responsable1, miResponsableFijo);
      setResponsable2(miResponsableFijo);
      return;
    }
    if (control.responsable_2) setResponsable2(control.responsable_2);
    else if (usuarioId) {
      const guardado = leerRespGuardado("c2", usuarioId);
      if (guardado) setResponsable2(guardado);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control.responsable_2, usuarioId, esCuentaFija, etapa, miResponsableFijo]);
  // Elegir un responsable lo guarda YA (no recién al tocar "Guardar"): el
  // efecto de arriba sincroniza esta ficha con lo que tenga el servidor en
  // cada refresco, así que si la elección se quedara solo en memoria, el
  // próximo refresco (automático a los 15s, o al cambiar de solapa y volver,
  // que desmonta y remonta la ficha) la pisaba de vuelta con el valor viejo
  // de la base. Además se recuerda en localStorage para precargarla en la
  // próxima ficha — personal por cuenta, nunca compartido.
  async function guardarResponsableYa(resp1: string | null, resp2: string | null) {
    const res = await fetch("/api/preanalitica/validar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        controlId: control.id,
        estado: "pendiente",
        control1: control.control_1 ?? null,
        control2: control.control_2 ?? null,
        etiquetas,
        detalle: detalle || null,
        detalle2: detalle2 || null,
        responsable1: resp1,
        responsable2: resp2,
      }),
    }).catch(() => null);
    if (!res || !res.ok) toast("error", "No se pudo guardar quién controló — probá de nuevo");
  }
  function elegirResponsable1(v: string | null) {
    setResponsable1(v);
    if (usuarioId) guardarResp("c1", usuarioId, v);
    guardarResponsableYa(v, responsable2);
  }
  function elegirResponsable2(v: string | null) {
    setResponsable2(v);
    if (usuarioId) guardarResp("c2", usuarioId, v);
    guardarResponsableYa(responsable1, v);
  }
  const [saving, setSaving] = useState(false);
  const [savingEdicion, setSavingEdicion] = useState(false);
  const [savingDuplicado, setSavingDuplicado] = useState(false);

  // Etiquetas tal como quedaron en el Control 1 — solo para el resumen de
  // arriba en Control 2; ya no bloquean edición (se pueden modificar en el 2).
  const etiquetasControl1 = etapa === "c2" ? (control.etiquetas ?? []) as string[] : [];

  // Muestras editables (solo preanalítica) con confirmación.
  const [muestras, setMuestras] = useState(String(retiro?.cantidad_muestras ?? ""));
  const [savingMuestras, setSavingMuestras] = useState(false);
  const yaObservado = control.estado === "observado";

  // Fotos adjuntas (solo preanalítica): se suben al bucket "comprobantes"
  // y se persiste el listado de URLs en control_preanalitica.fotos_urls.
  const [fotos, setFotos] = useState<string[]>(control.fotos_urls ?? []);
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  const fotoInput = useRef<HTMLInputElement>(null);
  const fotoCamInput = useRef<HTMLInputElement>(null);
  // Cámara rápida (botón al lado de "Todo bien"/"Observar"): además de
  // adjuntar la foto a la ficha, la manda al grupo de chat "Administración"
  // con un mensaje automático — por eso va por un input/estado aparte del
  // de "Fotos adjuntas" de más abajo, que no manda nada al chat.
  const [enviandoFotoChat, setEnviandoFotoChat] = useState(false);
  const fotoChatInput = useRef<HTMLInputElement>(null);

  // Automatización de estado sugerido a partir de los controles.
  const sugerido = ctrl1 === "observar" || ctrl2 === "observar"
    ? "observado"
    : ctrl1 === "ok" && ctrl2 === "ok"
      ? "ok"
      : null;

  // Datos de preanalítica (control 1:1 vía retiro) — solo lectura para cobranzas.
  const pre = (Array.isArray(retiro?.control_preanalitica) ? retiro?.control_preanalitica[0] : retiro?.control_preanalitica) as AnyRecord | undefined;
  const preEtiquetas: string[] = pre?.etiquetas ?? [];
  const preDetalle: string = pre?.detalle ?? "";
  const preEstado: string = pre?.estado ?? "pendiente";
  const preComentario: string = pre?.comentario ?? "";
  const preFotos: string[] = pre?.fotos_urls ?? [];
  const preCancelado: boolean = !!pre?.cancelado;
  const preAnulado: boolean = preEtiquetas.some((e) => /anul/i.test(e));
  const preRojo: boolean = preCancelado || preAnulado;
  const PRE_ESTADO_LABEL: Record<string, string> = {
    pendiente: "Pendiente de control",
    ok: "Controlado OK",
    observado: "Observado",
    rechazado: "Rechazado",
  };

  // Código de veterinaria editable (preanalítica / cobranzas / super admin).
  // Si el retiro se cargó por nombre y no quedó código suelto, se usa el código
  // de la veterinaria maestra vinculada (join veterinaria_id) como respaldo, así
  // siempre se ve código + nombre sin importar cómo lo ingresó el cadete.
  const vetMaster = (retiro as { veterinaria?: { codigo?: string; nombre?: string } | null } | null)?.veterinaria ?? null;
  const [codigo, setCodigo] = useState(retiro?.codigo_original ?? vetMaster?.codigo ?? "");
  const [vetNombre, setVetNombre] = useState(retiro?.veterinaria_texto_original ?? vetMaster?.nombre ?? "");
  const [match, setMatch] = useState<null | boolean>(null);
  const [savingCodigo, setSavingCodigo] = useState(false);

  const toggleEtiqueta = (e: string) => {
    setEtiquetas((prev) => (prev.includes(e) ? prev.filter((x) => x !== e) : [...prev, e]));
  };

  // Guardado de una etapa (Control 1 o Control 2). El estado destino se deriva
  // del control marcado, así un solo botón "Guardar" resuelve la etapa:
  //   Control 1 = OK       → queda 'pendiente' y avanza a la solapa Control 2
  //   Control 1 = Observar → 'observado'
  //   Control 2 = OK       → 'ok' (Controlado)
  //   Control 2 = Observar → 'observado'
  async function guardarEtapa(forzar?: "ok" | "observar") {
    // "ambos" solo llama acá para Observar (el "Todo bien" de ese modo pasa
    // por guardarAmbosControles) — se comporta como Control 1: una
    // observación todavía no pasó por ningún control.
    const esC1 = etapa === "c1" || etapa === "ambos";
    const valor = forzar ?? (esC1 ? ctrl1 : ctrl2);
    const responsable = esC1 ? responsable1 : responsable2;
    if (!valor) { toast("warning", `Marcá el Control ${esC1 ? "1" : "2"} (OK u Observar)`); return; }
    if (!responsable) { toast("warning", "Marcá quién hizo el control"); return; }
    // Se marca en la pantalla de una (se siente instantáneo), pero si el
    // guardado falla (sin señal, se corta la conexión) hay que volver atrás
    // el valor anterior — si no, la ficha queda viéndose "marcada" en este
    // celular aunque el servidor nunca la haya recibido.
    const previo = esC1 ? ctrl1 : ctrl2;
    if (forzar) { if (esC1) setCtrl1(forzar); else setCtrl2(forzar); }
    const nuevoCtrl1 = esC1 ? valor : ctrl1;
    const nuevoCtrl2 = esC1 ? ctrl2 : valor;

    const nuevoEstado = valor === "observar" ? "observado" : esC1 ? "pendiente" : "ok";
    setSaving(true);
    try {
      const res = await fetch("/api/preanalitica/validar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          controlId: control.id,
          estado: nuevoEstado,
          control1: nuevoCtrl1 || null,
          control2: nuevoCtrl2 || null,
          etiquetas,
          detalle: detalle || null,
          detalle2: detalle2 || null,
          responsable1: responsable1 || null,
          responsable2: responsable2 || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (forzar) { if (esC1) setCtrl1(previo); else setCtrl2(previo); }
        toast("error", json.error ?? "Error al guardar");
        return;
      }
      const msg = valor === "observar"
        ? "Pasó a Observados"
        : esC1 ? "Control 1 OK · pasa a Control 2 ✓" : "Controlado ✓";
      toast("success", msg);
      router.refresh();
    } catch {
      if (forzar) { if (esC1) setCtrl1(previo); else setCtrl2(previo); }
      toast("error", "Sin conexión — no se guardó, probá de nuevo");
    } finally {
      setSaving(false);
    }
  }

  // Para cuando la misma persona hace Control 1 y Control 2 de una (llegaron
  // todos los cadetes juntos y no da el tiempo de esperar el turno de
  // Control 2 en otro momento): marca los dos controles OK y el estado final
  // "Controlado OK" en un solo guardado, sin pasar por la solapa Control 2.
  // Solo tiene sentido desde Control 1 — si hay que observar, ya alcanza con
  // "Observar" de siempre (saca la ficha del circuito igual).
  async function guardarAmbosControles() {
    const responsable = esCuentaFija ? miResponsableFijo : responsable1;
    if (!responsable) { toast("warning", "Marcá quién hizo el control"); return; }
    const previo1 = ctrl1;
    const previo2 = ctrl2;
    setCtrl1("ok");
    setCtrl2("ok");
    setSaving(true);
    try {
      const res = await fetch("/api/preanalitica/validar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          controlId: control.id,
          estado: "ok",
          control1: "ok",
          control2: "ok",
          etiquetas,
          detalle: detalle || null,
          detalle2: detalle2 || null,
          responsable1: responsable,
          responsable2: responsable,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCtrl1(previo1);
        setCtrl2(previo2);
        toast("error", json.error ?? "Error al guardar");
        return;
      }
      toast("success", "Control 1 y Control 2 OK · Controlado ✓");
      router.refresh();
    } catch {
      setCtrl1(previo1);
      setCtrl2(previo2);
      toast("error", "Sin conexión — no se guardó, probá de nuevo");
    } finally {
      setSaving(false);
    }
  }

  // Autoguardado de la observación del Control 2 al salir del campo — sin
  // botón "Guardar cambios" aparte, que era un paso extra que se olvidaba.
  // Si no cambió nada no vuelve a guardar (evita un POST de más en cada
  // toque adentro/afuera del campo sin escribir).
  //
  // Usa un endpoint propio que SOLO toca esta nota: antes pasaba por
  // /validar mandando el control completo con estado fijo en "pendiente", así
  // que cualquiera que solo escribiera acá —aunque la ficha ya estuviera en
  // "Controlado OK"— la revertía a pendiente sin tocar nada más. Confirmado
  // con un caso real: Control 2 marcado OK y, 11 segundos después, vuelto a
  // Pendiente por otra persona que solo tocó esta cajita.
  async function autoguardarDetalle2() {
    if (detalle2 === (control.detalle_2 ?? "")) return;
    setSavingEdicion(true);
    try {
      const res = await fetch("/api/preanalitica/detalle2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ controlId: control.id, detalle2: detalle2 || null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast("error", json.error ?? "No se pudo guardar"); return; }
      toast("success", "Observación guardada ✓");
      router.refresh();
    } catch {
      toast("error", "Sin conexión — no se guardó, probá de nuevo");
    } finally {
      setSavingEdicion(false);
    }
  }

  // Envía el retiro al flujo de Duplicados (Retiros → Duplicados), donde ya
  // se puede Confirmar o Descartar. Saca el control de Observados: el caso se
  // termina de resolver allá, no acá.
  async function marcarDuplicado() {
    if (!window.confirm("¿Marcar este retiro como duplicado?\n\nPasa a Retiros → Duplicados, donde se puede confirmar o descartar. Sale de Observados.")) return;
    setSavingDuplicado(true);
    try {
      const res = await fetch("/api/preanalitica/marcar-duplicado", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ controlId: control.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast("error", json.error ?? "No se pudo marcar como duplicado"); return; }
      toast("success", "Enviado a Retiros → Duplicados ✓");
      router.refresh();
    } catch {
      toast("error", "Sin conexión — no se guardó, probá de nuevo");
    } finally {
      setSavingDuplicado(false);
    }
  }

  async function guardarCodigo() {
    const nuevo = codigo.trim();
    const anterior = (retiro?.codigo_original ?? "").trim();
    if (nuevo === anterior) return; // sin cambios
    setSavingCodigo(true);
    try {
      const res = await fetch("/api/retiros/codigo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retiroId: retiro?.id, codigo: nuevo }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast("error", json.error ?? "No se pudo guardar el código"); setCodigo(anterior); return; }
      setMatch(json.matched);
      if (json.matched && json.veterinaria) {
        setVetNombre(json.veterinaria.nombre);
        toast("success", `Código vinculado a ${json.veterinaria.nombre}`);
      } else {
        toast("success", "Código guardado (sin coincidencia en el maestro)");
      }
    } catch {
      setCodigo(anterior);
      toast("error", "Sin conexión — no se guardó, probá de nuevo");
    } finally {
      setSavingCodigo(false);
    }
  }

  async function guardarMuestras() {
    const nueva = parseInt(muestras, 10);
    const actual = retiro?.cantidad_muestras ?? null;
    if (muestras.trim() === "" || isNaN(nueva) || nueva === actual) {
      setMuestras(String(actual ?? "")); // revertir si quedó vacío/igual
      return;
    }
    if (!window.confirm(`¿Confirmás cambiar la cantidad de muestras de ${actual ?? "—"} a ${nueva}?\n\nEl cambio queda registrado en auditoría.`)) {
      setMuestras(String(actual ?? ""));
      return;
    }
    setSavingMuestras(true);
    try {
      const res = await fetch("/api/retiros/muestras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retiroId: retiro?.id, cantidad: nueva }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast("error", json.error ?? "No se pudo guardar"); setMuestras(String(actual ?? "")); return; }
      if (retiro) retiro.cantidad_muestras = nueva;
      toast("success", "Cantidad de muestras actualizada ✓");
    } catch {
      setMuestras(String(actual ?? ""));
      toast("error", "Sin conexión — no se guardó, probá de nuevo");
    } finally {
      setSavingMuestras(false);
    }
  }

  // Persiste el listado de fotos en la base (las URLs ya están en el storage).
  async function persistirFotos(nuevas: string[]) {
    try {
      const res = await fetch("/api/preanalitica/fotos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ controlId: control.id, fotos: nuevas }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        toast("error", json.error ?? "No se pudo guardar la foto");
        return false;
      }
      return true;
    } catch {
      toast("error", "Sin conexión — no se guardó la foto, probá de nuevo");
      return false;
    }
  }

  async function adjuntarFotos(files: FileList | null) {
    if (!files || files.length === 0) return;
    setSubiendoFoto(true);
    try {
      const supabase = createClient();
      const subidas: string[] = [];
      for (const file of Array.from(files)) {
        const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
        const path = `preanalitica/${control.id}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from("comprobantes").upload(path, file, {
          cacheControl: "3600", upsert: false, contentType: file.type || "image/jpeg",
        });
        if (error) { toast("error", "No se pudo subir: " + error.message); continue; }
        subidas.push(supabase.storage.from("comprobantes").getPublicUrl(path).data.publicUrl);
      }
      if (subidas.length) {
        const nuevas = [...fotos, ...subidas];
        const ok = await persistirFotos(nuevas);
        if (ok) { setFotos(nuevas); toast("success", `${subidas.length} foto(s) adjuntada(s) ✓`); }
      }
    } catch {
      toast("error", "Sin conexión — no se pudo subir la foto, probá de nuevo");
    } finally {
      setSubiendoFoto(false);
      if (fotoInput.current) fotoInput.current.value = "";
      if (fotoCamInput.current) fotoCamInput.current.value = "";
    }
  }

  // Botón de cámara rápida (Control 1/2): sube la foto, la deja adjunta a
  // la ficha como siempre, y además la envía al grupo de chat
  // "Administración" con un mensaje automático avisando de qué veterinaria es.
  async function sacarFotoYEnviarChat(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setEnviandoFotoChat(true);
    try {
      const supabase = createClient();
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
      const path = `preanalitica/${control.id}/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage.from("comprobantes").upload(path, file, {
        cacheControl: "3600", upsert: false, contentType: file.type || "image/jpeg",
      });
      if (upErr) {
        toast("error", "No se pudo subir la foto: " + upErr.message);
        return;
      }
      const url = supabase.storage.from("comprobantes").getPublicUrl(path).data.publicUrl;

      const nuevas = [...fotos, url];
      const ok = await persistirFotos(nuevas);
      if (ok) setFotos(nuevas);

      try {
        const resGrupos = await fetch("/api/chat/grupos");
        const jsonGrupos = await resGrupos.json().catch(() => ({}));
        const grupos = (jsonGrupos.grupos ?? []) as { id: string; nombre: string }[];
        // Sin tildes y sin separadores, para no fallar por "-" vs " " ni por acentos.
        const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const grupo = grupos.find((g) => normalizar(g.nombre) === "preanaliticaadministracion");
        if (!grupo) {
          toast("warning", 'Foto guardada en la ficha, pero no encontré el grupo "Preanalitica-administracion" en el chat');
        } else {
          const resMsg = await fetch("/api/chat/mensajes/enviar", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: crypto.randomUUID(),
              conversacionId: grupo.id,
              contenido: `Te envío la foto de la orden de la veterinaria ${vetNombre || "—"}`,
              adjuntoUrl: url,
              adjuntoTipo: "imagen",
              adjuntoNombre: file.name,
            }),
          });
          if (!resMsg.ok) {
            const j = await resMsg.json().catch(() => ({}));
            toast("warning", "Foto guardada, pero no se pudo enviar al chat: " + (j.error ?? ""));
          } else {
            toast("success", "Foto guardada y enviada a Administración ✓");
          }
        }
      } catch {
        toast("warning", "Foto guardada, pero falló el envío al chat");
      }
    } catch {
      toast("error", "Sin conexión — no se pudo subir la foto, probá de nuevo");
    } finally {
      setEnviandoFotoChat(false);
      if (fotoChatInput.current) fotoChatInput.current.value = "";
    }
  }

  async function quitarFoto(url: string) {
    const nuevas = fotos.filter((f) => f !== url);
    const ok = await persistirFotos(nuevas);
    if (ok) setFotos(nuevas);
  }

  async function save(newEstado: string) {
    // Automatización: si los controles indican observación pero se fuerza "ok", avisar.
    if (tipo === "pre" && newEstado === "ok" && sugerido === "observado") {
      if (!window.confirm("Hay un control marcado como OBSERVAR.\n\n¿Seguro que querés forzar el estado a «Controlado OK»?")) return;
    }
    setSaving(true);
    try {
      if (tipo === "cob") {
        // Cobranzas pasa por la API: setea responsable y registra en auditoría.
        const res = await fetch("/api/cobranzas/validar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            controlId: control.id,
            estado: newEstado,
            // El monto no se valida en cobranzas; se adjudica el declarado para no generar diferencias.
            importeValidado: Number(retiro?.importe_declarado) || 0,
            detalle: detalle || null,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) { toast("error", json.error ?? "Error al guardar"); return; }
        toast("success", "Cobranza guardada ✓");
        if (json.recibo && !json.recibo.ok) {
          toast("warning", `Quedó adjudicado acá, pero el recibo en Interpracsys falló: ${json.recibo.info}`);
        } else if (json.recibo?.ok) {
          toast("success", "Recibo generado en Interpracsys ✓");
        }
        router.refresh();
        return;
      }

      const res = await fetch("/api/preanalitica/validar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          controlId: control.id,
          estado: newEstado,
          control1: ctrl1 || null,
          control2: ctrl2 || null,
          etiquetas,
          detalle: detalle || null,
          detalle2: detalle2 || null,
          responsable1: responsable1 || null,
          responsable2: responsable2 || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast("error", json.error ?? "Error al guardar"); return; }
      // Confirmamos lo que quedó persistido para resaltarlo en verde.
      setSavedCtrl1(ctrl1);
      setSavedCtrl2(ctrl2);
      toast("success", "Control guardado ✓");
      router.refresh();
    } catch {
      toast("error", "Sin conexión — no se guardó, probá de nuevo");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={`bg-white rounded-[14px] border border-gy200 shadow-sm overflow-hidden hover:shadow-md transition-shadow ${isUrgente ? "border-l-4 border-l-red-500" : esVetPrioritaria ? "border-l-4 border-l-g400" : ""}`}>
      {/* Header */}
      <div className="px-4 py-3 bg-gy50 border-b border-gy100 flex items-center gap-2.5 flex-wrap">
        <div className="flex flex-col items-start">
          <span className="text-[9px] uppercase tracking-wide text-gy400 font-semibold mb-0.5">Código</span>
          <input
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            onBlur={guardarCodigo}
            disabled={savingCodigo}
            placeholder="—"
            className="w-32 px-2 py-0.5 font-mono text-[26px] font-bold text-gy900 bg-white border border-gy200 rounded-[8px] leading-none focus:outline-none focus:border-g500 disabled:opacity-50"
          />
        </div>
        <span className="text-[14px] font-semibold text-gy900">{vetNombre || "—"}</span>
        {retiro?.segunda_visita && (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-orange-700 bg-orange-100 border border-orange-300 rounded-full px-2 py-0.5"
            title="El cadete registró otra visita de esta veterinaria el mismo día y la confirmó como visita real (no es un duplicado).">
            <i className="ti ti-repeat" /> 2ª visita
          </span>
        )}
        {tipo === "pre" && (
          <button type="button" onClick={marcarDuplicado} disabled={saving || savingDuplicado}
            title="Manda el retiro a Retiros → Duplicados para confirmar o descartar"
            className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded-[6px] border border-red-200 text-red-700 bg-white hover:bg-red-50 disabled:opacity-50">
            {savingDuplicado
              ? <span className="w-3 h-3 border-2 border-red-300 border-t-red-700 rounded-full animate-spin" />
              : <i className="ti ti-copy text-[12px]" />}
            Es duplicado
          </button>
        )}
        <span className="flex-1" />
        {match === true && (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-g700 bg-g50 border border-g200 rounded-full px-2 py-0.5">
            <i className="ti ti-check" /> Vinculada
          </span>
        )}
        {match === false && (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-text bg-amber-bg border border-amber/40 rounded-full px-2 py-0.5">
            <i className="ti ti-alert-triangle" /> Sin coincidencia
          </span>
        )}
        <span className="text-[11px] text-gy400">{personal?.nombre ?? "—"} · {retiro?.fecha_operativa ? formatDateTime(retiro.timestamp_carga) : ""}</span>
        {retiro?.comprobante_url && (
          <a href={retiro.comprobante_url} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-g700 hover:text-g800 hover:underline">
            <i className="ti ti-photo text-[13px]" /> Ver ticket
          </a>
        )}
        {tipo === "pre" && yaObservado && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-text bg-amber-bg border border-amber/40 rounded-full px-2 py-0.5">
            <i className="ti ti-flag-2" /> Observado · pendiente
          </span>
        )}
        {isUrgente && <PillStatus variant="urgente" />}
        {!isUrgente && esVetPrioritaria && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-g700 bg-g50 border border-g200 rounded-full px-2 py-0.5">
            <i className="ti ti-star" /> Vet. prioritaria
          </span>
        )}
      </div>

      {/* Body */}
      <div className="px-4 py-4">
        {tipo === "pre" && retiro?.otraCargaActivaMismoCodigo && (
          <div className="mb-3 flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium text-amber-text bg-amber-bg border border-amber/40 rounded-[8px]">
            <i className="ti ti-alert-triangle text-[14px]" />
            Hay otra carga de hoy para este código — revisá si es una segunda visita real o una carga duplicada.
          </div>
        )}
        <div className="flex gap-5 mb-4 flex-wrap">
          <div>
            <div className="text-[9px] uppercase tracking-wide text-gy400 font-semibold mb-0.5">
              {tipo === "pre" ? "Muestras" : "Importe decl."}
            </div>
            {tipo === "pre" ? (
              <input type="number" inputMode="numeric" min="0"
                value={muestras} disabled={savingMuestras}
                onChange={(e) => setMuestras(e.target.value)}
                onFocus={(e) => e.target.select()}
                onBlur={guardarMuestras}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                title="Editá la cantidad y confirmá el cambio"
                className="w-20 px-2 py-0.5 text-[26px] font-bold text-g700 bg-white border border-gy200 rounded-[8px] focus:outline-none focus:border-g500 disabled:opacity-50" />
            ) : (
              <div className="text-[22px] font-bold text-g700">{fmtMoneySign(retiro?.importe_declarado ?? 0)}</div>
            )}
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-wide text-gy400 font-semibold mb-0.5">Cadete</div>
            <div className="text-[13px] font-semibold text-gy900">{personal?.nombre ?? "—"}</div>
          </div>
          {tipo !== "cob" && retiro?.comentarios && (
            <div className="flex-1">
              <div className="text-[9px] uppercase tracking-wide text-gy400 font-semibold mb-0.5">Comentarios</div>
              <div className="text-[12px] text-gy600">{retiro.comentarios}</div>
            </div>
          )}
          {tipo !== "cob" && indicacionesPedido && (
            <div className="flex-1">
              <div className="text-[9px] uppercase tracking-wide text-gy400 font-semibold mb-0.5 flex items-center gap-1">
                <i className="ti ti-lock text-[10px]" /> Indicaciones para el retiro
              </div>
              <div className="text-[12px] text-gy600">{indicacionesPedido}</div>
            </div>
          )}
        </div>

        {/* Control 2: resumen en solo lectura de lo cargado en el Control 1 */}
        {tipo === "pre" && etapa === "c2" && (
          <div className="mb-3 rounded-[8px] border border-gy200 bg-gy50 px-3 py-2.5">
            <div className="flex items-center gap-1.5 mb-1.5">
              <i className="ti ti-clipboard-check text-[13px] text-g600" />
              <span className="text-[10px] font-semibold uppercase tracking-wide text-gy500">Control 1 (ya realizado)</span>
              <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-medium text-g700 bg-g50 border border-g200 rounded-full px-2 py-0.5">
                <i className="ti ti-check" /> {savedCtrl1 === "ok" ? "OK" : savedCtrl1 || "—"}
                {control.responsable_1 ? ` · ${control.responsable_1}` : ""}
              </span>
            </div>
            {etiquetasControl1.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-1.5">
                {etiquetasControl1.map((e) => (
                  <span key={e} className="px-2 py-0.5 rounded-full text-[11px] bg-white text-g700 border border-g200">{e}</span>
                ))}
              </div>
            )}
            {/* Editable: se puede corregir la etiqueta/comentario del Control 1 desde acá */}
            <input type="text"
              className="w-full px-2.5 py-1.5 border-2 border-gy200 rounded-[6px] text-[12px] bg-white focus:outline-none focus:border-g500"
              placeholder="Detalle / observación del Control 1..."
              value={detalle}
              onChange={(e) => setDetalle(e.target.value)} />
          </div>
        )}

        {/* Flujo por etapa (Control 1 / Control 2): sin desplegable ni Guardar
            aparte — "Todo bien" u "Observar" marcan y guardan de un toque. */}
        {tipo === "pre" && etapa !== "obs" && (
          <div className="flex gap-5 mb-3 flex-wrap items-center">
            <div className="flex-1 min-w-[240px]">
              {esCuentaFija ? (
                <div className="flex items-center gap-1.5 h-full text-[12px] text-gy500">
                  <i className="ti ti-user-check text-[14px] text-g600" />
                  Controlás vos: <b className="text-gy800">{miResponsableFijo}</b>
                </div>
              ) : (
                <ResponsableSelector
                  value={etapa === "c2" ? responsable2 : responsable1}
                  onChange={etapa === "c2" ? elegirResponsable2 : elegirResponsable1}
                  multiple={etapa !== "c2"}
                />
              )}
            </div>
            {/* Acciones: un toque marca el control (OK u Observar) y guarda,
                sin desplegable. La cámara al lado saca la foto y la deja
                adjunta ya, sin bajar hasta "Fotos adjuntas". En "ambos",
                "Todo bien" cierra Control 1 y Control 2 de una. */}
            <div className="flex gap-2 ml-auto shrink-0">
              <button type="button" onClick={() => (etapa === "ambos" ? guardarAmbosControles() : guardarEtapa("ok"))} disabled={saving || savingEdicion}
                title={etapa === "ambos" ? "Marca Control 1 y Control 2 OK y guarda de una" : "Marca OK y guarda de una"}
                className="flex items-center gap-1.5 px-4 py-2.5 text-[13px] font-bold bg-g700 text-white rounded-[8px] hover:bg-g800 disabled:opacity-50">
                {saving
                  ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  : <i className="ti ti-check text-[16px]" />}
                Todo bien
              </button>
              <button type="button" onClick={() => guardarEtapa("observar")} disabled={saving || savingEdicion}
                title="Marca Observar y guarda de una"
                className="flex items-center gap-1.5 px-3.5 py-2.5 text-[12px] font-semibold bg-amber-bg text-amber-text border-2 border-amber/40 rounded-[8px] hover:bg-amber/10 disabled:opacity-50">
                {saving
                  ? <span className="w-4 h-4 border-2 border-amber-text/30 border-t-amber-text rounded-full animate-spin" />
                  : <i className="ti ti-flag-2 text-[15px]" />}
                Observar
              </button>
              <input ref={fotoChatInput} type="file" accept="image/*" capture="environment" className="hidden"
                onChange={(e) => sacarFotoYEnviarChat(e.target.files)} />
              <button type="button" onClick={() => fotoChatInput.current?.click()} disabled={enviandoFotoChat}
                title="Sacar foto, adjuntarla a la ficha y enviarla al chat de Administración"
                className="flex items-center justify-center w-[42px] h-[42px] bg-white text-gy600 border-2 border-gy200 rounded-[8px] hover:border-g500 hover:text-g700 disabled:opacity-50">
                {enviandoFotoChat
                  ? <span className="w-4 h-4 border-2 border-gy300 border-t-g600 rounded-full animate-spin" />
                  : <i className="ti ti-camera text-[18px]" />}
              </button>
            </div>
          </div>
        )}

        {/* Controls preanalítica (solo Observados): control 1 / control 2 / estado */}
        {tipo === "pre" && etapa === "obs" && (
          <div className="grid grid-cols-3 gap-2.5 mb-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-gy400 mb-1 flex items-center gap-1">
                Control 1
                {ctrl1 !== "" && ctrl1 === savedCtrl1 && (
                  <span className="inline-flex items-center gap-0.5 text-g600 normal-case tracking-normal font-medium">
                    <i className="ti ti-check text-[11px]" />guardado{responsable1 ? ` · ${responsable1}` : ""}
                  </span>
                )}
              </div>
              <select className={`w-full px-2.5 py-1.5 border-2 rounded-[6px] text-[12px] focus:outline-none focus:border-g500 transition-colors ${ctrl1 !== "" && ctrl1 === savedCtrl1 ? "border-g300 bg-g50 text-g700 font-medium" : "border-gy200 bg-gy50"}`}
                value={ctrl1} onChange={(e) => setCtrl1(e.target.value)}>
                <option value="">— Seleccionar —</option>
                <option value="ok">OK</option>
                <option value="observar">Observar</option>
              </select>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-gy400 mb-1 flex items-center gap-1">
                Control 2
                {ctrl2 !== "" && ctrl2 === savedCtrl2 && (
                  <span className="inline-flex items-center gap-0.5 text-g600 normal-case tracking-normal font-medium">
                    <i className="ti ti-check text-[11px]" />guardado{responsable2 ? ` · ${responsable2}` : ""}
                  </span>
                )}
              </div>
              <select className={`w-full px-2.5 py-1.5 border-2 rounded-[6px] text-[12px] focus:outline-none focus:border-g500 transition-colors ${ctrl2 !== "" && ctrl2 === savedCtrl2 ? "border-g300 bg-g50 text-g700 font-medium" : "border-gy200 bg-gy50"}`}
                value={ctrl2} onChange={(e) => setCtrl2(e.target.value)}>
                <option value="">— Seleccionar —</option>
                <option value="ok">OK</option>
                <option value="observar">Observar</option>
              </select>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-gy400 mb-1">Estado</div>
              <select className="w-full px-2.5 py-1.5 border-2 border-gy200 rounded-[6px] text-[12px] bg-gy50 focus:outline-none focus:border-g500"
                value={estado} onChange={(e) => setEstado(e.target.value)}>
                <option value="pendiente">Pendiente</option>
                <option value="ok">Controlado OK</option>
                <option value="observado">Observado</option>
              </select>
            </div>
          </div>
        )}

        {/* Controls (solo cobranzas) */}
        {tipo === "cob" && (
          <>
            {preRojo && (
              <div className="mb-3 rounded-[8px] border border-red-300 bg-red-50 px-3 py-2.5">
                <div className="flex items-center gap-1.5">
                  <i className="ti ti-ban text-[14px] text-red-600" />
                  <span className="text-[11px] font-bold uppercase tracking-wide text-red-700">
                    {preCancelado ? "Cancelado por preanalítica" : "Anulado"}
                  </span>
                </div>
                {preCancelado && pre?.cancelado_motivo && (
                  <div className="text-[12px] text-red-700 mt-1">Motivo: {pre.cancelado_motivo}</div>
                )}
              </div>
            )}
            {/* Observaciones de logística: el comentario que cargó el cadete al
                registrar el retiro. Cobranzas también necesita verlo. */}
            <div className="mb-3 rounded-[8px] border border-blue-200 bg-blue-50 px-3 py-2.5">
              <div className="flex items-center gap-1.5 mb-1">
                <i className="ti ti-notes text-[13px] text-blue-600" />
                <span className="text-[10px] font-semibold uppercase tracking-wide text-blue-700">Observaciones de logística</span>
              </div>
              {retiro?.comentarios
                ? <div className="text-[12px] text-gy700">{retiro.comentarios}</div>
                : <div className="text-[12px] text-gy400 italic">Sin observaciones de logística</div>}
            </div>

            <div className="mb-3 rounded-[8px] border border-gy200 bg-gy50 px-3 py-2.5">
              <div className="flex items-center gap-1.5 mb-1.5">
                <i className="ti ti-clipboard-check text-[13px] text-g600" />
                <span className="text-[10px] font-semibold uppercase tracking-wide text-gy500">Aclaraciones de preanalítica</span>
                <span className={`ml-auto text-[10px] font-medium px-2 py-0.5 rounded-full border ${preEstado === "ok" ? "bg-g50 text-g700 border-g200" : preEstado === "observado" ? "bg-amber-bg text-amber-text border-amber/40" : preEstado === "rechazado" ? "bg-red-50 text-red-700 border-red-200" : "bg-white text-gy500 border-gy200"}`}>
                  {PRE_ESTADO_LABEL[preEstado] ?? preEstado}
                </span>
                <span title="Adjuntos de preanalítica"><AdjuntosPreanalitica fotos={preFotos} /></span>
              </div>
              {preEtiquetas.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-1.5">
                  {preEtiquetas.map((e) => (
                    <span key={e} className="px-2 py-0.5 rounded-full text-[11px] bg-white text-g700 border border-g200">{e}</span>
                  ))}
                </div>
              )}
              {preDetalle
                ? <div className="text-[12px] text-gy700">{preDetalle}</div>
                : preEtiquetas.length === 0 && !preComentario && <div className="text-[12px] text-gy400 italic">Sin etiquetas ni comentarios de preanalítica</div>}
              {preComentario && (
                <div className="mt-1.5 flex items-start gap-1.5 text-[12px] text-gy700">
                  <i className="ti ti-message-2 text-[13px] text-g600 mt-0.5" />
                  <span>{preComentario}</span>
                </div>
              )}
            </div>

            {/* Cobranzas solo adjudica: la validación del monto se hace en Control de Caja. */}
            <div className="grid grid-cols-2 gap-2.5 mb-3">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-gy400 mb-1">Importe declarado</div>
                <div className="w-full px-2.5 py-1.5 border-2 border-gy100 rounded-[6px] text-[12px] bg-gy50 text-gy700 font-semibold">
                  {fmtMoneySign(retiro?.importe_declarado ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-gy400 mb-1">Medio de pago</div>
                <div className="w-full px-2.5 py-1.5 border-2 border-gy100 rounded-[6px] text-[12px] bg-gy50 text-gy600 capitalize">
                  {METODO_PAGO_LABEL[retiro?.metodo_pago as string] ?? "—"}
                </div>
              </div>
            </div>
          </>
        )}

        {tipo === "pre" && (
          <div className="mb-3">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-gy400 mb-1.5">
              Etiquetas{etapa === "c2" && <span className="ml-1 normal-case tracking-normal text-gy400 font-normal">(se pueden modificar las del Control 1)</span>}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ETIQUETAS_PRE.map((e) => {
                const on = etiquetas.includes(e);
                const esUrgenteTag = e === "Urgente";
                return (
                  <button key={e} type="button" onClick={() => toggleEtiqueta(e)}
                    className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors ${
                      esUrgenteTag
                        ? (on ? "bg-red-600 text-white border-red-600 font-bold" : "bg-red-50 text-red-700 border-red-200 font-semibold hover:border-red-400")
                        : (on ? "bg-g700 text-white border-g700" : "bg-gy50 text-gy600 border-gy200 hover:border-g400 hover:text-g700")
                    }`}>
                    {on && <i className="ti ti-check text-[11px] mr-1" />}{e}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {tipo === "pre" && (
          <div className="mb-3">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-gy400 mb-1.5">Fotos adjuntas</div>
            <div className="flex flex-wrap gap-2 items-center">
              {fotos.map((url) => (
                <div key={url} className="relative group">
                  <a href={url} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt="Foto adjunta" className="w-16 h-16 object-cover rounded-[8px] border border-gy200" />
                  </a>
                  <button type="button" onClick={() => quitarFoto(url)}
                    title="Quitar foto"
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-600 text-white text-[11px] leading-none flex items-center justify-center shadow hover:bg-red-700">
                    <i className="ti ti-x" />
                  </button>
                </div>
              ))}
              {/* Cámara: en tablets/celulares abre directo la cámara para sacar la foto. */}
              <input ref={fotoCamInput} type="file" accept="image/*" capture="environment" className="hidden"
                onChange={(e) => adjuntarFotos(e.target.files)} />
              {/* Archivo: galería o archivos del dispositivo (permite varias). */}
              <input ref={fotoInput} type="file" accept="image/*" multiple className="hidden"
                onChange={(e) => adjuntarFotos(e.target.files)} />
              <button type="button" onClick={() => fotoCamInput.current?.click()} disabled={subiendoFoto}
                className="w-16 h-16 rounded-[8px] border-2 border-dashed border-gy200 text-gy400 hover:border-g400 hover:text-g600 flex flex-col items-center justify-center gap-0.5 disabled:opacity-50">
                {subiendoFoto
                  ? <span className="w-4 h-4 border-2 border-gy300 border-t-g600 rounded-full animate-spin" />
                  : <><i className="ti ti-camera text-[16px]" /><span className="text-[9px]">Cámara</span></>}
              </button>
              <button type="button" onClick={() => fotoInput.current?.click()} disabled={subiendoFoto}
                className="w-16 h-16 rounded-[8px] border-2 border-dashed border-gy200 text-gy400 hover:border-g400 hover:text-g600 flex flex-col items-center justify-center gap-0.5 disabled:opacity-50">
                <i className="ti ti-paperclip text-[16px]" /><span className="text-[9px]">Archivo</span>
              </button>
            </div>
          </div>
        )}

        <div className="mb-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-gy400 mb-1 flex items-center gap-1.5">
            {etapa === "c2" ? "Observación del Control 2" : "Detalle / Observación"}
            {/* Se guarda sola al salir del campo — ya no hace falta un botón aparte. */}
            {tipo === "pre" && etapa === "c2" && savingEdicion && (
              <span className="w-3 h-3 border-2 border-gy300 border-t-g600 rounded-full animate-spin normal-case tracking-normal" />
            )}
          </div>
          <div className="flex gap-2 items-start">
            <input type="text"
              className="flex-1 px-2.5 py-1.5 border-2 border-gy200 rounded-[6px] text-[12px] bg-gy50 focus:outline-none focus:border-g500"
              placeholder={tipo === "pre" ? "Describir si hay observación..." : "Observaciones de cobranza..."}
              value={etapa === "c2" ? detalle2 : detalle}
              onChange={(e) => (etapa === "c2" ? setDetalle2(e.target.value) : setDetalle(e.target.value))}
              onBlur={() => { if (tipo === "pre" && etapa === "c2") autoguardarDetalle2(); }} />
          </div>
        </div>

        {tipo === "pre" && etapa === "obs" && sugerido && (
          <div className={`mb-2 inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full border ${sugerido === "ok" ? "bg-g50 text-g700 border-g200" : "bg-amber-bg text-amber-text border-amber/40"}`}>
            <i className={`ti ${sugerido === "ok" ? "ti-circle-check" : "ti-alert-triangle"} text-[13px]`} />
            Estado sugerido: {sugerido === "ok" ? "Controlado OK" : "Observado"}
          </div>
        )}
        <div className="flex items-center gap-2 flex-wrap">
          {tipo === "pre" && etapa === "obs" && (
            <button onClick={() => save("pendiente")} disabled={saving}
              title="Guarda el avance sin finalizar."
              className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium bg-gy50 text-gy700 border border-gy200 rounded-[6px] hover:bg-gy100 disabled:opacity-50">
              <i className="ti ti-device-floppy text-[13px]" /> Guardar
            </button>
          )}
          {(tipo === "cob" || (tipo === "pre" && etapa === "obs")) && (
            <button onClick={() => save(tipo === "pre" ? "ok" : "adjudicado")} disabled={saving}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium bg-g50 text-g700 border border-g200 rounded-[6px] hover:bg-g100 disabled:opacity-50">
              <i className="ti ti-check text-[13px]" />
              {tipo === "pre" ? "Controlado OK" : "Adjudicado OK"}
            </button>
          )}
          {tipo === "pre" && etapa === "obs" && (
            <button onClick={() => save("observado")} disabled={saving}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium bg-amber-bg text-amber-text border border-amber/40 rounded-[6px] hover:bg-amber/10 disabled:opacity-50">
              <i className="ti ti-eye text-[13px]" /> Observar
            </button>
          )}
          <span className="ml-auto text-[10px] text-gy400">
            {new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}
          </span>
        </div>
      </div>
    </div>
  );
}
