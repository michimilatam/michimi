"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage, parseMoney, PAYMENT_KIND_LABEL, type PaymentKind } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Declarar un pago: queda "sin verificar" hasta que el distribuidor lo confirme (QA-013). */
export function DeclarePayment({ suborderId, pending, methods }: { suborderId: string; pending: number; methods: PaymentKind[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kinds = methods.length ? methods : (Object.keys(PAYMENT_KIND_LABEL) as PaymentKind[]);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="btn-ghost h-10 px-4 text-sm">Informar un pago</button>;
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const amount = parseMoney(String(f.get("amount") ?? ""), "PYG");
    if (!amount || amount.amount <= 0) return setError("Escribí el monto.");
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().rpc("b2b_declare_payment", {
      p_suborder: suborderId, p_amount: amount.amount, p_kind: String(f.get("kind")), p_reference: String(f.get("reference") ?? "") || null, p_proof_path: null,
    });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setOpen(false);
    router.refresh();
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
      <div><label className="label" htmlFor={`a-${suborderId}`}>Monto (₲)</label><input id={`a-${suborderId}`} name="amount" inputMode="numeric" defaultValue={pending ? pending.toLocaleString("es-PY") : ""} className="field w-36" /></div>
      <div><label className="label" htmlFor={`k-${suborderId}`}>Medio</label><select id={`k-${suborderId}`} name="kind" className="field w-auto">{kinds.map((k) => <option key={k} value={k}>{PAYMENT_KIND_LABEL[k]}</option>)}</select></div>
      <div className="min-w-40 flex-1"><label className="label" htmlFor={`r-${suborderId}`}>Referencia</label><input id={`r-${suborderId}`} name="reference" className="field" placeholder="N.º de transferencia" /></div>
      <button disabled={busy} className="btn-primary h-11">{busy ? "…" : "Informar"}</button>
      {error && <p role="alert" className="w-full text-bad">{error}</p>}
    </form>
  );
}
