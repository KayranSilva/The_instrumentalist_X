"use strict";
// SAC — perguntas frequentes (Q&A) por tópico, com busca.
// O assistente fica no botão flutuante (chat-widget.ts).
(() => {
    "use strict";
    var _a;
    const stored = AppSession.requireUser();
    if (!stored)
        return;
    const esc = AppSession.escapeHtml;
    const $ = (id) => document.getElementById(id);
    // As respostas seguem o guia da plataforma (docs/chatbot-fontes/plataforma/guia-da-plataforma.md).
    // Texto simples: **negrito** é o único realce aceito.
    const TOPICS = [
        {
            id: "conta",
            title: "Conta e acesso",
            icon: "👤",
            summary: "Cadastro, login, senha e saída da conta.",
            items: [
                { q: "Como crio minha conta?", a: [
                        "Na tela de cadastro, informe nome, e-mail, uma senha com pelo menos 8 caracteres (com letras e números) e o instrumento que você quer estudar.",
                        "Dependendo da configuração, pode ser preciso confirmar o e-mail: a plataforma envia um link de confirmação e você só precisa clicar nele antes de entrar.",
                    ] },
                { q: "Não recebi o e-mail de confirmação. O que faço?", a: [
                        "Confira a caixa de spam e a aba de promoções do seu e-mail e veja se o endereço foi digitado corretamente no cadastro.",
                        "Se mesmo assim não chegar, fale com o assistente pelo botão no canto da tela.",
                    ] },
                { q: "Como entro na plataforma?", a: [
                        "Na tela de login, informe o e-mail e a senha que você cadastrou.",
                    ] },
                { q: "Esqueci minha senha. Como recupero?", a: [
                        "Na tela de login, clique em **Esqueci minha senha** e informe o seu e-mail.",
                        "Você vai receber um link de redefinição. Ele abre a tela de nova senha, onde você escolhe a senha nova (com pelo menos 8 caracteres, com letras e números).",
                    ] },
                { q: "Como altero meu nome, foto, e-mail ou senha?", a: [
                        "No site, abra **Meu perfil** e use **Editar informações**. No app de celular, vá na aba **Conta** e toque em **Editar minhas informações**.",
                        "Para trocar o e-mail ou a senha é preciso informar a senha atual. O novo e-mail só passa a valer depois que você confirmar o link enviado para ele.",
                    ] },
                { q: "Como saio da minha conta?", a: [
                        "No site, clique no seu nome no topo da página e escolha **Sair da conta**. Nas páginas da Comunidade, use o botão **Sair** no topo.",
                        "No app de celular, a opção de sair fica na aba **Conta**.",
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
                        "É o instrumento escolhido no cadastro. Os conteúdos dele aparecem primeiro na página inicial.",
                    ] },
                { q: "Como troco meu instrumento principal?", a: [
                        "No site, abra o menu com o seu nome, no topo da página inicial, e escolha **Trocar instrumento principal**.",
                        "No app de celular, a troca fica na aba **Conta**.",
                    ] },
                { q: "Posso estudar mais de um instrumento?", a: [
                        "Sim. Os outros instrumentos continuam acessíveis na seção **Instrumentos** da página inicial, mesmo sem serem o principal.",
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
                        "Partituras e materiais em PDF abrem num leitor de PDF dentro da plataforma.",
                    ] },
                { q: "Como marco uma aula como concluída?", a: [
                        "Depois de estudar o conteúdo, clique em **Marcar como concluída**. Na primeira vez, isso dá +20 XP.",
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
                        "O ranking mostra os alunos por XP, exibindo apenas o primeiro nome e a inicial do sobrenome. Ele fica em **Minha jornada**, na página inicial.",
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
                        "No site e no app, só nas aulas que têm exercício. No app, o botão **Praticar com microfone** fica logo abaixo do player da aula.",
                    ] },
                { q: "O que preciso para praticar?", a: [
                        "No computador, use o Chrome ou o Firefox. No app, é preciso estar conectado à internet. Em ambos, permita o acesso ao microfone.",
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
                { q: "Quais instrumentos têm exercícios?", a: [
                        "Exercícios de acordes existem para violão, guitarra, ukulele e piano. Não há exercícios com microfone para bateria nem para composição.",
                    ] },
                { q: "Quanto XP a prática dá e qual é o limite?", a: [
                        "Cada prática válida dá +5 XP; com pelo menos 90% de acertos e 80% no tempo, ganha +3 XP de bônus (8 XP no total).",
                        "Cada exercício rende XP no máximo uma vez por dia, e o total de XP de prática é de no máximo 30 XP por dia. Práticas com menos de 5 segundos não contam.",
                        "O “dia” desse limite vira às 21h no horário de Brasília. Depois do limite, a prática continua registrada, mas sem XP.",
                    ] },
                { q: "Meu áudio é gravado ou enviado?", a: [
                        "Não. A análise acontece no próprio aparelho: o áudio não é enviado nem guardado.",
                    ] },
                { q: "O que aparece ao final da prática?", a: [
                        "Um relatório com acertos, tempo, avisos e uma dica para a próxima tentativa.",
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
                        "Na página **Planos**. Nome, preço e duração de cada plano são definidos pela equipe; os valores atuais estão sempre nessa página.",
                    ] },
                { q: "Quais formas de pagamento são aceitas?", a: [
                        "**Pix** (QR Code ou código copia e cola), **cartão de crédito** e **cartão de débito**.",
                        "Nos cartões, você é levado ao checkout seguro do Mercado Pago: os dados do cartão não passam pelo nosso site.",
                        "Planos gratuitos não pedem forma de pagamento: basta confirmar a ativação.",
                    ] },
                { q: "Como pago com Pix?", a: [
                        "Escolha Pix ao contratar o plano. A tela mostra o QR Code e o código **Pix copia e cola**, com o valor e o tempo restante para pagar.",
                        "Pague pelo app do seu banco e depois clique em **Já fiz o pagamento** para a plataforma conferir. Com o pagamento confirmado, a assinatura fica ativa.",
                    ] },
                { q: "O código Pix expirou. E agora?", a: [
                        "O código Pix vale por um tempo limitado (normalmente 30 minutos), mostrado na tela. Se ele expirar, clique em **Gerar novo código** para tentar de novo.",
                    ] },
                { q: "Meu cartão foi recusado. O que faço?", a: [
                        "Quando o pagamento é recusado, a assinatura não é ativada. Confira os dados e o limite do cartão e tente de novo, ou escolha outra forma de pagamento.",
                    ] },
                { q: "A assinatura renova sozinha?", a: [
                        "Não. A renovação é manual e não há cobrança automática. Quando o plano terminar, basta contratá-lo de novo na página Planos.",
                    ] },
                { q: "Onde acompanho minhas assinaturas e pagamentos?", a: [
                        "Na página Planos, nas seções **Minhas assinaturas** e **Histórico de pagamentos**, da mais recente para a mais antiga.",
                    ] },
                { q: "Como cancelo minha assinatura?", a: [
                        "Na página Planos, em Minhas assinaturas, use **Cancelar assinatura**. Só assinaturas ativas ou pendentes podem ser canceladas.",
                        "Ao cancelar uma assinatura ativa, ela termina na hora, e o cancelamento não gera reembolso automático. Ao cancelar uma pendente, o pagamento pendente também é cancelado.",
                    ] },
                { q: "Perco acesso às aulas sem assinatura?", a: [
                        "Não. As aulas continuam liberadas com ou sem assinatura.",
                    ] },
            ],
        },
        {
            id: "app",
            title: "App de celular",
            icon: "📱",
            summary: "O que existe no app de celular.",
            items: [
                { q: "Existe um app de celular?", a: [
                        "Sim. Ele tem quatro abas: **Início** (sequência, XP do mês, nível, conteúdos do instrumento principal, conquistas e ranking), **Aulas**, **Comunidade** e **Conta** (dados da conta, planos, SAC e assistente).",
                    ] },
                { q: "O app tem tudo o que o site tem?", a: [
                        "Sim: aulas, prática com microfone, comunidade, planos e pagamentos, edição dos seus dados, SAC com assistente e o painel para professores e administradores.",
                        "A análise automática das notas de um áudio, usada pelo professor ao montar um exercício, fica só no painel do site.",
                    ] },
                { q: "Posso recuperar a senha pelo app?", a: [
                        "Sim. O “Esqueci minha senha” também existe no app, e o link do e-mail abre a tela de nova senha do site.",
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
                        "No site, em **Meu perfil → Privacidade e dados → Baixar meus dados**. No app, em **Conta → Privacidade e dados**. O arquivo vem em JSON.",
                    ] },
                { q: "Como excluo minha conta?", a: [
                        "No mesmo lugar, em **Excluir minha conta**. É preciso informar a senha atual e digitar EXCLUIR. A exclusão é definitiva e apaga perfil, progresso, publicações e histórico.",
                    ] },
                { q: "A plataforma usa cookies?", a: [
                        "Só o armazenamento essencial para manter você conectado e lembrar suas escolhas. Fontes do Google e vídeos do YouTube/Vimeo só carregam se você permitir, em **Preferências de cookies** no rodapé.",
                    ] },
            ],
        },
        {
            id: "assistente",
            title: "Assistente e atendimento",
            icon: "🤖",
            summary: "Como o assistente funciona e seus limites.",
            items: [
                { q: "Como falo com o assistente?", a: [
                        "Clique no botão redondo no canto inferior direito da tela. Ele está disponível no SAC, na página inicial, na Comunidade, no seu perfil e em Planos.",
                    ] },
                { q: "Sobre o que o assistente responde?", a: [
                        "Dúvidas sobre o uso da plataforma e sobre conhecimento musical, com base no guia da plataforma e nas fontes musicais da biblioteca. Ele mostra de onde veio cada informação.",
                        "Quando não encontra a resposta nas fontes, ele avisa que não encontrou, em vez de supor.",
                    ] },
                { q: "O assistente pode alterar minha conta ou assinatura?", a: [
                        "Não. Ele não altera assinaturas nem dados da conta: ele orienta e indica a tela certa.",
                    ] },
                { q: "Existe limite de mensagens?", a: [
                        "Sim, há um limite de mensagens por dia para cada aluno. O painel do assistente mostra quantas mensagens ainda restam.",
                    ] },
                { q: "Minhas conversas ficam salvas?", a: [
                        "Não. A conversa fica só na página aberta e some ao sair ou recarregar. Mesmo assim, não compartilhe dados pessoais como CPF, telefone ou senha.",
                    ] },
            ],
        },
    ];
    // ---------- Cabeçalho (mesmo comportamento das outras páginas) ----------
    function renderUser(name, email, role) {
        $("userName").textContent = name.split(/\s+/)[0] || name;
        $("userAvatar").textContent = AppSession.initial(name);
        $("menuName").textContent = name;
        $("menuEmail").textContent = email;
        const staff = role === "admin" || role === "teacher";
        $("navAdmin").toggleAttribute("hidden", !staff);
        $("menuAdmin").toggleAttribute("hidden", !staff);
    }
    renderUser(stored.name || "", stored.email || "", stored.role || "student");
    const userChip = $("userChip");
    const userMenu = $("userMenu");
    const closeUserMenu = () => { userMenu.classList.remove("is-open"); userChip.setAttribute("aria-expanded", "false"); };
    userChip.addEventListener("click", (event) => {
        event.stopPropagation();
        userChip.setAttribute("aria-expanded", String(userMenu.classList.toggle("is-open")));
    });
    document.addEventListener("click", (event) => {
        if (!event.target.closest(".user-menu-wrap"))
            closeUserMenu();
    });
    $("navToggle").addEventListener("click", () => {
        $("navToggle").setAttribute("aria-expanded", String($("navLinks").classList.toggle("is-open")));
    });
    $("logoutButton").addEventListener("click", () => { AppSession.logout(); });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape")
            closeUserMenu();
    });
    // ---------- Q&A ----------
    const rich = (text) => esc(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    const plain = (text) => text.replace(/\*\*/g, "");
    const normalize = (text) => plain(text).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const topicNav = $("faqTopics");
    const list = $("faqList");
    const search = $("faqSearch");
    const status = $("faqStatus");
    const empty = $("faqEmpty");
    let activeTopic = "all";
    function renderNav() {
        const total = TOPICS.reduce((sum, t) => sum + t.items.length, 0);
        const chip = (id, label, count, icon = "") => `<button type="button" class="faq-chip" data-topic="${id}" aria-pressed="${id === activeTopic}">` +
            `${icon ? `<span aria-hidden="true">${icon}</span>` : ""}${esc(label)}<span class="faq-chip-count">${count}</span></button>`;
        topicNav.innerHTML = chip("all", "Todos", total) + TOPICS.map((t) => chip(t.id, t.title, t.items.length, t.icon)).join("");
    }
    function renderList() {
        list.innerHTML = TOPICS.map((topic) => `
      <section class="faq-topic" id="topico-${topic.id}" data-topic="${topic.id}" aria-labelledby="faq-h-${topic.id}">
        <header class="faq-topic-head">
          <span class="faq-topic-icon" aria-hidden="true">${topic.icon}</span>
          <div>
            <h2 id="faq-h-${topic.id}">${esc(topic.title)}</h2>
            <p>${esc(topic.summary)}</p>
          </div>
        </header>
        <div class="faq-items">
          ${topic.items.map((item) => `
            <details class="faq-item" data-search="${esc(normalize(`${item.q} ${item.a.join(" ")} ${topic.title}`))}">
              <summary><span>${esc(item.q)}</span><svg class="faq-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
              <div class="faq-answer">${item.a.map((p) => `<p>${rich(p)}</p>`).join("")}</div>
            </details>`).join("")}
        </div>
      </section>`).join("");
    }
    function applyFilter() {
        const terms = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
        let visible = 0;
        list.querySelectorAll(".faq-topic").forEach((section) => {
            const topicOk = activeTopic === "all" || section.dataset.topic === activeTopic;
            let shown = 0;
            section.querySelectorAll(".faq-item").forEach((item) => {
                const hay = item.dataset.search || "";
                const ok = topicOk && terms.every((t) => hay.includes(t));
                item.hidden = !ok;
                if (ok)
                    shown += 1;
                // Ao buscar, abre os resultados; ao limpar a busca, recolhe tudo.
                if (terms.length)
                    item.open = ok;
            });
            section.hidden = shown === 0;
            visible += shown;
        });
        empty.hidden = visible > 0;
        status.textContent = terms.length
            ? (visible === 1 ? "1 pergunta encontrada." : `${visible} perguntas encontradas.`)
            : "";
    }
    topicNav.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-topic]");
        if (!button)
            return;
        activeTopic = button.dataset.topic || "all";
        topicNav.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
        applyFilter();
    });
    search.addEventListener("input", () => {
        if (!search.value.trim())
            list.querySelectorAll(".faq-item").forEach((d) => { d.open = false; });
        applyFilter();
    });
    // "Não encontrou?" -> abre o assistente já com a busca digitada, se houver.
    document.querySelectorAll("[data-open-chat]").forEach((button) => {
        button.addEventListener("click", () => {
            const query = button.hasAttribute("data-with-search") ? search.value.trim() : "";
            ChatWidget.open(query || undefined);
        });
    });
    renderNav();
    renderList();
    applyFilter();
    // Link direto para um tópico: sac.html#topico-planos
    const hash = window.location.hash.replace(/^#topico-/, "");
    if (hash && TOPICS.some((t) => t.id === hash)) {
        (_a = topicNav.querySelector(`[data-topic="${hash}"]`)) === null || _a === void 0 ? void 0 : _a.click();
    }
})();
