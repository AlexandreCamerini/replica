import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CONSULTAS_PROPRIAS, ErroPedidoInvalido, chaveIdemFonte, pyStrip, validarPedido, validarPedidoFonte } from "../admin/sql.ts";

// D338.F5b: lado TS do pedido de fonte (adm_pedidos_fonte, migração 0186). Paridade com o executor (Python) pelos vetores de ouro (VETORES_DE_OURO) e por um diferencial entrada a entrada.

const VETORES_FONTE: ReadonlyArray<[Record<string, unknown>, string]> = [
  [{ fonte_slug: "camara", acao: "suspender", valor: null }, "504875e92e6062dbf9e6c9ba02acd003089a6efdff41f2dc3f5fdd36922e9169"],
  [{ fonte_slug: "camara", acao: "sla", valor: 48 }, "2a8ed00878f5648251b3330c924d281c31034fb8d6dd3b8d447b18cef0a30ed3"],
];

test("vetores de ouro do pedido de fonte: TS = Python (executor.py), depois de validarPedidoFonte", () => {
  const py = readFileSync(new URL("../../../../etl/civico_etl/admin/executor.py", import.meta.url), "utf8");
  for (const [p, esperado] of VETORES_FONTE) {
    assert.ok(py.includes(esperado), `vetor ${esperado} não está em executor.py (VETORES_DE_OURO)`);
    const v = validarPedidoFonte({ ...p, justificativa: "layout mudou" });
    assert.equal(chaveIdemFonte(v), esperado, JSON.stringify(p));
    // a justificativa não entra na chave; ação e valor entram
    assert.equal(chaveIdemFonte(validarPedidoFonte({ ...p, justificativa: "outro motivo qualquer" })), esperado);
  }
  const base = { fonte_slug: "camara", acao: "sla", valor: 48, justificativa: "x" };
  const chaves = [base, { ...base, valor: 49 }, { ...base, valor: null }, { ...base, acao: "responsavel", valor: "Ana" }, { ...base, fonte_slug: "tse" }].map((b) => chaveIdemFonte(validarPedidoFonte(b)));
  assert.equal(new Set(chaves).size, 5);
});

test("pedido de fonte: o tipo 'fonte' não passa por validarPedido (tem rota própria, com validarPedidoFonte)", () => {
  assert.throws(() => validarPedido("fonte", { fonte_slug: "camara", acao: "suspender" }), ErroPedidoInvalido);
});

