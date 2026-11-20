import { redirect } from "next/navigation";
import { notFound } from "next/navigation";
import { FormPasskey } from "@/components/admin-entrada/formularios";
import { estadoDoFator } from "@/lib/admin/entrada";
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
  const estado = await estadoDoFator(); // do e-mail da sessão
  if (estado === null) notFound();
  const titulo = { entrada: "Confirme com a passkey", cadastro: "Cadastre uma passkey", fechado: "Cadastro da passkey fechado" }[estado];
  const ajuda = {
    entrada: "Use a passkey deste aparelho (Touch ID, Face ID, PIN ou chave de segurança).",
    cadastro: "A central exige um segundo fator. Cadastre uma passkey neste aparelho (Touch ID, Face ID, PIN ou chave de segurança). A janela de cadastro fecha em até 30 minutos.",
    fechado: "Você ainda não tem passkey e o cadastro está fechado. Peça ao responsável pelo banco para abri-lo; depois, entre de novo em até 30 minutos.",
  }[estado];
  return (
    <main className="adm-pagina">
      <h1>{titulo}</h1>
      <p className="adm-ajuda">{ajuda}</p>
      {estado !== "fechado" && <FormPasskey cadastrada={estado === "entrada"} />}
    </main>
  );
}
