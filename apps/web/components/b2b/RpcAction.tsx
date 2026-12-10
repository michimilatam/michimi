"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

/**
 * Botón que llama una RPC b2b_ y refresca la página. Con `reasonArg`, primero pide el motivo
 * (la base lo exige en rechazos, cancelaciones y devoluciones).
 */
export function RpcAction({ fn, args, label, reasonArg, reasonLabel = "Motivo", tone = "ghost", done }: {
  fn: string; args: Record<string, unknown>; label: string; reasonArg?: string; reasonLabel?: string;
  tone?: "primary" | "ghost" | "bad"; done?: string;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  async function run() {
    if (reasonArg && !asking) return setAsking(true);
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().rpc(fn, reasonArg ? { ...args, [reasonArg]: reason } : args);
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setAsking(false); setOk(true);
    router.refresh();
  }
  const cls = tone === "primary" ? "btn-primary" : tone === "bad" ? "btn-ghost text-bad" : "btn-ghost";
  if (ok && done) return <span className="text-sm text-ok">{done}</span>;
  return (
    <span className="inline-flex flex-col gap-1">
      {asking && (
        <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={reasonLabel} aria-label={reasonLabel} className="field h-10" />
      )}
      <button type="button" onClick={run} disabled={busy || (asking && !reason.trim())} className={`${cls} h-10 px-4 text-sm`}>
        {busy ? "…" : asking ? `Confirmar: ${label.toLowerCase()}` : label}
      </button>
      {error && <span role="alert" className="text-sm text-bad">{error}</span>}
    </span>
  );
}
