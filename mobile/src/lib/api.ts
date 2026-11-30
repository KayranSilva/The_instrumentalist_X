// Cliente do backend Python (BackEnd/login.py) para o que não dá para fazer
// direto no Supabase: pagamentos, assistente (SAC), exercícios e planos.
import { supabase } from "./supabase";

export const API_URL = (process.env.EXPO_PUBLIC_API_URL || "").replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  field?: string;

  constructor(message: string, status: number, field?: string) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

export function hasApi(): boolean {
  return /^https?:\/\//i.test(API_URL);
}

/** Token atual; o supabase-js renova sozinho se estiver vencido. */
export async function accessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError("Sessão expirada. Faça login novamente.", 401);
  return token;
}

type ApiOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  json?: unknown;
  form?: FormData;
};

export async function api<T = Record<string, unknown>>(path: string, options: ApiOptions = {}): Promise<T> {
  if (!hasApi()) throw new ApiError("Configure EXPO_PUBLIC_API_URL no arquivo mobile/.env.", 0);
  const token = await accessToken();
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  let body: BodyInit | undefined;
  if (options.form) body = options.form;
  else if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { method: options.method || (body ? "POST" : "GET"), headers, body });
  } catch {
    throw new ApiError("Não foi possível conectar ao servidor. Verifique sua internet.", 0);
  }

  let data: (T & { success?: boolean; message?: string; field?: string }) | null = null;
  try { data = await response.json(); } catch { /* resposta sem JSON */ }
  if (!response.ok || !data || data.success === false) {
    throw new ApiError(data?.message || "Não foi possível concluir a operação.", response.status, data?.field);
  }
  return data;
}
