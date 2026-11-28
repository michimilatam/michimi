/** Foto de una publicación: ruta del storage de Michimi, o URL externa (productos de vitrina tomados de la web del comercio). */
export function photoUrl(path: string) {
  if (/^https?:\/\//.test(path)) return path;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/listing-photos/${path}`;
}
