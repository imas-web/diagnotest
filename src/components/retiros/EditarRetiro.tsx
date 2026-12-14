"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/ToastNotification";

// Corrección manual de un retiro por dirección/jefe de logística — mismo
// permiso que ya tenía habilitado /api/retiros/editar del lado del servidor,
// solo que hasta ahora nada en esta pantalla lo llamaba. Pensado para el caso
// típico: el cadete se equivocó al tipear el importe o las muestras.
// No toca la veterinaria (eso sigue siendo cosa del cadete, con su buscador).
interface RetiroEditable {
  id: string;
  veterinariaId: string | null;
  veterinariaTextoOriginal: string | null;
  codigoOriginal: string | null;
  etiqueta: string;
  cantidadMuestras: number;
  importeDeclarado: number;
  metodoPago: string | null;
  comentarios: string | null;
  urgente: boolean;
}

const METODOS = [
  { value: "efectivo", label: "Efectivo" },
  { value: "transferencia", label: "Transferencia" },
  { value: "mercado_pago", label: "Mercado Pago" },
];

export function EditarRetiro({ retiro }: { retiro: RetiroEditable }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [muestras, setMuestras] = useState(String(retiro.cantidadMuestras));
  const [importe, setImporte] = useState(String(retiro.importeDeclarado));
  const [metodoPago, setMetodoPago] = useState(retiro.metodoPago ?? "efectivo");
  const [comentarios, setComentarios] = useState(retiro.comentarios ?? "");
  const [urgente, setUrgente] = useState(retiro.urgente);
  const [guardando, setGuardando] = useState(false);

  function abrir() {
    setMuestras(String(retiro.cantidadMuestras));
    setImporte(String(retiro.importeDeclarado));
    setMetodoPago(retiro.metodoPago ?? "efectivo");
    setComentarios(retiro.comentarios ?? "");
    setUrgente(retiro.urgente);
    setAbierto(true);
  }

  async function guardar() {
    const importeNum = Math.max(0, Number(importe) || 0);
    setGuardando(true);
    const res = await fetch("/api/retiros/editar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: retiro.id,
        veterinaria_id: retiro.veterinariaId,
        veterinaria_texto_original: retiro.veterinariaTextoOriginal,
        codigo_original: retiro.codigoOriginal,
        cantidad_muestras: Math.max(0, Math.trunc(Number(muestras) || 0)),
        importe_declarado: importeNum,
        metodo_pago: importeNum > 0 ? metodoPago : null,
        comentarios: comentarios.trim() || null,
        urgente,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setGuardando(false);
    if (!res.ok) { toast("error", json.error ?? "No se pudo guardar"); return; }
    toast("success", "Retiro actualizado ✓");
    setAbierto(false);
    router.refresh();
  }

  return (
    <>
      <button onClick={abrir} title="Editar retiro"
        className="px-2 py-1 text-[11px] bg-white border border-gy200 text-g700 rounded-[6px] hover:bg-g50 flex items-center gap-1">
        <i className="ti ti-pencil text-[13px]" />
      </button>

      {abierto && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => !guardando && setAbierto(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-gy100 flex items-center gap-2.5">
              <i className="ti ti-pencil text-g600 text-[18px]" />
              <span className="text-[14px] font-semibold flex-1 truncate">Editar · {retiro.etiqueta}</span>
              <button onClick={() => setAbierto(false)} disabled={guardando} className="text-gy400 hover:text-gy800">
                <i className="ti ti-x text-[18px]" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-gy600 mb-1">Muestras</label>
                  <input type="number" min="0" value={muestras} onChange={(e) => setMuestras(e.target.value)}
                    className="w-full px-3 py-2 border-2 border-gy200 rounded-[8px] text-[14px] font-bold focus:outline-none focus:border-g500" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gy600 mb-1">Importe</label>
                  <input type="number" min="0" value={importe} onChange={(e) => setImporte(e.target.value)}
                    className="w-full px-3 py-2 border-2 border-gy200 rounded-[8px] text-[14px] font-bold focus:outline-none focus:border-g500" />
                </div>
              </div>
              {Number(importe) > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-gy600 mb-1">Tipo de pago</label>
                  <select value={metodoPago} onChange={(e) => setMetodoPago(e.target.value)}
                    className="w-full px-3 py-2 border-2 border-gy200 rounded-[8px] text-[13px] focus:outline-none focus:border-g500">
                    {METODOS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-gy600 mb-1">Comentarios</label>
                <input type="text" value={comentarios} onChange={(e) => setComentarios(e.target.value)}
                  className="w-full px-3 py-2 border-2 border-gy200 rounded-[8px] text-[12px] focus:outline-none focus:border-g500" />
              </div>
              <label className="flex items-center gap-2 text-[12px] text-gy700 cursor-pointer">
                <input type="checkbox" checked={urgente} onChange={(e) => setUrgente(e.target.checked)} className="accent-red-600" />
                Urgente
              </label>
              <div className="flex items-center gap-2 pt-1">
                <button onClick={guardar} disabled={guardando}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3.5 py-2 bg-g700 text-white text-[13px] font-semibold rounded-[8px] hover:bg-g800 disabled:opacity-50">
                  {guardando
                    ? <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    : <i className="ti ti-device-floppy text-[14px]" />}
                  Guardar
                </button>
                <button onClick={() => setAbierto(false)} disabled={guardando}
                  className="px-3.5 py-2 text-[13px] font-medium bg-white text-gy600 border border-gy200 rounded-[8px] hover:bg-gy50">
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
