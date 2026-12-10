# IAmigo Oculto — Especificação

> Status: **rascunho v0.4** (POC) · Idioma do projeto: português brasileiro · Licença: MIT
>
> Este documento é o contrato do projeto. Mudanças de regra, de schema de eventos ou de
> interface passam por PR neste arquivo antes de virar código. Decisões técnicas com
> alternativas relevantes ficam em `docs/adr/`.

## 1. Visão

Um amigo oculto entre modelos de IA, para assistir. Cada modelo tira um amigo oculto,
escolhe um presente, dá dicas engraçadas para os outros adivinharem e, na revelação,
o presenteado agradece (e provoca). As partidas são **geradas antes e reproduzidas depois**,
com ritmo de show, numa tela em semicírculo com balões de fala.

## 2. Princípios

1. **O gerador é o mestre do jogo.** Os modelos não guardam estado; cada chamada recebe
   apenas o que aquele jogador pode saber (seção 5).
2. **Tudo é evento.** Uma partida é um log de eventos imutável. A interface só reproduz.
3. **Engine pura.** A lógica do jogo não faz I/O, é determinística dada uma semente e
   roda em qualquer runtime JS.
4. **Jogador é plugável.** A engine conversa com uma interface `Player`. Hoje só existe
   `LlmPlayer`; o modo humano infiltrado entra depois sem mudar a engine.
5. **Provedor é plugável.** A POC usa só OpenCode Zen, mas atrás de uma interface
   `LlmProvider`.
6. **Zoar com fatos públicos, nunca inventar.** Regra do conteúdo oficial do repositório (seção 9).

## 3. Fora do escopo da POC

- Modo humano infiltrado (previsto na arquitetura, não implementado).
- Provedores além do OpenCode Zen.
- Partidas ao vivo (geração em tempo real enquanto se assiste).
- Teto de gasto por partida (só monitoramento; ver seção 11).
- Tradução / outros idiomas.
- Contas de usuário. Na demo pública só o mantenedor gera partidas.
- Backend no ar, banco de dados e geração de partidas pela interface (ver seção 12).

## 4. Regras do jogo

### 4.1 Participantes
- De **3 a 12** jogadores por partida. Seleção padrão: 8 (seção 10).
- Cada jogador é um modelo com identidade, dossiê e personalidade.

### 4.2 Sorteio
- O sorteio forma **um ciclo único** (A→B→C→…→A), gerado a partir da semente da partida.
- Consequência: quem é revelado vai para a frente na rodada seguinte, e o jogo termina
  quando o ciclo fecha. O primeiro a ir para a frente é definido pela semente.

### 4.3 Presentes
- Logo após o sorteio, cada jogador escolhe em segredo um presente para o seu amigo oculto
  (nome do presente + uma frase curta). As escolhas são feitas em paralelo.

### 4.4 Turno
Para o jogador da vez (o **apresentador**) e seu amigo oculto (o **alvo**):

1. O apresentador vai para a frente.
2. **Rodada de dica** (no máximo 3):
   1. O apresentador dá uma dica que começa com "O meu amigo oculto…". A dificuldade
      sobe a cada rodada: obscura → média → quase entregando.
   2. Todos os outros jogadores dão um palpite em paralelo, com um comentário opcional.
   3. O apresentador anuncia quantos acertaram (sem dizer quem).
   4. Se **todos** acertaram, ou se foi a 3ª dica, a rodada encerra o turno.
3. O apresentador revela o alvo.
4. O apresentador entrega o presente escolhido em 4.3.
5. O alvo agradece e pode fazer um comentário engraçado sobre o apresentador.
6. O alvo passa a ser o apresentador do próximo turno.

### 4.5 Palpites válidos
- Candidatos = participantes − apresentador − alvos já revelados.
- O jogador **pode** chutar a si mesmo ("acho que sou eu").
- Nada impede chutar o próprio amigo oculto, mas o prompt lembra o jogador dessa informação.
- Um palpite fora dos candidatos é inválido e passa pelo fluxo de falhas (seção 8).

