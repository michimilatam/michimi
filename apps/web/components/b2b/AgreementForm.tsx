"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

type Opt = { id: string; label: string };

/** Alta de acuerdo de distribución. La base rechaza si choca con la exclusividad (QA-007). */
export function AgreementForm({ brands, distributors, territories }: { brands: Opt[]; distributors: Opt[]; territories: Opt[] }) {
  const router = useRouter();
  const [exception, setException] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().rpc("b2b_save_agreement", {
      p_id: null, p_brand: String(f.get("brand")), p_distributor: String(f.get("dist")), p_territory: String(f.get("territory")),
      p_starts: String(f.get("starts")), p_ends: String(f.get("ends") ?? "") || null, p_status: String(f.get("status")),
      p_is_exception: exception, p_reason: exception ? String(f.get("reason") ?? "") : null, p_channel: "tradicional",
    });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    form.reset(); setException(false);
    router.refresh();
  }
  if (!brands.length || !distributors.length) return <p className="text-sm text-ink-soft">Para cargar acuerdos hace falta al menos una marca activa y un distribuidor aprobado.</p>;
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-card p-4">
      <h2 className="w-full font-semibold">Nuevo acuerdo de distribución</h2>
      <label className="text-xs">Marca<select name="brand" className="field w-auto">{brands.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
      <label className="text-xs">Distribuidor<select name="dist" className="field w-auto">{distributors.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
      <label className="text-xs">Territorio<select name="territory" className="field w-auto">{territories.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
      <label className="text-xs">Desde<input name="starts" type="date" required className="field w-auto" /></label>
      <label className="text-xs">Hasta (opcional)<input name="ends" type="date" className="field w-auto" /></label>
      <label className="text-xs">Estado<select name="status" className="field w-auto"><option value="borrador">Borrador</option><option value="activo">Activo</option></select></label>
      <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={exception} onChange={(e) => setException(e.target.checked)} /> Excepción (distribuidor adicional)</label>
      {exception && <label className="min-w-48 flex-1 text-xs">Motivo de la excepción<input name="reason" required className="field" /></label>}
      <button disabled={busy} className="btn-primary h-11">Guardar</button>
      {exception && <p className="w-full text-xs text-ink-soft">Una excepción solo se activa cuando Michimi la aprueba.</p>}
      {error && <p className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}
