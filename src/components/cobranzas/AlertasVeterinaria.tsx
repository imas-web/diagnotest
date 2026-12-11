"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/ToastNotification";

interface VetBusqueda {
  id: string;
  codigo: string;
  nombre: string;
  alerta_cobranza: string | null;
}

interface VetActiva {
  id: string;
  codigo: string;
  nombre: string;
  alerta_cobranza: string | null;
  alerta_cobranza_actualizada_en: string | null;
  alerta_cobranza_por: { nombre?: string } | null;
}

export function AlertasVeterinaria({ activasIniciales }: { activasIniciales: VetActiva[] }) {
  const router = useRouter();
  const [activas, setActivas] = useState(activasIniciales);
  // router.refresh() vuelve a traer activasIniciales del servidor, pero no
  // reemplaza solo el estado ya inicializado con useState — hay que
  // resincronizarlo a mano cuando cambia.
  useEffect(() => setActivas(activasIniciales), [activasIniciales]);
  const [q, setQ] = useState("");
  const [resultados, setResultados] = useState<VetBusqueda[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [seleccionada, setSeleccionada] = useState<VetBusqueda | null>(null);
  const [mensaje, setMensaje] = useState("");
  const [guardando, setGuardando] = useState(false);

  // Búsqueda con debounce: no pega a la base en cada letra tipeada.
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const term = q.trim();
    if (!term) { setResultados([]); setBuscando(false); return; }
    setBuscando(true);
    debounceRef.current = setTimeout(async () => {
      const res = await fetch(`/api/cobranzas/alerta-veterinaria?q=${encodeURIComponent(term)}`);
      const json = await res.json().catch(() => ({}));
      setResultados(res.ok ? (json.veterinarias ?? []) : []);
      setBuscando(false);
    }, 300);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [q]);

  function elegir(v: VetBusqueda) {
    setSeleccionada(v);
    setMensaje(v.alerta_cobranza ?? "");
    setQ("");
    setResultados([]);
  }

  async function guardar(mensajeAGuardar: string) {
    if (!seleccionada) return;
    setGuardando(true);
    const res = await fetch("/api/cobranzas/alerta-veterinaria", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ veterinariaId: seleccionada.id, mensaje: mensajeAGuardar }),
    });
    const json = await res.json().catch(() => ({}));
    setGuardando(false);
    if (!res.ok) { toast("error", json.error ?? "No se pudo guardar"); return; }
    toast("success", mensajeAGuardar ? "Alerta guardada ✓" : "Alerta quitada ✓");
    setSeleccionada(null);
    setMensaje("");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-[14px] border border-gy200 shadow-sm p-4 space-y-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-gy500">Buscar veterinaria</div>
        <div className="relative">
          <i className="ti ti-search absolute left-3 top-1/2 -translate-y-1/2 text-gy400 text-[14px]" />
          <input type="text" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Código o nombre…"
            className="w-full pl-8 pr-3 py-2 border-2 border-gy200 rounded-[8px] text-[13px] bg-gy50 focus:outline-none focus:border-g500 focus:bg-white" />
        </div>
        {buscando && <div className="text-[11px] text-gy400">Buscando…</div>}
        {resultados.length > 0 && (
          <div className="flex flex-col gap-1.5 max-h-[280px] overflow-y-auto">
            {resultados.map((v) => (
              <button key={v.id} type="button" onClick={() => elegir(v)}
                className="flex items-center gap-2.5 px-3 py-2 text-left border border-gy200 rounded-[8px] hover:border-g400 hover:bg-g50">
                <span className="font-mono text-[12px] font-bold text-gy900 shrink-0">{v.codigo || "S/C"}</span>
                <span className="text-[12px] text-gy700 truncate flex-1">{v.nombre}</span>
                {v.alerta_cobranza && (
                  <span className="text-[10px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-full px-2 py-0.5 shrink-0">
                    Ya tiene alerta
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {seleccionada && (
          <div className="rounded-[10px] border-2 border-g200 bg-g50 p-3 space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[13px] font-bold text-gy900">{seleccionada.codigo || "S/C"}</span>
              <span className="text-[13px] text-gy700">{seleccionada.nombre}</span>
              <button type="button" onClick={() => { setSeleccionada(null); setMensaje(""); }}
                className="ml-auto text-gy400 hover:text-gy700"><i className="ti ti-x text-[14px]" /></button>
            </div>
            <textarea value={mensaje} onChange={(e) => setMensaje(e.target.value)} rows={2}
              placeholder="Ej: Tiene una deuda de $XXX sin resolver, no entregar más muestras sin cobrar."
              className="w-full px-3 py-2 border-2 border-gy200 rounded-[8px] text-[12px] bg-white focus:outline-none focus:border-g500" />
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => guardar(mensaje.trim())} disabled={guardando || !mensaje.trim()}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-red-600 text-white text-[12px] font-semibold rounded-[8px] hover:bg-red-700 disabled:opacity-50">
                <i className="ti ti-alert-triangle text-[13px]" /> Guardar alerta
              </button>
              {seleccionada.alerta_cobranza && (
                <button type="button" onClick={() => guardar("")} disabled={guardando}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-white text-gy600 border border-gy200 text-[12px] font-medium rounded-[8px] hover:bg-gy50 disabled:opacity-50">
                  <i className="ti ti-trash text-[13px]" /> Quitar alerta
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-[14px] border border-gy200 shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-gy200 text-[11px] font-semibold uppercase tracking-wide text-gy500">
          Con alerta activa ({activas.length})
        </div>
        {activas.length === 0 ? (
          <div className="py-10 text-center text-gy400 text-[13px]">Ninguna veterinaria tiene alerta cargada</div>
        ) : (
          <div className="divide-y divide-gy100">
            {activas.map((v) => (
              <div key={v.id} className="px-4 py-3 flex items-start gap-3">
                <span className="font-mono text-[12px] font-bold text-gy900 shrink-0 mt-0.5">{v.codigo || "S/C"}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] font-medium text-gy900">{v.nombre}</div>
                  <div className="text-[12px] text-red-700 mt-0.5">{v.alerta_cobranza}</div>
                  <div className="text-[10px] text-gy400 mt-1">
                    {v.alerta_cobranza_por?.nombre ? `${v.alerta_cobranza_por.nombre} · ` : ""}
                    {v.alerta_cobranza_actualizada_en ? new Date(v.alerta_cobranza_actualizada_en).toLocaleString("es-AR") : ""}
                  </div>
                </div>
                <button type="button"
                  onClick={() => elegir({ id: v.id, codigo: v.codigo, nombre: v.nombre, alerta_cobranza: v.alerta_cobranza })}
                  className="shrink-0 text-[11px] font-medium text-g700 hover:text-g900 hover:underline">
                  Editar
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
