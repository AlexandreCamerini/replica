import Link from "next/link";
import { hrefDaFonte } from "../../lib/admin/revisao-url.ts";

// Fonte como link, em todos os pontos da central (D338 F5a/F5b): cada slug válido abre a ficha /admin/fontes/<slug>; slug inválido vira texto (nunca vira endereço).
export function LinkFonte({ slug, className = "adm-rev__mono" }: { slug: string; className?: string }) {
  const href = hrefDaFonte(slug);
  return href ? (
    <Link href={href} className={className}>
      {slug}
    </Link>
  ) : (
    <span className={className}>{slug}</span>
  );
}

/** Lista de fontes separadas por vírgula, cada uma com o seu link. */
export function LinksFontes({ slugs }: { slugs: readonly string[] }) {
  return (
    <>
      {slugs.map((s, i) => (
        <span key={s}>
          {i > 0 && ", "}
          <LinkFonte slug={s} />
        </span>
      ))}
    </>
  );
}
