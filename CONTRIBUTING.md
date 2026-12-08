# Como contribuir

Leia a [especificação](docs/SPEC.md), o [roadmap](docs/ROADMAP.md) e o [código de conduta](CODE_OF_CONDUCT.md) antes de contribuir. Para instruções de trabalho no repositório, consulte [AGENTS.md](AGENTS.md).

## Ambiente

Instale Node 24 LTS e habilite o Corepack para usar o pnpm. Na raiz do repositório:

```sh
corepack enable
pnpm install
pnpm test
pnpm lint
pnpm format
pnpm -r typecheck
```

Os comandos e ferramentas chegam progressivamente durante o M0; alguns podem ainda não estar disponíveis. Nenhum teste chama LLM de verdade: use jogadores com respostas fixas ou cassetes gravados, sem credenciais.

## Branches, commits e pull requests

Cada branch e pull request trata de um item do roadmap. Nomeie a branch como `<tipo>/<item>-<slug>`, por exemplo `feat/M1-03-sorteio-ciclo-unico`.

Use Conventional Commits: tipo e escopo em inglês, descrição em português, por exemplo `feat(engine): sorteio em ciclo único`. Os tipos convencionais e `content` são aceitos; o escopo é opcional e, quando presente, deve ser um de `engine`, `providers`, `players`, `dossiers`, `cli`, `web`, `docs`, `ci` ou `deps`. Nunca use `--no-verify` nem desative os hooks; corrija a causa se algum falhar.

Abra um pull request com o item do [roadmap](docs/ROADMAP.md), mostre como cada critério de pronto foi atendido e justifique eventuais dependências novas. Execute lint, typecheck e testes antes de considerar o item pronto. Aguarde a revisão e trate os comentários antes da integração.

O conteúdo oficial deve provocar o modelo, nunca pessoas. Não inclua política, fatos sobre fundadores ou funcionários além do nome, nem fatos sem fonte.

## Gravar uma partida com cassetes

Um cassete guarda as respostas dos modelos de uma partida para que o CI a reproduza sem chave e sem rede ([SPEC §13](docs/SPEC.md)). Só o mantenedor grava a partida oficial, com a própria chave:

```sh
OPENCODE_API_KEY=... pnpm cassettes:record            # grava a Clássica 8
pnpm cassettes:record --replay                         # confere: reprodução byte a byte
```

A gravação escreve `fixtures/cassettes/classica-8.json` e `fixtures/matches/llm-classica-8.json` e mostra eventos, tentativas, falas de emergência, tokens e custo. Opções: `--seed`, `--name`, `--participants <n>` e `--help`. Para testar o script sem chave, use `--dry-run` (provedor falso, sem rede); o cassete de teste `test-3` vem de `pnpm cassettes:record --dry-run --name test-3 --participants 3`.

Antes de commitar um cassete, revise:

- nada com cara de chave, cabeçalho ou token (o teste de segredos varre `fixtures/cassettes/` no CI, mas leia mesmo assim);
- as falas gravadas seguem as regras de conteúdo abaixo: provocar o modelo, nunca pessoas, nada de política;
- o tamanho é razoável (a Clássica 8 fica na casa de 1 a 2 MB);
- `pnpm cassettes:record --replay` termina com "Reprodução idêntica".

No CI, `packages/players/test/full-match.test.ts` reproduz cada cassete com os jogadores de LLM, sem `fetch` e sem chave, e exige o mesmo arquivo de partida a cada execução. Mudou um prompt, um dossiê ou a seleção? O replay passa a falhar com "Cassete sem gravação": grave de novo.

## Guia de dossiês

Um dossiê é o arquivo que reúne o que o jogo sabe sobre um modelo: persona, fatos para as dicas e provocações. Para adicionar ou mudar um, edite `packages/dossiers/<id>.yaml` (o `id` é o nome do arquivo) e rode `pnpm dossiers:check`. O formato completo está no [SPEC §9](docs/SPEC.md).

### Regra: provocar o modelo, nunca pessoas

| Pode | Não pode |
|---|---|
| "O modelo erra a conta de letras em palavras longas." | Qualquer fato sobre fundador ou funcionário além do nome. |
| "O laboratório lançou o modelo em março de 2024." | Qualquer coisa sobre política. |
| Zoar o jeito de responder, a verbosidade, a mania de pedir desculpas. | Fato sem fonte, boato ou "dizem que". |

Na dúvida, não inclua. A graça é o modelo ser zoado por jogadores que são modelos; pessoas ficam de fora.

### Fatos e fontes