test("pedido de fonte: normaliza o valor como o Python (strip, vazio vira nulo, tamanho em pontos de código)", () => {
  const v = (p: Record<string, unknown>) => validarPedidoFonte({ fonte_slug: "tse", justificativa: " por quê ", ...p });
  assert.equal(v({ acao: "responsavel", valor: "  Maria  " }).valor, "Maria");
  assert.equal(v({ acao: "responsavel", valor: "   " }).valor, null);
  assert.equal(v({ acao: "responsavel", valor: "" }).valor, null);
  assert.equal(v({ acao: "anotacao", valor: null }).valor, null);
  assert.equal(v({ acao: "anotacao" }).valor, null);
  assert.equal(v({ acao: "sla", valor: 24 }).valor, 24);
  assert.equal(v({ acao: "sla" }).valor, null);
  assert.equal(v({ acao: "suspender" }).justificativa, "por quê");
  assert.equal(v({ fonte_slug: " tse ", acao: "reativar" }).fonte_slug, "tse");
  // strip do Python: remove \x1c e \x85, não remove
  assert.equal(pyStrip("\x1c\x85 a 　"), "a");
  assert.equal(pyStrip("﻿a"), "﻿a");
  // 120 pontos de código passam (emoji conta 1), 121 não
  assert.equal(v({ acao: "responsavel", valor: "😀".repeat(120) }).valor, "😀".repeat(120));
  const recusa = (p: Record<string, unknown>) => assert.throws(() => v(p), ErroPedidoInvalido);
  recusa({ acao: "responsavel", valor: "😀".repeat(121) });
  recusa({ acao: "anotacao", valor: "x".repeat(2001) });
  recusa({ acao: "suspender", valor: "x" });
  recusa({ acao: "reativar", valor: 1 });
  recusa({ acao: "sla", valor: 0 });
  recusa({ acao: "sla", valor: -1 });
  recusa({ acao: "sla", valor: 1.5 });
  recusa({ acao: "sla", valor: "24" });
  recusa({ acao: "sla", valor: true });
  recusa({ acao: "sla", valor: 1_000_000_000 });
  recusa({ acao: "responsavel", valor: 5 });
  recusa({ acao: "aposentar" }); // irreversível: só pela CLI
  recusa({ acao: "apagar" });
  recusa({ acao: "suspender", justificativa: "   " });
  recusa({ acao: "suspender", justificativa: undefined });
  recusa({ acao: "suspender", fonte_slug: "TSE" });
  recusa({ acao: "suspender", fonte_slug: "a b" });
  recusa({ acao: "suspender", fonte_slug: "" });
  recusa({ acao: "responsavel", valor: "a\ud800b" }); // surrogate isolado: o Python também recusa (UnicodeEncodeError); sem isto vira 503 no banco
  recusa({ acao: "suspender", justificativa: "x\udc00" });
  recusa({ acao: "suspender", por_nome: "Ana" }); // quem pede vem da sessão, nunca do corpo
  recusa({ acao: "suspender", por_email: "a@b.c" });
  assert.throws(() => validarPedidoFonte(null), ErroPedidoInvalido);
  assert.throws(() => validarPedidoFonte([]), ErroPedidoInvalido);
});

test("SQL do pedido de fonte: só insere em adm_pedidos_fonte, com where not exists e o texto como $n::text::jsonb", () => {
  const ins = CONSULTAS_PROPRIAS.SQL_PEDIDO_FONTE_INSERIR;
  assert.match(ins, /insert into adm_pedidos_fonte \(fonte_slug, acao, valor, por_nome, justificativa, chave_idem, por_user_id, por_email\)/);
  assert.match(ins, /\$3::text::jsonb/);
  assert.match(ins, /where not exists \(select 1 from adm_pedidos_fonte where chave_idem = \$6::text and status in \('na_fila', 'em_execucao'\)\)/);
  assert.match(CONSULTAS_PROPRIAS.SQL_PEDIDO_FONTE_EXISTENTE, /from adm_pedidos_fonte where chave_idem = \$1::text/);
});

