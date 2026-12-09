import { API_KEY_ENV } from "./deps.ts";

// Proteção extra da chave: toda saída do CLI passa por `redact`, e o conteúdo gravado é
// conferido com `containsSecret`.

const REDACTED = "[chave omitida]";
/**
 * Valores mais curtos não são tratados como chave: chaves de verdade são longas, e apagar cada
 * ocorrência de um texto curto estragaria a saída sem proteger nada. Lacuna aceita (testada).
 */
export const MIN_SECRET_LENGTH = 6;

export type Redactor = {
  redact(text: string): string;
  /** O texto contém a chave, crua ou escapada como string JSON? */
  containsSecret(text: string): boolean;
};

export function createRedactor(env: Readonly<Record<string, string | undefined>>): Redactor {
  const raw = env[API_KEY_ENV] ?? "";
  const secrets = [...new Set([raw, raw.trim()])].filter(
    (secret) => secret.length >= MIN_SECRET_LENGTH,
  );
  // Forma escapada (aspas, barras, controles) como aparece dentro do JSON da partida.
  const forms = [
    ...new Set(secrets.flatMap((secret) => [secret, JSON.stringify(secret).slice(1, -1)])),
  ];
  return {
    redact: (text) => forms.reduce((result, form) => result.split(form).join(REDACTED), text),
    containsSecret: (text) => forms.some((form) => text.includes(form)),
  };
}
