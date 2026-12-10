import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Match, parseMatch, parseMatchIndex } from "@iamigo/engine";
import { ProviderError } from "@iamigo/providers";
import { describe, expect, it } from "vitest";
import { main } from "../src/main.ts";
import { formatUsd } from "../src/progress.ts";
import { createFakeProvider } from "./fake-provider.ts";
import { DEFAULT_ID, harness, SENTINEL_KEY } from "./helpers.ts";

const FIXTURES = join(import.meta.dirname, "..", "..", "..", "fixtures", "matches");

const readMatch = (dir: string, id: string): { text: string; match: Match } => {
  const text = readFileSync(join(dir, "matches", `${id}.json`), "utf8");
  return { text, match: parseMatch(JSON.parse(text)) };
};

const costOf = (match: Match): number =>
  match.events.reduce(
    (sum, event) => sum + ("meta" in event ? (event.meta?.usage?.costUsd ?? 0) : 0),
    0,
  );

// O sentinela não aparece em nenhuma saída nem em arquivo algum da pasta.
function expectNoLeak(h: ReturnType<typeof harness>): void {
  expect(h.stdout()).not.toContain(SENTINEL_KEY);
  expect(h.stderr()).not.toContain(SENTINEL_KEY);
  for (const file of h.files()) {
    expect(readFileSync(join(h.dir, "matches", file), "utf8")).not.toContain(SENTINEL_KEY);
  }
}

