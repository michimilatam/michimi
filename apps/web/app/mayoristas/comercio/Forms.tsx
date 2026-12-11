"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage, ORG_NAME_LABEL, type OrgKind } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";
import { MapPicker, type LatLng } from "@/components/b2b/MapPicker";

type BranchData = { id: string; name: string; address: string; region: string; city: string; neighborhood: string | null; opening_hours: string | null; contact_name: string | null; contact_phone: string | null; delivery_notes: string | null; lat: number | null; lng: number | null };

/**
 * Alta o edición de un local. La ubicación se toma con el GPS o se marca en el mapa; si cae dentro
 * del departamento elegido, la base la valida sola. Mover el pin de un local validado lo vuelve a validar.
 */
export function BranchForm({ orgId, regions, branch, onDone }: { orgId: string; regions: string[]; branch?: BranchData; onDone?: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(!!branch);
  const [pos, setPos] = useState<LatLng | null>(branch?.lat != null && branch.lng != null ? { lat: branch.lat, lng: branch.lng } : null);
  const [moved, setMoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function locate() {
    setError(null);
    if (!navigator.geolocation) return setError("Este navegador no permite leer la ubicación. Marcá el local haciendo clic en el mapa.");
    navigator.geolocation.getCurrentPosition(
      (p) => { setPos({ lat: p.coords.latitude, lng: p.coords.longitude }); setMoved(true); },
      () => setError("No pudimos leer tu ubicación. Activá el GPS o marcá el local haciendo clic en el mapa."),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pos) return setError("Falta marcar dónde está el local: usá tu ubicación o hacé clic en el mapa.");
    const f = new FormData(e.currentTarget);
    setBusy(true);
    const row = {
      name: String(f.get("name")), address: String(f.get("address")), region: String(f.get("region")), city: String(f.get("city")),
      neighborhood: String(f.get("neighborhood") ?? "") || null, contact_name: String(f.get("contact_name") ?? "") || null,
      contact_phone: String(f.get("contact_phone") ?? "") || null, delivery_notes: String(f.get("delivery_notes") ?? "") || null,
      opening_hours: String(f.get("opening_hours") ?? "") || null,
      ...(!branch || moved ? { location: `SRID=4326;POINT(${pos.lng} ${pos.lat})` } : {}),
    };
    const sb = supabaseBrowser();
    const { error } = branch ? await sb.from("b2b_branches").update(row).eq("id", branch.id) : await sb.from("b2b_branches").insert({ ...row, org_id: orgId });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    if (!branch) { setOpen(false); setPos(null); }
    onDone?.();
    router.refresh();
  }

  if (!open) return <button onClick={() => setOpen(true)} className="btn-primary">Agregar un local</button>;
  const b = branch;
  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-card border border-line bg-card p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="b-name">Nombre del local</label><input id="b-name" name="name" required defaultValue={b?.name} className="field" placeholder="Casa central" /><p className="mt-1 text-xs text-ink-soft">Si tenés uno solo, “Casa central”.</p></div>
        <div><label className="label" htmlFor="b-address">Dirección</label><input id="b-address" name="address" required minLength={5} defaultValue={b?.address} className="field" placeholder="Mcal. López 1234 c/ Brasil" /><p className="mt-1 text-xs text-ink-soft">Calle y número, o una referencia que el repartidor entienda.</p></div>
        <div><label className="label" htmlFor="b-region">Departamento</label><select id="b-region" name="region" defaultValue={b?.region} className="field">{regions.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div><label className="label" htmlFor="b-city">Ciudad</label><input id="b-city" name="city" required defaultValue={b?.city} className="field" /></div>
      </div>
      <div className="space-y-2">
        <p className="label">¿Dónde está el local?</p>
        <p className="text-xs text-ink-soft">Si estás en el local, tocá “Usar mi ubicación”. Si no, buscalo en el mapa y hacé clic encima; el pin se puede arrastrar para corregirlo.</p>
        <button type="button" onClick={locate} className="btn-ghost">📍 Usar mi ubicación</button>
        <MapPicker value={pos} onChange={(p) => { setPos(p); setMoved(true); }} />
        <p className="text-sm text-ink-soft">{pos ? "Ubicación marcada ✓" : "Todavía no marcaste el local."}{b && moved ? " Al guardar, la volvemos a validar." : ""}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="b-nb">Barrio <span className="font-normal">(opcional)</span></label><input id="b-nb" name="neighborhood" defaultValue={b?.neighborhood ?? ""} className="field" /></div>
        <div><label className="label" htmlFor="b-hours">Horario <span className="font-normal">(opcional)</span></label><input id="b-hours" name="opening_hours" defaultValue={b?.opening_hours ?? ""} className="field" placeholder="Lun a sáb 7 a 21" /></div>
        <div><label className="label" htmlFor="b-cn">Quién recibe los pedidos</label><input id="b-cn" name="contact_name" defaultValue={b?.contact_name ?? ""} className="field" /></div>
        <div><label className="label" htmlFor="b-cp">Teléfono de esa persona</label><input id="b-cp" name="contact_phone" type="tel" defaultValue={b?.contact_phone ?? ""} className="field" /><p className="mt-1 text-xs text-ink-soft">El repartidor llama acá si no encuentra el local.</p></div>
      </div>
      <div><label className="label" htmlFor="b-notes">Indicaciones para la entrega <span className="font-normal">(opcional)</span></label><input id="b-notes" name="delivery_notes" defaultValue={b?.delivery_notes ?? ""} className="field" placeholder="Portón verde, entrar por el costado" /></div>
      {error && <p role="alert" className="rounded-card border border-bad p-3 text-sm text-bad">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="btn-primary">{busy ? "Guardando…" : b ? "Guardar cambios" : "Guardar local"}</button>
        <button type="button" onClick={() => (b ? onDone?.() : setOpen(false))} className="btn-ghost">Cancelar</button>
      </div>
    </form>
  );
}

/** Botón "Editar" de un local que abre el formulario con el mapa. */
export function EditBranch({ orgId, regions, branch }: { orgId: string; regions: string[]; branch: BranchData }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button onClick={() => setOpen(true)} className="mt-2 text-sm font-semibold underline">Editar datos y ubicación</button>;
  return <div className="mt-3"><BranchForm orgId={orgId} regions={regions} branch={branch} onDone={() => setOpen(false)} /></div>;
}

/** Datos de contacto de la organización. Razón social, RUC y cédula los cambia el operador. */
export function OrgForm({ org, retailTypes }: { org: { id: string; kind: string; trade_name: string; phone: string | null; email: string | null; retail_type: string | null }; retailTypes: readonly string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const trade = String(f.get("trade_name") ?? "").trim();
      if (trade.length < 2) return setMsg({ ok: false, text: `Escribí el ${ORG_NAME_LABEL[org.kind as OrgKind].toLowerCase()}.` });
      setBusy(true); setMsg(null);
      const { error } = await supabaseBrowser().from("b2b_organizations").update({
        trade_name: trade, phone: String(f.get("phone") ?? "") || null, email: String(f.get("email") ?? "") || null,
        ...(org.kind === "minorista" ? { retail_type: String(f.get("retail_type") ?? "") || null } : {}),
      }).eq("id", org.id);
      setBusy(false);
      setMsg(error ? { ok: false, text: b2bErrorMessage(error.message) } : { ok: true, text: "Cambios guardados." });
      router.refresh();
    }}>
      <div><label className="label" htmlFor={`t-${org.id}`}>{ORG_NAME_LABEL[org.kind as OrgKind]}</label><input id={`t-${org.id}`} name="trade_name" defaultValue={org.trade_name} className="field" /></div>
      {org.kind === "minorista" && (
        <div><label className="label" htmlFor={`r-${org.id}`}>Tipo de negocio</label>
          <select id={`r-${org.id}`} name="retail_type" defaultValue={org.retail_type ?? ""} className="field"><option value="">Elegí una opción</option>{retailTypes.map((t) => <option key={t}>{t}</option>)}</select></div>
      )}
      <div><label className="label" htmlFor={`p-${org.id}`}>Teléfono</label><input id={`p-${org.id}`} name="phone" type="tel" defaultValue={org.phone ?? ""} className="field" /></div>
      <div><label className="label" htmlFor={`e-${org.id}`}>Correo</label><input id={`e-${org.id}`} name="email" type="email" defaultValue={org.email ?? ""} className="field" /></div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button disabled={busy} className="btn-primary">{busy ? "Guardando…" : "Guardar cambios"}</button>
        {msg && <span role="status" className={`text-sm ${msg.ok ? "text-ok" : "text-bad"}`}>{msg.text}</span>}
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
