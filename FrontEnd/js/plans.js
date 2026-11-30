"use strict";
(() => {
    "use strict";
    const stored = AppSession.requireUser();
    if (!stored)
        return;
    const esc = AppSession.escapeHtml;
    const $ = (id) => document.getElementById(id);
    const sleep = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });
    const PERIOD_UNIT = { monthly: "mês", quarterly: "trimestre", semiannual: "semestre", annual: "ano" };
    const PERIOD_LABEL = { monthly: "Mensal", quarterly: "Trimestral", semiannual: "Semestral", annual: "Anual" };
    const SUBSCRIPTION_STATUS = { active: "Ativa", pending: "Pendente", failed: "Recusada", canceled: "Cancelada", expired: "Expirada" };
    const PAYMENT_STATUS = { approved: "Aprovado", rejected: "Recusado", pending: "Pendente", canceled: "Cancelado", expired: "Expirado", refunded: "Estornado", charged_back: "Contestado" };
    const METHOD_LABEL = { pix: "Pix", credit_card: "Cartão de crédito", debit_card: "Cartão de débito", account_money: "Saldo Mercado Pago", free: "Gratuito" };
    const RESULT_TITLE = { approved: "Pagamento aprovado", rejected: "Pagamento recusado", pending: "Pagamento pendente", canceled: "Pagamento cancelado", expired: "Pagamento expirado", refunded: "Pagamento estornado", charged_back: "Pagamento contestado" };
    const RESULT_NOTE = {
        approved: "Sua assinatura está ativa. A renovação é manual; não haverá cobrança automática.",
        rejected: "Nenhuma assinatura foi ativada. Você pode tentar novamente.",
        pending: "A assinatura será ativada somente após confirmação do provedor.",
        canceled: "Nenhuma assinatura foi ativada.", expired: "A cobrança expirou. Gere uma nova cobrança para tentar novamente.",
        refunded: "O provedor informou estorno do pagamento.", charged_back: "O provedor informou contestação do pagamento.",
    };
    const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
    let plans = [];
    let subscriptions = [];
    let payments = [];
    let selectedPlan = null;
    let currentPayment = null;
    let currentMethod = "pix";
    let step = "method";
    let processing = false;
    let pollTimer = 0;
    let pixTimer = 0;
    let pixDeadline = 0;
    let lastFocused = null;
    let cancelTarget = null;
    let canceling = false;
    let cancelFocus = null;
    // ---------- Utilitários ----------
    let toastTimer = 0;
    function toast(message, kind = "info") {
        const element = $("toast");
        element.textContent = message;
        element.className = `toast toast--${kind}`;
        element.hidden = false;
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => { element.hidden = true; }, 4200);
    }
    function errorMessage(error, fallback) {
        return error instanceof Error ? error.message : fallback;
    }
    function formatDate(value) {
        if (!value)
            return "—";
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
    }
    function formatDateTime(value) {
        if (!value)
            return "—";
        const date = new Date(value);
        return Number.isNaN(date.getTime())
            ? "—"
            : date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    }
    function pill(status, labels) {
        const tone = status === "active" || status === "approved" ? "ok"
            : status === "pending" ? "warn"
                : status === "failed" || status === "rejected" ? "bad" : "neutral";
        return `<span class="status-pill status-pill--${tone}">${esc(labels[status] || status)}</span>`;
    }
    function hasActiveSubscription(planId) {
        return subscriptions.some((item) => item.plan_id === planId && item.status === "active");
    }
    // ---------- Cabeçalho ----------
    function renderUser(name, email, role) {
        $("userName").textContent = name.split(/\s+/)[0] || name;
        $("userAvatar").textContent = AppSession.initial(name);
        $("menuName").textContent = name;
        $("menuEmail").textContent = email;
        const staff = role === "admin" || role === "teacher";
        $("navAdmin").toggleAttribute("hidden", !staff);
        $("menuAdmin").toggleAttribute("hidden", !staff);
    }
    // ---------- Planos ----------
    function renderPlans() {
        const grid = $("planGrid");
        if (!plans.length) {
            grid.innerHTML = '<p class="history-empty">Nenhum plano disponível no momento. Volte em breve!</p>';
            return;
        }
        grid.innerHTML = plans.map((plan) => {
            const free = plan.price === 0;
            const price = free
                ? '<b>Grátis</b>'
                : `<b>${esc(money.format(plan.price))}</b><span>/${esc(PERIOD_UNIT[plan.billing_period] || "período")}</span>`;
            const features = plan.features.length
                ? `<ul class="plan-features">${plan.features.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`
                : "";
            const active = hasActiveSubscription(plan.id);
            return `<article class="plan-card${plan.is_featured ? " plan-card--featured" : ""}">`
                + (plan.is_featured ? '<span class="plan-ribbon">Destaque</span>' : "")
                + `<h3>${esc(plan.name)}</h3>`
                + (plan.description ? `<p class="plan-description">${esc(plan.description)}</p>` : "")
                + `<p class="plan-price">${price}</p>`
                + `<p class="plan-validity">Vigência de ${plan.duration_days} ${plan.duration_days === 1 ? "dia" : "dias"}</p>`
                + features
                + (active ? '<span class="plan-current">Você já tem este plano ativo</span>' : "")
                + `<button class="btn-primary" type="button" data-plan="${esc(plan.id)}">${active ? "Renovar" : "Contratar"}</button>`
                + `</article>`;
        }).join("");
    }
    // ---------- Assinaturas e pagamentos ----------
    function renderSubscriptions() {
        const list = $("subscriptionList");
        if (!subscriptions.length) {
            list.innerHTML = '<p class="history-empty">Você ainda não contratou nenhum plano.</p>';
            return;
        }
        list.innerHTML = subscriptions.map((item) => {
            const validity = item.start_date && item.end_date
                ? `${formatDate(item.start_date)} até ${formatDate(item.end_date)}`
                : "Sem vigência";
            return `<article class="history-row">`
                + `<div><h3>${esc(item.plan_name_snapshot)}</h3>`
                + `<p>${esc(PERIOD_LABEL[item.billing_period_snapshot] || item.billing_period_snapshot)} · ${esc(validity)}</p></div>`
                + `<div class="history-side"><b>${esc(money.format(Number(item.amount_snapshot)))}</b>${pill(item.status, SUBSCRIPTION_STATUS)}`
                + (item.status === "active" || item.status === "pending"
                    ? `<button class="row-action" type="button" data-cancel-sub="${esc(item.id)}">Cancelar assinatura</button>`
                    : "")
                + `</div></article>`;
        }).join("");
    }
    function renderPayments() {
        const list = $("paymentList");
        if (!payments.length) {
            list.innerHTML = '<p class="history-empty">Nenhum pagamento ainda.</p>';
            return;
        }
        list.innerHTML = payments.map((item) => `<article class="history-row">`
            + `<div><h3>${esc(item.plan_name)}</h3>`
            + `<p>${esc(METHOD_LABEL[item.payment_method] || item.payment_method)} · ${esc(formatDateTime(item.created_at))}</p></div>`
            + `<div class="history-side"><b>${esc(money.format(Number(item.amount)))}</b>${pill(item.status, PAYMENT_STATUS)}</div>`
            + `</article>`).join("");
    }
    async function loadPlans() {
        try {
            const data = await AppSession.api("/plans");
            plans = (data.plans || []).map((plan) => (Object.assign(Object.assign({}, plan), { features: Array.isArray(plan.features) ? plan.features : [] })));
            renderPlans();
        }
        catch (error) {
            $("planGrid").innerHTML = `<p class="history-empty">${esc(errorMessage(error, "Não foi possível carregar os planos."))}</p>`;
        }
    }
    async function loadAccount() {
        await Promise.all([
            (async () => {
                try {
                    subscriptions = (await AppSession.api("/my/subscriptions")).subscriptions || [];
                    renderSubscriptions();
                }
                catch (error) {
                    $("subscriptionList").innerHTML = `<p class="history-empty">${esc(errorMessage(error, "Não foi possível carregar suas assinaturas."))}</p>`;
                }
            })(),
            (async () => {
                try {
                    payments = (await AppSession.api("/my/payments")).payments || [];
                    renderPayments();
                }
                catch (error) {
                    $("paymentList").innerHTML = `<p class="history-empty">${esc(errorMessage(error, "Não foi possível carregar seus pagamentos."))}</p>`;
                }
            })(),
        ]);
        if (plans.length)
            renderPlans();
    }
    // ---------- Etapas do pagamento ----------
    function showStep(next) {
        step = next;
        const sections = {
            method: $("stepMethod"), free: $("stepFree"), card: $("cardForm"),
            pix: $("stepPix"), processing: $("stepProcessing"), result: $("checkoutResult"),
        };
        Object.keys(sections).forEach((key) => { sections[key].hidden = key !== next; });
        const level = next === "method" || next === "free" ? 1 : next === "card" || next === "pix" ? 2 : 3;
        $("checkoutStepper").querySelectorAll("li").forEach((item, index) => {
            item.classList.toggle("is-current", index + 1 === level);
            item.classList.toggle("is-done", index + 1 < level || (next === "result" && index + 1 === level));
        });
        $("checkoutStepper").hidden = next === "free";
        if (next !== "pix")
            stopPixTimer();
    }
    function openCheckout(plan) {
        var _a;
        stopPaymentTimers();
        currentPayment = null;
        selectedPlan = plan;
        processing = false;
        lastFocused = lastFocused || document.activeElement;
        $("checkoutTitle").textContent = plan.name;
        $("checkoutSummary").textContent = plan.price === 0
            ? `Plano gratuito · vigência de ${plan.duration_days} dias`
            : `${money.format(plan.price)} / ${PERIOD_UNIT[plan.billing_period] || "período"} · vigência de ${plan.duration_days} dias`;
        ["cardError", "pixError", "freeError"].forEach((id) => { $(id).textContent = ""; });
        const pix = document.querySelector('input[name="method"][value="pix"]');
        if (pix)
            pix.checked = true;
        $("cardSubmit").textContent = "Continuar para o pagamento seguro";
        $("checkoutOverlay").hidden = false;
        document.body.classList.add("no-scroll");
        if (plan.price === 0) {
            showStep("free");
            $("freeConfirm").focus();
        }
        else {
            showStep("method");
            (_a = document.querySelector('input[name="method"]:checked')) === null || _a === void 0 ? void 0 : _a.focus();
        }
    }
    function closeCheckout() {
        const overlay = $("checkoutOverlay");
        if (overlay.hidden || processing)
            return;
        overlay.hidden = true;
        stopPaymentTimers();
        selectedPlan = null;
        document.body.classList.remove("no-scroll");
        if (lastFocused instanceof HTMLElement)
            lastFocused.focus();
        lastFocused = null;
    }
    function renderProcessing(labels, current) {
        $("processingList").innerHTML = labels.map((label, index) => {
            const state = index < current ? "is-done" : index === current ? "is-active" : "";
            return `<li class="${state}">${esc(label)}</li>`;
        }).join("");
    }
    function showResult(purchase) {
        const status = purchase.payment_status;
        $("resultTitle").textContent = RESULT_TITLE[status] || "Situação do pagamento";
        $("resultIcon").className = `result-icon result-icon--${status === "approved" ? "ok" : status === "pending" ? "warn" : "bad"}`;
        $("resultIcon").textContent = status === "approved" ? "✓" : status === "pending" ? "…" : "×";
        const method = purchase.payment_method || currentMethod;
        const rows = [
            ["Plano", purchase.plan_name], ["Valor", money.format(Number(purchase.amount))],
            ["Forma de pagamento", METHOD_LABEL[method] || method],
            ["Situação da assinatura", SUBSCRIPTION_STATUS[purchase.subscription_status] || purchase.subscription_status],
        ];
        if (purchase.start_date && purchase.end_date)
            rows.push(["Vigência", `${formatDate(purchase.start_date)} até ${formatDate(purchase.end_date)}`]);
        $("resultList").innerHTML = rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("");
        $("resultReason").hidden = true;
        $("resultNote").textContent = RESULT_NOTE[status] || "";
        $("resultRetry").hidden = status === "approved";
        showStep("result");
        $("resultDone").focus();
    }
    function stopPixTimer() { window.clearInterval(pixTimer); pixTimer = 0; }
    function setPixExpiry(value) {
        pixDeadline = value ? new Date(value).getTime() : Date.now() + 30 * 60 * 1000;
        const tick = () => {
            const left = Math.max(0, pixDeadline - Date.now());
            const minutes = String(Math.floor(left / 60000)).padStart(2, "0");
            const seconds = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
            $("pixTimer").textContent = left ? `Expira em ${minutes}:${seconds}` : "Código expirado";
            if (!left) {
                window.clearInterval(pixTimer);
                pixTimer = 0;
                $("pixExpired").hidden = false;
                $("pixPay").hidden = true;
                $("pixRenew").hidden = false;
            }
        };
        window.clearInterval(pixTimer);
        tick();
        pixTimer = window.setInterval(tick, 1000);
    }
    function showPix(payment) {
        currentPayment = payment;
        $("pixCode").value = payment.pix_copia_e_cola || "";
        const holder = $("pixQr");
        holder.replaceChildren();
        if (payment.qr_code_base64 && /^[A-Za-z0-9+/=]+$/.test(payment.qr_code_base64)) {
            const image = document.createElement("img");
            image.alt = "QR Code Pix para pagar";
            image.src = `data:image/png;base64,${payment.qr_code_base64}`;
            image.style.width = "100%";
            image.style.height = "100%";
            image.style.objectFit = "contain";
            holder.appendChild(image);
        }
        $("pixAmount").textContent = selectedPlan ? money.format(selectedPlan.price) : "";
        $("pixExpired").hidden = !payment.pix_copia_e_cola;
        $("pixExpired").textContent = payment.pix_copia_e_cola ? "Este código expirou. Gere um novo para continuar." : "Aguardando a resposta do Banco do Brasil…";
        $("pixError").textContent = "";
        $("pixPay").hidden = false;
        $("pixRenew").hidden = true;
        if (payment.pix_copia_e_cola)
            setPixExpiry(payment.expires_at);
        showStep("pix");
        pollPayment(payment.payment_id);
    }
    function stopPaymentTimers() { window.clearInterval(pollTimer); window.clearInterval(pixTimer); pollTimer = 0; pixTimer = 0; }
    async function checkPayment(paymentId, quiet = false) {
        try {
            const result = await AppSession.api(`/payments/${encodeURIComponent(paymentId)}`);
            if (result.purchase.payment_status !== "pending") {
                stopPaymentTimers();
                processing = false;
                showResult(result.purchase);
                await loadAccount();
            }
            else if (!quiet) {
                $("pixError").textContent = "O provedor ainda não confirmou o pagamento. A tela continuará verificando.";
            }
        }
        catch (error) {
            if (!quiet)
                $("pixError").textContent = errorMessage(error, "Não foi possível consultar o pagamento.");
        }
    }
    function pollPayment(paymentId) {
        window.clearInterval(pollTimer);
        pollTimer = window.setInterval(() => { void checkPayment(paymentId, true); }, 5000);
    }
    async function createPayment(method) {
        const plan = selectedPlan;
        if (!plan || processing)
            return;
        currentMethod = method;
        processing = true;
        showStep("processing");
        renderProcessing(method === "pix" ? ["Criando cobrança Pix", "Gerando o QR Code", "Aguardando pagamento"] : ["Preparando checkout seguro", "Abrindo o provedor", "Aguardando retorno"], 0);
        try {
            const response = await AppSession.api("/plans/purchase", { method: "POST", json: { plan_id: plan.id, payment_method: method } });
            currentPayment = response.payment;
            processing = false;
            if (method === "pix") {
                showPix(response.payment);
                return;
            }
            if (!response.payment.checkout_url)
                throw new Error("O Mercado Pago não retornou o endereço do checkout.");
            window.location.assign(response.payment.checkout_url);
        }
        catch (error) {
            processing = false;
            showStep(method === "pix" ? "pix" : "card");
            $(method === "pix" ? "pixError" : "cardError").textContent = errorMessage(error, "Não foi possível iniciar o pagamento.");
        }
    }
    async function completeFreePlan() {
        const plan = selectedPlan;
        if (!plan || processing)
            return;
        processing = true;
        try {
            const response = await AppSession.api("/plans/purchase", { method: "POST", json: { plan_id: plan.id, payment_method: "free" } });
            processing = false;
            currentMethod = "free";
            showResult(response.purchase);
            await loadAccount();
        }
        catch (error) {
            processing = false;
            $("freeError").textContent = errorMessage(error, "Não foi possível ativar o plano.");
        }
    }
    // ---------- Ações do diálogo ----------
    $("methodContinue").addEventListener("click", () => {
        var _a;
        const selected = (_a = document.querySelector('input[name="method"]:checked')) === null || _a === void 0 ? void 0 : _a.value;
        if (!selected)
            return;
        if (selected === "pix") {
            void createPayment("pix");
            return;
        }
        currentMethod = selected;
        showStep("card");
        $("cardDescription").textContent = selected === "credit_card"
            ? "Você será levado ao checkout seguro do Mercado Pago, configurado para cartão de crédito. Algumas opções de saldo da carteira podem continuar disponíveis por regra do provedor."
            : "Você será levado ao checkout seguro do Mercado Pago, configurado para cartão de débito. Algumas opções de saldo da carteira podem continuar disponíveis por regra do provedor.";
        $("cardSubmit").textContent = selected === "credit_card" ? "Continuar para crédito" : "Continuar para débito";
        $("cardSubmit").focus();
    });
    $("cardBack").addEventListener("click", () => showStep("method"));
    $("pixBack").addEventListener("click", () => showStep("method"));
    $("cardSubmit").addEventListener("click", () => { void createPayment(currentMethod); });
    $("pixPay").addEventListener("click", () => { if (currentPayment)
        void checkPayment(currentPayment.payment_id); });
    $("pixRenew").addEventListener("click", () => { void createPayment("pix"); });
    $("freeConfirm").addEventListener("click", () => { void completeFreePlan(); });
    $("pixCopy").addEventListener("click", async () => {
        const input = $("pixCode");
        try {
            await navigator.clipboard.writeText(input.value);
            $("pixCopy").textContent = "Copiado!";
        }
        catch (_a) {
            input.select();
            toast("Selecionei o código para você copiar.");
        }
    });
    $("resultRetry").addEventListener("click", () => { if (selectedPlan)
        openCheckout(selectedPlan); });
    $("planGrid").addEventListener("click", (event) => {
        const button = event.target.closest("[data-plan]");
        if (!button)
            return;
        const plan = plans.find((item) => item.id === button.dataset.plan);
        if (plan)
            openCheckout(plan);
    });
    $("checkoutOverlay").addEventListener("click", (event) => {
        const target = event.target;
        if (target === $("checkoutOverlay") || target.closest("[data-close]"))
            closeCheckout();
    });
    async function checkReturnedPayment() {
        const params = new URLSearchParams(window.location.search);
        const paymentId = params.get("payment_id");
        if (!paymentId)
            return;
        window.history.replaceState({}, "", window.location.pathname);
        $("checkoutOverlay").hidden = false;
        document.body.classList.add("no-scroll");
        showStep("processing");
        try {
            const result = await AppSession.api(`/payments/${encodeURIComponent(paymentId)}`);
            selectedPlan = plans.find((plan) => plan.id === result.purchase.plan_id) || {
                id: result.purchase.plan_id || "", name: result.purchase.plan_name, description: "", price: Number(result.purchase.amount),
                billing_period: "monthly", duration_days: 30, features: [], is_featured: false,
            };
            currentPayment = result.payment;
            currentMethod = (result.purchase.payment_method || "credit_card");
            $("checkoutTitle").textContent = result.purchase.plan_name;
            $("checkoutSummary").textContent = money.format(Number(result.purchase.amount));
            showResult(result.purchase);
            await loadAccount();
            if (result.purchase.payment_status === "pending")
                pollPayment(paymentId);
        }
        catch (error) {
            showStep("result");
            $("resultTitle").textContent = "Pagamento ainda não confirmado";
            $("resultNote").textContent = errorMessage(error, "Volte para Planos e confira o histórico de pagamentos.");
        }
    }
    // ---------- Cancelar assinatura ----------
    function openCancel(subscription) {
        cancelTarget = subscription;
        cancelFocus = document.activeElement;
        const pending = subscription.status === "pending";
        $("cancelSummary").textContent = `${subscription.plan_name_snapshot} · ${money.format(Number(subscription.amount_snapshot))}`;
        $("cancelText").textContent = pending
            ? "A assinatura pendente será cancelada. Se o pagamento for feito depois, a confirmação do provedor ainda poderá ser recebida."
            : "A assinatura será encerrada agora e a vigência termina hoje. Não há reembolso do pagamento já feito. Suas aulas continuam liberadas.";
        $("cancelError").textContent = "";
        $("cancelOverlay").hidden = false;
        document.body.classList.add("no-scroll");
        $("cancelKeep").focus();
    }
    function closeCancel() {
        if ($("cancelOverlay").hidden || canceling)
            return;
        $("cancelOverlay").hidden = true;
        cancelTarget = null;
        if ($("checkoutOverlay").hidden)
            document.body.classList.remove("no-scroll");
        if (cancelFocus instanceof HTMLElement)
            cancelFocus.focus();
        cancelFocus = null;
    }
    $("subscriptionList").addEventListener("click", (event) => {
        const button = event.target.closest("[data-cancel-sub]");
        if (!button)
            return;
        const subscription = subscriptions.find((item) => item.id === button.dataset.cancelSub);
        if (subscription)
            openCancel(subscription);
    });
    $("cancelConfirm").addEventListener("click", async () => {
        const target = cancelTarget;
        if (!target || canceling)
            return;
        const button = $("cancelConfirm");
        canceling = true;
        button.disabled = true;
        $("cancelError").textContent = "";
        try {
            await AppSession.api("/my/subscriptions/cancel", { method: "POST", json: { subscription_id: target.id } });
            canceling = false;
            closeCancel();
            toast("Assinatura cancelada.", "success");
            await loadAccount();
        }
        catch (error) {
            $("cancelError").textContent = errorMessage(error, "Não foi possível cancelar a assinatura.");
        }
        finally {
            canceling = false;
            button.disabled = false;
        }
    });
    $("cancelKeep").addEventListener("click", closeCancel);
    $("cancelClose").addEventListener("click", closeCancel);
    $("cancelOverlay").addEventListener("click", (event) => {
        if (event.target === $("cancelOverlay"))
            closeCancel();
    });
    // ---------- Menu e navegação ----------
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
    $("navLinks").addEventListener("click", (event) => {
        if (event.target.closest("a")) {
            $("navLinks").classList.remove("is-open");
            $("navToggle").setAttribute("aria-expanded", "false");
        }
    });
    $("logoutButton").addEventListener("click", () => { AppSession.logout(); });
    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape")
            return;
        closeUserMenu();
        if (!$("cancelOverlay").hidden) {
            closeCancel();
            return;
        }
        closeCheckout();
    });
    // ---------- Início ----------
    async function init() {
        $("footerCopy").textContent = `© ${new Date().getFullYear()} The Instrumentalist`;
        renderUser(stored.name || "", stored.email || "", stored.role || "student");
        // O papel salvo no navegador pode estar desatualizado: confirma no servidor.
        AppSession.api("/me")
            .then((data) => {
            const me = Object.assign(Object.assign({}, stored), data.user);
            AppSession.saveUser(me);
            renderUser(me.name || "", me.email || "", me.role || "student");
        })
            .catch(() => undefined);
        await loadPlans();
        await loadAccount();
        await checkReturnedPayment();
    }
    init();
})();
