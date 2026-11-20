import { redirect } from "next/navigation";
import { notFound } from "next/navigation";
import { FormPasskey } from "@/components/admin-entrada/formularios";
import { fatorJaCadastrado } from "@/lib/admin/entrada";
import { exigirEntrada } from "@/lib/admin/guarda";
import { resolverOperador } from "@/lib/admin/sessao";

// Segundo fator (passkey, obrigatório; D337): cadastro no primeiro acesso, uso depois. Só para sessão de admin ativo ainda no nível 1 (só e-mail); nível 2 vai para a central, o resto é 404.
// Nada se cria na renderização: opções e desafio saem da rota de API (fator/opcoes), no clique.
export const dynamic = "force-dynamic";

export default async function PaginaFator() {
  await exigirEntrada();
  const r = await resolverOperador();
  if (r.ok) redirect("/admin");
  if (r.destino !== "fator") notFound();
  const temFator = await fatorJaCadastrado(); // do e-mail da sessão; cadastro pendente (não verificado) conta como "sem fator"
  if (temFator === null) notFound();
  return (
    <main className="adm-pagina">
      <h1>{temFator ? "Confirme com a passkey" : "Cadastre uma passkey"}</h1>
      <p className="adm-ajuda">
        {temFator
          ? "Use a passkey deste aparelho (Touch ID, Face ID, PIN ou chave de segurança)."
          : "A central exige um segundo fator. Cadastre uma passkey neste aparelho (Touch ID, Face ID, PIN ou chave de segurança). Perdeu o aparelho? Peça ao responsável pelo banco para reabrir o cadastro."}
      </p>
      <FormPasskey cadastrada={temFator} />
    </main>
  );
}
