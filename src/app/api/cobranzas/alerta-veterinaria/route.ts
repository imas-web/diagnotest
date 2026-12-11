import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Quién puede cargar/sacar una alerta de cobranza sobre una veterinaria.
// No queda reservado a Admin: cobranzas la necesita en el día a día, sin
// pasar por Dirección cada vez.
const ROLES_PERMITIDOS = ["cobranzas", "dueno", "super_admin"];

async function requireRol() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "No autenticado", status: 401 as const };
  const { data: profile } = await supabase.from("profiles").select("rol").eq("id", user.id).single();
  if (!profile || !ROLES_PERMITIDOS.includes(profile.rol)) {
    return { error: "No tenés permiso para esta acción", status: 403 as const };
  }
  return { user };
}

// GET ?q=texto → busca veterinarias por código o nombre (para elegir cuál marcar).
export async function GET(req: Request) {
  const guard = await requireRol();
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (!q) return NextResponse.json({ veterinarias: [] });

  const admin = createAdminClient();
  // Busca por código o nombre — limitado para no devolver de más con un padrón de +3000.
  const { data, error } = await admin
    .from("veterinarias")
    .select("id, codigo, nombre, alerta_cobranza")
    .or(`codigo.ilike.%${q}%,nombre.ilike.%${q}%`)
    .order("nombre")
    .limit(20);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ veterinarias: data ?? [] });
}

// POST { veterinariaId, mensaje } → guarda la alerta. mensaje vacío/null = la saca.
export async function POST(req: Request) {
  const guard = await requireRol();
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  let body: { veterinariaId?: string; mensaje?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Body inválido" }, { status: 400 }); }

  const veterinariaId = body.veterinariaId;
  if (!veterinariaId) return NextResponse.json({ error: "Falta la veterinaria" }, { status: 400 });
  const mensaje = (body.mensaje ?? "").trim() || null;

  const admin = createAdminClient();

  const { data: vet, error: vetErr } = await admin
    .from("veterinarias")
    .select("id, codigo, nombre, alerta_cobranza")
    .eq("id", veterinariaId)
    .single();
  if (vetErr || !vet) return NextResponse.json({ error: "Veterinaria no encontrada" }, { status: 404 });

  const { error } = await admin
    .from("veterinarias")
    .update({
      alerta_cobranza: mensaje,
      alerta_cobranza_actualizada_en: new Date().toISOString(),
      alerta_cobranza_por: guard.user.id,
    })
    .eq("id", veterinariaId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await admin.from("auditoria").insert({
    entidad: "veterinaria",
    entidad_id: veterinariaId,
    accion: mensaje ? "Alerta de cobranza cargada" : "Alerta de cobranza quitada",
    campo_modificado: "alerta_cobranza",
    valor_anterior: vet.alerta_cobranza,
    valor_nuevo: mensaje,
    usuario_id: guard.user.id,
  });

  return NextResponse.json({ ok: true });
}
