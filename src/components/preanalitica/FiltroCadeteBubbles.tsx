import { colorFor, iniciales } from "@/lib/ui/iniciales";

// Fila de burbujas (una por cadete con fichas pendientes) para elegir con un
// toque a quién filtrar, en vez de tener que escribir el nombre. Todas a la
// vista a la vez (se acomodan en varias filas, no hay que scrollear).
export function FiltroCadeteBubbles({
  nombres,
  activo,
  onSelect,
}: {
  nombres: string[];
  activo: string;
  onSelect: (nombre: string) => void;
}) {
  if (!nombres.length) return null;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-2">
      {nombres.map((nombre) => {
        const seleccionado = activo.trim().toLowerCase() === nombre.toLowerCase();
        return (
          <button
            key={nombre}
            type="button"
            onClick={() => onSelect(seleccionado ? "" : nombre)}
            className="flex flex-col items-center gap-1 w-[60px] group"
          >
            <span
              className="w-10 h-10 rounded-full flex items-center justify-center text-white text-[12px] font-bold transition-transform group-hover:scale-105"
              style={{
                backgroundColor: colorFor(nombre),
                boxShadow: seleccionado ? `0 0 0 3px #fff, 0 0 0 5px #1a5c2e` : undefined,
              }}
            >
              {iniciales(nombre)}
            </span>
            <span className={`text-[10px] text-center leading-tight truncate w-full ${seleccionado ? "font-bold text-g800" : "text-gy600"}`}>
              {nombre}
            </span>
          </button>
        );
      })}
    </div>
  );
}