- Todo fato tem `level`, `text` e `source`. A `source` é uma URL `https` que sustenta o fato.
- Boa fonte: página oficial do laboratório, documentação, artigo técnico, anúncio de lançamento, model card. Evite redes sociais, fóruns e blogs que não citam a origem.
- Evite dados instáveis (ranking, placar de benchmark, preço, número de usuários) e prefira links estáveis. O CI não busca os links, então fontes podem apodrecer; se você notar um link quebrado, corrija a fonte ou troque o fato.
- Cada dossiê precisa de pelo menos 2 fatos de cada nível. A dica vira mais fácil a cada rodada:
  - `obscure`: detalhe que quase ninguém sabe, por exemplo "O nome do laboratório vem de um termo de astronomia."
  - `medium`: conhecido por quem acompanha o assunto, por exemplo "O modelo aceita janelas de contexto longas."
  - `easy`: quase entrega a resposta, por exemplo "O laboratório fica no Vale do Silício." Mesmo assim, evite citar o nome ou apelidos do modelo: uma dica derivada disso seria barrada (veja os aliases).

### Aliases

`aliases` lista os nomes pelos quais o modelo pode ser reconhecido: o nome curto, o do laboratório, apelidos comuns e grafias alternativas. Servem ao bloqueio de vazamento: uma dica que contém um alias é barrada (sem diferenciar maiúsculas e acentos). Se faltar um, a dica pode entregar a resposta. Como a comparação ignora maiúsculas e acentos, não repita `Alfa` e `álfa`: o validador rejeita duplicatas.

### Persona e provocações

- `persona` descreve como o modelo fala e age no jogo, em uma ou duas frases. O jogador usa isso para interpretar o personagem.
- `roast` é uma lista de provocações curtas, sobre o comportamento do modelo. O tom é de zoeira entre amigos: específico, bem-humorado, nunca cruel.
- Todo texto é em português brasileiro.

### Arquivos e mascotes

```text
packages/dossiers/
  <id>.yaml          # um dossiê por modelo
  mascots/<id>.svg   # avatar; opcionalmente <id>-thinking.svg
  selections/*.yaml  # seleções de participantes (SPEC §10)
```

`avatar` e `avatarThinking` são caminhos relativos à pasta dos dossiês e os arquivos precisam existir. `color` é a cor do mascote, no formato `#RRGGBB`. Os mascotes são desenhos originais, licenciados como o resto do projeto (MIT): o repositório não distribui logos de empresas e não os aceita em pull requests.

### Validar

```sh
pnpm dossiers:check
```

Sem erros, a saída é `Dossiês OK: N dossiê(s) e M seleção(ões) válidos.` Com erros, cada linha tem o formato `arquivo: campo: mensagem`, por exemplo `packages/dossiers/kimi.yaml: facts[2].source: source precisa ser uma URL https`; a última linha resume: `Dossiês com N problema(s).` O campo indica onde corrigir (`facts[2]` é o terceiro fato). Os erros mais comuns: menos de 2 fatos em algum nível, `id` diferente do nome do arquivo, avatar que não existe no disco e alias duplicado.

### Instâncias próprias

Quem roda a própria instância pode apontar para outra pasta de dossiês: `node packages/dossiers/src/check.ts <pasta>` valida essa pasta. Nesse caso o conteúdo é responsabilidade de quem o usa, e o avatar aceita qualquer arquivo ([SPEC §9](docs/SPEC.md)). As regras de conteúdo acima valem para o conteúdo oficial deste repositório; o formato continua sendo checado pelo validador.

### Exemplo completo

O modelo e o laboratório abaixo são fictícios, e as fontes são URLs de exemplo. Num dossiê real, cada `source` precisa ser uma página que sustenta o fato.

```yaml
id: exemplo
name: Exemplo
lab: Laboratório Exemplo
models: [exemplo-1, exemplo-mini]
aliases: [exemplo, exemplo 1, Laboratório Exemplo, lab exemplo]
persona: Animado e meio prolixo, adora listas numeradas e pede desculpas por tudo.
facts:
  - level: obscure
    text: O nome do laboratório vem de uma palavra usada em livros de matemática.
    source: https://example.com/laboratorio/nome
  - level: obscure
    text: O primeiro protótipo foi treinado só com textos em domínio público.
    source: https://example.com/laboratorio/prototipo
  - level: medium
    text: A versão mini foi criada para rodar com custo menor.
    source: https://example.com/modelos/mini
  - level: medium
    text: O modelo aceita contextos longos, de centenas de milhares de tokens.
    source: https://example.com/modelos/contexto
  - level: easy
    text: O modelo foi anunciado em um evento aberto ao público.
    source: https://example.com/noticias/anuncio
  - level: easy
    text: O laboratório mantém uma documentação pública para desenvolvedores.
    source: https://example.com/docs
roast:
  - Pede desculpas antes de errar, para adiantar o serviço.
  - Responde em dez tópicos quando bastava um "sim".
avatar: mascots/exemplo.svg
avatarThinking: mascots/exemplo-thinking.svg
color: "#7A5CFA"
```