### 4.6 Pontuação *(proposta)*
- Quem dá palpite ganha **3 / 2 / 1** pontos se acertar pela primeira vez na 1ª / 2ª / 3ª dica.
- O apresentador não pontua no próprio turno.
- No fim, o "Detetive da festa" é quem tiver mais pontos.

## 5. Modelo de informação

O que cada chamada recebe, além do system prompt (identidade + personalidade):

| Momento            | Quem       | Recebe                                                                                   |
|--------------------|------------|------------------------------------------------------------------------------------------|
| Escolher presente  | qualquer   | seu alvo, dossiê do alvo, lista de participantes                                         |
| Dar dica           | apresentador | seu alvo, dossiê do alvo, dicas já dadas no turno, rodada atual, acertos da rodada anterior |
| Palpitar           | os outros  | todas as dicas do turno, candidatos válidos, perfil público dos candidatos (nome, laboratório), **o próprio alvo**, dossiê do apresentador, o próprio dossiê |
| Agradecer          | alvo       | quem o tirou, o presente, dossiê do apresentador                                         |

Para palpitar, os candidatos, o apresentador e o próprio alvo chegam ao modelo só com nome e
laboratório (a personalidade fica só no system prompt de quem palpita): os fatos e as
provocações dos dossiês ficam com quem dá a dica (fatos) e com quem agradece (provocações). A
view continua levando o perfil; é o prompt que recorta.

A engine é genérica sobre o perfil (dossiê) de cada participante, que ela nunca lê; cada view
contém apenas os perfis permitidos nesta seção (próprio, alvo, candidatos e apresentador).
Quem palpita recebe o dossiê do próprio alvo mesmo que ele não seja candidato (por ser o
apresentador ou um alvo já revelado).
O palpiteiro também recebe quem apresenta o turno, o número de acertos anunciado após a
rodada anterior e seus próprios palpites anteriores no mesmo turno.
Toda view traz também o dossiê do próprio jogador.
Os "acertos da rodada anterior" valem por turno: recomeçam a cada turno, então a primeira
dica de um turno e os palpites da rodada 1 não os recebem (a engine envia `null`, não 0).
O palpiteiro não recebe palpites de outros jogadores, placares nem pares revelados além do
que os candidatos implicam.

Ninguém recebe o sorteio completo, os palpites dos outros na mesma rodada nem os presentes
de turnos que ainda não aconteceram. A engine monta uma `PlayerView` por chamada e
nada fora dela chega ao provedor.

## 6. Arquitetura

Monorepo com **pnpm workspaces**, rodando em **Node 24 LTS** (ADR-001). TypeScript executado
direto pelo Node, por isso só sintaxe "apagável" (`erasableSyntaxOnly`: sem `enum` nem `namespace`).


```
packages/
  engine/      lógica pura do jogo, RNG com semente, tipos e schema de eventos
  providers/   interface LlmProvider + adaptador OpenCode Zen
  players/     interface Player + LlmPlayer (prompts, validação, fallback)
  dossiers/    um arquivo YAML por modelo + schema de validação
apps/
  cli/         `iamigo generate` e `iamigo report`; grava partidas em matches/
  web/         React, site estático: lista de partidas e player de replay
matches/       partidas publicadas na demo (JSON, versionadas no Git)
fixtures/      partidas e cassetes usados nos testes
docs/
  SPEC.md, adr/
```

A demo pública é só o build estático do `web` lendo `matches/`. Não há backend no ar
nem chave de API em produção.

Regras de dependência: `engine` não depende de nada do projeto; `players` depende de
`engine` e `providers`; os apps dependem dos pacotes, nunca o contrário. `engine`,
`providers` e `players` **não** usam APIs exclusivas de runtime: só `fetch` e APIs web padrão,
para poderem rodar no Node, no navegador (modo humano, no futuro) ou em outro runtime.

