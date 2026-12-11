import { redirect } from "next/navigation";
import { unstable_cache } from "next/cache";
import { createClient, getMyProfile } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { withTimeout } from "@/lib/supabase/withTimeout";
import { MobileHome } from "@/components/mobile/MobileHome";
import { todayISO } from "@/lib/utils/dates";

// Sin esto, si Supabase responde lento cualquiera de estas consultas se
// cuelga hasta el límite duro de Vercel (300s) en vez de fallar rápido y
// mostrar la pantalla con lo que sí se pudo traer.
const DB_TIMEOUT = 15000;

type VetRow = { id: string; codigo: string; nombre: string; telefono: string | null; direccion: string | null; alerta_cobranza: string | null };

// El padrón de veterinarias (+3000 filas) es el MISMO para todos los
// cadetes y cambia poquísimo — antes se repaginaba entero (4 pedidos
// SECUENCIALES a Supabase) en cada carga de /inicio, de CADA cadete, todo
// el día. Con ~20+ cadetes abriendo/refrescando la app seguido, eso es
// carga redundante constante sobre el mismo Supabase que usa todo el resto
// del sistema. Se cachea 5 minutos: un cambio de veterinaria tarda como
// mucho eso en reflejarse acá, que es aceptable para este dato.
const obtenerVeterinariasActivas = unstable_cache(
  async (): Promise<VetRow[]> => {
    const admin = createAdminClient();
    const vets: VetRow[] = [];
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await admin
        .from("veterinarias")
        .select("id, codigo, nombre, telefono, direccion, alerta_cobranza")
        .eq("activa", true)
        .order("nombre")
        .range(from, from + PAGE - 1);
      if (error || !data?.length) break;
      vets.push(...(data as VetRow[]));
      if (data.length < PAGE) break;
    }
    return vets;
  },
  ["veterinarias-activas-cadete"],
  { revalidate: 300 }
);

