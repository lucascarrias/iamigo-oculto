// Declarações mínimas das APIs do Node usadas por `node.ts` e `check.ts`, para não trazer
// `@types/node` como dependência. Só o que este pacote usa.

declare module "node:fs" {
  interface Stats {
    isFile(): boolean;
    isDirectory(): boolean;
  }
  export function readdirSync(path: string): string[];
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function statSync(path: string, options: { throwIfNoEntry: false }): Stats | undefined;
}

declare module "node:path" {
  export function basename(path: string, suffix?: string): string;
  export function dirname(path: string): string;
  export function join(...paths: string[]): string;
  export function relative(from: string, to: string): string;
  export function resolve(...paths: string[]): string;
}

declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}

declare const process: {
  argv: string[];
  cwd(): string;
  exitCode: number | undefined;
  stdout: { write(text: string): boolean };
  stderr: { write(text: string): boolean };
};
