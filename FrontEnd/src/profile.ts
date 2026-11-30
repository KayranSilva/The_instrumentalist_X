// Página "Meu perfil" / perfil público: cartão, publicações, seguir e, no
// próprio perfil, edição dos dados e direitos LGPD (exportar e excluir conta).
(() => {
  "use strict";

  type Profile = { id: string; display_name: string; avatar_url: string | null; role: string };
  type Post = { id: string; body: string; music_url: string | null; music_title: string | null; created_at: string };
  type ProfileResponse = { profile: Profile; posts: Post[]; follower_count: number; following_count: number; is_following: boolean };
  type Account = {
    email: string; pending_email: string | null; display_name: string; avatar_url: string; instrument_slug: string;
  };

  const user = AppSession.requireUser();
  if (!user) return;

  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const esc = AppSession.escapeHtml;
  const requestedId = new URLSearchParams(window.location.search).get("id");
  const profileId = requestedId || user.id || "";
  const isOwnProfile = profileId === user.id;
  const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profileId);

  function formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("pt-BR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function roleName(role: string): string {
    return role === "admin" ? "Administrador" : role === "teacher" ? "Professor" : "Membro";
  }

  function avatar(profile: Profile): string {
    if (profile.avatar_url && /^https:\/\//i.test(profile.avatar_url)) {
      return `<img class="profile-avatar-image" src="${esc(profile.avatar_url)}" alt="" referrerpolicy="no-referrer">`;
    }
    return `<span class="profile-avatar-fallback">${esc(AppSession.initial(profile.display_name))}</span>`;
  }

  function safeLink(url: string): string {
    return /^https?:\/\//i.test(url) ? url : "#";
  }

  function renderPost(post: Post, profile: Profile): string {
    return `<article class="post-card">
      <div class="post-head">
        <span class="avatar">${avatar(profile)}</span>
        <div class="person-meta"><strong>${esc(profile.display_name || "Músico")}</strong><small>${esc(formatDate(post.created_at))}</small></div>
      </div>
      ${post.body ? `<p class="post-body">${esc(post.body)}</p>` : ""}
      ${post.music_url ? `<a class="music-link" href="${esc(safeLink(post.music_url))}" target="_blank" rel="noopener noreferrer"><span class="play">▶</span><span><strong>${esc(post.music_title || "Ouvir música compartilhada")}</strong><small>Abrir link musical ↗</small></span></a>` : ""}
    </article>`;
  }

  function feedback(message: string): void {
    $("profileFeedback").textContent = message;
    $("profileFeedback").hidden = !message;
  }

  async function loadProfile(): Promise<void> {
    if (!validId) {
      $("profileCard").innerHTML = '<div class="empty">Este perfil não foi encontrado.</div>';
      $("profileFeed").innerHTML = "";
      return;
    }
    try {
      const data = await AppSession.api<ProfileResponse>(`/community/profile?id=${encodeURIComponent(profileId)}`);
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

      document.getElementById("editProfile")?.addEventListener("click", () => {
        $("accountSettings").scrollIntoView({ behavior: "smooth", block: "start" });
        $("fieldName").focus({ preventScroll: true });
      });
      document.getElementById("followProfile")?.addEventListener("click", async (event) => {
        const button = event.currentTarget as HTMLButtonElement;
        button.disabled = true;
        try {
          const result = await AppSession.api<{ following: boolean }>("/community/follow", { method: "POST", json: { user_id: profileId } });
          button.classList.toggle("following", result.following);
          button.textContent = result.following ? "Seguindo ✓" : "Seguir +";
          $("followerCount").textContent = String(Number($("followerCount").textContent) + (result.following ? 1 : -1));
        } catch (error) {
          feedback(error instanceof Error ? error.message : "Não foi possível atualizar o seguimento.");
        }
        button.disabled = false;
      });
    } catch (error) {
      $("profileCard").innerHTML = `<div class="empty">${esc(error instanceof Error ? error.message : "Não foi possível carregar este perfil.")}</div>`;
      $("profileFeed").innerHTML = "";
    }
  }

  // ---------- edição dos próprios dados ----------

  function showMessage(formId: string, text: string, ok = false): void {
    const box = document.querySelector<HTMLElement>(`.account-message[data-for="${formId}"]`);
    if (!box) return;
    box.textContent = text;
    box.classList.toggle("success", ok);
    box.hidden = !text;
  }

  function field(form: HTMLFormElement, name: string): HTMLInputElement {
    return form.elements.namedItem(name) as HTMLInputElement;
  }

  /** Envia um formulário: valida local, chama a API e mostra o resultado. */
  function bindForm<T extends { message?: string }>(
    form: HTMLFormElement, path: string, build: () => Record<string, unknown> | string, onSuccess?: (result: T) => void,
  ): void {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
      showMessage(form.id, "");
      const payload = build();
      if (typeof payload === "string") { showMessage(form.id, payload); return; }
      if (button) button.disabled = true;
      try {
        const result = await AppSession.api<T>(path, { method: "POST", json: payload });
        showMessage(form.id, result.message || "Alterações salvas.", true);
        onSuccess?.(result);
      } catch (error) {
        showMessage(form.id, error instanceof Error ? error.message : "Não foi possível salvar.");
        const name = error instanceof AppApiError ? error.field : undefined;
        if (name) (form.elements.namedItem(name) as HTMLInputElement | null)?.focus();
      } finally {
        if (button) button.disabled = false;
      }
    });
  }

  function renderEmail(email: string, pending: string | null): void {
    $("currentEmail").textContent = email || "—";
    $("pendingEmail").textContent = pending ? ` · aguardando confirmação de ${pending}` : "";
    $("pendingEmail").hidden = !pending;
  }

  async function exportData(): Promise<void> {
    const button = $<HTMLButtonElement>("exportData");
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
    } catch (error) {
      showMessage("privacySection", error instanceof Error ? error.message : "Não foi possível gerar o arquivo.");
    }
    button.disabled = false;
  }

  async function setupAccountSettings(): Promise<void> {
    let account: Account;
    let instruments: Array<{ slug: string; name: string }>;
    try {
      [instruments, { account }] = await Promise.all([AppSession.loadInstruments(), AppSession.api<{ account: Account }>("/me/account")]);
    } catch (error) {
      feedback(error instanceof Error ? error.message : "Não foi possível carregar seus dados.");
      return;
    }

    const select = $<HTMLSelectElement>("fieldInstrument");
    select.innerHTML = (account.instrument_slug ? "" : '<option value="">Selecione…</option>')
      + instruments.map((item) => `<option value="${esc(item.slug)}">${esc(item.name)}</option>`).join("");
    select.value = account.instrument_slug || "";
    $<HTMLInputElement>("fieldName").value = account.display_name || user!.name || "";
    $<HTMLInputElement>("fieldAvatar").value = account.avatar_url || "";
    renderEmail(account.email, account.pending_email);
    $("accountSettings").hidden = false;

    const profileForm = $<HTMLFormElement>("profileForm");
    bindForm<{ message?: string; profile?: { display_name?: string } }>(profileForm, "/me/profile", () => {
      const name = $<HTMLInputElement>("fieldName").value.trim().replace(/\s+/g, " ");
      if (name.length < 2) return "Informe seu nome (2 a 80 caracteres).";
      return { display_name: name, avatar_url: $<HTMLInputElement>("fieldAvatar").value.trim(), instrument_slug: select.value };
    }, (result) => {
      const stored = AppSession.getUser();
      if (stored) AppSession.saveUser({ ...stored, name: result.profile?.display_name || stored.name });
      void loadProfile();
    });

    const emailForm = $<HTMLFormElement>("emailForm");
    bindForm<{ message?: string; pending_email?: string }>(emailForm, "/me/email", () => ({
      email: field(emailForm, "email").value.trim(),
      current_password: field(emailForm, "current_password").value,
    }), (result) => {
      renderEmail($("currentEmail").textContent || "", result.pending_email || null);
      emailForm.reset();
    });

    const passwordForm = $<HTMLFormElement>("passwordForm");
    bindForm(passwordForm, "/me/password", () => {
      const next = field(passwordForm, "new_password").value;
      const problem = AppSession.passwordProblem(next);
      if (problem) return problem;
      if (next !== field(passwordForm, "confirm_password").value) return "As senhas não conferem.";
      return { current_password: field(passwordForm, "current_password").value, new_password: next };
    }, () => passwordForm.reset());

    $("exportData").addEventListener("click", () => { void exportData(); });

    const deleteForm = $<HTMLFormElement>("deleteForm");
    bindForm(deleteForm, "/me/delete", () => {
      if (field(deleteForm, "confirmation").value.trim().toUpperCase() !== "EXCLUIR") return "Digite EXCLUIR para confirmar.";
      if (!window.confirm("Tem certeza? Sua conta e todos os seus dados serão apagados de vez.")) return "Exclusão cancelada.";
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
