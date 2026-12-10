"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage, parseMoney } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true); setError(null);
    const { error } = await fn();
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    router.refresh();
  }
  return { busy, error, save };
}

export function ShippingForm({ id, carrier, tracking, eta }: { id: string; carrier: string | null; tracking: string | null; eta: string | null }) {
  const { busy, error, save } = useSave();
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      save(() => supabaseBrowser().from("b2b_suborders").update({
        carrier: String(f.get("carrier") ?? "") || null, tracking_code: String(f.get("tracking") ?? "") || null, estimated_delivery: String(f.get("eta") ?? "") || null,
      }).eq("id", id));
    }}>
      <label className="text-xs">Transporte<input name="carrier" defaultValue={carrier ?? ""} className="field w-40" placeholder="Reparto propio" /></label>
      <label className="text-xs">Seguimiento<input name="tracking" defaultValue={tracking ?? ""} className="field w-32" /></label>
      <label className="text-xs">Entrega estimada<input name="eta" type="date" defaultValue={eta ?? ""} className="field w-auto" /></label>
      <button disabled={busy} className="btn-ghost h-11">Guardar envío</button>
      {error && <p className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}

export function PartialDelivery({ id, items }: { id: string; items: { id: string; label: string; qty: number }[] }) {
  const [open, setOpen] = useState(false);
  const { busy, error, save } = useSave();
  if (!open) return <button onClick={() => setOpen(true)} className="btn-ghost h-10 px-4 text-sm">Registrar entrega parcial</button>;
  return (
    <form className="space-y-2" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const lines = items.map((i) => ({ item_id: i.id, delivered_qty: Math.min(i.qty, Math.max(0, Number(f.get(i.id)) || 0)) }));
      save(() => supabaseBrowser().rpc("b2b_suborder_deliver_partial", { p_suborder: id, p_lines: lines, p_reason: String(f.get("reason") ?? "") }));
    }}>
      <p className="font-semibold">¿Cuánto entregaste de cada producto?</p>
      {items.map((i) => <label key={i.id} className="flex items-center justify-between gap-2 text-sm">{i.label} (de {i.qty})<input name={i.id} defaultValue={i.qty} inputMode="numeric" className="field h-10 w-20" /></label>)}
      <input name="reason" required placeholder="Motivo (faltante, rotura…)" className="field" aria-label="Motivo" />
      <button disabled={busy} className="btn-primary">Confirmar entrega parcial</button>
      {error && <p className="text-sm text-bad">{error}</p>}
    </form>
  );
}

export function InvoiceForm({ suborderId, distributorId }: { suborderId: string; distributorId: string }) {
  const { busy, error, save } = useSave();
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      save(() => supabaseBrowser().from("b2b_invoice_refs").insert({
        suborder_id: suborderId, distributor_id: distributorId, number: String(f.get("number")), timbrado: String(f.get("timbrado") ?? "") || null,
        cdc: String(f.get("cdc") ?? "") || null, issued_on: String(f.get("date")), amount: parseMoney(String(f.get("amount") ?? ""), "PYG")?.amount ?? null,
      })).then(() => form.reset());
    }}>
      <p className="w-full text-sm font-semibold">Factura emitida (la emitís vos)</p>
      <label className="text-xs">Número<input name="number" required className="field w-40" placeholder="001-001-0000123" /></label>
      <label className="text-xs">Timbrado<input name="timbrado" className="field w-28" /></label>
      <label className="text-xs">CDC (si es electrónica)<input name="cdc" className="field w-48" /></label>
      <label className="text-xs">Fecha<input name="date" type="date" required className="field w-auto" /></label>
      <label className="text-xs">Monto<input name="amount" className="field w-28" /></label>
      <button disabled={busy} className="btn-ghost h-11">Guardar</button>
      {error && <p className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}
