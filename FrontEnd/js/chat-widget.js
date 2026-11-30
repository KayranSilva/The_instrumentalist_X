"use strict";
// Assistente em botão flutuante no canto inferior direito.
// Autocontido: injeta o próprio HTML; a página só precisa carregar
// session.js, css/chat-widget.css e este script.
// A conversa fica só na memória da página: nada é salvo.
const ChatWidget = (() => {
    "use strict";
    const MAX_CHARS = 600;
    const MAX_HISTORY = 4;
    const SUGGESTIONS = [
        "Como ganho XP na plataforma?",
        "Como troco meu instrumento principal?",
        "Como funciona a prática com microfone?",
        "O que é uma escala maior?",
    ];
    const esc = AppSession.escapeHtml;
    const user = AppSession.getUser();
    let root = null;
    let fab;
    let panel;
    let log;
    let form;
    let input;
    let sendButton;
    let counter;
    let remainingLabel;
    let errorLabel;
    let suggestions;
    let history = [];
    let busy = false;
    let started = false;
    const ICON_CHAT = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg>';
    const ICON_CLOSE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    function build() {
        root = document.createElement("div");
        root.className = "cw";
        root.innerHTML = `
      <section class="cw-panel" id="cwPanel" role="dialog" aria-modal="false" aria-labelledby="cwTitle" hidden>
        <header class="cw-head">
          <div class="cw-head-text">
            <h2 id="cwTitle">Assistente</h2>
            <p>Responde com base no guia da plataforma e nas fontes musicais.</p>
          </div>
          <div class="cw-head-actions">
            <button class="cw-icon-btn" type="button" id="cwClear" title="Limpar conversa" aria-label="Limpar conversa">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>
            </button>
            <button class="cw-icon-btn" type="button" id="cwClose" title="Fechar" aria-label="Fechar assistente">${ICON_CLOSE}</button>
          </div>
        </header>
        <ol class="cw-log" id="cwLog" aria-live="polite" aria-relevant="additions" aria-label="Conversa com o assistente"></ol>
        <div class="cw-suggestions" id="cwSuggestions" role="group" aria-label="Sugestões de perguntas">
          ${SUGGESTIONS.map((s) => `<button type="button" class="cw-suggestion">${esc(s)}</button>`).join("")}
        </div>
        <form class="cw-form" id="cwForm" novalidate>
          <label class="cw-sr" for="cwInput">Sua pergunta</label>
          <textarea id="cwInput" rows="2" maxlength="${MAX_CHARS}" placeholder="Escreva sua pergunta…" aria-describedby="cwHint"></textarea>
          <div class="cw-form-foot">
            <span class="cw-meta" id="cwCounter">0/${MAX_CHARS}</span>
            <span class="cw-meta cw-remaining" id="cwRemaining" aria-live="polite"></span>
            <button class="cw-send" type="submit" id="cwSend">Enviar</button>
          </div>
          <p class="cw-error" id="cwError" role="alert"></p>
        </form>
        <p class="cw-hint" id="cwHint">Não compartilhe dados pessoais. A conversa não é salva. Sofrimento emocional: ligue 188 (CVV); emergência: 192 (SAMU).</p>
      </section>
      <button class="cw-fab" type="button" id="cwFab" aria-controls="cwPanel" aria-expanded="false" aria-label="Abrir assistente">
        <span class="cw-fab-icon">${ICON_CHAT}</span>
      </button>`;
        document.body.appendChild(root);
        const $ = (id) => root.querySelector(`#${id}`);
        fab = $("cwFab");
        panel = $("cwPanel");
        log = $("cwLog");
        form = $("cwForm");
        input = $("cwInput");
        sendButton = $("cwSend");
        counter = $("cwCounter");
        remainingLabel = $("cwRemaining");
        errorLabel = $("cwError");
        suggestions = $("cwSuggestions");
        fab.addEventListener("click", () => { if (panel.hidden)
            open();
        else
            close(); });
        $("cwClose").addEventListener("click", () => close());
        $("cwClear").addEventListener("click", clear);
        form.addEventListener("submit", (event) => { event.preventDefault(); void ask(input.value); });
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
        panel.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                event.stopPropagation();
                close();
            }
        });
    }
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
                .replace(/\[F(\d+)\]/g, '<span class="cw-cite" aria-label="fonte F$1">F$1</span>');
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
        item.className = `cw-msg cw-msg--${role}${extraClass ? ` ${extraClass}` : ""}`;
        item.innerHTML = html;
        log.appendChild(item);
        log.scrollTop = log.scrollHeight;
        return item;
    }
    function addTyping() {
        return addMessage("bot", '<span class="cw-sr">O assistente está respondendo…</span><span class="cw-typing" aria-hidden="true"><span></span><span></span><span></span></span>');
    }
    function welcome() {
        log.innerHTML = "";
        const first = user && user.name ? user.name.split(/\s+/)[0] : "";
        addMessage("bot", formatAnswer(`Olá${first ? `, ${first}` : ""}! Sou o assistente do The Instrumentalist. ` +
            "Posso ajudar com o uso da plataforma e com dúvidas de música. Escolha uma sugestão ou escreva sua pergunta."));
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
                ? `<div class="cw-sources"><span>Fontes:</span><ul>${data.sources.map(sourceLabel).join("")}</ul></div>`
                : "";
            addMessage("bot", formatAnswer(data.answer) + sources, data.kind === "crise" ? "cw-msg--crise" : "");
            history.push({ role: "user", content: text }, { role: "assistant", content: data.answer.slice(0, MAX_CHARS) });
            history = history.slice(-MAX_HISTORY);
            renderRemaining(data.remaining);
        }
        catch (error) {
            typing.remove();
            const message = error instanceof AppApiError ? error.message : "Não foi possível obter a resposta.";
            const item = addMessage("bot", `<p>${esc(message)}</p>`, "cw-msg--error");
            if (!(error instanceof AppApiError) || error.status !== 400) {
                const retryButton = document.createElement("button");
                retryButton.type = "button";
                retryButton.className = "cw-retry";
                retryButton.textContent = "Tentar de novo";
                retryButton.addEventListener("click", () => { item.remove(); void ask(text, true); });
                item.appendChild(retryButton);
            }
        }
        finally {
            setBusy(false);
            if (!panel.hidden)
                input.focus();
        }
    }
    function clear() {
        if (busy)
            return;
        history = [];
        errorLabel.textContent = "";
        suggestions.hidden = false;
        welcome();
        input.focus();
    }
    // ---------- Abrir / fechar ----------
    /** Abre o painel. Com `question`, já envia a pergunta. */
    function open(question) {
        if (!root)
            return;
        if (!started) {
            started = true;
            welcome();
            updateCounter();
        }
        panel.hidden = false;
        root.classList.add("is-open");
        fab.setAttribute("aria-expanded", "true");
        fab.setAttribute("aria-label", "Fechar assistente");
        fab.querySelector(".cw-fab-icon").innerHTML = ICON_CLOSE;
        log.scrollTop = log.scrollHeight;
        if (question)
            void ask(question);
        else
            input.focus();
    }
    function close(returnFocus = true) {
        if (!root || panel.hidden)
            return;
        panel.hidden = true;
        root.classList.remove("is-open");
        fab.setAttribute("aria-expanded", "false");
        fab.setAttribute("aria-label", "Abrir assistente");
        fab.querySelector(".cw-fab-icon").innerHTML = ICON_CHAT;
        if (returnFocus)
            fab.focus();
    }
    // O assistente exige login; sem usuário, o botão não aparece.
    if (user) {
        if (document.readyState === "loading")
            document.addEventListener("DOMContentLoaded", build);
        else
            build();
    }
    return { open, close: () => close(), isAvailable: () => Boolean(user) };
})();