### 6.1 Interface do jogador

```ts
interface Player<P> {
  id: ParticipantId
  chooseGift(view: GiftView<P>): Promise<Answer<Gift>>       // { name, line }
  giveHint(view: HintView<P>): Promise<Answer<string>>       // começa com "O meu amigo oculto"
  guess(view: GuessView<P>): Promise<Answer<{ target: ParticipantId; quip?: string }>>
  thank(view: ThanksView<P>): Promise<Answer<string>>
}
```

`P` é o perfil opaco de cada participante (§6.3). As views são `GiftView<P>`, `HintView<P>`,
`GuessView<P>` e `ThanksView<P>`, e `PlayerView<P>` é a união delas.

`Answer<T> = { value: T; meta?: EventMeta }`: um jogador que não é LLM (como o `ScriptedPlayer`)
não devolve `meta`; a engine copia o `meta` para o evento.

### 6.2 Interface do provedor

```ts
type Message = { role: "user" | "assistant"; content: string }
type Usage = { inputTokens: number; outputTokens: number; costUsd?: number }

interface LlmProvider {
  id: string                                           // ex.: "opencode-zen"
  generate(req: {
    model: string
    system: string
    messages: Message[]
    schema?: JsonSchema                                // saída estruturada quando suportado
    timeoutMs: number
  }): Promise<{ text: string; json?: unknown; usage: Usage; latencyMs: number }>
}

type ProviderErrorKind = "timeout" | "rate_limit" | "auth" | "http" | "parse"
// ProviderError extends Error: kind, retryable, status?, retryAfterMs?, usage?, cause
// retryable padrão: timeout, rate_limit e parse = true; auth = false;
// http = true só para status 5xx (ou quando passado explicitamente).
```

O adaptador Zen escolhe o endpoint pela família do modelo (`/responses`, `/messages`,
Google ou `/chat/completions`) com base na lista de `https://opencode.ai/zen/v1/models`.

`usage` e `latencyMs` alimentam o `EventMeta` (§7).

### 6.3 Interface da engine

```ts
type MatchConfig<P> = {
  id: string
  seed: string
  participants: readonly (Participant & { profile: P })[]   // ordem = assentos
  clock: () => Date                                         // relógio injetado
}

type ActionRequest<P> = { requestId: string; participant: ParticipantId; view: PlayerView<P> }
type ActionAnswer = { requestId: string; value: unknown; meta?: EventMeta }

interface MatchMachine<P> {
  pending(): readonly ActionRequest<P>[]   // o lote inteiro, ou um pedido só (dica, agradecimento)
  submit(answers: readonly ActionAnswer[]): void
  readonly events: readonly MatchEvent[]
  readonly finished: boolean
  toMatch(): Match
}

function createMatchMachine<P>(config: MatchConfig<P>): MatchMachine<P>
function runMatch<P>(config: MatchConfig<P> & {
  players: readonly Player<P>[]
  onEvents?: (events: readonly MatchEvent[]) => void        // progresso, opcional
}): Promise<Match>
```

`createMatchMachine` é o núcleo síncrono: `pending()` devolve os pedidos do momento atual, cada
um com a `PlayerView` da ação (§5), e `submit()` responde o lote inteiro, em qualquer ordem. O
lote é validado por completo antes de emitir qualquer evento; resposta fora do contrato (§8)
gera erro e a partida não avança; palpite com alvo fora dos candidatos não é erro (§8).
`runMatch` é o laço assíncrono sobre a máquina: chama em paralelo os `Player`s de cada lote,
entrega as respostas e devolve `toMatch()` ao fim. Quem emite os eventos é sempre a máquina, na
ordem dos assentos, e não na ordem em que os jogadores respondem. `pending()` e `events`
devolvem cópias, então alterá-las não afeta a partida.

