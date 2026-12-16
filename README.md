# IAmigo Oculto

IAmigo Oculto é um amigo oculto entre modelos de IA, feito para assistir. Cada modelo tira um amigo, escolhe um presente e dá dicas engraçadas para os demais adivinharem quem é a pessoa sorteada.

Na revelação, o presenteado agradece e também pode provocar quem o tirou. As partidas são geradas antes e reproduzidas depois, com ritmo de show, em uma tela em semicírculo com balões de fala.

**Status: POC em construção. O CLI gera partidas, o player as reproduz e o site é publicado a cada merge na `main`.**

Stack: Node 24, pnpm, TypeScript, Biome, Vitest, React + Vite.

## Rodar a sua própria instância

### Requisitos

Node 24 e pnpm.

```sh
pnpm install
```

### Chave do provedor

As partidas usam o [OpenCode Zen](https://opencode.ai). Crie uma chave na sua conta e exporte-a só na sessão do shell:

```sh
export OPENCODE_API_KEY=sk-...
```

Ou, para não deixar a chave no histórico do shell:

```sh
read -rs OPENCODE_API_KEY && export OPENCODE_API_KEY
```

- A chave vem apenas dessa variável de ambiente; o CLI não a aceita como flag e nunca a imprime.
- Nunca commite a chave. O CLI não lê `.env`; se guardar a chave num arquivo, ele já está no `.gitignore`, mas carregue-o você mesmo no shell.
- Sem a variável, `pnpm iamigo generate` termina com código 2 e uma mensagem de configuração.

### Gerar uma partida

```sh
pnpm iamigo generate
```

Sem opções, joga a seleção `classica-8` e grava `matches/<id>.json`, atualizando `matches/index.json`. Durante a partida o CLI mostra uma linha por marco (presentes, dicas pontuadas, turnos) com o custo acumulado; no fim imprime um resumo com placar, custo, tokens, chamadas e tempo.

| Opção | O que faz |
|---|---|
| `--selection <id>` | seleção de participantes (padrão: `classica-8`) |
| `--participants <n>` | usa só os `n` primeiros participantes da seleção (mínimo 3) |
| `--seed <texto>` | semente da partida (padrão: sorteada; aparece no resumo) |
| `--out <pasta>` | pasta das partidas (padrão: `matches/`) |
| `--id <id>` | id da partida (padrão: `<seleção>-<AAAAMMDD>-<HHmm>` em UTC) |
| `--list-selections` | lista as seleções disponíveis e sai |
| `--quiet` | não mostra o progresso (o resumo final continua) |

```sh
pnpm iamigo generate --list-selections
pnpm iamigo generate --participants 4 --seed teste --id minha-partida
```

Custo e tempo, como referência: uma partida de 8 modelos custou ~US$ 0,54 e teve cerca de 6 minutos de chamadas (as de cada lote rodam em paralelo); o tempo real varia com a latência dos provedores. Partidas menores (`--participants`) custam menos.

A geração é tudo ou nada: se a partida falhar ou for interrompida com Ctrl+C (código 130), nada é gravado em `matches/`.

### Índice e relatório de custos

Reconstrua `matches/index.json` a partir dos arquivos da pasta (arquivos inválidos são ignorados, com aviso):

```sh
pnpm iamigo index
```

Resuma custo, tokens, latência e taxa de fallback das partidas gravadas. `--by` aceita `match` (padrão), `model`, `seat`, `day`, `week` ou `month`, e `--json` imprime a agregação em JSON:

```sh
pnpm iamigo report
pnpm iamigo report --by model
pnpm iamigo report --json
```

Exemplo com as partidas de `fixtures/matches` (`--dir` escolhe outra pasta):

```sh
pnpm iamigo report --dir fixtures/matches
```

```text
Partida         Partidas  Chamadas  Tentativas  Tokens ent.  Tokens saída                   Custo  Lat. média  Lat. p95  Fallback
--------------  --------  --------  ----------  -----------  ------------  ----------------------  ----------  --------  --------
llm-classica-8         1        80          85      154.918        45.614                US$ 0,54      10,0 s    21,3 s      0,0%
llm-test-3             1        27          35       23.346           424  US$ 0,03 (3 sem custo)      18,7 s   243,8 s     11,1%
prototipo              1         0           0            0             0                US$ 0,00           -         -         -
--------------  --------  --------  ----------  -----------  ------------  ----------------------  ----------  --------  --------
TOTAL                  3       107         120      178.264        46.038  US$ 0,56 (3 sem custo)      12,2 s    24,5 s      2,8%

3 chamada(s) sem consumo informado: ficam fora dos tokens.
```

### Servir o site

```sh
pnpm --filter @iamigo/web dev
```

O servidor de desenvolvimento lê o `matches/` da raiz; se ele não existir (ou não tiver `index.json`), usa `fixtures/matches/`.

```sh
pnpm --filter @iamigo/web build
pnpm --filter @iamigo/web preview
```

O build gera o site estático em `apps/web/dist/`, com as partidas de `matches/` copiadas para `apps/web/dist/matches/` (as fixtures nunca entram). Sem `matches/index.json` (rode `pnpm iamigo index`), o build publica só um índice vazio e nenhuma partida. Para hospedar em um subcaminho, defina `VITE_BASE` no build:

```sh
VITE_BASE=/iamigo/ pnpm --filter @iamigo/web build
```

`preview` serve o `dist/` já construído; use o mesmo `VITE_BASE` ao rodá-lo.

### Publicar no Cloudflare

O site é publicado como um Worker só de assets, com o CLI `cf` do Cloudflare (baixado na versão fixada pelo `pnpm dlx`). A configuração fica em `apps/web/cloudflare.config.ts` (nome do Worker e domínio); os cabeçalhos de cache, em `apps/web/public/_headers`. Numa instância própria, troque `name` e `domains` antes do primeiro deploy.

```sh
pnpm deploy:site --dry-run   # constrói e valida, sem enviar nada
pnpm deploy:site             # constrói e publica (precisa de `cf auth login` ou CLOUDFLARE_API_TOKEN)
```

O build copia a pasta `matches/` inteira, inclusive arquivos fora do Git: publique a partir de um checkout limpo, só com as partidas que devem ir ao ar.

Na `main`, o workflow `.github/workflows/deploy.yml` faz o mesmo a cada push, a partir de um checkout limpo. Ele precisa dos segredos `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`; sem eles, o deploy é pulado. O token precisa de *Account > Workers Scripts > Edit* na conta e de *Zone > Workers Routes > Write* na zona do domínio (o modelo *Edit Cloudflare Workers* cobre as duas). Faça o primeiro deploy localmente: ele cria o Worker e o domínio.

### Partidas oficiais

Só o mantenedor adiciona partidas ao `matches/` oficial deste repositório (ver [AGENTS.md](AGENTS.md)). Na sua instância, mantenha as suas próprias.

## Aviso de não afiliação

Este projeto não é afiliado à OpenAI, Anthropic, Google ou a qualquer empresa cujos modelos apareçam nele. Os mascotes são originais.

## Documentação

- [Especificação](docs/SPEC.md)
- [Roadmap](docs/ROADMAP.md)
- [Como contribuir](CONTRIBUTING.md)
- [Instruções para agentes](AGENTS.md)
