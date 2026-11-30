// LGPD no app: versão dos documentos, aceite, exportação e exclusão da conta.
// Mesmas regras de BackEnd/privacy.py e da migration 20261201000000_lgpd_privacy.sql
// (as funções do banco usam auth.uid(): cada pessoa só mexe na própria conta).
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { API_URL } from "./api";
import { supabase, SUPABASE_URL } from "./supabase";

/** Igual a BackEnd/legal.py e FrontEnd/src/consent.ts. */
export const LEGAL_VERSION = "2026-11-30";
const DOCUMENTS = ["terms", "privacy"] as const;

/** As páginas Termos/Privacidade ficam no site (servido pelo backend). */
export const TERMS_URL = `${API_URL}/termos.html`;
export const PRIVACY_URL = `${API_URL}/privacidade.html`;

export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "A senha deve ter pelo menos 8 caracteres.";
  if (password.length > 72) return "A senha pode ter no máximo 72 caracteres.";
  if (!/[A-Za-zÀ-ÿ]/.test(password) || !/\d/.test(password)) return "A senha precisa ter letras e números.";
  return null;
}

async function userId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error("Sessão expirada. Faça login novamente.");
  return id;
}

/** true = aceitou a versão vigente; null = não deu para conferir (sem a migration ou sem rede). */
export async function hasAcceptedCurrent(): Promise<boolean | null> {
  const id = await userId();
  const { data, error } = await supabase.from("user_consents").select("document").eq("user_id", id).eq("version", LEGAL_VERSION);
  if (error) return null;
  const accepted = new Set((data || []).map((row: { document: string }) => row.document));
  return DOCUMENTS.every((document) => accepted.has(document));
}

export async function acceptCurrent(): Promise<void> {
  const id = await userId();
  const { error } = await supabase.from("user_consents").upsert(
    DOCUMENTS.map((document) => ({ user_id: id, document, version: LEGAL_VERSION, source: "mobile" })),
    { onConflict: "user_id,document,version", ignoreDuplicates: true },
  );
  if (error) throw new Error(error.message);
}

/** Gera o JSON com todos os dados da conta e abre a folha de compartilhamento. */
export async function exportMyData(): Promise<void> {
  const [{ data: auth }, { data, error }] = await Promise.all([supabase.auth.getUser(), supabase.rpc("export_my_data")]);
  if (error) throw new Error(error.message);
  const user = auth.user;
  const payload = {
    generated_at: new Date().toISOString(),
    account: {
      id: user?.id, email: user?.email, created_at: user?.created_at, last_sign_in_at: user?.last_sign_in_at,
      email_confirmed_at: user?.email_confirmed_at,
    },
    data,
  };
  const file = new File(Paths.cache, `meus-dados-the-instrumentalist-${payload.generated_at.slice(0, 10)}.json`);
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify(payload, null, 2));
  if (!(await Sharing.isAvailableAsync())) throw new Error("O compartilhamento de arquivos não está disponível neste aparelho.");
  await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Salvar meus dados", UTI: "public.json" });
}

/** Confere a senha sem trocar a sessão do app. */
async function checkPassword(email: string, password: string): Promise<void> {
  if (!password) throw new Error("Informe sua senha atual.");
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "", "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  }).catch(() => null);
  if (!response) throw new Error("Não foi possível conectar ao servidor. Verifique sua internet.");
  if (response.status === 400 || response.status === 401) throw new Error("Senha atual incorreta.");
  if (!response.ok) throw new Error("Não foi possível confirmar sua senha agora. Tente de novo.");
}

/** Exclui a conta de vez (perfil, progresso, comunidade, assinaturas) e sai. */
export async function deleteMyAccount(password: string, confirmation: string): Promise<void> {
  if (confirmation.trim().toUpperCase() !== "EXCLUIR") throw new Error("Digite EXCLUIR para confirmar.");
  const { data } = await supabase.auth.getUser();
  await checkPassword((data.user?.email || "").toLowerCase(), password);
  const { error } = await supabase.rpc("delete_my_account");
  if (error) throw new Error(error.message);
  await supabase.auth.signOut({ scope: "local" });
}
