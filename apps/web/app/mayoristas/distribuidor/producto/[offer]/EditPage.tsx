"use client";
import { useRouter } from "next/navigation";
import { EditProduct, type MyOffer } from "../../Productos";

export function EditPage({ o, brands, categories, back }: { o: MyOffer; brands: { id: string; label: string }[]; categories: { id: string; label: string }[]; back: string }) {
  const router = useRouter();
  return <EditProduct o={o} brands={brands} categories={categories} onDone={() => { router.push(back); router.refresh(); }} onCancel={() => router.push(back)} />;
}
