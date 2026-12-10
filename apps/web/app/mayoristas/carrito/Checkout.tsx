"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

/**
 * Confirma el pedido con el resumen que el comprador está viendo (hash). La clave de
 * idempotencia se genera una vez por pantalla: un doble toque o un reintento no duplica pedidos.
 */
export function Checkout({ branchId, hash, disabled }: { branchId: string; hash: string; disabled: boolean }) {
  const router = useRouter();
  const [key] = useState(() => crypto.randomUUID());
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true); setError(null);
    const { data, error } = await supabaseBrowser().rpc("b2b_checkout", { p_branch: branchId, p_quote_hash: hash, p_idempotency_key: key, p_notes: notes || null });
    if (error || !data) {
      setBusy(false);
      setError(b2bErrorMessage(error?.message));
      if (error?.message.includes("PRECIO_CAMBIO")) router.refresh();
      return;
    }
    router.push(`/mayoristas/pedidos/${data}`);
  }

  return (
    <div className="mt-3 space-y-2">
      <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Nota para los distribuidores (opcional)" aria-label="Nota" className="field" />
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <button onClick={confirm} disabled={busy || disabled} className="btn-primary w-full">{busy ? "Confirmando…" : "Confirmar pedido"}</button>
      <p className="text-xs text-ink-soft">Al confirmar aceptás los precios y condiciones de cada distribuidor que ves arriba.</p>
    </div>
  );
}

export function RemoveLine({ cartId, offerId }: { cartId: string; offerId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" aria-label="Quitar del carrito" disabled={busy}
      onClick={async () => { setBusy(true); await supabaseBrowser().from("b2b_cart_items").delete().eq("cart_id", cartId).eq("offer_id", offerId); router.refresh(); }}
      className="text-sm text-ink-soft underline hover:text-bad">Quitar</button>
  );
}
