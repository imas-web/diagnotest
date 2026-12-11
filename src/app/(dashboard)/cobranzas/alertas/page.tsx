import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Topbar } from "@/components/layout/Topbar";
import { AlertasVeterinaria } from "@/components/cobranzas/AlertasVeterinaria";
import { landingPathForRole } from "@/lib/utils/roles";

const ROLES_PAGINA = ["cobranzas", "dueno", "super_admin"];

export const dynamic = "force-dynamic";

export default async function AlertasVeterinariaPage() {
  const { user, profile } = await getMyProfile();
  if (!user) redirect("/login");
  if (!profile || !ROLES_PAGINA.includes(profile.rol)) redirect(landingPathForRole(profile?.rol));

  const admin = createAdminClient();
  const { data: activasRaw } = await admin
    .from("veterinarias")
    .select("id, codigo, nombre, alerta_cobranza, alerta_cobranza_actualizada_en, alerta_cobranza_por:alerta_cobranza_por(nombre)")
    .not("alerta_cobranza", "is", null)
    .order("alerta_cobranza_actualizada_en", { ascending: false });

  // El embed de alerta_cobranza_por puede venir como objeto o como array de
  // 1 según cómo PostgREST infiera la cardinalidad del join — se normaliza acá.
  const activas = (activasRaw ?? []).map((v) => ({
    ...v,
    alerta_cobranza_por: (Array.isArray(v.alerta_cobranza_por) ? v.alerta_cobranza_por[0] : v.alerta_cobranza_por) ?? null,
  }));

  return (
    <div>
      <Topbar title="Alertas de cobranza por veterinaria" />
      <div className="p-6 space-y-4">
        <div className="flex items-start gap-3 bg-amber-bg border border-amber/40 rounded-[10px] px-4 py-3 text-[12px] text-amber-text">
          <i className="ti ti-alert-triangle text-[16px] mt-0.5 shrink-0" />
          <div>
            Marcá acá una veterinaria con la que hay un problema de cobro. El cadete va a ver el aviso apenas la elija al cargar un retiro nuevo — no bloquea la carga, solo avisa.
            Puede tardar hasta 5 minutos en reflejarse en la app del cadete.
          </div>
        </div>
        <AlertasVeterinaria activasIniciales={activas} />
      </div>
    </div>
  );
}
