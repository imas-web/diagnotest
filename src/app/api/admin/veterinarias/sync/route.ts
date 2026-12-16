import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sincronizarVeterinarias } from "@/lib/veterinarias/sincronizar";

// Sincronizaciones grandes (miles de filas) necesitan más margen que el default.
export const maxDuration = 60;

async function requireSuperAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "No autenticado", status: 401 as const };
  const { data: profile } = await supabase.from("profiles").select("rol").eq("id", user.id).single();
  if (profile?.rol !== "super_admin") return { error: "Solo el super administrador puede sincronizar", status: 403 as const };
  return { user };
}

// ── POST: sincronizar veterinarias desde el Sheet (botón manual) ──
// La lógica en sí vive en sincronizarVeterinarias() — la comparte con la
// sincronización automática diaria (ver /api/cron/sync-veterinarias).
export async function POST(req: Request) {
  const guard = await requireSuperAdmin();
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  let body: { sheetUrl?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Body inválido" }, { status: 400 }); }

  const resultado = await sincronizarVeterinarias(body.sheetUrl ?? "");
  if (!resultado.ok) return NextResponse.json({ error: resultado.error }, { status: 400 });
  return NextResponse.json(resultado);
}