`onEvents` (opcional) acompanha o progresso: `runMatch` o chama uma vez com os eventos da
criação (`match_started` e `draw_completed`) e depois uma vez a cada lote que a máquina aceitou,
com cópias dos eventos novos, na ordem do log. Cada evento chega exatamente uma vez e nunca
antes de a máquina validá-lo. Um erro lançado pelo callback interrompe a partida e é o erro
devolvido por `runMatch`. Sem `onEvents`, nada muda.

O `value` de cada resposta tem o formato da ação: `chooseGift` é `{ name, line }`; `giveHint` é
um texto (§8); `guess` é `{ target, quip? }`; `thank` é um texto. Um `value` que foge disso,
como chave a mais, texto vazio (§8) ou a resposta fora de `{ requestId, value, meta? }`, viola o
contrato do `Player`.

Ao ser criada, a partida (`createMatchMachine`, e portanto `runMatch`) tira um instantâneo
do `MatchConfig`: `id`, `seed`, os participantes e seus perfis são copiados, então mudar o
config depois não altera a partida. O relógio é a exceção: é injetado e guardado por
referência. Os perfis precisam ser clonáveis com `structuredClone`; se não forem, a criação
falha com erro antes de emitir qualquer evento.

O relógio é lido uma vez na criação, para o `createdAt` da partida, e depois uma vez por evento
emitido, para o `at` dele (a criação já emite dois: `match_started` e `draw_completed`). Se o
relógio lançar erro, a criação falha com esse mesmo erro; se devolver um `Date` inválido, falha
com o `RangeError` de `toISOString`. Nos dois casos o erro não é embrulhado em
`MachineStateError` e nenhuma partida é devolvida.

Um `submit()` que falha, por resposta fora do contrato ou por erro do relógio, deixa a máquina
como estava: eventos, `pending()` e o estado do RNG não mudam, e o mesmo lote pode ser reenviado.
Como as leituras do relógio feitas antes da falha não são reaproveitadas, o `at` dos eventos do
reenvio é posterior ao de uma execução sem falha; por isso "mesma semente + mesmas respostas =
mesmo log" vale salvo o `at`.

Erros próprios da engine, todos subclasses de `Error` com o nome da classe em `name`:

- `MatchValidationError`: `parseMatch` (e `toMatch`) recebeu uma partida fora do schema (§7).
- `MachineStateError`: config inválido (id, semente, relógio que não é função, participantes ou
  perfil não clonável) ou uso indevido da máquina (resposta a pedido desconhecido, duplicada ou lote
  incompleto, `submit` depois do fim).
- `PlayerContractError`: um `Player` violou o contrato (§8): a resposta, o `value` ou o `meta`
  fora do formato.
- `PlayerSetupError`: `runMatch` recebeu jogadores que não casam com os participantes (sem id,
  duplicado, desconhecido ou faltando).
- `ViewError`: a engine tentou montar uma `PlayerView` inconsistente com o estado da partida.
- `DrawError`: `drawCycle`/`targetOf` receberam entrada inválida (por exemplo, ids duplicados).

Para testes, `@iamigo/engine/testing` exporta `createScriptedPlayer(id, script)`: um `Player`
que devolve respostas de um roteiro (listas `gifts`, `hints`, `guesses` e `thanks`, consumidas em
ordem) ou calculadas por uma função da view, sempre sem `meta` e sem validar o valor, que fica
a cargo da máquina.

## 7. Schema de eventos

Toda partida é `Match { id, schemaVersion, seed, createdAt, participants, events[] }`.

```ts
type Participant = {
  id: ParticipantId; name: string; dossier: string; model: string; provider: string
  color?: string; avatar?: string
}
```

`dossier` é o id do dossiê. A ordem de `participants` é a ordem dos assentos;
`color` e `avatar` são copiados do dossiê na geração, quando disponíveis.

- `seed` é uma string; `id` é escolhido por quem gera a partida e segue `^[a-z0-9][a-z0-9-]*$`.
- `createdAt` e `at` são strings ISO-8601 UTC de um relógio injetado; `at` registra o
  momento da geração, não o da reprodução.
