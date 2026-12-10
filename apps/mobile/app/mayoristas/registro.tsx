import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { b2bErrorMessage, parseCi, parseRuc, RETAIL_TYPES } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui";
import { c, s } from "@/lib/theme";

/** Registro de comercio minorista (mismas reglas que la web: RUC con DV o cédula sin RUC, D-16). */
export default function Registro() {
  const [doc, setDoc] = useState<"ruc" | "ci">("ruc");
  const [f, setF] = useState({ ruc: "", ci: "", legal: "", trade: "", type: "", phone: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const useCi = doc === "ci";

  async function submit() {
    setError(null);
    const ruc = useCi ? null : parseRuc(f.ruc);
    const ci = useCi ? parseCi(f.ci) : null;
    if (!useCi && !ruc) return setError("Revisá el RUC: escribilo como 80012345-6 (con el dígito verificador).");
    if (useCi && !ci) return setError("Revisá la cédula: solo números, por ejemplo 1234567.");
    const legal = f.legal.trim();
    if (legal.length < 2) return setError(useCi ? "Escribí tu nombre completo." : "Escribí la razón social.");
    if (!f.type) return setError("Elegí el tipo de comercio.");
    setBusy(true);
    const { data, error } = await supabase.rpc("b2b_register_org", {
      p_kind: "minorista", p_legal_name: legal, p_trade_name: f.trade.trim() || legal, p_ruc: ruc?.ruc ?? null, p_ruc_dv: ruc?.dv ?? null, p_ci: ci,
      p_phone: f.phone, p_email: f.email, p_retail_type: f.type,
    });
    setBusy(false);
    if (error || !data) return setError(b2bErrorMessage(error?.message));
    router.replace(`/mayoristas/sucursal?org=${data}&nuevo=1`);
  }

  const field = (label: string, k: keyof typeof f, extra: Partial<React.ComponentProps<typeof TextInput>> = {}) => (
    <View style={{ gap: 4 }}>
      <Text style={{ fontWeight: "600" }}>{label}</Text>
      <TextInput value={f[k]} onChangeText={set(k)} style={s.field} {...extra} />
    </View>
  );

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Registrá tu comercio</Text>
      <Text style={s.soft}>Revisamos los datos antes de habilitar compras. Te avisamos cuando quede aprobado.</Text>
      <Text style={{ fontWeight: "600" }}>¿Con qué documento registrás el comercio?</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {(["ruc", "ci"] as const).map((d) => (
          <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: doc === d }} onPress={() => setDoc(d)} style={[s.btn, { flex: 1 }, doc === d ? s.btnPrimary : s.btnGhost]}>
            <Text style={s.btnText}>{d === "ruc" ? "RUC" : "Cédula (sin RUC)"}</Text>
          </Pressable>
        ))}
      </View>
      {useCi
        ? <>{field("Número de cédula", "ci", { keyboardType: "number-pad", placeholder: "1234567" })}<Text style={[s.soft, { fontSize: 12 }]}>Solo números. Si después sacás RUC, escribinos y lo cambiamos.</Text></>
        : field("RUC con dígito verificador", "ruc", { keyboardType: "numbers-and-punctuation", placeholder: "80012345-6" })}
      {field(useCi ? "Nombre completo (como en la cédula)" : "Razón social", "legal")}
      {field("Nombre comercial (cómo te conocen)", "trade")}
      <Text style={{ fontWeight: "600" }}>Tipo de comercio</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {RETAIL_TYPES.map((t) => (
          <Pressable key={t} onPress={() => set("type")(t)} style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }, f.type === t ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
            <Text style={{ color: f.type === t ? "#fff" : c.ink, fontWeight: "600" }}>{t}</Text>
          </Pressable>
        ))}
      </View>
      {field("Teléfono", "phone", { keyboardType: "phone-pad", placeholder: "0981 123456" })}
      {field("Correo", "email", { keyboardType: "email-address", autoCapitalize: "none" })}
      {error && <Text style={s.error}>{error}</Text>}
      <Button title={busy ? "Enviando…" : "Enviar registro"} onPress={submit} disabled={busy} />
      <Text style={[s.soft, { fontSize: 12 }]}>Al registrarte declarás que los datos son verdaderos y que podés representar a este comercio.</Text>
    </ScrollView>
  );
}
