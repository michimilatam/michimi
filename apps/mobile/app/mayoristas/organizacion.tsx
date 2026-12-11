import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { b2bErrorMessage, ORG_KIND_LABEL, ORG_MINE_LABEL, ORG_NAME_LABEL, ORG_STATUS_LABEL, orgDocLabel, RETAIL_TYPES, type OrgKind, type OrgStatus } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { useLoad } from "@/lib/b2b";
import { Button } from "@/components/ui";
import { Hint } from "@/components/b2b";
import { c, s } from "@/lib/theme";

type Org = { id: string; kind: OrgKind; status: OrgStatus; legal_name: string; trade_name: string; ruc: string | null; ruc_dv: number | null; ci: string | null; phone: string | null; email: string | null; retail_type: string | null };
type Br = { id: string; name: string; address: string; city: string; location_verified_at: string | null; location_check: string | null };

/** Datos del comercio (o distribuidora/marca) y sus locales, desde Cuenta. RUC, cédula y razón social los cambia el operador. */
export default function Organizacion() {
  const { org } = useLocalSearchParams<{ org: string }>();
  const [f, setF] = useState<{ trade: string; phone: string; email: string; type: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { data } = useLoad(async () => {
    const [{ data: o }, { data: br }, { data: canEdit }, { data: canBranches }] = await Promise.all([
      supabase.from("b2b_organizations").select("id,kind,status,legal_name,trade_name,ruc,ruc_dv,ci,phone,email,retail_type").eq("id", org).maybeSingle(),
      supabase.from("b2b_branches").select("id,name,address,city,location_verified_at,location_check").eq("org_id", org).eq("active", true).order("created_at"),
      supabase.rpc("b2b_has_perm", { p_org: org, p_perm: "org.manage" }),
      supabase.rpc("b2b_has_perm", { p_org: org, p_perm: "branches.manage" }),
    ]);
    const x = o as Org | null;
    if (x) setF((cur) => cur ?? { trade: x.trade_name, phone: x.phone ?? "", email: x.email ?? "", type: x.retail_type ?? "" });
    return { o: x, branches: (br ?? []) as Br[], canEdit: canEdit === true, canBranches: canBranches === true };
  }, [org]);

  if (!data || !f) return <View style={s.screen} />;
  const { o, branches, canEdit, canBranches } = data;
  if (!o) return <View style={[s.screen, s.pad]}><Text style={s.body}>No encontramos esta organización.</Text></View>;

  async function save() {
    if (!f || f.trade.trim().length < 2) return setMsg({ ok: false, text: `Escribí el ${ORG_NAME_LABEL[o?.kind ?? "minorista"].toLowerCase()}.` });
    setBusy(true); setMsg(null);
    const { error } = await supabase.from("b2b_organizations").update({
      trade_name: f.trade.trim(), phone: f.phone || null, email: f.email || null, ...(o!.kind === "minorista" ? { retail_type: f.type || null } : {}),
    }).eq("id", o!.id);
    setBusy(false);
    setMsg(error ? { ok: false, text: b2bErrorMessage(error.message) } : { ok: true, text: "Cambios guardados." });
  }

  const input = (label: string, v: string, on: (t: string) => void, extra: Partial<React.ComponentProps<typeof TextInput>> = {}) => (
    <View style={{ gap: 4 }}>
      <Text style={{ fontWeight: "600" }}>{label}</Text>
      <TextInput value={v} onChangeText={on} editable={canEdit} style={[s.field, !canEdit && { opacity: 0.6 }]} {...extra} />
    </View>
  );

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: ORG_MINE_LABEL[o.kind] }} />
      <View>
        <Text style={s.h1}>{o.trade_name}</Text>
        <Text style={s.soft}>{ORG_KIND_LABEL[o.kind]} · {ORG_STATUS_LABEL[o.status]}</Text>
      </View>
      <View style={[s.card, { gap: 4 }]}>
        <Text style={s.soft}>{o.ci ? "Titular" : "Razón social"}</Text>
        <Text style={s.body}>{o.legal_name}</Text>
        <Text style={s.soft}>{orgDocLabel(o)}</Text>
        <Hint>Para cambiar la razón social, el RUC o la cédula escribinos: esos datos los revisamos nosotros.</Hint>
      </View>
      {input(ORG_NAME_LABEL[o.kind], f.trade, (t) => setF({ ...f, trade: t }))}
      {input("Teléfono", f.phone, (t) => setF({ ...f, phone: t }), { keyboardType: "phone-pad" })}
      {input("Correo", f.email, (t) => setF({ ...f, email: t }), { keyboardType: "email-address", autoCapitalize: "none" })}
      {o.kind === "minorista" && (
        <>
          <Text style={{ fontWeight: "600" }}>Tipo de negocio</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {RETAIL_TYPES.map((t) => (
              <Pressable key={t} disabled={!canEdit} onPress={() => setF({ ...f, type: t })} style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 }, f.type === t ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
                <Text style={{ color: f.type === t ? "#fff" : c.ink }}>{t}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {canEdit ? <Button title={busy ? "Guardando…" : "Guardar cambios"} onPress={save} disabled={busy} /> : <Hint>Solo el dueño o un administrador puede cambiar estos datos.</Hint>}
      {msg && <Hint tone={msg.ok ? "box" : "error"}>{msg.text}</Hint>}

      {o.kind === "minorista" && (
        <View style={{ gap: 8 }}>
          <Text style={s.h2}>Mis locales</Text>
          {branches.length === 0 && <Hint tone="box">Todavía no cargaste tu local. Sin local no podés ver el catálogo.</Hint>}
          {branches.map((b) => (
            <Pressable key={b.id} disabled={!canBranches} onPress={() => router.push(`/mayoristas/sucursal?id=${b.id}`)} style={[s.card, { gap: 2 }]}>
              <Text style={{ fontWeight: "700" }}>{b.name}{canBranches ? "  ›" : ""}</Text>
              <Text style={s.soft}>{b.address}, {b.city}</Text>
              <Text style={{ color: b.location_verified_at ? c.ok : c.warn, fontSize: 13 }}>
                {b.location_verified_at ? "Ubicación validada ✓" : b.location_check === "otro_departamento" ? "El pin cae en otro departamento: tocá para corregirlo" : "Ubicación en revisión"}
              </Text>
            </Pressable>
          ))}
          {canBranches && <Button title="Agregar otro local" kind="ghost" onPress={() => router.push(`/mayoristas/sucursal?org=${o.id}`)} />}
        </View>
      )}
    </ScrollView>
  );
}
