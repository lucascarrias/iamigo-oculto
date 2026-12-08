// Normalização de JSON Schema para a saída estruturada em modo estrito da OpenAI (família
// `responses`). O `@ai-sdk/openai` manda `strict: true` por padrão, e nesse modo a OpenAI exige
// que todas as propriedades de cada objeto estejam em `required`; o opcional é emulado com uma
// união com `null` (doc: Structured Outputs › Supported schemas › "All fields must be required").
// Sem isso, o schema do palpite (`quip` fora de `required`) volta HTTP 400.

type Schema = Record<string, unknown>;

function isSchema(value: unknown): value is Schema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** O schema já aceita `null`? (`type: "null"`, `type: [..., "null"]` ou `anyOf`/`oneOf` com null.) */
function acceptsNull(schema: Schema): boolean {
  const { type } = schema;
  if (type === "null" || (Array.isArray(type) && type.includes("null"))) return true;
  for (const key of ["anyOf", "oneOf"] as const) {
    const options = schema[key];
    if (Array.isArray(options) && options.some((o) => isSchema(o) && acceptsNull(o))) return true;
  }
  return false;
}

function mapRecord(record: unknown): unknown {
  if (!isSchema(record)) return record;
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [k, normalise(v)]));
}

function normalise(value: unknown): unknown {
  if (!isSchema(value)) return value;
  const result: Schema = { ...value };
  for (const key of ["items", "additionalProperties", "not"] as const) {
    if (key in result) result[key] = normalise(result[key]);
  }
  for (const key of ["anyOf", "oneOf", "allOf", "prefixItems"] as const) {
    const list = result[key];
    if (Array.isArray(list)) result[key] = list.map(normalise);
  }
  for (const key of ["$defs", "definitions"] as const) {
    if (key in result) result[key] = mapRecord(result[key]);
  }
  if (isSchema(result.properties)) {
    const required = Array.isArray(result.required) ? [...(result.required as unknown[])] : [];
    const properties: Schema = {};
    for (const [name, raw] of Object.entries(result.properties)) {
      let property = normalise(raw);
      if (!required.includes(name)) {
        required.push(name);
        // Opcional vira obrigatório e anulável (`null` = ausente), como a doc da OpenAI indica.
        if (isSchema(property) && !acceptsNull(property)) {
          property = { anyOf: [property, { type: "null" }] };
        }
      }
      properties[name] = property;
    }
    result.properties = properties;
    result.required = required;
  }
  return result;
}

/**
 * Devolve uma cópia do schema com todas as propriedades em `required` (recursivo); as que eram
 * opcionais passam a aceitar `null`. Não altera o objeto recebido. Quem valida a resposta deve
 * tratar `null` como ausente.
 */
export function toOpenAIStrictSchema(schema: Record<string, unknown>): Record<string, unknown> {
  return normalise(schema) as Record<string, unknown>;
}
