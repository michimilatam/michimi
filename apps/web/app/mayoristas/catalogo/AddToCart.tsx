"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage, roundQty } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Agrega o actualiza la cantidad en el carrito de la sucursal, respetando mínimo y múltiplo. */
export function AddToCart({ branchId, offerId, min, multiple, initial, inCart }: { branchId: string; offerId: string; min: number; multiple: number; initial: number; inCart: boolean }) {
  const router = useRouter();
  const [qty, setQty] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(inCart);

  async function add() {
    setBusy(true); setError(null);
    const sb = supabaseBrowser();
    const q = roundQty(qty, min, multiple);
    setQty(q);
    let { data: cart } = await sb.from("b2b_carts").select("id").eq("branch_id", branchId).maybeSingle();
    if (!cart) cart = (await sb.from("b2b_carts").insert({ branch_id: branchId }).select("id").single()).data;
    if (!cart) { setBusy(false); return setError("No se pudo crear el carrito."); }
    const { error } = await sb.from("b2b_cart_items").upsert({ cart_id: cart.id, offer_id: offerId, qty: q });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setAdded(true);
    router.refresh();
  }

  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Menos" onClick={() => setQty((v) => Math.max(min, v - multiple))} className="btn-ghost h-10 w-10 p-0">−</button>
      <input value={qty} onChange={(e) => setQty(Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0))} inputMode="numeric" aria-label="Cantidad" className="field h-10 w-16 text-center tabular-nums" />
      <button type="button" aria-label="Más" onClick={() => setQty((v) => v + multiple)} className="btn-ghost h-10 w-10 p-0">+</button>
      <button type="button" onClick={add} disabled={busy} className={`${added ? "btn-ghost" : "btn-primary"} h-10 px-3 text-sm`}>{busy ? "…" : added ? "Actualizar" : "Agregar"}</button>
      {error && <span role="alert" className="text-sm text-bad">{error}</span>}
    </div>
  );
}

export function AskCoverage({ branchId, brandId, name }: { branchId: string; brandId: string; name: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  async function ask() {
    setState("busy");
    const { error } = await supabaseBrowser().from("b2b_coverage_requests").insert({ branch_id: branchId, brand_id: brandId });
    setState(error ? "idle" : "done");
  }
  return (
    <button type="button" onClick={ask} disabled={state !== "idle"} className="rounded-full border border-line px-3 py-1.5 text-sm hover:border-ink">
      {name}{state === "done" ? " · pedida ✓" : " · pedir cobertura"}
    </button>
  );
}