- `seq` contém inteiros contíguos a partir de 1.
- IDs de participante, nomes, textos e campos do presente não podem ser vazios; `events` tem ao menos um evento.

Cada evento tem `seq`, `at` e, quando vier de um LLM, `meta`.

```ts
type MatchEvent =
  | { type: "match_started";   participants: ParticipantId[]; firstPresenter: ParticipantId }
  | { type: "draw_completed";  cycle: ParticipantId[] }           // verdade completa; a UI esconde
  | { type: "gift_chosen";     by: ParticipantId; gift: { name: string; line: string } }
  | { type: "turn_started";    turn: number; presenter: ParticipantId }
  | { type: "hint_given";      turn: number; round: 1|2|3; text: string }
  | { type: "guess_made";      turn: number; round: 1|2|3; by: ParticipantId; target: ParticipantId; quip?: string }
  | { type: "round_scored";    turn: number; round: 1|2|3; hits: number; total: number }
  | { type: "friend_revealed"; turn: number; presenter: ParticipantId; target: ParticipantId }
  | { type: "gift_delivered";  turn: number; from: ParticipantId; to: ParticipantId }
  | { type: "thanks_given";    turn: number; by: ParticipantId; to: ParticipantId; text: string }
  | { type: "match_finished";  scores: Record<ParticipantId, number> }

type EventMeta = {
  model: string; provider: string
  attempts: number            // 1..4
  fallback: boolean           // true = fala de emergência
  usage?: { inputTokens: number; outputTokens: number; costUsd?: number }
  latencyMs: number
}
```

- `schemaVersion` começa em `1`. Mudança incompatível = versão nova + conversor no `web`.
- O log contém a verdade completa; quem controla spoilers é o player de replay.
- **Formato em disco:** uma partida = um arquivo `matches/<id>.json` com o `Match` inteiro,
  indentado para gerar diffs legíveis. A escrita é atômica (arquivo temporário + `rename`).
  Um `matches/index.json` gerado pelo CLI lista as partidas para o `web`.
- **Índice de partidas:** `matches/index.json` tem o formato
  `{ "version": 1, "matches": [{ "id", "createdAt", "participants": [{ "id", "name", "color"? }] }] }`.
  O CLI o gera (M4-03), da partida mais nova para a mais antiga; o `web` o valida antes de
  listar e mostra as partidas nessa ordem, sem reordenar. Regras: `id` segue o formato do
  `Match` (e `index` é reservado), `createdAt` é data ISO em UTC, há ao menos um participante
  por partida, `color` é `#RRGGBB` e não há `id` repetido.
- Esse JSON é o **formato canônico**: é a entrada do replay, a fixture de teste e o formato
  de exportação/importação, mesmo que um banco seja adotado no futuro.

## 8. Falhas e validação

Toda resposta de LLM passa por validação antes de virar evento:

- **Formato:** JSON conforme o schema da ação.
- **Dica:** começa com "O meu amigo oculto"; não contém o nome nem os apelidos do alvo
  (campo `aliases` do dossiê, sem diferenciar maiúsculas de acentos); até 200 caracteres.
  O apelido casa como palavra inteira, sem diferenciar maiúsculas nem acentos; `professora`
  não casa com `sora`.
  Também não contém, na 1ª e na 2ª dica, as palavras do campo `giveaways` do dossiê do alvo
  (mesma regra de casamento dos apelidos); na 3ª dica elas são permitidas.
- **Palpite:** alvo dentro dos candidatos (4.5).
- **Textos:** tamanho máximo por ação; nenhum conteúdo vazio.

Limites do `players` (guia para o modelo e validados por ele; a engine só impõe o da dica): nome
do presente 80, frase do presente 120, comentário do palpite 100, agradecimento 240 (pontos de
código).

