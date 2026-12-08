// Extração tolerante de JSON do texto de um modelo (cercas de código, texto antes ou depois).

export type JsonExtraction = { ok: true; value: unknown } | { ok: false };

function tryParse(text: string): JsonExtraction {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

export function extractJson(text: string): JsonExtraction {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false };

  const direct = tryParse(trimmed);
  if (direct.ok) return direct;

  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fence?.[1] !== undefined) {
    const fenced = tryParse(fence[1].trim());
    if (fenced.ok) return fenced;
  }

  // Do primeiro "{" (ou "[") até o último "}" (ou "]").
  for (const [open, close] of [
    ["{", "}"],
    ["[", "]"],
  ] as const) {
    const start = trimmed.indexOf(open);
    const end = trimmed.lastIndexOf(close);
    if (start !== -1 && end > start) {
      const sliced = tryParse(trimmed.slice(start, end + 1));
      if (sliced.ok) return sliced;
    }
  }
  return { ok: false };
}
