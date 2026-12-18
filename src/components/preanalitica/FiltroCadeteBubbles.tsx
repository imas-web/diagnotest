import { colorFor, iniciales } from "@/lib/ui/iniciales";

export type CadeteBubble = { id: string; nombre: string; zona?: string | null };

// Fila de burbujas (una por cadete con fichas pendientes) para elegir con un
// toque a quién filtrar, en vez de tener que escribir el nombre. Todas a la
// vista a la vez (se acomodan en varias filas, no hay que scrollear).
//
// Se identifica por id, no por nombre: hay cadetes distintos con el mismo
// nombre (ej. dos "Franco"), y filtrar por nombre los mezclaba a los dos.
// Cuando el nombre se repite en la lista, se agrega la zona debajo (si la
// tiene) para poder distinguirlos a simple vista.
export function FiltroCadeteBubbles({
  personal,
  activo,
  onSelect,
}: {
  personal: CadeteBubble[];
  activo: string;
  onSelect: (id: string) => void;
}) {
  if (!personal.length) return null;
  const repetidos = new Set(
    Object.entries(
      personal.reduce<Record<string, number>>((acc, p) => {
        acc[p.nombre] = (acc[p.nombre] ?? 0) + 1;
        return acc;
      }, {})
    ).filter(([, n]) => n > 1).map(([nombre]) => nombre)
  );
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-2">
      {personal.map((p) => {
        const seleccionado = activo === p.id;
        const mostrarZona = repetidos.has(p.nombre);
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelect(seleccionado ? "" : p.id)}
            className="flex flex-col items-center gap-1 w-[64px] group"
          >
            <span
              className="w-10 h-10 rounded-full flex items-center justify-center text-white text-[12px] font-bold transition-transform group-hover:scale-105"
              style={{
                backgroundColor: colorFor(p.nombre),
                boxShadow: seleccionado ? `0 0 0 3px #fff, 0 0 0 5px #1a5c2e` : undefined,
              }}
            >
              {iniciales(p.nombre)}
            </span>
            <span className={`text-[10px] text-center leading-tight truncate w-full ${seleccionado ? "font-bold text-g800" : "text-gy600"}`}>
              {p.nombre}
            </span>
            {mostrarZona && (
              <span className="text-[8.5px] text-center leading-tight truncate w-full text-gy400">
                {p.zona || "sin zona"}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
