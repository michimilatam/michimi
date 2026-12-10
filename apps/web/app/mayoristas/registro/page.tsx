import type { Metadata } from "next";
import { Registro } from "./Registro";

export const metadata: Metadata = { title: "Registro en Mayoristas", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { tipo } = await searchParams;
  const kind = tipo === "distribuidor" || tipo === "fabricante" ? tipo : "minorista";
  return <Registro kind={kind} />;
}
