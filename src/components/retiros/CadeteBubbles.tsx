const PALETTE = [
  "#2d8547", "#b6472f", "#3b6ea5", "#a3487a",
  "#c98a2b", "#5a6270", "#1a5c2e", "#7a4e9e",
  "#2f8f8f", "#9a5b2e",
];

function colorFor(nombre: string) {
  const sum = Array.from(nombre).reduce((s, c) => s + c.charCodeAt(0), 0);
  return PALETTE[sum % PALETTE.length];
}

function iniciales(nombre: string) {
  const partes = nombre.trim().split(/\s+/);
  if (partes.length >= 2) return (partes[0][0] + partes[1][0]).toUpperCase();
  return nombre.slice(0, 2).toUpperCase();
}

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
    <div className="flex gap-4 overflow-x-auto pb-1 -mb-1">
      {personal.map((p) => {
        const activo = p.id === selectedId;
        return (
          <a
            key={p.id}
            href={`/retiros/por-personal?personal=${p.id}&fecha=${fecha}`}
            className="flex flex-col items-center gap-1 shrink-0 w-[68px] group"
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
