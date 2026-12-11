import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { authErrorMessage } from "@michimi/core";
import { signInWithGoogle } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";
import { WEB } from "@/lib/b2b";
import { Button } from "@/components/ui";
import { Hint } from "@/components/b2b";
import { c, s } from "@/lib/theme";

type Mode = "entrar" | "crear" | "olvide";

/** Ingreso o registro con Google o con correo y contraseña. Con sesión abierta no se muestra. */
export default function Ingresar() {
  const { user, ready } = useSession();
  const [mode, setMode] = useState<Mode>("entrar");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => { if (ready && user) close(); }, [ready, user]);
  function close() { if (router.canGoBack()) router.back(); else router.replace("/"); }

  async function google() {
    setErr(null);
    const r = await signInWithGoogle();
    if (r.ok) close(); else if (r.error !== "Ingreso cancelado") setErr("No pudimos ingresar con Google. Probá de nuevo o usá tu correo.");
  }

  async function submit() {
    setErr(null); setBusy(true);
    if (mode === "entrar") {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      setBusy(false);
      if (error) return setErr(authErrorMessage(error.message));
      close();
    } else if (mode === "crear") {
      if (name.trim().length < 2) { setBusy(false); return setErr("Escribí tu nombre."); }
      const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${WEB}/auth/callback`, data: { full_name: name.trim() } } });
      setBusy(false);
      if (error) return setErr(authErrorMessage(error.message));
      if (data.session) return close();
      setSent(`Te mandamos un correo a ${email.trim()}. Abrilo, tocá el enlace para activar tu cuenta y después entrá acá con tu correo y contraseña.`);
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${WEB}/auth/callback?next=/cuenta/clave` });
      setBusy(false);
      if (error) return setErr(authErrorMessage(error.message));
      setSent(`Si ${email.trim()} tiene cuenta, te llega un correo para crear una contraseña nueva.`);
    }
  }

  const tab = (m: Mode, label: string) => (
    <Pressable onPress={() => { setMode(m); setErr(null); setSent(null); }} style={{ flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 999, backgroundColor: mode === m ? c.ink : "transparent" }}>
      <Text style={{ fontWeight: "700", color: mode === m ? c.lima : c.inkSoft }}>{label}</Text>
    </Pressable>
  );

  if (ready && user) return null;
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>{mode === "crear" ? "Creá tu cuenta" : mode === "olvide" ? "Recuperá tu contraseña" : "Entrá a Michimi"}</Text>
      <Text style={s.soft}>Con una sola cuenta comprás, vendés y abastecés tu negocio.</Text>
      {mode !== "olvide" && <Button title="Continuar con Google" kind="ghost" onPress={google} />}
      {mode !== "olvide" && <Text style={[s.soft, { textAlign: "center" }]}>o con tu correo y contraseña</Text>}
      {mode !== "olvide" && <View style={{ flexDirection: "row", borderWidth: 1, borderColor: c.line, borderRadius: 999, padding: 4, backgroundColor: c.card }}>{tab("entrar", "Ya tengo cuenta")}{tab("crear", "Soy nuevo")}</View>}
      {sent ? <Hint tone="box">{sent}</Hint> : (
        <>
          {mode === "crear" && <TextInput value={name} onChangeText={setName} placeholder="Tu nombre" autoCapitalize="words" style={[s.field, { height: 52, fontSize: 17 }]} accessibilityLabel="Nombre" />}
          <TextInput value={email} onChangeText={setEmail} placeholder="tu@correo.com" autoCapitalize="none" keyboardType="email-address" autoComplete="email" style={[s.field, { height: 52, fontSize: 17 }]} accessibilityLabel="Correo" />
          {mode !== "olvide" && (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput value={password} onChangeText={setPassword} placeholder="Contraseña" secureTextEntry={!show} autoCapitalize="none"
                autoComplete={mode === "crear" ? "new-password" : "current-password"} style={[s.field, { flex: 1, height: 52, fontSize: 17 }]} accessibilityLabel="Contraseña" />
              <Pressable onPress={() => setShow(!show)} style={[s.btnGhost, { borderRadius: 12, justifyContent: "center", paddingHorizontal: 12 }]}><Text>{show ? "Ocultar" : "Ver"}</Text></Pressable>
            </View>
          )}
          {mode === "crear" && <Hint>Al menos 6 letras o números. Anotala en un lugar seguro.</Hint>}
          {err && <Hint tone="error">{err}</Hint>}
          <Button title={busy ? "Un momento…" : mode === "crear" ? "Crear mi cuenta" : mode === "olvide" ? "Mandarme el correo" : "Entrar"} onPress={submit} disabled={busy || !email.trim() || (mode !== "olvide" && password.length < 6)} />
        </>
      )}
      {mode === "entrar" && <Pressable onPress={() => { setMode("olvide"); setErr(null); }}><Text style={[s.soft, { textAlign: "center", textDecorationLine: "underline" }]}>Olvidé mi contraseña</Text></Pressable>}
      {mode === "olvide" && <Pressable onPress={() => { setMode("entrar"); setSent(null); }}><Text style={[s.soft, { textAlign: "center", textDecorationLine: "underline" }]}>Volver a ingresar</Text></Pressable>}
    </ScrollView>
  );
}
