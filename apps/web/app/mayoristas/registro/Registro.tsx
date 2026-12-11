"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage, parseCi, parseRuc, RETAIL_TYPES, ORG_KIND_LABEL, type OrgKind } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

export function Registro({ kind }: { kind: Exclude<OrgKind, "operador"> }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Solo los comercios pueden registrarse con cédula (sin RUC); distribuidoras y marcas facturan con RUC.
  const [doc, setDoc] = useState<"ruc" | "ci">("ruc");
  const useCi = kind === "minorista" && doc === "ci";

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const f = new FormData(e.currentTarget);
    const ruc = useCi ? null : parseRuc(String(f.get("ruc") ?? ""));
    const ci = useCi ? parseCi(String(f.get("ci") ?? "")) : null;
    if (!useCi && !ruc) return setError(kind === "minorista" ? "El RUC no está bien. Escribilo con el guion y el último número, como en tu factura: 80012345-6. Si no tenés RUC, elegí “No, uso mi cédula”." : "Revisá el RUC: escribilo como 80012345-6 (con el dígito verificador).");
    if (useCi && !ci) return setError("La cédula no está bien. Escribí solo los números, sin puntos: 1234567.");
    const legal = String(f.get("legal_name") ?? "").trim();
    const trade = String(f.get("trade_name") ?? "").trim() || legal;
    if (legal.length < 2) return setError(useCi ? "Escribí tu nombre completo." : "Escribí la razón social.");
    setBusy(true);
    const { data, error } = await supabaseBrowser().rpc("b2b_register_org", {
      p_kind: kind, p_legal_name: legal, p_trade_name: trade, p_ruc: ruc?.ruc ?? null, p_ruc_dv: ruc?.dv ?? null, p_ci: ci,
      p_phone: String(f.get("phone") ?? ""), p_email: String(f.get("email") ?? ""), p_retail_type: kind === "minorista" ? String(f.get("retail_type") ?? "") : null,
    });
    setBusy(false);
    if (error || !data) return setError(b2bErrorMessage(error?.message));
    router.push(kind === "minorista" ? `/mayoristas/comercio?org=${data}&nuevo=1` : "/mayoristas/panel");
  }

  return (
    <form onSubmit={onSubmit} className="mx-auto max-w-xl space-y-4" noValidate>
      <header>
        <p className="text-sm font-semibold text-ink-soft">Mayoristas · {ORG_KIND_LABEL[kind]}</p>
        <h1 className="text-3xl font-bold">{kind === "minorista" ? "Registrá tu negocio" : kind === "distribuidor" ? "Registrá tu distribuidora" : "Registrá tu marca"}</h1>
        <p className="text-ink-soft">Revisamos los datos antes de habilitar compras o ventas. Te avisamos cuando quede aprobado.</p>
        {kind === "minorista" && (
          <p className="mt-3 rounded-card border border-lima-deep bg-card p-3 text-sm">💡 Paso 1 de 2. Tarda unos 3 minutos: tené a mano tu RUC o tu cédula. En el paso 2 marcás tu local en el mapa.</p>
        )}
      </header>
      {kind === "minorista" && (
        <fieldset>
          <legend className="label">¿Tu negocio tiene RUC?</legend>
          <div className="flex gap-2">
            <button type="button" aria-pressed={doc === "ruc"} onClick={() => setDoc("ruc")} className={doc === "ruc" ? "btn-primary flex-1" : "btn-ghost flex-1"}>Sí, tengo RUC</button>
            <button type="button" aria-pressed={doc === "ci"} onClick={() => setDoc("ci")} className={doc === "ci" ? "btn-primary flex-1" : "btn-ghost flex-1"}>No, uso mi cédula</button>
          </div>
        </fieldset>
      )}
      {useCi ? (
        <div>
          <label className="label" htmlFor="ci">Número de cédula</label>
          <input key="ci" id="ci" name="ci" inputMode="numeric" className="field" placeholder="1234567" autoComplete="off" />
          <p className="mt-1 text-xs text-ink-soft">Solo números. Si después sacás RUC, escribinos y lo cambiamos.</p>
        </div>
      ) : (
        <div>
          <label className="label" htmlFor="ruc">RUC con dígito verificador</label>
          <input key="ruc" id="ruc" name="ruc" inputMode="numeric" className="field" placeholder="80012345-6" autoComplete="off" />
          <p className="mt-1 text-xs text-ink-soft">Está en tus facturas o en la constancia de RUC. Escribilo con el guion y el último número (dígito verificador).</p>
        </div>
      )}
      <div>
        <label className="label" htmlFor="legal_name">{useCi ? "Nombre completo (como en la cédula)" : "Razón social"}</label>
        <input id="legal_name" name="legal_name" className="field" />
        <p className="mt-1 text-xs text-ink-soft">{useCi ? "Como figura en tu cédula." : "El nombre que figura en la constancia de RUC. Si sos persona física, es tu nombre."}</p>
      </div>
      <div>
        <label className="label" htmlFor="trade_name">Nombre comercial <span className="font-normal">(cómo te conocen)</span></label>
        <input id="trade_name" name="trade_name" className="field" placeholder={kind === "minorista" ? "Despensa Don Pedro" : undefined} />
        <p className="mt-1 text-xs text-ink-soft">El nombre del cartel, cómo te conocen. Si no tiene, dejalo vacío.</p>
      </div>
      {kind === "minorista" && (
        <div>
          <label className="label" htmlFor="retail_type">Tipo de comercio</label>
          <select id="retail_type" name="retail_type" defaultValue="" className="field">
            <option value="" disabled>Elegí una opción</option>
            {RETAIL_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="phone">Teléfono</label>
          <input id="phone" name="phone" type="tel" inputMode="tel" className="field" placeholder="0981 123456" />
          <p className="mt-1 text-xs text-ink-soft">Te llamamos solo si hay que revisar algún dato. Mejor si tiene WhatsApp.</p>
        </div>
        <div>
          <label className="label" htmlFor="email">Correo</label>
          <input id="email" name="email" type="email" className="field" />
          <p className="mt-1 text-xs text-ink-soft">Ahí te avisamos cuando quede aprobado.</p>
        </div>
      </div>
      {error && <p role="alert" className="rounded-card border border-bad bg-card p-3 text-sm text-bad">⚠️ {error}</p>}
      <button disabled={busy} className="btn-primary w-full">{busy ? "Enviando…" : kind === "minorista" ? "Siguiente: marcar mi local" : "Enviar registro"}</button>
      <p className="text-xs text-ink-soft">Al registrarte declarás que los datos son verdaderos y que podés representar a esta empresa.</p>
    </form>
  );
}
