import { Image, ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { photoUrl, supabase } from "@/lib/supabase";
import { useLoad } from "@/lib/b2b";
import { Hint } from "@/components/b2b";
import { Button } from "@/components/ui";
import { EditProduct, type MyOffer, type Opt } from "@/components/b2bProductos";
import { c, s } from "@/lib/theme";

/** Ficha de edición de un producto del distribuidor, en su propia pantalla (no dentro del listado). */
export default function ProductoEditar() {
  const { offer, org } = useLocalSearchParams<{ offer: string; org: string }>();
  const { data } = useLoad(async () => {
    const [{ data: offers }, { data: ags }, { data: cats }, { data: can }] = await Promise.all([
      supabase.rpc("b2b_my_offers", { p_distributor: org }),
      supabase.rpc("b2b_distributor_brands", { p_distributor: org }),
      supabase.from("b2b_categories").select("slug,label").order("position"),
      supabase.rpc("b2b_has_perm", { p_org: org, p_perm: "catalog.manage" }),
    ]);
    const o = ((offers ?? []) as MyOffer[]).find((x) => x.offer_id === offer) ?? null;
    const brands: Opt[] = ((ags ?? []) as { brand_id: string; brand_name: string; departments: string[] | null }[])
      .filter((b) => (b.departments ?? []).length > 0).map((b) => ({ id: b.brand_id, label: b.brand_name }));
    const categories: Opt[] = (cats ?? []).map((x) => ({ id: x.slug as string, label: x.label as string }));
    return { o, brands, categories, canEdit: can === true };
  }, [offer, org]);

  if (!data) return <View style={s.screen} />;
  const back = () => (router.canGoBack() ? router.back() : router.replace(`/mayoristas/ofertas?org=${org}`));
  if (!data.o || !data.canEdit) {
    return (
      <View style={[s.screen, s.pad]}>
        <Hint tone="error">{!data.o ? "Este producto ya no está en tu catálogo." : "Tu usuario no tiene permiso para editar el catálogo de esta distribuidora."}</Hint>
        <Button title="Volver al catálogo" kind="ghost" onPress={back} />
      </View>
    );
  }
  const o = data.o;
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <View style={[s.card, { flexDirection: "row", gap: 10, alignItems: "center" }]}>
        {o.images[0] ? <Image source={{ uri: photoUrl(o.images[0]) }} style={{ width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderColor: c.line }} /> : null}
        <View style={{ flex: 1 }}>
          <Text style={s.soft}>{o.brand_name}</Text>
          <Text style={s.h2}>{o.product_name} <Text style={s.soft}>· {o.presentation}</Text></Text>
        </View>
      </View>
      <View style={s.card}>
        <EditProduct o={o} brands={data.brands} categories={data.categories} onDone={back} onCancel={back} />
      </View>
    </ScrollView>
  );
}
