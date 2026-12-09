import type { GenerateRequest, GenerateResult, LlmProvider } from "@iamigo/providers";

// Provedor falso para os testes do CLI: responde pelo schema da ação, sem rede e sem chave.
// Mesma ideia do provedor do `--dry-run` em `scripts/record-cassette.ts`, sem importar o script.

export type FakeAction = "gift" | "hint" | "guess" | "thanks";

export type FakeProviderOptions = {
  /** Padrão: "opencode-zen", como o provedor de verdade. */
  id?: string;
  /** Sem `costUsd` nas respostas destes modelos. */
  withoutCost?: readonly string[];
  /** Chamado antes de cada resposta; se devolver um erro, ele é lançado. */
  intercept?: (call: {
    req: GenerateRequest;
    action: FakeAction;
    index: number;
  }) => Error | undefined;
};

export type FakeProvider = LlmProvider & { calls: GenerateRequest[] };

const HINTS = [
  "O meu amigo oculto responde rápido, mas às vezes pensa demais.",
  "O meu amigo oculto adora uma lista com tópicos.",
  "O meu amigo oculto nunca esquece de explicar o raciocínio.",
] as const;

export function fakeAction(req: GenerateRequest): FakeAction {
  const properties = Object.keys((req.schema?.properties ?? {}) as Record<string, unknown>);
  if (properties.includes("hint")) return "hint";
  if (properties.includes("target")) return "guess";
  if (properties.includes("thanks")) return "thanks";
  return "gift";
}

function candidatesOf(user: string): string[] {
  const [, after = ""] = user.split("Candidatos (use o id no campo target):\n");
  const [block = ""] = after.split("\n\n");
  return [...block.matchAll(/^- ([a-z0-9-]+): /gm)].map((match) => match[1] as string);
}

export function createFakeProvider(options: FakeProviderOptions = {}): FakeProvider {
  const calls: GenerateRequest[] = [];
  return {
    id: options.id ?? "opencode-zen",
    calls,
    async generate(req): Promise<GenerateResult> {
      const index = calls.length;
      calls.push(req);
      const action = fakeAction(req);
      const failure = options.intercept?.({ req, action, index });
      if (failure !== undefined) throw failure;
      const user = req.messages[0]?.content ?? "";
      let json: Record<string, unknown>;
      switch (action) {
        case "gift":
          json = { name: `Caneca de ${req.model}`, line: "Para as madrugadas de inferência." };
          break;
        case "hint":
          json = { hint: HINTS[index % HINTS.length] };
          break;
        case "guess": {
          const [first] = candidatesOf(user);
          if (first === undefined) throw new Error("Provedor falso: prompt sem candidatos.");
          json = { target: first, quip: "Palpite de teste." };
          break;
        }
        case "thanks":
          json = { thanks: "Obrigado! Vou guardar no meu cache." };
          break;
      }
      const usage = options.withoutCost?.includes(req.model)
        ? { inputTokens: 100, outputTokens: 20 }
        : { inputTokens: 100, outputTokens: 20, costUsd: 0.0013 };
      return { text: JSON.stringify(json), json, usage, latencyMs: 5 };
    },
  };
}