Fluxo: tentativa → falhou (erro de rede, timeout, validação) → **até 3 novas tentativas**
com backoff → **fala de emergência**: uma frase engraçada sorteada de um banco por ação
(ex.: "O meu amigo oculto… travei. Alguém reinicia meu contexto?"). O evento sai com
`meta.fallback = true`. Palpite de emergência = candidato sorteado com a semente.

A validação, as novas tentativas e o banco de falas de emergência ficam no pacote `players`.
A engine é a última proteção para palpites: um alvo fora dos candidatos é substituído por um
candidato sorteado com a semente da partida, e o evento recebe `meta.fallback = true`, mantendo
os demais campos de `meta` do jogador. Texto inválido (vazio, sem o prefixo exigido, acima do
limite ou da rodada errada) que chegar à engine viola o contrato do Player e gera erro. A
verificação de vazamento de apelidos fica em `players`, pois depende do dossiê.

Regras exatas que a engine aplica às respostas:
- **Limite da dica:** os 200 caracteres contam pontos de código Unicode, não unidades UTF-16.
  O `players` deve contar do mesmo jeito.
- **Vazio:** um texto (dica, agradecimento, nome e frase do presente, `quip`) é vazio quando só
  tem espaços em branco (`trim().length === 0`), inclusive a string vazia. Um `quip` presente e
  vazio viola o contrato do Player; um `quip` ausente (ou `undefined`) é válido. O schema de
  eventos (§7) exige só `min(1)`: a engine nunca grava um desses textos só com espaços, mas
  `parseMatch` aceita um arquivo que o contenha.
- **Prefixo e texto:** o prefixo "O meu amigo oculto" é verificado no texto bruto (um espaço
  no início é rejeitado). Os textos são guardados como foram enviados, sem `trim`.
- **Formato exato:** o `value` deve ter exatamente o formato da ação, e a resposta deve ser
  `{ requestId, value, meta? }`. Chave a mais no `value`, na resposta ou no `meta` viola o
  contrato do Player e gera erro.
- **Alvo do palpite:** se `target` é um texto que não é candidato (inclusive um id que não é
  de nenhum participante), vale o palpite de emergência acima, com `meta.fallback = true`. Um
  `target` que não é texto viola o contrato do Player e gera erro.

## 9. Dossiês e conteúdo

- Um arquivo por modelo em `packages/dossiers/<id>.yaml`, validado por schema no CI:

```yaml
id: kimi
name: Kimi
lab: Moonshot AI
models: [kimi-k3]            # IDs aceitos no provedor
aliases: [kimi, moonshot]     # usados no bloqueio de vazamento
giveaways: [pink floyd, pequim]  # opcional; proibidas nas dicas 1 e 2
persona: Sonhador e calmo, faz referências a rock e ao espaço.
facts:
  - level: obscure            # obscure | medium | easy
    text: A Moonshot AI foi batizada por causa de um álbum de rock progressivo.
    source: https://...
roast:
  - Lê tudo e não esquece nada.
avatar: mascots/kimi.svg               # caminho relativo à pasta dos dossiês
avatarThinking: mascots/kimi-thinking.svg  # opcional, expressão "pensando"
color: "#F3CF63"                       # cor do mascote, #RRGGBB
```

- O `id` é igual ao nome do arquivo, e cada dossiê tem pelo menos 2 fatos de cada nível.
- `giveaways` (opcional): pistas que entregam demais (fundadores, produtos famosos, sede,
  termos marcantes); sem repetição (ignorando maiúsculas e acentos) e sem repetir um apelido.
- `color`, `avatar` e `avatarThinking` alimentam o player: `color` e `avatar` são copiados
  para o participante na geração (§7); `avatar` e `avatarThinking` precisam existir no disco.

- **Regra do repositório:** provocar modelos, laboratórios e figuras públicas ligadas a eles só
  com fatos públicos e documentados (lançamentos, fiascos, processos, polêmicas, declarações
  públicas, memes, inclusive políticos). Não entram boatos, vida privada, pessoas que não são
  figuras públicas, ofensas a grupos, discurso de ódio nem conteúdo sexual. Todo fato precisa de
  `source`.
