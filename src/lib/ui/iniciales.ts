const PALETTE = [
  "#2d8547", "#b6472f", "#3b6ea5", "#a3487a",
  "#c98a2b", "#5a6270", "#1a5c2e", "#7a4e9e",
  "#2f8f8f", "#9a5b2e",
];

export function colorFor(nombre: string) {
  const sum = Array.from(nombre).reduce((s, c) => s + c.charCodeAt(0), 0);
  return PALETTE[sum % PALETTE.length];
}

export function iniciales(nombre: string) {
  const partes = nombre.trim().split(/\s+/);
  if (partes.length >= 2) return (partes[0][0] + partes[1][0]).toUpperCase();
  return nombre.slice(0, 2).toUpperCase();
}
