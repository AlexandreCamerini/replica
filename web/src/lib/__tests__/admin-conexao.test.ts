import assert from "node:assert/strict";
import { test } from "node:test";
import { comNovaTentativa, semConexaoDisponivel } from "../admin/conexao.ts";

const e53300 = Object.assign(new Error("too many connections"), { code: "53300" });
const sem = async () => {};

test("só o SQLSTATE 53300 conta como falta de conexão", () => {
  assert.equal(semConexaoDisponivel(e53300), true);
  for (const e of [null, undefined, "53300", new Error("x"), { code: 53300 }, { code: "42501" }, { code: "57P01" }]) assert.equal(semConexaoDisponivel(e), false);
});

test("sucesso na primeira chamada não repete nem espera", async () => {
  let n = 0;
  assert.equal(await comNovaTentativa(async () => (++n, "ok"), [1, 1], sem), "ok");
  assert.equal(n, 1);
});

test("53300 passageiro é repetido e a terceira tentativa passa", async () => {
  let n = 0;
  const esperas: number[] = [];
  const r = await comNovaTentativa(async () => { if (++n < 3) throw e53300; return "ok"; }, [300, 900], async (ms) => { esperas.push(ms); });
  assert.equal(r, "ok");
  assert.equal(n, 3);
  assert.equal(esperas.length, 2);
  assert.ok(esperas[0]! >= 150 && esperas[0]! <= 450, `1ª pausa ${esperas[0]}`); // 300 ms +-50%
  assert.ok(esperas[1]! >= 450 && esperas[1]! <= 1350, `2ª pausa ${esperas[1]}`); // 900 ms +-50%
});

test("53300 persistente sobe o MESMO erro depois das tentativas (a central continua fechando)", async () => {
  let n = 0;
  await assert.rejects(comNovaTentativa(async () => { n++; throw e53300; }, [1, 1], sem), (e) => e === e53300);
  assert.equal(n, 3);
});

test("outro erro (42501, 23505, rede) sobe na primeira vez, sem repetir", async () => {
  for (const e of [Object.assign(new Error("negado"), { code: "42501" }), Object.assign(new Error("dup"), { code: "23505" }), new Error("ECONNRESET")]) {
    let n = 0;
    await assert.rejects(comNovaTentativa(async () => { n++; throw e; }, [1, 1], sem), (x) => x === e);
    assert.equal(n, 1);
  }
});
