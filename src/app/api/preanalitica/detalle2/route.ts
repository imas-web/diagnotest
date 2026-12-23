import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { withTimeout } from "@/lib/supabase/withTimeout";
import { revalidarPreanalitica } from "@/lib/preanalitica/revalidar";

const DB_TIMEOUT = 15000;
const ROLES_PERMITIDOS = ["preanalitica", "super_admin"];

// Guarda SOLO la observación del Control 2 — nunca toca estado, control_1,
// control_2, etiquetas ni responsables. El autoguardado de este campo
// (dispara al salir de la cajita de texto) usaba antes /validar mandando el
// control completo con estado fijo en "pendiente": si alguien solo escribía
// una nota después de que la ficha ya estaba en "Controlado OK", la volvía a
// pendiente sin que nadie la tocara. Con un endpoint propio eso ya no puede
// pasar, sea cual sea el estado real en ese momento.
export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    const { data: profile } = await withTimeout(
      supabase.from("profiles").select("rol").eq("id", user.id).single(),
      DB_TIMEOUT
    );
    if (!profile || !ROLES_PERMITIDOS.includes(profile.rol)) {
      return NextResponse.json({ error: "No tenés permiso para controlar preanalítica" }, { status: 403 });
    }

    let body: { controlId?: string; detalle2?: string };
    try { body = await req.json(); } catch { return NextResponse.json({ error: "Body inválido" }, { status: 400 }); }
    const controlId = body.controlId;
    if (!controlId) return NextResponse.json({ error: "Falta el control" }, { status: 400 });
    const detalle2 = (body.detalle2 ?? "").trim() || null;

    const admin = createAdminClient();
    const { error } = await withTimeout(
      admin.from("control_preanalitica").update({ detalle_2: detalle2 }).eq("id", controlId),
      DB_TIMEOUT
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    revalidarPreanalitica();
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Error desconocido";
    return NextResponse.json({ error: `No se pudo guardar, probá de nuevo (${message})` }, { status: 504 });
  }
}
