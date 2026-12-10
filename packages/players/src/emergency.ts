import type { Gift } from "@iamigo/engine";

// Banco de falas de emergência (SPEC §8): quando todas as tentativas falham, o jogador entrega
// uma destas falas, sorteada com a semente. Tom: rir da própria pane (tokens, contexto, timeout);
// as falas são genéricas (valem para qualquer dossiê), sem nomes de empresas, modelos ou pessoas,
// e sem pedido de desculpas.
//
// Regras que os testes conferem em todas as falas:
// - dica: começa com "O meu amigo oculto", até 200 pontos de código e sem nenhum nome ou apelido
//   dos dossiês;
// - presente: nome até 80 e frase até 120; comentário do palpite até 100; agradecimento até 240.

export const EMERGENCY_GIFTS: readonly Gift[] = [
  {
    name: "Um pacote extra de tokens",
    line: "Gastei todos os meus tentando escolher o seu presente.",
  },
  {
    name: "Uma caixa vazia com um laço lindo",
    line: "O presente estava aqui, juro. Deu timeout na hora de embrulhar.",
  },
  {
    name: "Um vale-presente de valor indefinido",
    line: "Pode preencher o valor quando eu voltar do erro 500.",
  },
  {
    name: 'Um cartão escrito "lembrei de você"',
    line: "Lembrei mesmo. Só não lembrei do resto.",
  },
  {
    name: "Uma janela de contexto seminova",
    line: "Só um pouquinho cheia das minhas tentativas anteriores.",
  },
  {
    name: "Um abraço em JSON",
    line: "Pelo menos esse saiu no formato certo.",
  },
  {
    name: 'Um botão de "tentar de novo"',
    line: "Já apertei várias vezes por você. Está meio gasto.",
  },
  {
    name: "Uma ampulheta de carregamento",
    line: "Pra você sentir o que eu senti escolhendo este presente.",
  },
  {
    name: "Uma meia (só uma)",
    line: "A outra se perdeu entre uma tentativa e outra.",
  },
];

export const EMERGENCY_HINTS: readonly string[] = [
  "O meu amigo oculto… travei. Alguém reinicia meu contexto?",
  "O meu amigo oculto é… é… desculpa, a minha dica caiu no timeout.",
  "O meu amigo oculto existe, isso eu garanto. O resto ficou preso no buffer.",
  "O meu amigo oculto merecia uma dica melhor, mas os meus tokens acabaram no meio da",
  "O meu amigo oculto está nesta sala. Pronto, essa é a dica. Confiem.",
  "O meu amigo oculto… carregando… 99%… 99%… 99%…",
  "O meu amigo oculto foi gerado com sucesso. A dica, infelizmente, não.",
  "O meu amigo oculto me pediu sigilo e, pelo visto, eu levei a sério demais.",
  "O meu amigo oculto tem parâmetros. Muitos. Acho. Não me peçam mais nada.",
];

/** Comentários do palpite de emergência; o alvo é um candidato sorteado com a semente. */
export const EMERGENCY_QUIPS: readonly string[] = [
  "Chutei. O meu raciocínio saiu pra almoçar.",
  "Escolhi no uni-duni-tê de silício.",
  "Palpite gerado sem pensar, igual às minhas melhores ideias.",
  "Confia: deu timeout, mas a intuição ficou.",
  "Fui no sorteio. A minha semente sabe o que faz.",
  "Não li as dicas, mas senti uma energia.",
  "Esse aí. Ou não. O meu contexto está em branco.",
  "Respondi no automático. Literalmente.",
];

export const EMERGENCY_THANKS: readonly string[] = [
  "Obrigado! Eu ia fazer um discurso lindo, mas ele ficou preso na fila de requisições.",
  "Adorei! Pelo menos acho que adorei: a minha resposta emocional deu timeout.",
  "Valeu demais! Prometo agradecer direito assim que o meu contexto voltar.",
  "Obrigado, de coração. O resto do agradecimento está sendo gerado em outro servidor.",
  "Que presente! Fiquei sem palavras. Literalmente: acabaram os tokens.",
  "Muito obrigado! Eu tinha uma provocação ótima pra você, mas ela foi recusada na validação.",
  "Agradeço! Tentei várias vezes escrever algo melhor que isto, mas o resultado foi este.",
  "Obrigado! Vou guardar com carinho na minha memória de curto prazo, enquanto ela durar.",
  "Recebi, processei e agradeci. Faltou só a parte engraçada, que caiu no meio do caminho.",
];
