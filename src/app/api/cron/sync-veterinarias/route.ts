import { NextRequest, NextResponse } from "next/server";
import { sincronizarVeterinarias } from "@/lib/veterinarias/sincronizar";
import { createAdminClient } from "@/lib/supabase/admin";

// Sincronización automática diaria del maestro de veterinarias (ver
// vercel.json → crons). No hay sesión de usuario acá: la llama el cron de
// Vercel, que manda Authorization: Bearer $CRON_SECRET (variable que Vercel
// agrega solo cuando CRON_SECRET está seteada en el proyecto). El link del
// Sheet no se guarda en ningún lado del navegador para esto — queda en la
// variable de entorno VETERINARIAS_SHEET_URL, porque acá no hay un admin
// tipeándolo cada vez.
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization");
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const sheetUrl = process.env.VETERINARIAS_SHEET_URL;
  if (!sheetUrl) {
    return NextResponse.json({ error: "Falta configurar VETERINARIAS_SHEET_URL" }, { status: 500 });
  }

  const resultado = await sincronizarVeterinarias(sheetUrl);

  // Auditoría: para poder ver desde la app cuándo corrió sola por última vez
  // y si tuvo errores, sin tener que ir a buscar los logs de Vercel.
  const admin = createAdminClient();
  await admin.from("auditoria").insert({
    entidad: "veterinarias",
    entidad_id: "sync-automatico",
    accion: "Sincronización automática (cron diario)",
    campo_modificado: null,
    valor_anterior: null,
    valor_nuevo: resultado.ok
      ? `${resultado.resumen.creados} nuevas, ${resultado.resumen.actualizados} actualizadas, ${resultado.resumen.errores} con error`
      : `Error: ${resultado.error}`,
    usuario_id: null,
  });

  if (!resultado.ok) return NextResponse.json({ error: resultado.error }, { status: 400 });
  return NextResponse.json(resultado);
}
