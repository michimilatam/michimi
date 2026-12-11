import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { b2bErrorMessage } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { useLoad } from "@/lib/b2b";
import { Hint } from "@/components/b2b";
import { Button } from "@/components/ui";
import { c, s } from "@/lib/theme";

type Dept = { id: string; name: string };
type MyBrand = { brand_id: string; brand_name: string; departments: string[] | null; signed: boolean | null };

/**
 * Herramienta del distribuidor: qué marcas maneja y en qué departamentos entrega cada una.
 * Los productos de una marca solo los ven los comercios de los departamentos marcados.
 */
export default function Marcas() {
  const { org } = useLocalSearchParams<{ org: string }>();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data, reload } = useLoad(async () => {
    const [{ data: brands }, { data: depts }, { data: canEdit }, { data: o }] = await Promise.all([
      supabase.rpc("b2b_distributor_brands", { p_distributor: org }),
      supabase.from("b2b_territories").select("id,name").eq("level", "departamento").eq("active", true).order("name"),
      supabase.rpc("b2b_has_perm", { p_org: org, p_perm: "catalog.manage" }),
      supabase.from("b2b_organizations").select("status").eq("id", org).maybeSingle(),
    ]);
    return { brands: (brands ?? []) as MyBrand[], depts: (depts ?? []) as Dept[], canEdit: canEdit === true, approved: o?.status === "aprobada" };
  }, [org]);

  async function addBrand() {
    if (!name.trim()) return;
    setBusy(true); setError(null);
    const { error } = await supabase.rpc("b2b_find_or_create_brand", { p_distributor: org, p_name: name });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setName(""); reload();
  }

  if (!data) return <View style={s.screen} />;
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Hint>Marcá en qué departamentos entregás cada marca. Tus productos de esa marca solo los ven los comercios de esos departamentos.</Hint>
      {!data.approved && <Hint tone="box">Tu distribuidora está en revisión: lo que cargues queda guardado y se activa cuando la aprobemos.</Hint>}
      {data.brands.length === 0 && <Text style={s.soft}>Todavía no cargaste marcas. Empezá por la que más vendés.</Text>}
      {data.brands.map((b) => <BrandRow key={b.brand_id} org={org} b={b} depts={data.depts} canEdit={data.canEdit} onSaved={reload} />)}
      {data.canEdit && (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={{ fontWeight: "700" }}>Agregar una marca que manejás</Text>
          <TextInput value={name} onChangeText={setName} placeholder="Ej.: Coca-Cola, Doña Ofelia, Kurosu" style={s.field} onSubmitEditing={addBrand} />
          {error && <Hint tone="error">{error}</Hint>}
          <Button title={busy ? "…" : "Agregar marca"} onPress={addBrand} disabled={busy || !name.trim()} />
        </View>
      )}
    </ScrollView>
  );
}

function BrandRow({ org, b, depts, canEdit, onSaved }: { org: string; b: MyBrand; depts: Dept[]; canEdit: boolean; onSaved: () => void }) {
  const [sel, setSel] = useState<Set<string>>(new Set(b.departments ?? []));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = [...sel].sort().join() !== [...(b.departments ?? [])].sort().join();
  const all = sel.size === depts.length && depts.length > 0;
  const toggle = (id: string) => { const n = new Set(sel); if (n.has(id)) n.delete(id); else n.add(id); setSel(n); setMsg(null); };
  async function save() {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("b2b_set_brand_departments", { p_distributor: org, p_brand: b.brand_id, p_departments: [...sel] });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: b2bErrorMessage(error.message) });
    setMsg({ ok: true, text: sel.size ? "Guardado." : "Guardado: esta marca no se muestra en ningún departamento." });
    onSaved();
  }
  const pill = (on: boolean, label: string, press: () => void, strong = false) => (
    <Pressable key={label} disabled={!canEdit} onPress={press} accessibilityState={{ selected: on }}
      style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }, on ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: strong ? c.ink : c.line, backgroundColor: c.card }]}>
      <Text style={{ color: on ? c.lima : c.ink, fontWeight: strong ? "700" : "400" }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[s.card, { gap: 8 }]}>
      <Text style={{ fontWeight: "700", fontSize: 16 }}>{b.brand_name}</Text>
      <Text style={s.soft}>{sel.size === 0 ? "Sin departamentos" : all ? "Todo el país" : `${sel.size} departamento${sel.size === 1 ? "" : "s"}`}{b.signed ? " · con acuerdo de la marca" : ""}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {canEdit && pill(false, all ? "Quitar todos" : "Todo el país", () => { setSel(all ? new Set() : new Set(depts.map((d) => d.id))); setMsg(null); }, true)}
        {depts.map((d) => pill(sel.has(d.id), d.name, () => toggle(d.id)))}
      </View>
      {canEdit && dirty && <Button title={busy ? "Guardando…" : "Guardar departamentos"} onPress={save} disabled={busy} />}
      {msg && <Text style={{ color: msg.ok ? c.ok : c.bad }}>{msg.text}</Text>}
    </View>
  );
}
