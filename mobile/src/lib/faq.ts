// Perguntas frequentes do SAC (mesmo conteúdo de FrontEnd/src/sac.ts, com as
// instruções escritas para quem está no app). **negrito** é o único realce.
export type Faq = { q: string; a: string[] };
export type Topic = { id: string; title: string; icon: string; summary: string; items: Faq[] };

export const TOPICS: Topic[] = [
  {
    id: "conta",
    title: "Conta e acesso",
    icon: "👤",
    summary: "Cadastro, login, dados da conta e senha.",
    items: [
      { q: "Como crio minha conta?", a: [
        "Na tela de cadastro, informe nome, e-mail, uma senha com pelo menos 8 caracteres (com letras e números) e o instrumento que você quer estudar.",
        "Dependendo da configuração, pode ser preciso confirmar o e-mail: a plataforma envia um link de confirmação e você só precisa clicar nele antes de entrar.",
      ] },
      { q: "Não recebi o e-mail de confirmação. O que faço?", a: [
        "Confira a caixa de spam e a aba de promoções do seu e-mail e veja se o endereço foi digitado corretamente no cadastro.",
        "Se mesmo assim não chegar, fale com o assistente.",
      ] },
      { q: "Esqueci minha senha. Como recupero?", a: [
        "Na tela de login, toque em **Esqueci minha senha** e informe o seu e-mail.",
        "Você vai receber um link de redefinição. Ele abre a tela de nova senha do site, onde você escolhe a senha nova (com pelo menos 8 caracteres, com letras e números).",
      ] },
      { q: "Como altero meu nome, foto, e-mail ou senha?", a: [
        "Na aba **Conta**, toque em **Editar minhas informações**. Ali você muda o nome de exibição, o link da foto, o instrumento principal, o e-mail e a senha.",
        "Para trocar o e-mail ou a senha é preciso informar a senha atual. O novo e-mail só passa a valer depois que você confirmar o link enviado para ele.",
      ] },
      { q: "Como saio da minha conta?", a: [
        "Na aba **Conta**, toque em **Sair da conta**.",
      ] },
    ],
  },
  {
    id: "instrumentos",
    title: "Instrumentos",
    icon: "🎸",
    summary: "Instrumentos disponíveis e instrumento principal.",
    items: [
      { q: "Quais instrumentos a plataforma oferece?", a: [
        "Há conteúdos de violão, guitarra, piano, ukulele, violino, bateria, canto e composição.",
      ] },
      { q: "O que é o instrumento principal?", a: [
        "É o instrumento escolhido no cadastro. Os conteúdos dele aparecem primeiro no Início e na aba Aulas.",
      ] },
      { q: "Como troco meu instrumento principal?", a: [
        "Na aba **Conta**, toque em **Trocar instrumento principal** (ou em Editar minhas informações).",
      ] },
      { q: "Posso estudar mais de um instrumento?", a: [
        "Sim. Os outros instrumentos continuam acessíveis em **Explore por instrumento**, no Início, e nos filtros da aba Aulas.",
        "Concluir aulas de 3 instrumentos diferentes ainda libera a conquista “3 instrumentos”.",
      ] },
    ],
  },
  {
    id: "aulas",
    title: "Aulas e conteúdos",
    icon: "🎬",
    summary: "Aulas, músicas, partituras e conclusão.",
    items: [
      { q: "Que tipos de conteúdo existem?", a: [
        "São três tipos: **aulas**, **músicas** e **partituras**.",
      ] },
      { q: "Como assisto a uma aula?", a: [
        "Ao abrir um conteúdo, ele aparece num player de vídeo ou áudio (arquivo enviado pelo professor, YouTube ou Vimeo).",
        "Partituras e materiais em PDF abrem num leitor de PDF dentro do app.",
      ] },
      { q: "Como marco uma aula como concluída?", a: [
        "Depois de estudar o conteúdo, toque em **Marcar como concluída**. Na primeira vez, isso dá +20 XP.",
      ] },
      { q: "Preciso de um plano para acessar as aulas?", a: [
        "Não. As aulas continuam liberadas com ou sem assinatura.",
      ] },
    ],
  },
  {
    id: "xp",
    title: "XP, nível e conquistas",
    icon: "⭐",
    summary: "Como ganhar XP, subir de nível e manter a sequência.",
    items: [
      { q: "Como ganho XP?", a: [
        "Concluir um conteúdo pela primeira vez dá **+20 XP**.",
        "Cada prática válida com microfone dá **+5 XP**, com bônus de +3 XP se você acertar pelo menos 90% e ficar pelo menos 80% no tempo.",
      ] },
      { q: "Marcar a mesma aula de novo dá mais XP?", a: [
        "Não. O XP de um conteúdo é dado só na primeira vez que você o conclui.",
      ] },
      { q: "Como funcionam os níveis?", a: [
        "A cada 100 XP você sobe um nível: de 0 a 99 XP é o nível 1, de 100 a 199 XP é o nível 2, e assim por diante.",
      ] },
      { q: "O que conta para a sequência de dias?", a: [
        "Contam os dias em que você concluiu um conteúdo pela primeira vez ou fez uma prática válida com microfone (de pelo menos 5 segundos), no horário de Brasília.",
        "A sequência só quebra quando um dia inteiro passa sem estudo.",
      ] },
      { q: "Quais conquistas existem?", a: [
        "**Primeira aula** (concluir a primeira aula), **7 dias seguidos**, **30 dias seguidos** e **3 instrumentos** (concluir aulas de 3 instrumentos diferentes).",
      ] },
      { q: "Como funciona o ranking?", a: [
        "O ranking mostra os alunos por XP, exibindo apenas o primeiro nome e a inicial do sobrenome. Ele fica no fim do **Início**.",
      ] },
    ],
  },
  {
    id: "pratica",
    title: "Prática com microfone",
    icon: "🎤",
    summary: "Exercícios, níveis, requisitos e privacidade.",
    items: [
      { q: "Onde encontro a prática com microfone?", a: [
        "Nas aulas que têm exercício aparece o botão **Praticar com microfone**, logo abaixo do player.",
      ] },
      { q: "O que preciso para praticar?", a: [
        "Permita o acesso ao microfone quando o app pedir. É preciso estar conectado à internet.",
        "Recomenda-se usar fone de ouvido, para o metrônomo não se misturar com o som do instrumento.",
        "Antes de começar há um teste de microfone que mostra a nota ou o acorde que está sendo ouvido.",
      ] },
      { q: "Quais tipos de exercício existem?", a: [
        "**Notas**: você toca uma nota por clique do metrônomo.",
        "**Acordes — sequência livre**: você toca os acordes na ordem, no seu ritmo, e termina com **Parar** (ou a gravação para sozinha depois de alguns segundos de silêncio).",
        "**Acordes — música**: você toca seguindo o metrônomo e a batida.",
      ] },
      { q: "Quais são os níveis de dificuldade?", a: [
        "Exercícios de notas e de música têm os níveis Fácil (60 BPM), Médio (120 BPM) e Difícil (180 BPM). Nos exercícios de música aparecem só os níveis que o professor liberou.",
        "A sequência livre não tem nível.",
      ] },
      { q: "Quanto XP a prática dá e qual é o limite?", a: [
        "Cada prática válida dá +5 XP; com pelo menos 90% de acertos e 80% no tempo, ganha +3 XP de bônus (8 XP no total).",
        "Cada exercício rende XP no máximo uma vez por dia, e o total de XP de prática é de no máximo 30 XP por dia. Práticas com menos de 5 segundos não contam.",
      ] },
      { q: "Meu áudio é gravado ou enviado?", a: [
        "Não. A análise acontece no próprio aparelho: o áudio não é enviado nem guardado.",
      ] },
    ],
  },
  {
    id: "comunidade",
    title: "Comunidade",
    icon: "💬",
    summary: "Publicações, amigos, grupos e informes.",
    items: [
      { q: "O que posso fazer na Comunidade?", a: [
        "Fazer publicações com texto e links de música ou vídeo, curtir e comentar publicações, seguir pessoas e ver perfis (o seu e o de outros membros).",
      ] },
      { q: "Como faço amigos na plataforma?", a: [
        "Quando duas pessoas se seguem, elas aparecem como amigas.",
      ] },
      { q: "Como funcionam os grupos musicais?", a: [
        "Você pode criar grupos, entrar e sair deles e mandar mensagens para os membros do grupo.",
      ] },
      { q: "O que são os informes?", a: [
        "São os avisos oficiais da plataforma, publicados por professores e administradores.",
      ] },
    ],
  },
  {
    id: "planos",
    title: "Planos e pagamentos",
    icon: "💳",
    summary: "Contratação, formas de pagamento e cancelamento.",
    items: [
      { q: "Onde vejo os planos e os preços?", a: [
        "Na aba **Conta**, em **Planos e pagamentos**. Nome, preço e duração de cada plano são definidos pela equipe.",
      ] },
      { q: "Quais formas de pagamento são aceitas?", a: [
        "**Pix** (QR Code ou código copia e cola), **cartão de crédito** e **cartão de débito**.",
        "Nos cartões, o checkout seguro do Mercado Pago abre no navegador: os dados do cartão não passam pelo app.",
        "Planos gratuitos não pedem forma de pagamento: basta confirmar a ativação.",
      ] },
      { q: "Como pago com Pix?", a: [
        "Escolha Pix ao contratar o plano. A tela mostra o QR Code e o código **Pix copia e cola**, com o tempo restante para pagar.",
        "Pague pelo app do seu banco e depois toque em **Já fiz o pagamento**. Com o pagamento confirmado, a assinatura fica ativa.",
      ] },
      { q: "O código Pix expirou. E agora?", a: [
        "O código Pix vale por um tempo limitado (normalmente 30 minutos). Se ele expirar, toque em **Gerar novo código**.",
      ] },
      { q: "A assinatura renova sozinha?", a: [
        "Não. A renovação é manual e não há cobrança automática.",
      ] },
      { q: "Como cancelo minha assinatura?", a: [
        "Em Planos e pagamentos, na seção Minhas assinaturas, use **Cancelar assinatura**. Só assinaturas ativas ou pendentes podem ser canceladas.",
        "Ao cancelar uma assinatura ativa, ela termina na hora, e o cancelamento não gera reembolso automático.",
      ] },
    ],
  },
  {
    id: "privacidade",
    title: "Privacidade e dados",
    icon: "🔒",
    summary: "LGPD, cookies, baixar e excluir seus dados.",
    items: [
      { q: "Quais dados a plataforma guarda?", a: [
        "Dados de cadastro, progresso, publicações na comunidade, assinaturas e o registro de aceite dos termos. Tudo está descrito na **Política de Privacidade**, no rodapé.",
        "O áudio da prática com microfone não é gravado nem enviado, e as conversas com o assistente não são salvas.",
      ] },
      { q: "Como baixo uma cópia dos meus dados?", a: [
        "Na aba **Conta**, toque em **Privacidade e dados → Baixar meus dados**. O arquivo vem em JSON.",
      ] },
      { q: "Como excluo minha conta?", a: [
        "No mesmo lugar, em **Excluir minha conta**. É preciso informar a senha atual e digitar EXCLUIR. A exclusão é definitiva e apaga perfil, progresso, publicações e histórico.",
      ] },
      { q: "A plataforma usa cookies?", a: [
        "Só o armazenamento essencial para manter você conectado e lembrar suas escolhas. No app, vídeos do YouTube/Vimeo só carregam se você permitir; dá para mudar em **Conta → Privacidade e dados**.",
      ] },
    ],
  },
  {
    id: "assistente",
    title: "Assistente e atendimento",
    icon: "🤖",
    summary: "Como o assistente funciona e seus limites.",
    items: [
      { q: "Sobre o que o assistente responde?", a: [
        "Dúvidas sobre o uso da plataforma e sobre conhecimento musical, com base no guia da plataforma e nas fontes musicais da biblioteca. Ele mostra de onde veio cada informação.",
        "Quando não encontra a resposta nas fontes, ele avisa que não encontrou, em vez de supor.",
      ] },
      { q: "O assistente pode alterar minha conta ou assinatura?", a: [
        "Não. Ele não altera assinaturas nem dados da conta: ele orienta e indica a tela certa.",
      ] },
      { q: "Existe limite de mensagens?", a: [
        "Sim, há um limite de mensagens por dia para cada aluno. A tela do assistente mostra quantas ainda restam.",
      ] },
      { q: "Minhas conversas ficam salvas?", a: [
        "Não. A conversa fica só na tela aberta e some ao sair. Mesmo assim, não compartilhe dados pessoais como CPF, telefone ou senha.",
      ] },
    ],
  },
];

/** Minúsculas e sem acentos, para a busca. */
export function normalize(text: string): string {
  return text.replace(/\*\*/g, "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
