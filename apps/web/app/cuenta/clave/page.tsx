"use client";
import { useState } from "react";
import { authErrorMessage } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Llegada desde el correo de "olvidé mi contraseña" (o para cambiarla): crea una contraseña nueva. */
export default function NuevaClave() {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const { error } = await supabaseBrowser().auth.updateUser({ password });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: authErrorMessage(error.message) });
    setMsg({ ok: true, text: "Listo: ya podés entrar con tu correo y esta contraseña." });
    setTimeout(() => window.location.assign("/auth/destino"), 1500);
  }
  return (
    <form onSubmit={save} className="mx-auto max-w-sm space-y-3 py-10">
      <h1 className="text-3xl font-bold">Nueva contraseña</h1>
      <label className="label" htmlFor="password">Contraseña nueva</label>
      <input id="password" type="text" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="field" autoComplete="new-password" />
      <p className="text-xs text-ink-soft">Al menos 6 letras o números.</p>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-ok" : "text-bad"}`}>{msg.text}</p>}
      <button disabled={busy} className="btn-primary w-full">{busy ? "Guardando…" : "Guardar contraseña"}</button>
    </form>
  );
}
