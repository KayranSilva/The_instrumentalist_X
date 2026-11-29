"use strict";
// SAC — assistente (beta). A conversa fica só na memória da página: nada é salvo.
(() => {
    "use strict";
    const stored = AppSession.requireUser();
    if (!stored)
        return;
    const esc = AppSession.escapeHtml;
    const $ = (id) => document.getElementById(id);
    const MAX_CHARS = 600;
    const MAX_HISTORY = 4;
    const log = $("chatLog");
    const form = $("chatForm");
    const input = $("chatInput");
    const sendButton = $("chatSend");
    const counter = $("chatCounter");
    const remainingLabel = $("chatRemaining");
    const errorLabel = $("chatError");
    const suggestions = $("chatSuggestions");
    let history = [];
    let busy = false;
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
    // ---------- Mensagens ----------
    /** Texto do assistente -> HTML seguro: escapa tudo e só então aplica listas, negrito e citações. */
    function formatAnswer(text) {
        const blocks = [];
        let items = [];
        const flush = () => { if (items.length) {
            blocks.push(`<ul>${items.join("")}</ul>`);
            items = [];
        } };
        for (const raw of text.split(/\n+/)) {
            const line = raw.trim();
            if (!line)
                continue;
            const html = esc(line)
                .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
                .replace(/\[F(\d+)\]/g, '<span class="cite" aria-label="fonte F$1">F$1</span>');
            const bullet = /^(?:[-•*]|\d+[.)])\s+/;
            if (bullet.test(line))
                items.push(`<li>${html.replace(bullet, "")}</li>`);
            else {
                flush();
                blocks.push(`<p>${html}</p>`);
            }
        }
        flush();
        return blocks.join("");
    }
    function sourceLabel(source) {
        const where = source.pagina ? `, p. ${source.pagina}` : source.secao ? ` — seção “${esc(source.secao)}”` : "";
        const author = source.autor ? ` (${esc(source.autor)})` : "";
        return `<li><b>${esc(source.id)}</b> ${esc(source.titulo)}${author}${where}</li>`;
    }
    function addMessage(role, html, extraClass = "") {
        const item = document.createElement("li");
        item.className = `msg msg--${role}${extraClass ? ` ${extraClass}` : ""}`;
        item.innerHTML = html;
        log.appendChild(item);
        log.scrollTop = log.scrollHeight;
        return item;
    }
    function addTyping() {
        return addMessage("bot", '<span class="sr-only">O assistente está respondendo…</span><span class="typing" aria-hidden="true"><span></span><span></span><span></span></span>');
    }
    function welcome() {
        log.innerHTML = "";
        addMessage("bot", formatAnswer(`Olá, ${stored.name ? stored.name.split(/\s+/)[0] : "tudo bem"}! Sou o assistente do The Instrumentalist (versão beta). ` +
            "Posso ajudar com o uso da plataforma e com dúvidas de música. Escolha uma sugestão abaixo ou escreva sua pergunta."));
    }
    function renderRemaining(remaining) {
        if (remaining === null || remaining === undefined)
            return;
        remainingLabel.textContent = remaining === 1 ? "Resta 1 mensagem hoje." : `Restam ${remaining} mensagens hoje.`;
    }
    function setBusy(value) {
        busy = value;
        sendButton.disabled = value;
        sendButton.textContent = value ? "Enviando…" : "Enviar";
        suggestions.querySelectorAll("button").forEach((b) => { b.disabled = value; });
    }
    function updateCounter() {
        counter.textContent = `${input.value.length}/${MAX_CHARS}`;
    }
    // ---------- Envio ----------
    async function ask(question, retry = false) {
        var _a;
        if (busy)
            return;
        const text = question.trim();
        errorLabel.textContent = "";
        if (!text) {
            errorLabel.textContent = "Escreva uma pergunta.";
            input.focus();
            return;
        }
        if (text.length > MAX_CHARS) {
            errorLabel.textContent = `A pergunta pode ter até ${MAX_CHARS} caracteres.`;
            return;
        }
        setBusy(true);
        suggestions.hidden = true;
        if (!retry) {
            addMessage("user", esc(text));
            input.value = "";
            updateCounter();
        }
        const typing = addTyping();
        try {
            const data = await AppSession.api("/chat", {
                method: "POST",
                json: { question: text, history: history.slice(-MAX_HISTORY) },
            });
            typing.remove();
            const sources = ((_a = data.sources) === null || _a === void 0 ? void 0 : _a.length)
                ? `<div class="msg-sources"><span>Fontes:</span><ul>${data.sources.map(sourceLabel).join("")}</ul></div>`
                : "";
            addMessage("bot", formatAnswer(data.answer) + sources, data.kind === "crise" ? "msg--crise" : "");
            history.push({ role: "user", content: text }, { role: "assistant", content: data.answer.slice(0, MAX_CHARS) });
            history = history.slice(-MAX_HISTORY);
            renderRemaining(data.remaining);
        }
        catch (error) {
            typing.remove();
            const message = error instanceof AppApiError ? error.message : "Não foi possível obter a resposta.";
            const item = addMessage("bot", `<p>${esc(message)}</p>`, "msg--error");
            if (!(error instanceof AppApiError) || error.status !== 400) {
                const retryButton = document.createElement("button");
                retryButton.type = "button";
                retryButton.className = "link-btn msg-retry";
                retryButton.textContent = "Tentar de novo";
                retryButton.addEventListener("click", () => { item.remove(); void ask(text, true); });
                item.appendChild(retryButton);
            }
        }
        finally {
            setBusy(false);
            input.focus();
        }
    }
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        void ask(input.value);
    });
    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            void ask(input.value);
        }
    });
    input.addEventListener("input", updateCounter);
    suggestions.addEventListener("click", (event) => {
        const button = event.target.closest("button");
        if (button)
            void ask(button.textContent || "");
    });
    $("clearChat").addEventListener("click", () => {
        if (busy)
            return;
        history = [];
        errorLabel.textContent = "";
        suggestions.hidden = false;
        welcome();
        input.focus();
    });
    welcome();
    updateCounter();
})();
