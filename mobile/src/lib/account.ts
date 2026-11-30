// Edição dos próprios dados (mesmas regras de /me/profile, /me/email e
// /me/password do backend). O banco só deixa o usuário alterar nome e foto
// da própria linha em profiles; papel e XP ficam travados.
import { setPrimaryInstrument } from "./content";
import { friendlyError } from "./errors";
import { passwordProblem } from "./legal";
import { SUPABASE_URL, supabase } from "./supabase";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_AVATAR_URL = 500;

export type Account = {
  id: string;
  email: string;
  pendingEmail: string | null;
  displayName: string;
  avatarUrl: string;
  instrumentSlug: string;
};

export class FieldError extends Error {
  field: string;

  constructor(field: string, message: string) {
    super(message);
    this.field = field;
  }
}

export async function fetchAccount(): Promise<Account> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error("Sessão expirada. Faça login novamente.");
  const user = auth.user;
  const [profile, instrument] = await Promise.all([
    supabase.from("profiles").select("display_name,avatar_url").eq("id", user.id).maybeSingle(),
    supabase.from("profile_instruments").select("instruments(slug)").eq("profile_id", user.id).eq("is_primary", true).maybeSingle(),
  ]);
  if (profile.error) throw new Error(profile.error.message);
  const slug = (instrument.data?.instruments as unknown as { slug: string } | null)?.slug || "";
  return {
    id: user.id,
    email: (user.email || "").toLowerCase(),
    pendingEmail: (user.new_email || "").toLowerCase() || null,
    displayName: profile.data?.display_name || "",
    avatarUrl: profile.data?.avatar_url || "",
    instrumentSlug: slug,
  };
}

export async function updateProfile(
  account: Account, input: { displayName: string; avatarUrl: string; instrumentSlug: string },
): Promise<void> {
  const name = input.displayName.split(/\s+/).filter(Boolean).join(" ");
  if (name.length < 2 || name.length > 80) throw new FieldError("displayName", "Informe seu nome (2 a 80 caracteres).");
  const avatar = input.avatarUrl.trim();
  if (avatar.length > MAX_AVATAR_URL) throw new FieldError("avatarUrl", `O link da foto pode ter no máximo ${MAX_AVATAR_URL} caracteres.`);
  if (avatar && !/^https:\/\/[^\s/]+/i.test(avatar)) throw new FieldError("avatarUrl", "Use um link de imagem que comece com https://.");

  const { data, error } = await supabase.from("profiles")
    .update({ display_name: name, avatar_url: avatar || null }).eq("id", account.id).select("id");
  if (error) throw new Error(friendlyError(error));
  if (!data?.length) throw new Error("Perfil não encontrado.");
  if (input.instrumentSlug && input.instrumentSlug !== account.instrumentSlug) {
    await setPrimaryInstrument(account.id, input.instrumentSlug);
  }
}

/** Confere a senha atual sem mexer na sessão do app. */
async function checkPassword(email: string, password: string): Promise<void> {
  if (!password) throw new FieldError("currentPassword", "Informe sua senha atual.");
  let response: Response;
  try {
    response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "", "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new Error("Não foi possível conectar ao servidor. Verifique sua internet.");
  }
  if (response.status === 400 || response.status === 401) throw new FieldError("currentPassword", "Senha atual incorreta.");
  if (!response.ok) throw new Error("Não foi possível confirmar sua senha agora. Tente de novo.");
}

export async function changeEmail(account: Account, newEmail: string, currentPassword: string): Promise<string> {
  const email = newEmail.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw new FieldError("email", "E-mail inválido.");
  if (email === account.email) throw new FieldError("email", "Este já é o seu e-mail atual.");
  await checkPassword(account.email, currentPassword);
  const { error } = await supabase.auth.updateUser({ email });
  if (error) throw new FieldError("email", friendlyError(error));
  return email;
}

export async function changePassword(account: Account, currentPassword: string, next: string, confirm: string): Promise<void> {
  const problem = passwordProblem(next);
  if (problem) throw new FieldError("newPassword", problem);
  if (next !== confirm) throw new FieldError("confirmPassword", "As senhas não conferem.");
  await checkPassword(account.email, currentPassword);
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) throw new FieldError("newPassword", friendlyError(error));
}
