"use strict";
// Página "Meu perfil" / perfil público: cartão, publicações, seguir e, no
// próprio perfil, edição dos dados e direitos LGPD (exportar e excluir conta).
(() => {
    "use strict";
    const user = AppSession.requireUser();
    if (!user)
        return;
    const $ = (id) => document.getElementById(id);
    const esc = AppSession.escapeHtml;
    const requestedId = new URLSearchParams(window.location.search).get("id");
    const profileId = requestedId || user.id || "";
    const isOwnProfile = profileId === user.id;
    const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profileId);
    function formatDate(value) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("pt-BR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
    }
    function roleName(role) {
        return role === "admin" ? "Administrador" : role === "teacher" ? "Professor" : "Membro";
    }
    function avatar(profile) {
        if (profile.avatar_url && /^https:\/\//i.test(profile.avatar_url)) {
            return `<img class="profile-avatar-image" src="${esc(profile.avatar_url)}" alt="" referrerpolicy="no-referrer">`;
        }
        return `<span class="profile-avatar-fallback">${esc(AppSession.initial(profile.display_name))}</span>`;
    }
    function safeLink(url) {
        return /^https?:\/\//i.test(url) ? url : "#";
    }
    function renderPost(post, profile) {
        return `<article class="post-card">
      <div class="post-head">
        <span class="avatar">${avatar(profile)}</span>
        <div class="person-meta"><strong>${esc(profile.display_name || "Músico")}</strong><small>${esc(formatDate(post.created_at))}</small></div>
      </div>
      ${post.body ? `<p class="post-body">${esc(post.body)}</p>` : ""}
      ${post.music_url ? `<a class="music-link" href="${esc(safeLink(post.music_url))}" target="_blank" rel="noopener noreferrer"><span class="play">▶</span><span><strong>${esc(post.music_title || "Ouvir música compartilhada")}</strong><small>Abrir link musical ↗</small></span></a>` : ""}
    </article>`;
    }
    function feedback(message) {
        $("profileFeedback").textContent = message;
        $("profileFeedback").hidden = !message;
    }
    async function loadProfile() {
        var _a, _b;
        if (!validId) {
            $("profileCard").innerHTML = '<div class="empty">Este perfil não foi encontrado.</div>';
            $("profileFeed").innerHTML = "";
            return;
        }
        try {
            const data = await AppSession.api(`/community/profile?id=${encodeURIComponent(profileId)}`);
            const profile = data.profile;
            const name = profile.display_name || "Músico";
            const action = isOwnProfile
                ? '<span class="profile-owner-tag">Este é o seu perfil</span><button id="editProfile" class="profile-edit-btn" type="button">Editar informações ✎</button>'
                : `<button id="followProfile" class="follow-btn ${data.is_following ? "following" : ""}" type="button">${data.is_following ? "Seguindo ✓" : "Seguir +"}</button>`;
            $("profileCard").innerHTML = `<div class="profile-identity">
        <span class="profile-avatar">${avatar(profile)}</span>
        <div class="profile-copy"><span class="eyebrow">PERFIL MUSICAL</span><h1>${esc(name)}</h1><span class="role-pill">${esc(roleName(profile.role))}</span></div>
        ${action}
      </div>
      <div class="profile-stats"><div><strong>${data.posts.length}</strong><span>publicações</span></div><div><strong id="followerCount">${data.follower_count}</strong><span>seguidores</span></div><div><strong>${data.following_count}</strong><span>seguindo</span></div></div>`;
            $("profileFeedTitle").textContent = isOwnProfile ? "Minhas publicações" : `Publicações de ${name}`;
            $("profileFeed").innerHTML = data.posts.length
                ? data.posts.map((post) => renderPost(post, profile)).join("")
                : '<div class="empty">Ainda não há publicações por aqui. ♫</div>';
            (_a = document.getElementById("editProfile")) === null || _a === void 0 ? void 0 : _a.addEventListener("click", () => {
                $("accountSettings").scrollIntoView({ behavior: "smooth", block: "start" });
                $("fieldName").focus({ preventScroll: true });
            });
            (_b = document.getElementById("followProfile")) === null || _b === void 0 ? void 0 : _b.addEventListener("click", async (event) => {
                const button = event.currentTarget;
                button.disabled = true;
                try {
                    const result = await AppSession.api("/community/follow", { method: "POST", json: { user_id: profileId } });
                    button.classList.toggle("following", result.following);
                    button.textContent = result.following ? "Seguindo ✓" : "Seguir +";
                    $("followerCount").textContent = String(Number($("followerCount").textContent) + (result.following ? 1 : -1));
                }
                catch (error) {
                    feedback(error instanceof Error ? error.message : "Não foi possível atualizar o seguimento.");
                }
                button.disabled = false;
            });
        }
        catch (error) {
            $("profileCard").innerHTML = `<div class="empty">${esc(error instanceof Error ? error.message : "Não foi possível carregar este perfil.")}</div>`;
            $("profileFeed").innerHTML = "";
        }
    }
    // ---------- edição dos próprios dados ----------
    function showMessage(formId, text, ok = false) {
        const box = document.querySelector(`.account-message[data-for="${formId}"]`);
        if (!box)
            return;
        box.textContent = text;
        box.classList.toggle("success", ok);
        box.hidden = !text;
    }
    function field(form, name) {
        return form.elements.namedItem(name);
    }
    /** Envia um formulário: valida local, chama a API e mostra o resultado. */
    function bindForm(form, path, build, onSuccess) {
        form.addEventListener("submit", async (event) => {
            var _a;
            event.preventDefault();
            const button = form.querySelector('button[type="submit"]');
            showMessage(form.id, "");
            const payload = build();
            if (typeof payload === "string") {
                showMessage(form.id, payload);
                return;
            }
            if (button)
                button.disabled = true;
            try {
                const result = await AppSession.api(path, { method: "POST", json: payload });
                showMessage(form.id, result.message || "Alterações salvas.", true);
                onSuccess === null || onSuccess === void 0 ? void 0 : onSuccess(result);
            }
            catch (error) {
                showMessage(form.id, error instanceof Error ? error.message : "Não foi possível salvar.");
                const name = error instanceof AppApiError ? error.field : undefined;
                if (name)
                    (_a = form.elements.namedItem(name)) === null || _a === void 0 ? void 0 : _a.focus();
            }
            finally {
                if (button)
                    button.disabled = false;
            }
        });
    }
    function renderEmail(email, pending) {
        $("currentEmail").textContent = email || "—";
        $("pendingEmail").textContent = pending ? ` · aguardando confirmação de ${pending}` : "";
        $("pendingEmail").hidden = !pending;
    }
    async function exportData() {
        const button = $("exportData");
        button.disabled = true;
        showMessage("privacySection", "");
        try {
            const data = await AppSession.api("/me/export");
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = `meus-dados-the-instrumentalist-${new Date().toISOString().slice(0, 10)}.json`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            showMessage("privacySection", "Arquivo gerado. Guarde-o em local seguro: ele contém seus dados pessoais.", true);
        }
        catch (error) {
            showMessage("privacySection", error instanceof Error ? error.message : "Não foi possível gerar o arquivo.");
        }
        button.disabled = false;
    }
    async function setupAccountSettings() {
        let account;
        let instruments;
        try {
            [instruments, { account }] = await Promise.all([AppSession.loadInstruments(), AppSession.api("/me/account")]);
        }
        catch (error) {
            feedback(error instanceof Error ? error.message : "Não foi possível carregar seus dados.");
            return;
        }
        const select = $("fieldInstrument");
        select.innerHTML = (account.instrument_slug ? "" : '<option value="">Selecione…</option>')
            + instruments.map((item) => `<option value="${esc(item.slug)}">${esc(item.name)}</option>`).join("");
        select.value = account.instrument_slug || "";
        $("fieldName").value = account.display_name || user.name || "";
        $("fieldAvatar").value = account.avatar_url || "";
        renderEmail(account.email, account.pending_email);
        $("accountSettings").hidden = false;
        const profileForm = $("profileForm");
        bindForm(profileForm, "/me/profile", () => {
            const name = $("fieldName").value.trim().replace(/\s+/g, " ");
            if (name.length < 2)
                return "Informe seu nome (2 a 80 caracteres).";
            return { display_name: name, avatar_url: $("fieldAvatar").value.trim(), instrument_slug: select.value };
        }, (result) => {
            var _a;
            const stored = AppSession.getUser();
            if (stored)
                AppSession.saveUser(Object.assign(Object.assign({}, stored), { name: ((_a = result.profile) === null || _a === void 0 ? void 0 : _a.display_name) || stored.name }));
            void loadProfile();
        });
        const emailForm = $("emailForm");
        bindForm(emailForm, "/me/email", () => ({
            email: field(emailForm, "email").value.trim(),
            current_password: field(emailForm, "current_password").value,
        }), (result) => {
            renderEmail($("currentEmail").textContent || "", result.pending_email || null);
            emailForm.reset();
        });
        const passwordForm = $("passwordForm");
        bindForm(passwordForm, "/me/password", () => {
            const next = field(passwordForm, "new_password").value;
            const problem = AppSession.passwordProblem(next);
            if (problem)
                return problem;
            if (next !== field(passwordForm, "confirm_password").value)
                return "As senhas não conferem.";
            return { current_password: field(passwordForm, "current_password").value, new_password: next };
        }, () => passwordForm.reset());
        $("exportData").addEventListener("click", () => { void exportData(); });
        const deleteForm = $("deleteForm");
        bindForm(deleteForm, "/me/delete", () => {
            if (field(deleteForm, "confirmation").value.trim().toUpperCase() !== "EXCLUIR")
                return "Digite EXCLUIR para confirmar.";
            if (!window.confirm("Tem certeza? Sua conta e todos os seus dados serão apagados de vez."))
                return "Exclusão cancelada.";
            return { current_password: field(deleteForm, "current_password").value, confirmation: "EXCLUIR" };
        }, () => {
            AppSession.clear();
            window.setTimeout(() => window.location.replace("index.html"), 1500);
        });
    }
    $("logout").addEventListener("click", () => { void AppSession.logout(); });
    void loadProfile();
    if (isOwnProfile) {
        $("privacySection").hidden = false;
        void setupAccountSettings();
    }
})();