export default async function InicioPage() {
  const { user, profile } = await getMyProfile();
  if (!user) redirect("/login");

  // Solo personal de logística usa la vista mobile; el resto al dashboard
  if (profile?.rol !== "personal_logistica") redirect("/dashboard");

  const supabase = await createClient();

  let personal: { id: string; nombre: string; zona: unknown } | null = null;
  try {
    const { data } = await withTimeout(
      supabase.from("personal").select("id, nombre, zona:zona_base_id(nombre)").eq("profile_id", user.id).single(),
      DB_TIMEOUT
    );
    personal = data;
  } catch {
    // Supabase no respondió a tiempo: seguimos sin datos de personal en vez de colgar la página.
  }

  const personalId = personal?.id ?? "";
  const zonaNombre = (personal?.zona as { nombre?: string } | null)?.nombre ?? "Sin zona";

  // El maestro de veterinarias (>3000 filas, paginado) ahora se trae cacheado
  // — ver obtenerVeterinariasActivas arriba — en vez de repaginarlo entero
  // en cada carga de esta pantalla.
  let vets: VetRow[] = [];
  try {
    vets = await withTimeout(obtenerVeterinariasActivas(), DB_TIMEOUT);
  } catch {
    // timeout o Supabase lento: seguimos con la pantalla sin el padrón fresco
  }

  let pedidos: PedidoMobile[] = [];
  if (personalId) {
    try {
      const { data } = await withTimeout(
        supabase
          .from("pedidos_retiro")
          .select(`
            id, estado, urgente, detalle, materiales, created_at, fecha_limite,
            veterinaria:veterinaria_id(id, nombre, codigo)
          `)
          .eq("personal_asignado_id", personalId)
          .in("estado", ["asignado", "en_proceso"])
          .order("created_at", { ascending: true }),
        DB_TIMEOUT
      );

      pedidos = (data ?? []).map((p) => {
        const vet = p.veterinaria as { id?: string; nombre?: string; codigo?: string } | null;
        return {
          id: p.id,
          estado: p.estado,
          urgente: p.urgente,
          detalle: p.detalle,
          materiales: (p.materiales as string[] | null) ?? null,
          created_at: p.created_at,
          fecha_limite: p.fecha_limite,
          veterinaria_id: vet?.id ?? null,
          veterinaria_nombre: vet?.nombre ?? "Veterinaria",
          veterinaria_codigo: vet?.codigo ?? "",
        };
      });
    } catch {
      // timeout: la solapa de pedidos queda vacía en vez de colgar toda la página
    }
  }

  // Retiros del día de este cadete — alimentan la solapa "Resumen".
  let retirosHoy: RetiroResumen[] = [];
  if (personalId) {
    try {
      const { data } = await withTimeout(
        supabase
          .from("retiros")
          .select(`
            id, veterinaria_id, veterinaria_texto_original, codigo_original, importe_declarado,
            cantidad_muestras, metodo_pago, comentarios, urgente, timestamp_carga,
            control_preanalitica:control_preanalitica(estado),
            control_cobranzas:control_cobranzas(estado)
          `)
          .eq("personal_id", personalId)
          .eq("fecha_operativa", todayISO())
          .eq("anulado", false)
          .neq("estado", "duplicado_sospechoso" as never)
          .order("timestamp_carga", { ascending: false }),
        DB_TIMEOUT
      );

      retirosHoy = (data ?? []).map((r) => {
        const pre = (Array.isArray(r.control_preanalitica) ? r.control_preanalitica[0] : r.control_preanalitica) as { estado?: string } | null;
        const cob = (Array.isArray(r.control_cobranzas) ? r.control_cobranzas[0] : r.control_cobranzas) as { estado?: string } | null;
        // Editable por el cadete solo mientras nadie lo procesó: pendiente (o sin
        // control) en preanalítica Y en cobranzas.
        const editable = (!pre || pre.estado === "pendiente") && (!cob || cob.estado === "pendiente");
        return {
          id: r.id,
          veterinaria: r.veterinaria_texto_original ?? "Veterinaria",
          codigo: r.codigo_original ?? "",
          importe: Number(r.importe_declarado ?? 0),
          muestras: Number(r.cantidad_muestras ?? 0),
          veterinariaId: r.veterinaria_id ?? null,
          metodoPago: r.metodo_pago ?? null,
          comentarios: r.comentarios ?? null,
          urgente: !!r.urgente,
          editable,
        };
      });
    } catch {
      // timeout: el resumen del día queda vacío en vez de colgar toda la página
    }
  }

  // Gastos de la caja abierta de hoy (sin rendir todavía) — para mostrarle al
  // cadete cuánto efectivo debería tener en la mano (ingreso en efectivo menos
  // estos gastos), sin que tenga que hacer la cuenta a mano. Una diferencia de
  // caja "invalidada" (declaró su conteo y DESPUÉS cargó/editó un retiro de
  // hoy) no entra en la cuenta — ya no representa el efectivo actual — pero no
  // se pierde: se le avisa al cadete que tiene que volver a confirmarla.
  let totalGastosHoy = 0;
  let diferenciaCajaDesactualizada = false;
  if (personalId) {
    try {
      const { data } = await withTimeout(
        supabase
          .from("gastos")
          .select("monto, tipo, invalidada_en")
          .eq("personal_id", personalId)
          .eq("fecha_operativa", todayISO())
          .is("rendicion_id", null),
        DB_TIMEOUT
      );
      const gastos = data ?? [];
      totalGastosHoy = gastos.filter((g) => !g.invalidada_en).reduce((s, g) => s + Number(g.monto ?? 0), 0);
      diferenciaCajaDesactualizada = gastos.some((g) => g.tipo === "diferencia_caja" && g.invalidada_en);
    } catch {
      // timeout: queda en 0 en vez de colgar toda la página
    }
  }

  return (
    <MobileHome
      nombre={profile?.nombre ?? personal?.nombre ?? "Personal"}
      zonaNombre={zonaNombre}
      diferenciaCajaDesactualizada={diferenciaCajaDesactualizada}
      personalId={personalId}
      profileId={user.id}
      veterinarias={vets ?? []}
      pedidos={pedidos}
      retirosHoy={retirosHoy}
      totalGastosHoy={totalGastosHoy}
    />
  );
}

export interface RetiroResumen {
  id: string;
  veterinaria: string;
  codigo: string;
  importe: number;
  muestras: number;
  // Presentes solo para los retiros del servidor (no para los offline sin sync).
  veterinariaId?: string | null;
  metodoPago?: string | null;
  comentarios?: string | null;
  urgente?: boolean;
  editable?: boolean;
}

export interface PedidoMobile {
  id: string;
  estado: string;
  urgente: boolean;
  detalle: string | null;
  materiales: string[] | null;
  created_at: string;
  fecha_limite: string;
  veterinaria_id: string | null;
  veterinaria_nombre: string;
  veterinaria_codigo: string;
}
