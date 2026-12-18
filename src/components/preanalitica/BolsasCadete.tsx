"use client";

import { useEffect, useState } from "react";
import { toast } from "@/components/ui/ToastNotification";

// Carga rápida de bolsas (V1/V2) del cadete que se está controlando — al lado
// de su burbuja, en vez de la tabla de arriba de toda la bandeja que casi no
// se usa por estar lejos de donde preanalítica mira mientras controla.
export function BolsasCadete({ personalId, nombre, fecha }: { personalId: string; nombre: string; fecha: string }) {
  const [v1, setV1] = useState("");
  const [v2, setV2] = useState("");
  const [cargado, setCargado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [ok, setOk] = useState(false);

  useEffect(() => {
    setCargado(false);
    setOk(false);
    fetch(`/api/preanalitica/bolsas?personalId=${personalId}&fecha=${fecha}`)
      .then((r) => r.json())
      .then((j) => {
        setV1(j.bolsasV1 == null ? "" : String(j.bolsasV1));
        setV2(j.bolsasV2 == null ? "" : String(j.bolsasV2));
      })
      .catch(() => { /* queda en blanco; se puede cargar igual */ })
      .finally(() => setCargado(true));
  }, [personalId, fecha]);

  async function guardar() {
    setGuardando(true);
    setOk(false);
    const res = await fetch("/api/preanalitica/bolsas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ personalId, fecha, bolsasV1: v1, bolsasV2: v2 }),
    });
    setGuardando(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast("error", j.error ?? "No se pudieron guardar las bolsas");
      return;
    }
    setOk(true);
    setTimeout(() => setOk(false), 1500);
  }

  const inputCls = "w-16 px-2 py-1.5 text-center text-[13px] border-2 border-gy200 rounded-[6px] bg-gy50 focus:outline-none focus:border-g500 focus:bg-white disabled:opacity-50";

  return (
    <div className="flex items-center gap-3 rounded-[10px] border border-gy200 bg-gy50/60 px-3.5 py-2.5 flex-wrap">
      <i className="ti ti-package text-g600 text-[16px]" />
      <span className="text-[12px] font-semibold text-gy700">Bolsas recibidas de {nombre}</span>
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-gy400">V1</span>
        <input type="number" min={0} inputMode="numeric" placeholder="—" disabled={!cargado}
          value={v1} onChange={(e) => setV1(e.target.value)} onBlur={guardar} className={inputCls} />
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-gy400">V2</span>
        <input type="number" min={0} inputMode="numeric" placeholder="—" disabled={!cargado}
          value={v2} onChange={(e) => setV2(e.target.value)} onBlur={guardar} className={inputCls} />
      </div>
      {guardando && <span className="w-3 h-3 border-2 border-gy300 border-t-g600 rounded-full animate-spin" />}
      {ok && <i className="ti ti-check text-g600 text-[14px]" />}
    </div>
  );
}
