import { requestRecordingPermissionsAsync } from "expo-audio";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { WebView, type WebViewNavigation } from "react-native-webview";

import { Button, ErrorState } from "@/components/ui";
import { API_URL, hasApi } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { colors } from "@/theme";

const USER_KEY = "theInstrumentalistUser";

type Ready = { uri: string; inject: string };

/**
 * Prática com microfone. A análise de áudio (detecção de notas e acordes,
 * metrônomo e relatório) é a mesma do site: a página practice.html roda
 * aqui dentro, servida pelo backend em HTTPS, com a sessão do app.
 * O áudio é analisado no aparelho e não é enviado.
 */
export default function Practice() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [ready, setReady] = useState<Ready | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const reauthTries = useRef(0);

  const prepare = useCallback(async () => {
    setError("");
    setReady(null);
    if (!hasApi()) { setError("Configure EXPO_PUBLIC_API_URL (endereço HTTPS do backend) no arquivo mobile/.env."); return; }
    if (!/^https:\/\//i.test(API_URL)) {
      setError("A prática com microfone precisa do backend em HTTPS (EXPO_PUBLIC_API_URL começando com https://).");
      return;
    }
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      setError("Permita o acesso ao microfone nas configurações do aparelho para praticar.");
      return;
    }

    // Garante um token com folga: a página não recebe o refresh token do app
    // (se ela o usasse, a sessão do app seria invalidada pela rotação).
    let { data } = await supabase.auth.getSession();
    const expiresAt = (data.session?.expires_at || 0) * 1000;
    if (!data.session || expiresAt - Date.now() < 15 * 60 * 1000) {
      const refreshed = await supabase.auth.refreshSession();
      data = { session: refreshed.data.session };
    }
    const session = data.session;
    if (!session) { setError("Sessão expirada. Faça login novamente."); return; }

    const { data: profile } = await supabase.from("profiles").select("display_name,role").eq("id", session.user.id).maybeSingle();
    const stored = {
      id: session.user.id,
      email: session.user.email || "",
      name: profile?.display_name || "",
      role: profile?.role || "student",
      access_token: session.access_token,
      refresh_token: "",
    };
    const inject = `
      try {
        window.sessionStorage.setItem(${JSON.stringify(USER_KEY)}, ${JSON.stringify(JSON.stringify(stored))});
        window.localStorage.removeItem(${JSON.stringify(USER_KEY)});
      } catch (e) {}
      document.addEventListener("DOMContentLoaded", function () {
        var style = document.createElement("style");
        style.textContent = ".topbar{display:none!important}.practice{padding-top:12px!important}";
        document.head.appendChild(style);
      });
      true;
    `;
    setLoading(true);
    setReady({ uri: `${API_URL}/practice.html?id=${encodeURIComponent(id)}`, inject });
  }, [id]);

  useEffect(() => { prepare(); }, [prepare]);

  /** Só a própria página de prática abre aqui; voltar/login fecham a tela. */
  function onNavigate(request: WebViewNavigation): boolean {
    const url = request.url;
    if (url.startsWith(`${API_URL}/practice.html`) || url.startsWith("about:") || url.startsWith("blob:") || url.startsWith("data:")) return true;
    if (url.startsWith(`${API_URL}/login.html`)) {
      // Token recusado: renova uma vez e recarrega; se repetir, desiste.
      if (reauthTries.current < 1) {
        reauthTries.current += 1;
        supabase.auth.refreshSession().finally(() => { prepare(); });
      } else {
        setError("Não foi possível validar sua sessão na prática. Saia e entre de novo no app.");
      }
      return false;
    }
    if (router.canGoBack()) router.back();
    return false;
  }

  if (error) {
    return (
      <View style={{ flex: 1 }}>
        <ErrorState message={error} onRetry={prepare} />
        <View style={styles.footer}><Button title="Voltar" variant="secondary" onPress={() => router.back()} /></View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.lavender050 }}>
      {ready && (
        <WebView
          key={ready.inject}
          source={{ uri: ready.uri }}
          injectedJavaScriptBeforeContentLoaded={ready.inject}
          onShouldStartLoadWithRequest={onNavigate}
          onLoadEnd={() => setLoading(false)}
          onError={() => setError("Não foi possível abrir a prática. Verifique sua conexão e tente de novo.")}
          onHttpError={(event) => {
            if (event.nativeEvent.statusCode >= 500) setError("O servidor da plataforma não respondeu. Tente de novo em instantes.");
          }}
          originWhitelist={["https://*"]}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          mediaCapturePermissionGrantType="grant"
          setSupportMultipleWindows={false}
          style={{ flex: 1, backgroundColor: colors.lavender050 }}
        />
      )}
      {(loading || !ready) && (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator size="large" color={colors.violet500} />
          <Text style={styles.overlayText}>Preparando a prática…</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: colors.lavender050 },
  overlayText: { color: colors.inkSoft },
  footer: { padding: 16 },
});