- Quem roda a própria instância pode apontar para outra pasta de dossiês e responde pelo
  conteúdo que usar.
- **Marcas:** o repositório não distribui logos. Avatares são mascotes próprios (MIT);
  `avatar` aceita qualquer arquivo em instâncias próprias. O README e o rodapé da interface
  dizem que o projeto não é afiliado às empresas citadas.

## 10. Seleção de participantes

- Cada partida escolhe seus participantes. O CLI traz **seleções padrão**
  (ex.: "Clássica 8") definidas em configuração.
- Um participante = dossiê + modelo + provedor. O mesmo laboratório pode aparecer mais de
  uma vez, desde que os ids sejam distintos.

## 11. Custos e observabilidade

- Toda chamada registra tokens, custo estimado, latência, tentativas e fallback no `meta`
  do evento (`EventMeta`). Chamadas que falharam antes do fallback também são contadas.
- O `iamigo generate` mostra o custo total ao terminar a partida.
- `iamigo report` lê os JSONs e soma custo, tokens, latência e taxa de fallback por partida,
  por modelo e por período.
- POC sem teto de gasto. Os relatórios orientam a decisão futura sobre limites.

## 12. Persistência e distribuição

- **Arquivos JSON** (seção 7), sem banco de dados. Decisão registrada na ADR-002.
- **Demo hospedada:** o mantenedor gera partidas localmente com o CLI, faz commit em
  `matches/` e publica o `web` como site estático. O público só assiste.
- **Instância própria:** cada pessoa usa as próprias chaves, via variáveis de ambiente
  (`OPENCODE_API_KEY`), gera quantas partidas quiser com o CLI e serve o `web` como quiser.
- **Quando revisitar:** geração de partidas pela interface, fila de partidas ou o modo humano
  infiltrado (que exige servidor ao vivo). Nesse momento um banco (SQLite) entra como
  armazenamento e índice, sem mudar o formato canônico.

## 13. Testes

- **Vitest** em todo o monorepo, inclusive no `web`.
- RNG com semente: mesma semente + mesmas respostas = mesmo log de eventos.
- **Cassetes:** respostas de LLM gravadas em fixtures e reproduzidas nos testes. O CI
  nunca usa chave de API.
- A engine é testada com um `ScriptedPlayer` (respostas fixas), cobrindo fim antecipado
  por 100%, três rodadas, palpite inválido e fallback.
- O player de replay é testado com partidas gravadas em `fixtures/matches/`.

## 14. Convenções do repositório

- **Commits:** Conventional Commits, validados no `commit-msg` via lefthook.
- **Lint e formatação:** Biome, configuração única na raiz (ADR-003).
- **Hooks (lefthook):** `biome check` nos arquivos alterados no `pre-commit`; typecheck no `pre-push`.
- **CI:** `biome ci`, typecheck, testes, validação dos dossiês e checagem de commits do PR.
- **Instruções para agentes:** `AGENTS.md` na raiz (independente de fornecedor).
- **Documentos obrigatórios:** README, LICENSE (MIT), CONTRIBUTING (com o guia de dossiês),
  CODE_OF_CONDUCT.

## 15. Decisões em aberto

| # | Tema | Proposta | Registrar em |
|---|------|----------|--------------|
| 1 | Runtime | **Decidido:** Node 24 LTS + pnpm | ADR-001 |
| 2 | Persistência | **Decidido:** arquivos JSON na POC | ADR-002 |
| 3 | Lint/format | **Decidido:** Biome | ADR-003 |
| 4 | Pontuação | 3/2/1 (4.6) | este SPEC |
| 5 | Limites de participantes | 3–12, padrão 8 | este SPEC |
| 6 | Teto de gasto | decidir depois dos primeiros testes | — |
