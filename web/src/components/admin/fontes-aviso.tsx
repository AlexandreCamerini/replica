import Link from "next/link";

/** Erro de leitura do banco na ficha: sem detalhe técnico, com "Tentar de novo" (a mesma URL). */
export function ErroLeituraFonte({ href, titulo = "Não foi possível ler os dados da fonte" }: { href: string; titulo?: string }) {
  return (
    <section className="adm-bloco" data-estado="erro_leitura" role="alert" aria-label="Erro de leitura">
      <h2>{titulo}</h2>
      <p>A central não conseguiu consultar o banco agora. Nenhum número é mostrado até a leitura voltar.</p>
      <p>
        <Link href={href} className="adm-botao adm-botao--secundario adm-botao--link">
          Tentar de novo
        </Link>
      </p>
    </section>
  );
}

// Aviso fixo das telas de Fontes (spec 3.2, "Fica fora"): criar fonte ou coletor não é feito por esta tela. O caminho aparece como TEXTO em mono (a central não linka recurso remoto).
export function AvisoCriarFonte() {
  return (
    <aside className="adm-fontes__aviso-fixo" data-aviso="criar-fonte" aria-label="Criar fonte ou coletor">
      <p>
        Criar fonte ou coletor não se faz por esta tela: exige adaptador em código. O cadastro vive em <code className="adm-fontes__mono">etl/cadastro/</code>.
      </p>
    </aside>
  );
}
