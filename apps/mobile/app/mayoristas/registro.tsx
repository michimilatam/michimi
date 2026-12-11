import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import * as Location from "expo-location";
import { b2bErrorMessage, COUNTRIES, parseCi, parseRuc, RETAIL_TYPES } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui";
import { Hint } from "@/components/b2b";
import { c, s } from "@/lib/theme";

/**
 * Registro de comercio minorista (RUC con DV o cédula sin RUC, D-16). Pensado para quien usa
 * poco el celular: un paso a la vez, ejemplos en cada campo y errores que dicen qué hacer.
 */
export default function Registro() {
  // Quien ya tiene un negocio registrado no vuelve a ver el registro: va directo a Mayoristas.
  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return;
      const { count } = await supabase.from("b2b_members").select("org_id", { count: "exact", head: true }).eq("user_id", user.id);
      if (alive && (count ?? 0) > 0) router.replace("/mayoristas");
    });
    return () => { alive = false; };
  }, []);
  const [doc, setDoc] = useState<"ruc" | "ci">("ruc");
  const [f, setF] = useState({ ruc: "", ci: "", legal: "", trade: "", type: "", phone: "", email: "", address: "", city: "", region: "" });
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  async function locate() {
    setError(null); setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") { setLocating(false); return setError("Sin permiso de ubicación. Podés seguir igual: después lo marcás en el mapa."); }
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPos({ lat: p.coords.latitude, lng: p.coords.longitude });
    } catch { setError("No pudimos leer tu ubicación. Podés seguir igual: después lo marcás en el mapa."); }
    setLocating(false);
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const useCi = doc === "ci";

  async function submit() {
    setError(null);
    const ruc = useCi ? null : parseRuc(f.ruc);
    const ci = useCi ? parseCi(f.ci) : null;
    if (!useCi && !ruc) return setError("El RUC no está bien. Escribilo con el guion y el último número, como en tu factura: 80012345-6. Si no tenés RUC, tocá “Cédula”.");
    if (useCi && !ci) return setError("La cédula no está bien. Escribí solo los números, sin puntos: 1234567.");
    const legal = f.legal.trim();
    if (legal.length < 2) return setError(useCi ? "Escribí tu nombre completo, como figura en la cédula." : "Escribí la razón social, como figura en tu constancia de RUC.");
    if (!f.type) return setError("Tocá el tipo de negocio que más se parece al tuyo.");
    if (f.phone.replace(/\D/g, "").length < 6) return setError("Escribí un teléfono para que podamos llamarte si falta algún dato.");
    if (!f.region) return setError("Tocá el departamento donde está tu local.");
    if (f.city.trim().length < 2) return setError("Escribí la ciudad del local.");
    if (f.address.trim().length < 5) return setError("Escribí la dirección del local: calle y número, o una referencia.");
    setBusy(true);
    const { data, error } = await supabase.rpc("b2b_register_org", {
      p_kind: "minorista", p_legal_name: legal, p_trade_name: f.trade.trim() || legal, p_ruc: ruc?.ruc ?? null, p_ruc_dv: ruc?.dv ?? null, p_ci: ci,
      p_phone: f.phone, p_email: f.email, p_retail_type: f.type,
    });
    if (error || !data) { setBusy(false); return setError(b2bErrorMessage(error?.message)); }
    // El local principal se crea en el mismo paso: sin pantalla extra.
    const { error: be } = await supabase.from("b2b_branches").insert({
      org_id: data, name: "Casa central", address: f.address.trim(), region: f.region, city: f.city.trim(), contact_phone: f.phone,
      ...(pos ? { location: `SRID=4326;POINT(${pos.lng} ${pos.lat})` } : {}),
    });
    setBusy(false);
    if (be) return router.replace(`/mayoristas/sucursal?org=${data}&nuevo=1`);
    router.replace("/mayoristas");
  }

  const field = (label: string, k: keyof typeof f, hint: string, extra: Partial<React.ComponentProps<typeof TextInput>> = {}) => (
    <View style={{ gap: 4 }}>
      <Text style={{ fontWeight: "600", fontSize: 16 }}>{label}</Text>
      <TextInput value={f[k]} onChangeText={set(k)} style={[s.field, { height: 52, fontSize: 18 }]} {...extra} />
      <Hint>{hint}</Hint>
    </View>
  );

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">

      <Text style={s.h1}>Registrá tu negocio</Text>
      <Hint tone="box">Tarda unos 2 minutos. Tené a mano tu RUC o tu cédula. Si estás en tu local, mejor: tocás un botón y marcamos dónde está.</Hint>

      <Text style={{ fontWeight: "600", fontSize: 16 }}>¿Tu negocio tiene RUC?</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {(["ruc", "ci"] as const).map((d) => (
          <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: doc === d }} onPress={() => setDoc(d)} style={[s.btn, { flex: 1, height: 52 }, doc === d ? s.btnPrimary : s.btnGhost]}>
            <Text style={s.btnText}>{d === "ruc" ? "Sí, tengo RUC" : "No, uso mi cédula"}</Text>
          </Pressable>
        ))}
      </View>
      {useCi
        ? field("Número de cédula", "ci", "Solo los números, sin puntos. Si más adelante sacás RUC, nos avisás y lo cambiamos.", { keyboardType: "number-pad", placeholder: "1234567" })
        : field("RUC", "ruc", "Está en tus facturas o en la constancia de RUC. Escribilo con el guion y el último número (dígito verificador).", { keyboardType: "numbers-and-punctuation", placeholder: "80012345-6" })}
      {field(useCi ? "Tu nombre completo" : "Razón social", "legal", useCi ? "Como figura en tu cédula." : "El nombre que figura en la constancia de RUC. Si sos persona física, es tu nombre.", { autoCapitalize: "words" })}
      {field("Nombre del negocio", "trade", "El nombre del cartel, cómo te conocen los clientes. Si no tiene, dejalo vacío.", { placeholder: "Despensa Don Pedro", autoCapitalize: "words" })}

      <Text style={{ fontWeight: "600", fontSize: 16 }}>¿Qué tipo de negocio es?</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {RETAIL_TYPES.map((t) => (
          <Pressable key={t} onPress={() => set("type")(t)} style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10 }, f.type === t ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
            <Text style={{ color: f.type === t ? "#fff" : c.ink, fontWeight: "600", fontSize: 15 }}>{t}</Text>
          </Pressable>
        ))}
      </View>
      {field("Teléfono", "phone", "Te llamamos a este número solo si hay que revisar algún dato. Mejor si tiene WhatsApp.", { keyboardType: "phone-pad", placeholder: "0981 123456" })}
      {field("Correo (opcional)", "email", "Ahí te avisamos cuando tu negocio quede aprobado. Si no usás correo, dejalo vacío: el aviso también llega a la app.", { keyboardType: "email-address", autoCapitalize: "none" })}
      <Text style={[s.h2, { marginTop: 8 }]}>Tu local</Text>
      <Text style={{ fontWeight: "600", fontSize: 16 }}>Departamento</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {COUNTRIES.PY.regions.map((r) => (
          <Pressable key={r} onPress={() => set("region")(r)} style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 }, f.region === r ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
            <Text style={{ color: f.region === r ? "#fff" : c.ink }}>{r}</Text>
          </Pressable>
        ))}
      </View>
      {field("Ciudad", "city", "Donde está el local.", { autoCapitalize: "words", placeholder: "Luque" })}
      {field("Dirección", "address", "Calle y número, o una referencia que el repartidor entienda.", { placeholder: "Mcal. López 1234 c/ Brasil" })}
      <Pressable onPress={locate} disabled={locating} style={[s.btn, { height: 52 }, pos ? s.btnGhost : s.btnPrimary]}>
        <Text style={s.btnText}>{locating ? "Buscando…" : pos ? "📍 Ubicación marcada ✓" : "📍 Estoy en mi local: usar mi ubicación"}</Text>
      </Pressable>
      <Hint>Opcional, pero acelera la aprobación. Si no estás en el local, seguí igual: después lo marcás en el mapa desde Cuenta.</Hint>
      {error && <Hint tone="error">{error}</Hint>}
      <Button title={busy ? "Enviando…" : "Registrar mi negocio"} onPress={submit} disabled={busy} />
      <Hint>Al registrarte declarás que los datos son verdaderos y que podés representar a este negocio. Revisamos los datos antes de habilitar las compras.</Hint>
    </ScrollView>
  );
}
