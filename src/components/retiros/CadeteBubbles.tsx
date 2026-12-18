import { colorFor, iniciales } from "@/lib/ui/iniciales";

export function CadeteBubbles({
  personal,
  selectedId,
  fecha,
}: {
  personal: { id: string; nombre: string }[];
  selectedId: string;
  fecha: string;
}) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-2">
      {personal.map((p) => {
        const activo = p.id === selectedId;
        return (
          <a
            key={p.id}
            href={`/retiros/por-personal?personal=${p.id}&fecha=${fecha}`}
            className="flex flex-col items-center gap-1 w-[64px] group"
          >
            <span
              className="w-12 h-12 rounded-full flex items-center justify-center text-white text-[14px] font-bold transition-transform group-hover:scale-105"
              style={{
                backgroundColor: colorFor(p.nombre),
                boxShadow: activo ? `0 0 0 3px #fff, 0 0 0 5px #1a5c2e` : undefined,
              }}
            >
              {iniciales(p.nombre)}
            </span>
            <span className={`text-[10.5px] text-center leading-tight truncate w-full ${activo ? "font-bold text-g800" : "text-gy600"}`}>
              {p.nombre}
            </span>
          </a>
        );
      })}
    </div>
  );
}
