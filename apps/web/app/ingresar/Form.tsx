"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { authErrorMessage } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";
import { GoogleButton } from "./GoogleButton";

type Mode = "entrar" | "crear" | "olvide";

function Ingresar() {
  const params = useSearchParams();
  const next = params.get("next") ?? "/";
  const [mode, setMode] = useState<Mode>(params.get("modo") === "crear" ? "crear" : "entrar");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(params.get("error") ? "No pudimos completar el ingreso. Probá de nuevo." : null);
  const [sent, setSent] = useState<string | null>(null);
  const destino = `/auth/destino?next=${encodeURIComponent(next)}`;
  const callback = (to: string) => `${window.location.origin}/auth/callback?next=${encodeURIComponent(to)}`;

  async function google() {
    await supabaseBrowser().auth.signInWithOAuth({ provider: "google", options: { redirectTo: callback(next) } });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const sb = supabaseBrowser();
    if (mode === "entrar") {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) { setBusy(false); return setError(authErrorMessage(error.message)); }
      window.location.assign(destino);
    } else if (mode === "crear") {
      if (name.trim().length < 2) { setBusy(false); return setError("Escribí tu nombre."); }
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: callback(next), data: { full_name: name.trim() } } });
      if (error) { setBusy(false); return setError(authErrorMessage(error.message)); }
      if (data.session) return window.location.assign(destino);
      setBusy(false);
      setSent(`Te mandamos un correo a ${email}. Abrilo y tocá el enlace para activar tu cuenta.`);
    } else {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: callback("/cuenta/clave") });
      setBusy(false);
      if (error) return setError(authErrorMessage(error.message));
      setSent(`Si ${email} tiene cuenta, te llega un correo para crear una contraseña nueva.`);
    }
  }

  const tab = (m: Mode, label: string) => (
    <button type="button" onClick={() => { setMode(m); setError(null); setSent(null); }} aria-pressed={mode === m}
      className={`flex-1 rounded-full py-2 text-sm font-semibold ${mode === m ? "bg-ink text-lima" : "text-ink-soft"}`}>{label}</button>
  );

  return (
    <div className="mx-auto max-w-sm py-10">
      <h1 className="text-3xl font-bold">{mode === "crear" ? "Creá tu cuenta" : mode === "olvide" ? "Recuperá tu contraseña" : "Entrá a Michimi"}</h1>
      <p className="mt-2 text-ink-soft">Con una sola cuenta comprás, vendés y abastecés tu negocio.</p>

      {mode !== "olvide" && <GoogleButton next={destino} fallback={google} />}
      {mode !== "olvide" && <div className="my-6 flex items-center gap-3 text-sm text-ink-soft"><span className="h-px flex-1 bg-line" />o con tu correo y contraseña<span className="h-px flex-1 bg-line" /></div>}
      {mode !== "olvide" && <div className="mb-4 flex rounded-full border border-line bg-card p-1">{tab("entrar", "Ya tengo cuenta")}{tab("crear", "Soy nuevo")}</div>}

      {sent ? (
        <p role="status" className="rounded-xl bg-lima/30 p-4">{sent}</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          {mode === "crear" && (
            <div><label className="label" htmlFor="name">Tu nombre</label><input id="name" required value={name} onChange={(e) => setName(e.target.value)} className="field" autoComplete="name" /></div>
          )}
          <div><label className="label" htmlFor="email">Correo</label><input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="field" autoComplete="email" /></div>
          {mode !== "olvide" && (
            <div>
              <label className="label" htmlFor="password">Contraseña</label>
              <div className="flex gap-2">
                <input id="password" type={show ? "text" : "password"} required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="field flex-1" autoComplete={mode === "crear" ? "new-password" : "current-password"} />
                <button type="button" onClick={() => setShow(!show)} className="btn-ghost h-11 px-3 text-sm">{show ? "Ocultar" : "Ver"}</button>
              </div>
              {mode === "crear" && <p className="mt-1 text-xs text-ink-soft">Al menos 6 letras o números. Anotala en un lugar seguro.</p>}
            </div>
          )}
          {error && <p role="alert" className="rounded-card border border-bad p-3 text-sm text-bad">{error}</p>}
          <button disabled={busy} className="btn-primary w-full">{busy ? "Un momento…" : mode === "crear" ? "Crear mi cuenta" : mode === "olvide" ? "Mandarme el correo" : "Entrar"}</button>
        </form>
      )}
      <p className="mt-4 text-center text-sm">
        {mode === "olvide"
          ? <button type="button" onClick={() => { setMode("entrar"); setSent(null); setError(null); }} className="underline">Volver a ingresar</button>
          : mode === "entrar" && <button type="button" onClick={() => { setMode("olvide"); setError(null); }} className="underline">Olvidé mi contraseña</button>}
      </p>
      <p className="mt-6 text-xs text-ink-soft">Nunca mostramos tu correo ni tu teléfono en tu perfil público.</p>
    </div>
  );
}

export function IngresarForm() {
  return <Suspense><Ingresar /></Suspense>;
}
