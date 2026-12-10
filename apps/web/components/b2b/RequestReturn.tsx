"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage, RETURN_HOURS } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";
import { fmtDate } from "@/lib/b2b";

/** El comercio pide la devolución eligiendo qué productos y cuántos, dentro del plazo desde la entrega. */
export function RequestReturn({ suborderId, deadline, items }: { suborderId: string; deadline: string; items: { id: string; label: string; max: number }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return (
    <div className="border-t border-line p-4">
      <button onClick={() => setOpen(true)} className="btn-ghost">Pedir devolución</button>
      <p className="mt-1 text-xs text-ink-soft">Tenés hasta el {fmtDate(deadline)} ({RETURN_HOURS} h desde la entrega).</p>
    </div>
  );
  const lines = Object.entries(qty).filter(([, q]) => q > 0).map(([item_id, q]) => ({ item_id, qty: q }));
  return (
    <form className="space-y-2 border-t border-line p-4 text-sm" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true); setError(null);
      const reason = String(new FormData(e.currentTarget).get("reason") ?? "");
      const { error } = await supabaseBrowser().rpc("b2b_request_return", { p_suborder: suborderId, p_lines: lines, p_reason: reason });
      setBusy(false);
      if (error) return setError(b2bErrorMessage(error.message));
      router.refresh();
    }}>
      <p className="font-semibold">¿Qué devolvés?</p>
      <ul className="divide-y divide-line rounded-card border border-line">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-2 p-2">
            <span>{i.label} <span className="text-ink-soft">(recibiste {i.max})</span></span>
            <input type="number" min={0} max={i.max} inputMode="numeric" value={qty[i.id] ?? ""} aria-label={`Unidades a devolver de ${i.label}`}
              onChange={(e) => setQty({ ...qty, [i.id]: Math.min(i.max, Math.max(0, Number(e.target.value) || 0)) })} className="field h-10 w-24" />
          </li>
        ))}
      </ul>
      <label className="label" htmlFor={`reason-${suborderId}`}>Motivo</label>
      <input id={`reason-${suborderId}`} name="reason" required className="field" placeholder="Llegó dañado, vencido, faltante…" />
      <div className="flex gap-2">
        <button disabled={busy || lines.length === 0} className="btn-primary">{busy ? "Enviando…" : "Pedir devolución"}</button>
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost">Cancelar</button>
      </div>
      {error && <p role="alert" className="text-bad">{error}</p>}
    </form>
  );
}
