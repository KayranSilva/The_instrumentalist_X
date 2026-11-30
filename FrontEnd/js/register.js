"use strict";
(() => {
    "use strict";
    const form = document.getElementById("registerForm");
    const nameInput = document.getElementById("name");
    const emailInput = document.getElementById("email");
    const passwordInput = document.getElementById("password");
    const confirmInput = document.getElementById("confirmPassword");
    const optionsContainer = document.getElementById("instrumentOptions");
    const submitButton = document.getElementById("registerSubmit");
    const FIELD_ERRORS = {
        name: "nameError", email: "emailError", password: "passwordError", instrument: "instrumentError", terms: "termsError",
    };
    function error(id, message) {
        const element = document.getElementById(id);
        if (element)
            element.textContent = message;
    }
    function validEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
    function selectedInstrument() {
        var _a;
        return ((_a = document.querySelector('input[name="instrument"]:checked')) === null || _a === void 0 ? void 0 : _a.value) || "";
    }
    async function renderInstruments() {
        if (!optionsContainer)
            return;
        const instruments = (await AppSession.loadInstruments())
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
        optionsContainer.replaceChildren(...instruments.map((item) => {
            const label = document.createElement("label");
            label.className = "instrument-option";
            label.innerHTML = `<input type="radio" name="instrument" value="${AppSession.escapeHtml(item.slug)}" required>`
                + `<span class="instrument-option-icon">${AppSession.instrumentIcon(item.slug, 22)}</span>`
                + `<span class="instrument-option-name">${AppSession.escapeHtml(item.name)}</span>`;
            return label;
        }));
        optionsContainer.addEventListener("change", () => error("instrumentError", ""));
    }
    function showConfirmation(email) {
        var _a;
        (_a = document.getElementById("registerArea")) === null || _a === void 0 ? void 0 : _a.setAttribute("hidden", "");
        const panel = document.getElementById("confirmPanel");
        const target = document.getElementById("confirmEmail");
        if (target)
            target.textContent = email;
        panel === null || panel === void 0 ? void 0 : panel.removeAttribute("hidden");
    }
    form === null || form === void 0 ? void 0 : form.addEventListener("submit", async (event) => {
        var _a, _b;
        event.preventDefault();
        if (!nameInput || !emailInput || !passwordInput || !confirmInput || !submitButton)
            return;
        ["nameError", "emailError", "passwordError", "confirmPasswordError", "instrumentError", "termsError"].forEach((id) => error(id, ""));
        const name = nameInput.value.trim();
        const email = emailInput.value.trim();
        const instrumentSlug = selectedInstrument();
        let valid = true;
        if (name.length < 2) {
            error("nameError", "Informe seu nome.");
            valid = false;
        }
        if (!validEmail(email)) {
            error("emailError", "Digite um e-mail válido.");
            valid = false;
        }
        const passwordProblem = AppSession.passwordProblem(passwordInput.value);
        if (passwordProblem) {
            error("passwordError", passwordProblem);
            valid = false;
        }
        else if (passwordInput.value !== confirmInput.value) {
            error("confirmPasswordError", "As senhas não coincidem.");
            valid = false;
        }
        if (!instrumentSlug) {
            error("instrumentError", "Escolha um instrumento.");
            valid = false;
        }
        const acceptedTerms = Boolean((_a = document.getElementById("acceptTerms")) === null || _a === void 0 ? void 0 : _a.checked);
        const acceptedAge = Boolean((_b = document.getElementById("acceptAge")) === null || _b === void 0 ? void 0 : _b.checked);
        if (!acceptedTerms || !acceptedAge) {
            error("termsError", "Para criar a conta, marque as duas confirmações acima.");
            valid = false;
        }
        if (!valid)
            return;
        submitButton.disabled = true;
        submitButton.textContent = "Criando conta…";
        try {
            const data = await AppSession.api("/register", {
                method: "POST",
                auth: false,
                json: {
                    name, email, password: passwordInput.value, instrument_slug: instrumentSlug,
                    accepted_terms: acceptedTerms && acceptedAge, source: "web",
                    redirect_to: `${AppSession.API_URL}/login.html`,
                },
            });
            if (data.user && !data.requires_confirmation) {
                AppSession.saveUser(data.user, true);
                window.location.replace("home.html");
                return;
            }
            showConfirmation(email);
        }
        catch (requestError) {
            const apiError = requestError instanceof AppApiError ? requestError : null;
            error(FIELD_ERRORS[(apiError === null || apiError === void 0 ? void 0 : apiError.field) || ""] || "passwordError", (apiError === null || apiError === void 0 ? void 0 : apiError.message) || "Não foi possível criar a conta.");
            submitButton.disabled = false;
            submitButton.textContent = "Criar conta";
        }
    });
    if (AppSession.getUser()) {
        window.location.replace("home.html");
        return;
    }
    renderInstruments();
})();