describe("iamigo generate: partida completa com provedor falso", () => {
  it("grava uma partida válida e mostra o resumo com o custo total", async () => {
    const provider = createFakeProvider();
    const h = harness({ provider });
    const code = await main(["generate", "--participants", "3", "--seed", "semente-teste"], h.deps);
    expect(code).toBe(0);
    expect(h.files()).toEqual([`${DEFAULT_ID}.json`, "index.json"]);
    const { text, match } = readMatch(h.dir, DEFAULT_ID);
    expect(text).toBe(`${JSON.stringify(match, null, 2)}\n`);
    expect(match.id).toBe(DEFAULT_ID);
    expect(match.seed).toBe("semente-teste");
    // Leituras do relógio: id padrão, início e então `createdAt`.
    expect(match.createdAt).toBe("2026-12-09T14:30:02.000Z");
    expect(match.events.at(-1)?.type).toBe("match_finished");
    expect(match.participants.map((p) => [p.id, p.provider])).toEqual([
      ["kimi", "opencode-zen"],
      ["gpt", "opencode-zen"],
      ["glm", "opencode-zen"],
    ]);
    expect(match.participants.every((p) => /^#[0-9A-Fa-f]{6}$/.test(p.color ?? ""))).toBe(true);
    expect(h.providerKeys).toEqual([SENTINEL_KEY]);

    const out = h.stdout();
    expect(out).toContain(`Partida gravada em matches/${DEFAULT_ID}.json`);
    expect(out).toContain('semente "semente-teste"');
    expect(out).toContain(`Custo total: ${formatUsd(costOf(match))}\n`);
    const answers = match.events.filter((e) => "meta" in e && e.meta !== undefined).length;
    expect(answers).toBe(provider.calls.length);
    expect(out).toContain(`Chamadas ao modelo: ${answers} respostas, ${answers} tentativas`);
    expect(out).toContain("Falas de emergência: 0");
    expect(out).toMatch(/Placar:\n {2}1\. /);
    expect(out).toMatch(/Tempo: \d+ (s|min)/);
    expectNoLeak(h);
  });

  it("Festa 12: partida com os 12 participantes, no limite da engine", async () => {
    const h = harness({ provider: createFakeProvider() });
    const code = await main(["generate", "--selection", "festa-12", "--quiet"], h.deps);
    expect(code).toBe(0);
    const id =
      h
        .files()
        .find((file) => file !== "index.json")
        ?.replace(/\.json$/, "") ?? "";
    const { match } = readMatch(h.dir, id);
    expect(match.participants.map((p) => [p.id, p.model])).toEqual([
      ["kimi", "kimi-k3"],
      ["gpt", "gpt-5.5"],
      ["glm", "glm-5.3"],
      ["claude", "claude-sonnet-5-5"],
      ["deepseek", "deepseek-v4-pro"],
      ["mistral", "mistral-large-4"],
      ["qwen", "qwen3.8-max"],
      ["gemini", "gemini-3.5-flash"],
      ["grok", "grok-4.7"],
      ["minimax", "minimax-m3"],
      ["meta", "muse-spark-1.3"],
      ["amazon", "amazon-ergo-1.0"],
    ]);
    expect(match.events.at(-1)?.type).toBe("match_finished");
  });

  it("mostra o progresso no stderr, com o custo acumulado", async () => {
    const h = harness({ provider: createFakeProvider() });
    expect(await main(["generate", "--participants", "3"], h.deps)).toBe(0);
    const lines = h.stderr().trimEnd().split("\n");
    expect(lines[0]).toBe(
      `Gerando a partida ${DEFAULT_ID}: Clássica 8, 3 participantes, semente "semente-sorteada".`,
    );
    expect(lines[1]).toBe("Modelos: kimi (kimi-k3), gpt (gpt-5.5), glm (glm-5.3)");
    // 3 × US$ 0,0013: abaixo de um centavo, com quatro casas.
    expect(lines[2]).toBe("presentes escolhidos (3/3) · US$ 0,0039");
    expect(lines).toContainEqual(
      expect.stringMatching(/^turno 1\/3 · dica 1 · \d\/2 acertos · US\$ \d+,\d+$/),
    );
    expect(lines).toContainEqual(expect.stringMatching(/^turno 3\/3 concluído · US\$ /));
    const { match } = readMatch(h.dir, DEFAULT_ID);
    expect(lines.at(-1)).toBe(`partida concluída · ${formatUsd(costOf(match))}`);
  });

  it("--quiet não mostra o progresso, mas mantém o resumo", async () => {
    const h = harness({ provider: createFakeProvider() });
    expect(await main(["generate", "--participants", "3", "--quiet"], h.deps)).toBe(0);
    expect(h.stderr()).toBe("");
    expect(h.stdout()).toContain("Custo total:");
  });

  it("usa a semente sorteada quando não há --seed e a grava na partida", async () => {
    const h = harness({ provider: createFakeProvider(), seed: "abc12345" });
    expect(await main(["generate", "--participants", "3", "--quiet"], h.deps)).toBe(0);
    expect(readMatch(h.dir, DEFAULT_ID).match.seed).toBe("abc12345");
    expect(h.stdout()).toContain('semente "abc12345"');
  });

  it("acrescenta -2, -3... ao id padrão já ocupado, sem sobrescrever", async () => {
    const h = harness({ provider: createFakeProvider() });
    mkdirSync(join(h.dir, "matches"));
    writeFileSync(join(h.dir, "matches", `${DEFAULT_ID}.json`), "ocupado");
    writeFileSync(join(h.dir, "matches", `${DEFAULT_ID}-2.json`), "ocupado");
    expect(await main(["generate", "--participants", "3", "--quiet"], h.deps)).toBe(0);
    expect(h.files()).toEqual([
      `${DEFAULT_ID}-2.json`,
      `${DEFAULT_ID}-3.json`,
      `${DEFAULT_ID}.json`,
      "index.json",
    ]);
    expect(readFileSync(join(h.dir, "matches", `${DEFAULT_ID}.json`), "utf8")).toBe("ocupado");
    expect(readMatch(h.dir, `${DEFAULT_ID}-3`).match.id).toBe(`${DEFAULT_ID}-3`);
  });

  it("id ocupado durante a partida: grava com -2, sem tocar no original", async () => {
    const h = harness({
      provider: createFakeProvider({
        intercept: ({ index }) => {
          if (index === 5) {
            mkdirSync(join(h.dir, "matches"), { recursive: true });
            writeFileSync(join(h.dir, "matches", `${DEFAULT_ID}.json`), "de outro processo");
          }
          return undefined;
        },
      }),
    });
    expect(await main(["generate", "--participants", "3"], h.deps)).toBe(0);
    expect(h.files()).toEqual([`${DEFAULT_ID}-2.json`, `${DEFAULT_ID}.json`, "index.json"]);
    expect(readFileSync(join(h.dir, "matches", `${DEFAULT_ID}.json`), "utf8")).toBe(
      "de outro processo",
    );
    expect(readMatch(h.dir, `${DEFAULT_ID}-2`).match.id).toBe(`${DEFAULT_ID}-2`);
    expect(h.stderr()).toContain(
      `O id ${DEFAULT_ID} foi ocupado durante a partida; gravada como ${DEFAULT_ID}-2.`,
    );
    expect(h.stdout()).toContain(`Partida gravada em matches/${DEFAULT_ID}-2.json`);
  });

  it("aceita --id e --out", async () => {
    const h = harness({ provider: createFakeProvider() });
    const argv = ["generate", "--participants", "4", "--id", "minha-partida", "--out", "saida/x"];
    expect(await main([...argv, "--quiet"], h.deps)).toBe(0);
    const text = readFileSync(join(h.dir, "saida", "x", "minha-partida.json"), "utf8");
    const match = parseMatch(JSON.parse(text));
    expect(match.id).toBe("minha-partida");
    expect(match.participants).toHaveLength(4);
    expect(h.stdout()).toContain("Partida gravada em saida/x/minha-partida.json");
  });

  it("conta falas de emergência sem parar a partida", async () => {
    const provider = createFakeProvider({
      intercept: ({ action, req }) =>
        action === "thanks" && req.model === "gpt-5.5"
          ? new ProviderError({ kind: "http", status: 400 })
          : undefined,
    });
    const h = harness({ provider });
    expect(await main(["generate", "--participants", "3", "--quiet"], h.deps)).toBe(0);
    const { match } = readMatch(h.dir, DEFAULT_ID);
    const fallbacks = match.events.filter((e) => "meta" in e && e.meta?.fallback === true);
    expect(fallbacks).toHaveLength(1);
    expect(h.stdout()).toContain("Falas de emergência: 1");
  });

  it("avisa quando há respostas sem custo informado", async () => {
    const h = harness({ provider: createFakeProvider({ withoutCost: ["kimi-k3"] }) });
    expect(await main(["generate", "--participants", "3", "--quiet"], h.deps)).toBe(0);
    const { match } = readMatch(h.dir, DEFAULT_ID);
    const missing = match.events.filter(
      (e) => "meta" in e && e.meta !== undefined && e.meta.usage?.costUsd === undefined,
    ).length;
    const answers = match.events.filter((e) => "meta" in e && e.meta !== undefined).length;
    expect(missing).toBeGreaterThan(0);
    expect(h.stdout()).toContain(
      `Custo total: ${formatUsd(costOf(match))} (${missing} de ${answers} respostas sem custo informado, fora da soma)`,
    );
  });
});

describe("iamigo generate: chave", () => {
  for (const [name, env] of [
    ["ausente", {}],
    ["vazia", { OPENCODE_API_KEY: "" }],
    ["só espaços", { OPENCODE_API_KEY: "   " }],
  ] as const) {
    it(`chave ${name}: sai com 2 sem criar o provedor`, async () => {
      const provider = createFakeProvider();
      const h = harness({ provider, env });
      expect(await main(["generate", "--participants", "3"], h.deps)).toBe(2);
      expect(h.providerKeys).toEqual([]);
      expect(provider.calls).toEqual([]);
      expect(h.stderr()).toContain("OPENCODE_API_KEY");
      expect(h.files()).toEqual([]);
    });
  }

  it("não aceita a chave como flag", async () => {
    const h = harness({ provider: createFakeProvider() });
    expect(await main(["generate", "--api-key", SENTINEL_KEY], h.deps)).toBe(2);
    expect(h.providerKeys).toEqual([]);
  });

  it("tira espaços em volta da chave antes de criar o provedor", async () => {
    const h = harness({
      provider: createFakeProvider(),
      env: { OPENCODE_API_KEY: ` ${SENTINEL_KEY}\n` },
    });
    expect(await main(["generate", "--participants", "3", "--quiet"], h.deps)).toBe(0);
    expect(h.providerKeys).toEqual([SENTINEL_KEY]);
  });

  it("chave recusada (auth): sai com 1, sem arquivo e sem vazar a chave", async () => {
    let calls = 0;
    const provider = createFakeProvider({
      intercept: ({ action }) => {
        if (action !== "hint") return undefined;
        calls += 1;
        // Mesmo que um adaptador ponha a chave na mensagem, ela não sai.
        return new ProviderError({ kind: "auth", status: 401, message: `chave ${SENTINEL_KEY}` });
      },
    });
    const h = harness({ provider });
    expect(await main(["generate", "--participants", "3"], h.deps)).toBe(1);
    expect(calls).toBe(1);
    expect(h.stderr()).toContain("recusou a chave de OPENCODE_API_KEY");
    expect(h.stderr()).toContain("Nada foi gravado.");
    expect(h.stdout()).toBe("");
    expect(h.files()).toEqual([]);
    expectNoLeak(h);
  });

  it("outro erro do provedor com a chave na mensagem: sai com 1 e apaga a chave", async () => {
    const provider = createFakeProvider({
      intercept: ({ action }) =>
        action === "guess"
          ? new Error(`falhou com Authorization: Bearer ${SENTINEL_KEY}`)
          : undefined,
    });
    const h = harness({ provider });
    expect(await main(["generate", "--participants", "3"], h.deps)).toBe(1);
    expect(h.stderr()).toContain(
      "A partida falhou: falhou com Authorization: Bearer [chave omitida]",
    );
    expect(h.files()).toEqual([]);
    expectNoLeak(h);
  });

  it("erro ao criar o provedor com a chave na mensagem: sai com 1 sem vazar", async () => {
    const h = harness({
      provider: () => {
        throw new Error(`não gostei de ${SENTINEL_KEY}`);
      },
    });
    let result: number | undefined;
    await expect(
      (async () => {
        result = await main(["generate", "--participants", "3"], h.deps);
      })(),
    ).resolves.toBeUndefined();
    expect(result).toBe(1);
    expect(h.stderr()).toContain("[chave omitida]");
    expectNoLeak(h);
  });

  it("a chave repetida num erro de uso não é impressa", async () => {
    const h = harness({ provider: createFakeProvider() });
    expect(await main(["generate", "--id", `X${SENTINEL_KEY}`], h.deps)).toBe(2);
    expect(await main(["generate", "--selection", SENTINEL_KEY], h.deps)).toBe(2);
    expect(await main(["generate", SENTINEL_KEY], h.deps)).toBe(2);
    expect(h.stderr()).toContain("[chave omitida]");
    expectNoLeak(h);
  });

  it("a chave usada como id não vira nome de arquivo", async () => {
    // Uma chave que também é um id válido: a partida é jogada, mas nada é gravado.
    const key = "chave-minuscula-que-parece-id-123";
    const h = harness({ provider: createFakeProvider(), env: { OPENCODE_API_KEY: key } });
    expect(await main(["generate", "--participants", "3", "--id", key], h.deps)).toBe(1);
    expect(h.files()).toEqual([]);
    expect(h.stdout()).not.toContain(key);
    expect(h.stderr()).not.toContain(key);
  });

  it("chave com aspas e acento usada como semente: nada é gravado nem impresso", async () => {
    // No JSON a aspa vira \" : a conferência também procura a forma escapada.
    const key = 'sk-"aspas"-e-ç-çã-0123';
    const h = harness({ provider: createFakeProvider(), env: { OPENCODE_API_KEY: key } });
    expect(await main(["generate", "--participants", "3", "--seed", key], h.deps)).toBe(1);
    expect(h.files()).toEqual([]);
    expect(h.stderr()).toContain("nada foi gravado");
    for (const text of [h.stdout(), h.stderr()]) {
      expect(text).not.toContain(key);
      expect(text).not.toContain(JSON.stringify(key).slice(1, -1));
    }
  });

  it("lacuna aceita: chaves com menos de 6 caracteres não são apagadas da saída", async () => {
    // Chaves de verdade são longas; apagar um texto curto em toda a saída a estragaria.
    const short = harness({ provider: createFakeProvider(), env: { OPENCODE_API_KEY: "abcde" } });
    expect(await main(["generate", "--selection", "abcde"], short.deps)).toBe(2);
    expect(short.stderr()).toContain('"abcde"');
    const six = harness({ provider: createFakeProvider(), env: { OPENCODE_API_KEY: "abcdef" } });
    expect(await main(["generate", "--selection", "abcdef"], six.deps)).toBe(2);
    expect(six.stderr()).not.toContain("abcdef");
    expect(six.stderr()).toContain("[chave omitida]");
  });

  it("a chave usada como semente não é impressa nem gravada", async () => {
    const h = harness({ provider: createFakeProvider() });
    expect(await main(["generate", "--participants", "3", "--seed", SENTINEL_KEY], h.deps)).toBe(1);
    expect(h.stderr()).toContain("nada foi gravado");
    expect(h.files()).toEqual([]);
    expectNoLeak(h);
  });
});

describe("iamigo generate: interrupção", () => {
  it("Ctrl+C no meio da partida: sai com 130 e não grava nada", async () => {
    const controller = new AbortController();
    const provider = createFakeProvider({
      intercept: ({ index }) => {
        if (index === 4) controller.abort();
        return undefined;
      },
    });
    const h = harness({ provider, signal: controller.signal });
    expect(await main(["generate", "--participants", "3"], h.deps)).toBe(130);
    expect(h.stderr()).toContain("Partida interrompida. Nada foi gravado.");
    expect(h.stdout()).toBe("");
    // Mesmo depois de as chamadas em voo terminarem, nada aparece na pasta.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(h.files()).toEqual([]);
    expect(provider.calls.length).toBeLessThan(10);
  });

  it("interrompido antes de começar: sai com 130 sem criar o provedor", async () => {
    const controller = new AbortController();
    controller.abort();
    const h = harness({ provider: createFakeProvider(), signal: controller.signal });
    expect(await main(["generate", "--participants", "3"], h.deps)).toBe(130);
    expect(h.providerKeys).toEqual([]);
    expect(h.files()).toEqual([]);
  });
});

describe("iamigo generate: erros de uso (código 2, sem provedor, sem arquivo)", () => {
  const cases: [string, string[], RegExp][] = [
    ["--participants 2", ["--participants", "2"], /--participants deve ser um inteiro de 3 a 8/],
    ["--participants 9", ["--participants", "9"], /--participants deve ser um inteiro de 3 a 8/],
    [
      "--participants 13 na Festa 12",
      ["--selection", "festa-12", "--participants", "13"],
      /--participants deve ser um inteiro de 3 a 12/,
    ],
    ["--participants abc", ["--participants", "abc"], /--participants deve ser um número inteiro/],
    ["--participants 3.5", ["--participants", "3.5"], /--participants deve ser um número inteiro/],
    ["--participants vazio", ["--participants"], /A opção --participants está sem valor/],
    [
      "seleção desconhecida",
      ["--selection", "nao-existe"],
      /Seleção desconhecida: "nao-existe"\. Disponíveis: classica-8, classica-8-lite, festa-12, festa-12-lite\./,
    ],
    ["seleção com caminho", ["--selection", "../selections/classica-8"], /Seleção desconhecida/],
    ["--id com maiúsculas", ["--id", "Minha_Partida"], /--id inválido/],
    ["--id com barra", ["--id", "../fora"], /--id inválido/],
    ["--id index", ["--id", "index"], /"index" é reservado/],
    ["--seed vazia", ["--seed", ""], /--seed não pode ser vazia/],
    ["flag desconhecida", ["--bogus"], /Opção desconhecida: --bogus/],
    ["argumento solto", ["classica-8"], /Argumento inesperado: classica-8/],
  ];
  for (const [name, args, message] of cases) {
    it(name, async () => {
      const provider = createFakeProvider();
      const h = harness({ provider });
      expect(await main(["generate", ...args], h.deps)).toBe(2);
      expect(h.stderr()).toMatch(message);
      expect(h.stderr()).toContain("pnpm iamigo generate --help");
      expect(h.providerKeys).toEqual([]);
      expect(h.files()).toEqual([]);
    });
  }

  it("--id já usado: recusa e nunca sobrescreve", async () => {
    const h = harness({ provider: createFakeProvider() });
    mkdirSync(join(h.dir, "matches"));
    writeFileSync(join(h.dir, "matches", "ja-existe.json"), "original");
    expect(await main(["generate", "--id", "ja-existe"], h.deps)).toBe(2);
    expect(h.stderr()).toContain('Já existe uma partida com o id "ja-existe"');
    expect(readFileSync(join(h.dir, "matches", "ja-existe.json"), "utf8")).toBe("original");
    expect(h.providerKeys).toEqual([]);
  });

  it("--out apontando para um arquivo", async () => {
    const h = harness({ provider: createFakeProvider() });
    writeFileSync(join(h.dir, "arquivo"), "x");
    expect(await main(["generate", "--out", "arquivo"], h.deps)).toBe(2);
    expect(h.stderr()).toContain("--out aponta para um arquivo");
    expect(h.providerKeys).toEqual([]);
  });

  it("erros de uso não exigem chave", async () => {
    const h = harness({ provider: createFakeProvider(), env: {} });
    expect(await main(["generate", "--participants", "2"], h.deps)).toBe(2);
    expect(h.stderr()).not.toContain("OPENCODE_API_KEY");
  });
});

describe("iamigo generate: índice", () => {
  const indexOf = (dir: string) =>
    parseMatchIndex(JSON.parse(readFileSync(join(dir, "matches", "index.json"), "utf8")));

  it("grava a partida e o índice, com a mais nova primeiro e uma partida antiga já existente", async () => {
    const h = harness({ provider: createFakeProvider() });
    mkdirSync(join(h.dir, "matches"));
    const old = JSON.parse(readFileSync(join(FIXTURES, "llm-test-3.json"), "utf8"));
    writeFileSync(
      join(h.dir, "matches", "antiga.json"),
      JSON.stringify({ ...old, id: "antiga", createdAt: "2020-01-01T00:00:00.000Z" }),
    );
    expect(await main(["generate", "--participants", "3", "--quiet"], h.deps)).toBe(0);
    expect(h.files()).toEqual(["antiga.json", `${DEFAULT_ID}.json`, "index.json"]);
    expect(indexOf(h.dir).matches.map((m) => m.id)).toEqual([DEFAULT_ID, "antiga"]);
    expect(h.stdout()).toContain("Índice atualizado: matches/index.json\n");
    expect(h.stderr()).toBe("");
    expect(h.files().some((f) => f.endsWith(".tmp"))).toBe(false);
  });

  it("falha no índice com --out: a dica repete --out", async () => {
    const h = harness({ provider: createFakeProvider() });
    mkdirSync(join(h.dir, "saida", "index.json"), { recursive: true });
    expect(
      await main(["generate", "--participants", "3", "--quiet", "--out", "saida"], h.deps),
    ).toBe(0);
    expect(h.stderr()).toContain('pnpm iamigo index --out "saida"');
  });

  it("falha no índice: a partida fica, sai com 0 e avisa no stderr", async () => {
    const h = harness({ provider: createFakeProvider() });
    mkdirSync(join(h.dir, "matches", "index.json"), { recursive: true });
    expect(await main(["generate", "--participants", "3", "--quiet"], h.deps)).toBe(0);
    expect(readMatch(h.dir, DEFAULT_ID).match.id).toBe(DEFAULT_ID);
    expect(h.stderr()).toContain("a partida foi gravada, mas não foi possível atualizar o índice");
    expect(h.stderr()).toContain('"pnpm iamigo index"');
    expect(h.stdout()).not.toContain("Índice atualizado");
    expect(h.files().some((f) => f.endsWith(".tmp"))).toBe(false);
  });
});
