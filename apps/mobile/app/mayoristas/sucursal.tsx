import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Location from "expo-location";
import { b2bErrorMessage, COUNTRIES } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui";
import { c, s } from "@/lib/theme";

const REGIONS = [...COUNTRIES.PY.regions] as string[];

/**
 * Alta de sucursal con el GPS del celular. Si el punto cae dentro del departamento elegido,
 * la base la valida sola (P-10) y el comercio ya ve el catálogo de su zona.
 */
export default function Sucursal() {
  const { org, nuevo } = useLocalSearchParams<{ org: string; nuevo?: string }>();
  const [f, setF] = useState({ name: "", address: "", region: "", city: "", neighborhood: "", hours: "", contact: "", phone: "", notes: "" });
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  async function locate() {
    setError(null); setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return setError("Sin permiso de ubicación no podemos ubicar la sucursal. Activalo en los ajustes del celular.");
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPos({ lat: p.coords.latitude, lng: p.coords.longitude });
    } catch {
      setError("No pudimos obtener la ubicación. Activá el GPS y probá parado en el local.");
    } finally { setLocating(false); }
  }

  async function save() {
    setError(null);
    if (f.name.trim().length < 2 || f.address.trim().length < 5 || !f.city.trim()) return setError("Completá nombre, dirección (5 letras o más) y ciudad.");
    if (!f.region) return setError("Elegí el departamento.");
    if (!pos) return setError("Falta la ubicación: tocá “Usar mi ubicación” estando en el local.");
    setBusy(true);
    const { error } = await supabase.from("b2b_branches").insert({
      org_id: org, name: f.name.trim(), address: f.address.trim(), region: f.region, city: f.city.trim(),
      neighborhood: f.neighborhood || null, contact_name: f.contact || null, contact_phone: f.phone || null, delivery_notes: f.notes || null,
      opening_hours: f.hours || null, location: `SRID=4326;POINT(${pos.lng} ${pos.lat})`,
    });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    router.replace("/(tabs)/mayoristas");
  }

  const field = (label: string, k: keyof typeof f, extra: Partial<React.ComponentProps<typeof TextInput>> = {}) => (
    <View style={{ gap: 4 }}>
      <Text style={{ fontWeight: "600" }}>{label}</Text>
      <TextInput value={f[k]} onChangeText={set(k)} style={s.field} {...extra} />
    </View>
  );

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      {nuevo && <Text style={[s.card, { borderColor: c.ok }]}>Registro enviado. Ahora cargá tu local: con la ubicación sabemos qué distribuidores te llegan y qué precios te tocan.</Text>}
      {field("Nombre de la sucursal", "name", { placeholder: "Casa central" })}
      {field("Dirección", "address")}
      <Text style={{ fontWeight: "600" }}>Departamento</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {REGIONS.map((r) => (
          <Pressable key={r} onPress={() => set("region")(r)} style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }, f.region === r ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
            <Text style={{ color: f.region === r ? "#fff" : c.ink, fontSize: 13 }}>{r}</Text>
          </Pressable>
        ))}
      </View>
      {field("Ciudad", "city")}
      {field("Barrio (opcional)", "neighborhood")}
      {field("Horario (opcional)", "hours", { placeholder: "Lun a sáb 7 a 21" })}
      {field("Contacto", "contact")}
      {field("Teléfono del contacto", "phone", { keyboardType: "phone-pad" })}
      {field("Indicaciones para la entrega (opcional)", "notes", { placeholder: "Portón verde, entrar por el costado" })}
      <Button title={locating ? "Buscando…" : pos ? "Volver a tomar la ubicación" : "Usar mi ubicación"} kind="ghost" onPress={locate} disabled={locating} />
      <Text style={s.soft}>{pos ? `Ubicación tomada (${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)})` : "Hacelo estando en el local."}</Text>
      {error && <Text style={s.error}>{error}</Text>}
      <Button title={busy ? "Guardando…" : "Guardar sucursal"} onPress={save} disabled={busy} />
    </ScrollView>
  );
}