// Diferencial: a MESMA entrada passa pela normalização do Python (`parametros_fonte`) e pela do TS; chave e valor têm de ser iguais, e o que o Python recusa o TS também recusa.
// Usa o python do venv do ETL (etl/.venv, criado por `uv run --extra dev`); sem ele, pula com o motivo.
const RAIZ_ETL = fileURLToPath(new URL("../../../../etl/", import.meta.url));
const PY_ETL = `${RAIZ_ETL}.venv/bin/python`;
const semVenvEtl = existsSync(PY_ETL) ? false : "etl/.venv não encontrado: rode `uv run --frozen --extra dev civico-etl seed` em etl/ para o diferencial com o Python";
const ENTRADAS_DIFERENCIAL: Array<Record<string, unknown>> = [
  { fonte_slug: "camara", acao: "suspender" },
  { fonte_slug: " camara ", acao: "reativar", valor: null },
  { fonte_slug: "tse", acao: "responsavel", valor: "  Maria  " },
  { fonte_slug: "tse", acao: "responsavel", valor: "   " },
  { fonte_slug: "tse", acao: "responsavel", valor: "" },
  { fonte_slug: "tse", acao: "responsavel", valor: "São João" },
  { fonte_slug: "tse", acao: "responsavel", valor: "São João" }, // NFD: nenhum dos dois normaliza
  { fonte_slug: "tse", acao: "responsavel", valor: "\x1cAna\x85" },
  { fonte_slug: "tse", acao: "responsavel", valor: "﻿Ana" },
  { fonte_slug: "tse", acao: "responsavel", valor: "　Ana " },
  { fonte_slug: "tse", acao: "responsavel", valor: "😀".repeat(120) },
  { fonte_slug: "tse", acao: "responsavel", valor: "😀".repeat(121) },
  { fonte_slug: "tse", acao: "responsavel", valor: 'tab\there "aspas" \\ barra \u0007 sino \u007f del   ls' },
  { fonte_slug: "tse", acao: "anotacao", valor: "linha 1\nlinha 2 — com travessão e ç" },
  { fonte_slug: "tse", acao: "anotacao", valor: "x".repeat(2000) },
  { fonte_slug: "tse", acao: "anotacao", valor: "x".repeat(2001) },
  { fonte_slug: "tse", acao: "anotacao", valor: null },
  { fonte_slug: "ibge", acao: "sla", valor: 48 },
  { fonte_slug: "ibge", acao: "sla", valor: null },
  { fonte_slug: "ibge", acao: "sla", valor: 0 },
  { fonte_slug: "ibge", acao: "sla", valor: -5 },
  { fonte_slug: "ibge", acao: "sla", valor: "48" },
  { fonte_slug: "ibge", acao: "sla", valor: true },
  { fonte_slug: "ibge", acao: "suspender", valor: "x" },
  { fonte_slug: "ibge", acao: "reativar", valor: 3 },
  { fonte_slug: "Camara", acao: "suspender" },
  { fonte_slug: "ca mara", acao: "suspender" },
  { fonte_slug: "", acao: "suspender" },
  { fonte_slug: "camara", acao: "destruir" },
];
const PY_DIFERENCIAL = String.raw`
import json, sys
from civico_etl.admin import executor as EX
saida = []
for e in json.load(sys.stdin):
    try:
        p = EX.parametros_fonte(fonte_slug=e.get("fonte_slug"), acao=e.get("acao"), por_nome="N", justificativa="j", valor=e.get("valor"))
        saida.append({"ok": True, "valor": p["valor"], "fonte_slug": p["fonte_slug"], "chave": EX.chave_idem("fonte", p)})
    except EX.ErroAdmin:
        saida.append({"ok": False})
json.dump(saida, sys.stdout, ensure_ascii=False)
`;

test("diferencial: normalização e chave do pedido de fonte, TS = Python em cada entrada", { skip: semVenvEtl }, () => {
  const r = spawnSync(PY_ETL, ["-c", PY_DIFERENCIAL], { encoding: "utf8", input: JSON.stringify(ENTRADAS_DIFERENCIAL), cwd: RAIZ_ETL, env: { ...process.env, PYTHONPATH: RAIZ_ETL } });
  assert.equal(r.status, 0, r.stderr);
  const py = JSON.parse(r.stdout) as Array<{ ok: boolean; valor?: unknown; fonte_slug?: string; chave?: string }>;
  assert.equal(py.length, ENTRADAS_DIFERENCIAL.length);
  ENTRADAS_DIFERENCIAL.forEach((e, i) => {
    let ts: ReturnType<typeof validarPedidoFonte> | null = null;
    try {
      ts = validarPedidoFonte({ ...e, justificativa: "j" });
    } catch (x) {
      if (!(x instanceof ErroPedidoInvalido)) throw x;
    }
    const rotulo = `${i}: ${JSON.stringify(e).slice(0, 120)}`;
    // o Python aceita `aposentar` e a central não; nenhuma entrada acima usa essa ação
    assert.equal(ts !== null, py[i].ok, `aceita/recusa diverge em ${rotulo}`);
    if (ts !== null) {
      assert.equal(ts.fonte_slug, py[i].fonte_slug, rotulo);
      assert.deepEqual(ts.valor, py[i].valor, rotulo);
      assert.equal(chaveIdemFonte(ts), py[i].chave, `chave diverge em ${rotulo}`);
    }
  });
});
