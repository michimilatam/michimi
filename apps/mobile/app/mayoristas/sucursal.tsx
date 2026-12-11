import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Location from "expo-location";
import { b2bErrorMessage, COUNTRIES } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui";
import { Hint } from "@/components/b2b";
import { MapPicker, type LatLng } from "@/components/MapPicker";
import { c, s } from "@/lib/theme";

const REGIONS = [...COUNTRIES.PY.regions] as string[];
type F = { name: string; address: string; region: string; city: string; neighborhood: string; hours: string; contact: string; phone: string; notes: string };
const EMPTY: F = { name: "", address: "", region: "", city: "", neighborhood: "", hours: "", contact: "", phone: "", notes: "" };

/**
 * Alta o edición de una sucursal. La ubicación se toma con el GPS o se marca en el mapa;
 * si el punto cae dentro del departamento elegido, la base la valida sola (P-10).
 * Mover el punto de una sucursal ya validada la vuelve a validar.
 */
export default function Sucursal() {
  const { org, id, nuevo } = useLocalSearchParams<{ org?: string; id?: string; nuevo?: string }>();
  const [f, setF] = useState<F>(EMPTY);
  const [orgId, setOrgId] = useState<string | undefined>(org);
  const [pos, setPos] = useState<LatLng | null>(null);
  const [moved, setMoved] = useState(false);
  const [status, setStatus] = useState<{ verified: boolean; check: string | null } | null>(null);
  const [loaded, setLoaded] = useState(!id);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof F) => (v: string) => setF({ ...f, [k]: v });

  useEffect(() => {
    if (!id) return;
    supabase.from("b2b_branches").select("org_id,name,address,region,city,neighborhood,opening_hours,contact_name,contact_phone,delivery_notes,lat,lng,location_verified_at,location_check").eq("id", id).maybeSingle()
      .then(({ data: b }) => {
        if (b) {
          setOrgId(b.org_id);
          setF({ name: b.name ?? "", address: b.address ?? "", region: b.region ?? "", city: b.city ?? "", neighborhood: b.neighborhood ?? "", hours: b.opening_hours ?? "", contact: b.contact_name ?? "", phone: b.contact_phone ?? "", notes: b.delivery_notes ?? "" });
          if (b.lat != null && b.lng != null) setPos({ lat: b.lat, lng: b.lng });
          setStatus({ verified: !!b.location_verified_at, check: b.location_check });
        }
        setLoaded(true);
      });
  }, [id]);

  async function locate() {
    setError(null); setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return setError("El celular no dio permiso para ver la ubicación. Entrá a Ajustes › Aplicaciones › Michimi › Permisos y activá Ubicación. O marcá el local tocando el mapa.");
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPos({ lat: p.coords.latitude, lng: p.coords.longitude }); setMoved(true);
    } catch {
      setError("No pudimos leer el GPS. Activá la ubicación del celular, salí a la vereda y probá de nuevo, o marcá el local tocando el mapa.");
    } finally { setLocating(false); }
  }

  async function save() {
    setError(null);
    if (f.name.trim().length < 2) return setError("Poné un nombre para la sucursal. Si tenés un solo local, escribí “Casa central”.");
    if (f.address.trim().length < 5) return setError("Escribí la dirección: calle y número, o una referencia (por ejemplo, “frente a la plaza”).");
    if (!f.region) return setError("Elegí el departamento donde está el local.");
    if (!f.city.trim()) return setError("Escribí la ciudad.");
    if (!pos) return setError("Falta marcar dónde está el local: tocá “Usar mi ubicación” o tocá el mapa.");
    setBusy(true);
    const row = {
      name: f.name.trim(), address: f.address.trim(), region: f.region, city: f.city.trim(),
      neighborhood: f.neighborhood || null, contact_name: f.contact || null, contact_phone: f.phone || null, delivery_notes: f.notes || null,
      opening_hours: f.hours || null,
      ...(!id || moved ? { location: `SRID=4326;POINT(${pos.lng} ${pos.lat})` } : {}),
    };
    const { error } = id
      ? await supabase.from("b2b_branches").update(row).eq("id", id)
      : await supabase.from("b2b_branches").insert({ ...row, org_id: orgId });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    if (id) router.back(); else router.replace("/mayoristas");
  }

  const field = (label: string, k: keyof F, hint?: string, extra: Partial<React.ComponentProps<typeof TextInput>> = {}) => (
    <View style={{ gap: 4 }}>
      <Text style={{ fontWeight: "600" }}>{label}</Text>
      <TextInput value={f[k]} onChangeText={set(k)} style={s.field} {...extra} />
      {hint && <Hint>{hint}</Hint>}
    </View>
  );

  if (!loaded) return <View style={s.screen} />;
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      {nuevo && <Text style={s.soft}>Paso 2 de 2 · Tu local</Text>}
      {nuevo && <Hint tone="box">¡Listo el registro! Ahora cargá tu local. Con la ubicación sabemos qué distribuidores te llegan y qué precios te tocan. Si tenés más de un local, después podés agregar los otros.</Hint>}
      {id && status && (
        <Hint tone="box">
          {status.verified ? "La ubicación de este local está validada. Si movés el pin, la volvemos a revisar." : status.check === "otro_departamento" ? "El punto marcado cae en otro departamento. Revisá el departamento o mové el pin al lugar correcto." : "Estamos revisando la ubicación de este local."}
        </Hint>
      )}
      {field("Nombre del local", "name", "Cómo lo llamás vos. Si tenés uno solo, “Casa central”.", { placeholder: "Casa central" })}
      {field("Dirección", "address", "Calle y número, o una referencia que el repartidor entienda.", { placeholder: "Mcal. López 1234 c/ Brasil" })}
      <Text style={{ fontWeight: "600" }}>Departamento</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {REGIONS.map((r) => (
          <Pressable key={r} onPress={() => set("region")(r)} style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 }, f.region === r ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
            <Text style={{ color: f.region === r ? "#fff" : c.ink }}>{r}</Text>
          </Pressable>
        ))}
      </View>
      {field("Ciudad", "city", undefined, { placeholder: "Luque" })}
      <Text style={{ fontWeight: "600" }}>¿Dónde está el local?</Text>
      <Hint>Parate en el local y tocá “Usar mi ubicación”. Si no estás ahí, buscalo en el mapa y tocá encima: el pin se puede arrastrar para corregirlo.</Hint>
      <Button title={locating ? "Buscando tu ubicación…" : "📍 Usar mi ubicación"} kind="ghost" onPress={locate} disabled={locating} />
      <MapPicker value={pos} onChange={(p) => { setPos(p); setMoved(true); }} />
      <Text style={s.soft}>{pos ? "Ubicación marcada ✓" : "Todavía no marcaste el local."}</Text>
      {field("Barrio (opcional)", "neighborhood")}
      {field("Horario (opcional)", "hours", "Así el distribuidor sabe cuándo puede entregar.", { placeholder: "Lun a sáb 7 a 21" })}
      {field("Quién recibe los pedidos", "contact", undefined, { placeholder: "Nombre y apellido" })}
      {field("Teléfono de esa persona", "phone", "El repartidor llama a este número si no encuentra el local.", { keyboardType: "phone-pad", placeholder: "0981 123456" })}
      {field("Indicaciones para la entrega (opcional)", "notes", undefined, { placeholder: "Portón verde, entrar por el costado" })}
      {error && <Hint tone="error">{error}</Hint>}
      <Button title={busy ? "Guardando…" : id ? "Guardar cambios" : "Guardar mi local"} onPress={save} disabled={busy} />
    </ScrollView>
  );
}
