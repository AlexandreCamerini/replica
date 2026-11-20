import { avisoDeCorte, inteiro, MAX_CHAVES_NA_TELA, porcentagem, type DeltaRun } from "../../lib/admin/execucoes.ts";
import { Status } from "./status.tsx";

function Delta({ d }: { d: DeltaRun }) {
  const proporcao = d.denominador > 0 ? d.apagadas / d.denominador : null;
  const mostradas = d.chaves.slice(0, MAX_CHAVES_NA_TELA);
  const corte = avisoDeCorte(d.n_chaves, mostradas.length);
  return (
    <article className="adm-exec__delta" data-delta={d.id} data-bloqueado={d.bloqueado ? "true" : "false"} data-desfeito={d.desfeito ? "true" : "false"} aria-label={`Delta de ${d.tabela}, escopo ${d.escopo}`}>
      <h3>
        {d.tabela} <span className="adm-ajuda">({d.escopo})</span>
      </h3>
      <p className="adm-exec__etiquetas">
        {d.bloqueado && <Status tom="erro">Bloqueado pela trava</Status>}
        {d.desfeito && <Status tom="neutro">Delete desfeito</Status>}
        {!d.bloqueado && !d.desfeito && <Status tom="sucesso">Delete aplicado</Status>}
      </p>
      {d.desfeito && <p>O delete foi desfeito: o run terminou sem sucesso e o rollback devolveu estas linhas.</p>}
      {d.forcado_justificativa && <p data-forcado="true">Forçado com justificativa: {d.forcado_justificativa}</p>}
      <dl className="adm-exec__def">
        <div>
          <dt>Apagadas</dt>
          <dd>{inteiro(d.apagadas)}</dd>
        </div>
        <div>
          <dt>Denominador</dt>
          <dd>{inteiro(d.denominador)}</dd>
        </div>
        <div>
          <dt>Limite</dt>
          <dd>{d.limite === null ? "sem limite (só registro)" : `${porcentagem(d.limite)} do denominador (até ${inteiro(Math.floor(d.limite * d.denominador))})`}</dd>
        </div>
        <div>
          <dt>Proporção real</dt>
          <dd>{proporcao === null ? "—" : porcentagem(proporcao)}</dd>
        </div>
      </dl>
      {d.n_chaves === 0 ? (
        <p className="adm-ajuda">{d.apagadas > 0 ? "As chaves apagadas não foram registradas para este delete." : "Nenhuma chave apagada."}</p>
      ) : (
        <details className="adm-ids adm-exec__chaves" data-chaves={d.n_chaves}>
          <summary>
            Chaves apagadas ({inteiro(d.n_chaves)}){corte ? `: ${corte}` : ""}
          </summary>
          <ul>
            {mostradas.map((k, i) => (
              <li key={`${i}-${k}`}>
                <code>{k}</code>
              </li>
            ))}
          </ul>
          {corte && <p className="adm-ajuda">{`${corte[0].toUpperCase()}${corte.slice(1)}. O banco guarda até 10.000 chaves por delete; o total apagado é o número de "Apagadas".`}</p>}
        </details>
      )}
    </article>
  );
}

/**
 * Delta de um run (col_deltas): por tabela e escopo, o que foi apagado, a trava de proporção e as chaves apagadas (as primeiras 200).
 * O banco guarda SÓ as chaves apagadas: a "amostra de chaves alteradas" do ADR não existe, e a tela não a inventa. Não há botão de restaurar na v1.
 */
export function DeltaDoRun({ deltas }: { deltas: readonly DeltaRun[] }) {
  return (
    <div className="adm-exec__deltas" data-aba-conteudo="delta">
      {deltas.length === 0 ? (
        <p data-estado="sem_delta">Este run não registrou delta de apagados (não apagou nada pela trava, ou é anterior ao portão).</p>
      ) : (
        deltas.map((d) => <Delta key={d.id} d={d} />)
      )}
      <p className="adm-ajuda">O banco guarda só as chaves apagadas, não uma amostra das chaves alteradas.</p>
      <p className="adm-ajuda" data-restaurar="indisponivel">
        Restaurar chaves apagadas: ainda não disponível (pedido futuro).
      </p>
    </div>
  );
}
