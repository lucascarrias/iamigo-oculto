// Configuração do deploy no Cloudflare (CLI `cf`), lida por `cf deploy dist` nesta pasta.
//
// O site é um Worker só de assets: sem `entrypoint`, o `cf` publica o `dist/` já construído
// pelo Vite. As rotas do player usam hash (`#/...`), então não há fallback de SPA
// (`notFoundHandling` fica no padrão). Cabeçalhos de cache ficam em `public/_headers`.
//
// Objeto simples em vez de `defineConfig()` de `cf/config` (que é a identidade): assim o
// repositório não precisa do pacote `cf` como dependência. Numa instância própria, troque
// `name` e `domains` (ver README, "Publicar no Cloudflare").
export default {
  worker: {
    name: "iamigo-oculto",
    compatibilityDate: "2026-12-16",
    domains: ["iamigo.lucascarrias.com"],
  },
};
