// Veterinarias que SIEMPRE se tratan como urgentes en preanalítica,
// independientemente del flag "urgente" del retiro — pedido puntual de
// Dirección. Lista a mano (no viene del Sheet de veterinarias): para sumar o
// sacar una, se edita este array.
const CODIGOS_URGENTES = [
  "878", "174", "285", "336", "562", "801", "1037", "1322", "1371", "1975",
  "2041", "266", "2136", "2366", "3135", "3168", "5339", "4876", "5087",
  "6458", "6483", "6553", "8526", "9103",
];

// Compara sin importar ceros a la izquierda ("0878" === "878"): no sabemos
// con qué formato quedó guardado el código en la base.
function normalizar(codigo: string): string {
  return codigo.trim().replace(/^0+(?=\d)/, "");
}

const SET_URGENTES = new Set(CODIGOS_URGENTES.map(normalizar));

export function esVeterinariaUrgente(codigo: string | null | undefined): boolean {
  if (!codigo) return false;
  return SET_URGENTES.has(normalizar(String(codigo)));
}
