import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { withTimeout } from "@/lib/supabase/withTimeout";
import { Topbar } from "@/components/layout/Topbar";
import { PreanaliticaBandeja } from "@/components/preanalitica/PreanaliticaBandeja";
import { MuestrasPorCadete } from "@/components/caja/MuestrasPorCadete";
import { landingPathForRole } from "@/lib/utils/roles";
import { adjuntarIndicacionesPedido } from "@/lib/preanalitica/indicacionesPedido";

// Siempre dinámico: con la caché por tiempo (ISR), una regeneración en vuelo
// de una tablet lenta podía terminar DESPUÉS del revalidatePath() de otra que
// recién guardó, pisando el dato recién marcado con uno viejo (la ficha
// "revivía" como pendiente). Sin caché de página no hay ventana para esa carrera.
export const dynamic = "force-dynamic";

const ROLES_BANDEJA = ["preanalitica", "dueno", "super_admin"];

export default async function PreanaliticaPage() {
  // Auth + rol. Solo para el guard de acceso.
  const { user, profile: perfil } = await getMyProfile();
  if (!user) redirect("/login");
  if (!perfil || !ROLES_BANDEJA.includes(perfil.rol)) redirect(landingPathForRole(perfil?.rol));

  // La bandeja se LEE con el cliente admin (service role): no depende de la
  // sesión ni de RLS, que bajo carga/refresco podían devolver 0 filas sin error
  // y hacían aparecer los controles en 0 hasta recargar a mano.
  const supabase = createAdminClient();

  // Todo lo pendiente/observado, sin filtrar por fecha: lo que quedó sin
  // controlar de días anteriores tiene que seguir viéndose. La bandeja lo
  // agrupa por fecha operativa (como si la fecha fuera un cadete más).
  // !inner + filtros sobre el retiro: la bandeja no muestra controles de
  // retiros anulados ni de duplicados sospechosos (esos van a su propia
  // pantalla de revisión, no al control de preanalítica).
  const SELECT = `
      *,
      retiro:retiro_id!inner(
        id, cantidad_muestras, comentarios, urgente, fecha_operativa, timestamp_carga,
        veterinaria_texto_original, codigo_original, comprobante_url, segunda_visita, pedido_id,
        personal_id, personal:personal_id(nombre, zona:zona_base_id(nombre)),
        veterinaria:veterinaria_id(codigo, nombre)
      )
    `;
  const lista = () => supabase
    .from("control_preanalitica").select(SELECT)
    .in("estado", ["pendiente", "observado"])
    .eq("retiro.anulado", false)
    .neq("retiro.estado", "duplicado_sospechoso")
    .order("created_at", { ascending: true });
  const conteo = () => supabase
    .from("control_preanalitica")
    .select("id, retiro:retiro_id!inner(anulado, estado)", { count: "exact", head: true })
    .in("estado", ["pendiente", "observado"])
    .eq("retiro.anulado", false)
    .neq("retiro.estado", "duplicado_sospechoso");

  // Robustez: bajo carga la consulta puede fallar o volver corta y, si mostramos
  // eso como "0 pendientes", preanalítica cree que terminó. Reintentamos y
  // cruzamos con un conteo liviano; solo aceptamos el resultado si no hubo error
  // y la cantidad traída coincide con el conteo (o el conteo no está disponible).
  // Cada intento con su propio timeout: si Supabase no responde, en vez de
  // colgarse hasta el límite duro de Vercel fallamos rápido y reintentamos.
  let controles: Record<string, unknown>[] = [];
  for (let intento = 0; intento < 3; intento++) {
    try {
      const [{ data, error }, { count }] = await Promise.all([
        withTimeout(lista(), 15000),
        withTimeout(conteo(), 15000),
      ]);
      controles = (data ?? []) as Record<string, unknown>[];
      if (!error && (count == null || controles.length >= count)) break;
    } catch {
      // timeout o error de red: se reintenta en la siguiente vuelta
    }
    if (intento < 2) await new Promise((r) => setTimeout(r, 200));
  }
  try {
    await withTimeout(adjuntarIndicacionesPedido(supabase, controles), 10000);
  } catch {
    // no crítico: la bandeja se muestra igual, solo sin el detalle del pedido
  }

  return (
    <div>
      <Topbar title="Bandeja Preanalítica" />
      <div className="p-6 space-y-4">
        {/* Muestras + Bolsas por cadete: preanalítica controla acá las bolsas que
            recibe de cada cadete al llegar (V1/V2 editables). */}
        <MuestrasPorCadete />

        <PreanaliticaBandeja controles={controles ?? []} usuarioId={user.id} usuarioNombre={perfil.nombre} />
      </div>
    </div>
  );
}
