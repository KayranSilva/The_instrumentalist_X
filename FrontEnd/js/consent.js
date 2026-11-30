"use strict";
// Consentimento (LGPD): aviso de cookies/armazenamento, conteúdo de terceiros
// só com permissão e novo aceite quando os Termos/Política mudam.
// Carregado em todas as páginas, depois de session.js quando ele existe.
//
// Categorias:
//  - essenciais: sessão de login e as próprias escolhas de privacidade
//    (localStorage/sessionStorage). Sempre ativas: sem elas a conta não funciona.
//  - externos: fontes do Google e vídeos do YouTube/Vimeo, que recebem o IP
//    do visitante. Só carregam com permissão.
const LEGAL_VERSION = "2026-11-30";
const Consent = (() => {
    "use strict";
    const KEY = "ti_consent";
    const LEGAL_OK_KEY = "ti_legal_ok";
    const listeners = [];
    function read() {
        try {
            const value = JSON.parse(window.localStorage.getItem(KEY) || "null");
            return value && value.v === LEGAL_VERSION ? value : null;
        }
        catch (_a) {
            return null;
        }
    }
    function save(external) {
        const choice = { v: LEGAL_VERSION, external, at: new Date().toISOString() };
        try {
            window.localStorage.setItem(KEY, JSON.stringify(choice));
        }
        catch ( /* armazenamento bloqueado */_a) { /* armazenamento bloqueado */ }
        applyFonts();
        listeners.forEach((listener) => listener(external));
    }
    function allowsExternal() {
        var _a;
        return Boolean((_a = read()) === null || _a === void 0 ? void 0 : _a.external);
    }
    /** Chamado quando a escolha muda (ex.: para carregar um vídeo). */
    function onChange(listener) {
        listeners.push(listener);
    }
    // ---------- fontes externas ----------
    function applyFonts() {
        if (!allowsExternal())
            return;
        document.querySelectorAll('meta[name="external-fonts"]').forEach((meta) => {
            const href = meta.content;
            if (!/^https:\/\/fonts\.googleapis\.com\//.test(href) || document.querySelector(`link[href="${CSS.escape(href)}"]`))
                return;
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = href;
            document.head.appendChild(link);
        });
    }
    // ---------- aviso e preferências ----------
    let banner = null;
    let dialog = null;
    function closeBanner() { banner === null || banner === void 0 ? void 0 : banner.remove(); banner = null; }
    function showBanner() {
        if (banner || document.body.dataset.noConsentBanner !== undefined)
            return;
        banner = document.createElement("section");
        banner.className = "consent-banner";
        banner.setAttribute("role", "region");
        banner.setAttribute("aria-label", "Privacidade e cookies");
        banner.innerHTML = `
      <p><strong>Sua privacidade importa.</strong> Usamos armazenamento local <b>essencial</b> para manter você conectado e
      lembrar suas escolhas. Com a sua permissão, também carregamos <b>conteúdo de terceiros</b> (fontes do Google e vídeos do
      YouTube/Vimeo), que recebem o seu endereço IP. Não usamos cookies de publicidade nem de rastreamento.
      Saiba mais na <a href="privacidade.html#cookies">Política de Privacidade</a>.</p>
      <div class="consent-actions">
        <button type="button" class="consent-btn consent-btn--ghost" data-consent="prefs">Personalizar</button>
        <button type="button" class="consent-btn consent-btn--ghost" data-consent="essential">Somente essenciais</button>
        <button type="button" class="consent-btn" data-consent="all">Aceitar todos</button>
      </div>`;
        banner.addEventListener("click", (event) => {
            var _a;
            const action = (_a = event.target.closest("[data-consent]")) === null || _a === void 0 ? void 0 : _a.dataset.consent;
            if (action === "all") {
                save(true);
                closeBanner();
            }
            else if (action === "essential") {
                save(false);
                closeBanner();
            }
            else if (action === "prefs")
                openPreferences();
        });
        document.body.appendChild(banner);
    }
    function openPreferences() {
        var _a;
        if (dialog)
            return;
        const current = read();
        dialog = document.createElement("div");
        dialog.className = "consent-overlay";
        dialog.innerHTML = `
      <div class="consent-dialog" role="dialog" aria-modal="true" aria-labelledby="consentTitle">
        <h2 id="consentTitle">Preferências de privacidade</h2>
        <p>Você pode mudar estas escolhas quando quiser pelo link “Preferências de cookies” no rodapé.</p>
        <label class="consent-option">
          <input type="checkbox" checked disabled>
          <span><b>Essenciais (sempre ativos)</b><small>Sessão de login, segurança e o registro destas escolhas.
          Ficam só no seu navegador.</small></span>
        </label>
        <label class="consent-option">
          <input type="checkbox" id="consentExternal" ${(current === null || current === void 0 ? void 0 : current.external) ? "checked" : ""}>
          <span><b>Conteúdo de terceiros</b><small>Fontes do Google Fonts e players do YouTube e do Vimeo nas aulas.
          Esses serviços recebem seu IP e podem usar cookies próprios.</small></span>
        </label>
        <div class="consent-actions">
          <button type="button" class="consent-btn consent-btn--ghost" data-close>Cancelar</button>
          <button type="button" class="consent-btn" data-save>Salvar escolhas</button>
        </div>
      </div>`;
        const close = () => { dialog === null || dialog === void 0 ? void 0 : dialog.remove(); dialog = null; };
        dialog.addEventListener("click", (event) => {
            var _a;
            const target = event.target;
            if (target === dialog || target.closest("[data-close]"))
                close();
            if (target.closest("[data-save]")) {
                save(Boolean((_a = dialog === null || dialog === void 0 ? void 0 : dialog.querySelector("#consentExternal")) === null || _a === void 0 ? void 0 : _a.checked));
                close();
                closeBanner();
            }
        });
        dialog.addEventListener("keydown", (event) => { if (event.key === "Escape")
            close(); });
        document.body.appendChild(dialog);
        (_a = dialog.querySelector("#consentExternal")) === null || _a === void 0 ? void 0 : _a.focus();
    }
    // ---------- rodapé legal ----------
    function legalFooter() {
        if (document.querySelector("[data-legal-links]"))
            return;
        const footer = document.createElement("footer");
        footer.className = "legal-footer";
        footer.setAttribute("data-legal-links", "");
        footer.innerHTML = '<a href="termos.html">Termos de Uso</a><span aria-hidden="true">·</span>'
            + '<a href="privacidade.html">Política de Privacidade</a><span aria-hidden="true">·</span>'
            + '<button type="button" data-consent-open>Preferências de cookies</button>';
        document.body.appendChild(footer);
    }
    // ---------- novo aceite dos Termos (usuário logado) ----------
    async function checkLegalAcceptance() {
        if (typeof AppSession === "undefined" || !AppSession.getUser())
            return;
        if (/(termos|privacidade)\.html$/.test(window.location.pathname))
            return;
        try {
            if (window.sessionStorage.getItem(LEGAL_OK_KEY) === LEGAL_VERSION)
                return;
        }
        catch ( /* segue sem cache */_a) { /* segue sem cache */ }
        let status;
        try {
            status = await AppSession.api("/me/consents");
        }
        catch (_b) {
            return; // sem a migration ou sem rede: não bloqueia o uso
        }
        if (status.accepted) {
            try {
                window.sessionStorage.setItem(LEGAL_OK_KEY, LEGAL_VERSION);
            }
            catch ( /* ignore */_c) { /* ignore */ }
            return;
        }
        const overlay = document.createElement("div");
        overlay.className = "consent-overlay";
        overlay.innerHTML = `
      <div class="consent-dialog" role="dialog" aria-modal="true" aria-labelledby="legalTitle">
        <h2 id="legalTitle">Atualizamos nossos termos</h2>
        <p>Para continuar usando a plataforma, leia e aceite a versão atual dos
        <a href="termos.html" target="_blank" rel="noopener">Termos de Uso</a> e da
        <a href="privacidade.html" target="_blank" rel="noopener">Política de Privacidade</a>.</p>
        <label class="consent-option"><input type="checkbox" id="legalAccept">
          <span>Li e aceito os Termos de Uso e a Política de Privacidade.</span></label>
        <p class="consent-error" id="legalError" role="alert"></p>
        <div class="consent-actions">
          <button type="button" class="consent-btn consent-btn--ghost" data-logout>Sair da conta</button>
          <button type="button" class="consent-btn" data-accept>Aceitar e continuar</button>
        </div>
      </div>`;
        overlay.addEventListener("click", async (event) => {
            const target = event.target;
            if (target.closest("[data-logout]")) {
                AppSession.logout();
                return;
            }
            if (!target.closest("[data-accept]"))
                return;
            const error = overlay.querySelector("#legalError");
            if (!overlay.querySelector("#legalAccept").checked) {
                error.textContent = "Marque a caixa para aceitar.";
                return;
            }
            try {
                await AppSession.api("/me/consents", { method: "POST", json: { version: LEGAL_VERSION, accepted: true, source: "web" } });
                try {
                    window.sessionStorage.setItem(LEGAL_OK_KEY, LEGAL_VERSION);
                }
                catch ( /* ignore */_a) { /* ignore */ }
                overlay.remove();
            }
            catch (requestError) {
                error.textContent = requestError instanceof Error ? requestError.message : "Não foi possível registrar o aceite.";
            }
        });
        document.body.appendChild(overlay);
    }
    function init() {
        applyFonts();
        legalFooter();
        if (!read())
            showBanner();
        document.addEventListener("click", (event) => {
            if (event.target.closest("[data-consent-open]")) {
                event.preventDefault();
                openPreferences();
            }
        });
        void checkLegalAcceptance();
    }
    if (document.readyState === "loading")
        document.addEventListener("DOMContentLoaded", init);
    else
        init();
    return { allowsExternal, allowExternal: () => { save(true); closeBanner(); }, onChange, openPreferences };
})();
