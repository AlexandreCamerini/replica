import { esperadoParaAtributo, inteiro, textoEsperado, type MotivoBloqueio } from "../../lib/admin/execucoes.ts";
import { Status } from "./status.tsx";

/**
 * Alerta do topo do run `bloqueado` (spec §3.3, critério de aceite): a regra, o medido e o esperado aparecem SEM abrir log. Nada aqui fica dentro de <details>.
 * Atributos estáveis para as specs: data-regra, data-medido, data-esperado ("800-1200"), data-etapa. Sem regra registrada (`motivo` nulo), a tela diz isso em vez de inventar.
 */
export function BlocoBloqueio({ motivo }: { motivo: MotivoBloqueio | null }) {
  const esperado = motivo ? textoEsperado(motivo.esperadoMin, motivo.esperadoMax) : null;
  return (
    <section
      className="adm-exec__bloqueio"
      aria-labelledby="adm-exec-bloq-t"
      role="alert"
      data-estado="run_bloqueado"
      data-etapa={motivo?.etapa ?? ""}
      data-regra={motivo?.regra ?? ""}
      data-medido={motivo?.medido ?? ""}
      data-esperado={motivo ? esperadoParaAtributo(motivo.esperadoMin, motivo.esperadoMax) : ""}
    >
      <p>
        <Status tom="erro">Bloqueado pelo portão</Status>
      </p>
      <h2 id="adm-exec-bloq-t">O portão de carga barrou este run</h2>
      {motivo ? (
        <dl className="adm-exec__def">
          <div>
            <dt>Regra</dt>
            <dd>{motivo.regraNome}</dd>
          </div>
          <div>
            <dt>Medido</dt>
            <dd>{motivo.medido === null ? "sem medida" : inteiro(motivo.medido)}</dd>
          </div>
          <div>
            <dt>Esperado</dt>
            <dd>{esperado ?? "sem faixa esperada"}</dd>
          </div>
          {motivo.motivo && (
            <div>
              <dt>Motivo</dt>
              <dd>{motivo.motivo}</dd>
            </div>
          )}
        </dl>
      ) : (
        <p>Este run foi bloqueado, mas não registrou a regra que reprovou (nenhuma etapa reprovada nem delta bloqueado).</p>
      )}
      <p className="adm-ajuda">Nada foi gravado por este run: o dado anterior continua no ar e o carimbo da fonte não andou.</p>
    </section>
  );
}
