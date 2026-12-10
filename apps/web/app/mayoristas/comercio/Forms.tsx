"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

export function NewBranch({ orgId, regions }: { orgId: string; regions: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function locate() {
    setError(null);
    if (!navigator.geolocation) return setError("Tu navegador no permite obtener la ubicación.");
    navigator.geolocation.getCurrentPosition(
      (p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setError("No pudimos obtener la ubicación. Activá el GPS y probá parado en el local."),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pos) return setError("Falta la ubicación: tocá “Usar mi ubicación” estando en el local.");
    const f = new FormData(e.currentTarget);
    setBusy(true);
    const { error } = await supabaseBrowser().from("b2b_branches").insert({
      org_id: orgId, name: String(f.get("name")), address: String(f.get("address")), region: String(f.get("region")), city: String(f.get("city")),
      neighborhood: String(f.get("neighborhood") ?? "") || null, contact_name: String(f.get("contact_name") ?? "") || null,
      contact_phone: String(f.get("contact_phone") ?? "") || null, delivery_notes: String(f.get("delivery_notes") ?? "") || null,
      opening_hours: String(f.get("opening_hours") ?? "") || null, location: `SRID=4326;POINT(${pos.lng} ${pos.lat})`,
    });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setOpen(false); setPos(null);
    router.refresh();
  }

  if (!open) return <button onClick={() => setOpen(true)} className="btn-primary">Agregar sucursal</button>;
  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-card border border-line bg-card p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="b-name">Nombre</label><input id="b-name" name="name" required className="field" placeholder="Casa central" /></div>
        <div><label className="label" htmlFor="b-address">Dirección</label><input id="b-address" name="address" required minLength={5} className="field" /></div>
        <div><label className="label" htmlFor="b-region">Departamento</label><select id="b-region" name="region" className="field">{regions.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div><label className="label" htmlFor="b-city">Ciudad</label><input id="b-city" name="city" required className="field" /></div>
        <div><label className="label" htmlFor="b-nb">Barrio <span className="font-normal">(opcional)</span></label><input id="b-nb" name="neighborhood" className="field" /></div>
        <div><label className="label" htmlFor="b-hours">Horario <span className="font-normal">(opcional)</span></label><input id="b-hours" name="opening_hours" className="field" placeholder="Lun a sáb 7 a 21" /></div>
        <div><label className="label" htmlFor="b-cn">Contacto</label><input id="b-cn" name="contact_name" className="field" /></div>
        <div><label className="label" htmlFor="b-cp">Teléfono del contacto</label><input id="b-cp" name="contact_phone" type="tel" className="field" /></div>
      </div>
      <div><label className="label" htmlFor="b-notes">Indicaciones para la entrega <span className="font-normal">(opcional)</span></label><input id="b-notes" name="delivery_notes" className="field" placeholder="Portón verde, entrar por el costado" /></div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={locate} className="btn-ghost">Usar mi ubicación</button>
        <span className="text-sm text-ink-soft">{pos ? `Ubicación tomada (${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)})` : "Hacelo estando en el local."}</span>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="btn-primary">{busy ? "Guardando…" : "Guardar sucursal"}</button>
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost">Cancelar</button>
      </div>
    </form>
  );
}

const RETAILER_ROLES = [["retailer_admin", "Administrador"], ["branch_manager", "Encargado de sucursal"], ["buyer", "Comprador"], ["branch_viewer", "Solo lectura"]] as const;

export function AddMember({ orgId, branches, roles = RETAILER_ROLES }: { orgId: string; branches: { id: string; name: string }[]; roles?: readonly (readonly [string, string])[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().rpc("b2b_add_member", {
      p_org: orgId, p_email: String(f.get("email")), p_role: String(f.get("role")), p_branch: String(f.get("branch") ?? "") || null,
    });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    form.reset();
    router.refresh();
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-card p-4">
      <div className="min-w-48 flex-1"><label className="label" htmlFor="m-email">Correo de su cuenta Michimi</label><input id="m-email" name="email" type="email" required className="field" /></div>
      <div><label className="label" htmlFor="m-role">Rol</label><select id="m-role" name="role" className="field">{roles.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      {branches.length > 0 && (
        <div><label className="label" htmlFor="m-branch">Sucursal</label><select id="m-branch" name="branch" className="field"><option value="">Todas</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
      )}
      <button disabled={busy} className="btn-ghost">{busy ? "…" : "Sumar al equipo"}</button>
      {error && <p role="alert" className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}
