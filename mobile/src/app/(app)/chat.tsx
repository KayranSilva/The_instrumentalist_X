import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";

import { RichText } from "@/components/RichText";
import { ApiError } from "@/lib/api";
import { ask, MAX_CHARS, MAX_HISTORY, sourceLabel, SUGGESTIONS, type ChatReply, type Turn } from "@/lib/chat";
import { useMyProfile } from "@/lib/useMyProfile";
import { colors, radius } from "@/theme";

type Message =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "bot"; text: string; reply?: ChatReply; error?: boolean; retry?: string };

/** Linhas da resposta: "- item" / "1. item" viram marcadores; [F1] fica como está. */
function Answer({ text, crisis }: { text: string; crisis?: boolean }) {
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const bullet = /^(?:[-•*]|\d+[.)])\s+/;
  return (
    <View style={{ gap: 6 }}>
      {lines.map((line, index) => (
        <RichText key={index} style={[styles.botText, crisis && { color: colors.violet900 }]}>
          {bullet.test(line) ? `•  ${line.replace(bullet, "")}` : line}
        </RichText>
      ))}
    </View>
  );
}

let nextId = 1;

/** Assistente do SAC. A conversa não é salva: some ao sair da tela. */
export default function Chat() {
  const params = useLocalSearchParams<{ q?: string }>();
  const { me } = useMyProfile();
  const [messages, setMessages] = useState<Message[]>([]);
  const [history, setHistory] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState<number | null>(null);
  const scroll = useRef<ScrollView>(null);
  const askedInitial = useRef(false);

  const send = useCallback(async (question: string, retry = false) => {
    const text = question.trim();
    setError("");
    if (!text) { setError("Escreva uma pergunta."); return; }
    if (text.length > MAX_CHARS) { setError(`A pergunta pode ter até ${MAX_CHARS} caracteres.`); return; }
    setBusy(true);
    if (!retry) {
      setMessages((list) => [...list, { id: nextId++, role: "user", text }]);
      setInput("");
    }
    try {
      const reply = await ask(text, history);
      setMessages((list) => [...list, { id: nextId++, role: "bot", text: reply.answer, reply }]);
      setHistory((list) => [...list, { role: "user" as const, content: text }, { role: "assistant" as const, content: reply.answer.slice(0, MAX_CHARS) }]
        .slice(-MAX_HISTORY));
      if (reply.remaining !== null && reply.remaining !== undefined) setRemaining(reply.remaining);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Não foi possível obter a resposta.";
      const canRetry = !(err instanceof ApiError) || err.status !== 400;
      setMessages((list) => [...list, { id: nextId++, role: "bot", text: message, error: true, retry: canRetry ? text : undefined }]);
    } finally {
      setBusy(false);
    }
  }, [history]);

  useEffect(() => {
    if (params.q && !askedInitial.current) {
      askedInitial.current = true;
      void send(params.q);
    }
  }, [params.q, send]);

  function retry(message: Message) {
    setMessages((list) => list.filter((item) => item.id !== message.id));
    if (message.role === "bot" && message.retry) void send(message.retry, true);
  }

  function clear() {
    if (busy) return;
    setMessages([]);
    setHistory([]);
    setError("");
  }

  const first = me?.name ? me.name.split(/\s+/)[0] : "";

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{
        headerRight: () => messages.length ? (
          <Pressable onPress={clear} hitSlop={8} accessibilityRole="button"><Text style={styles.headerLink}>Limpar</Text></Pressable>
        ) : null,
      }} />
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.log}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.bubble, styles.bot]}>
          <Text style={styles.botText}>
            Olá{first ? `, ${first}` : ""}! Sou o assistente do The Instrumentalist. Posso ajudar com o uso da plataforma e com
            dúvidas de música. Escolha uma sugestão ou escreva sua pergunta.
          </Text>
        </View>

        {!messages.length && (
          <View style={styles.suggestions}>
            {SUGGESTIONS.map((suggestion) => (
              <Pressable key={suggestion} onPress={() => send(suggestion)} disabled={busy} style={styles.suggestion} accessibilityRole="button">
                <Text style={styles.suggestionText}>{suggestion}</Text>
              </Pressable>
            ))}
          </View>
        )}

        {messages.map((message) => message.role === "user" ? (
          <View key={message.id} style={[styles.bubble, styles.user]}><Text style={styles.userText}>{message.text}</Text></View>
        ) : (
          <View key={message.id} style={[styles.bubble, styles.bot, message.error && styles.botError, message.reply?.kind === "crise" && styles.crisis]}>
            {message.error ? <Text style={[styles.botText, { color: colors.danger }]}>{message.text}</Text>
              : <Answer text={message.text} crisis={message.reply?.kind === "crise"} />}
            {message.reply?.sources?.length ? (
              <View style={styles.sources}>
                <Text style={styles.sourcesTitle}>Fontes:</Text>
                {message.reply.sources.map((source) => <Text key={source.id} style={styles.source}>{sourceLabel(source)}</Text>)}
              </View>
            ) : null}
            {message.retry ? (
              <Pressable onPress={() => retry(message)} accessibilityRole="button"><Text style={styles.retry}>Tentar de novo</Text></Pressable>
            ) : null}
          </View>
        ))}

        {busy && (
          <View style={[styles.bubble, styles.bot, { flexDirection: "row", gap: 8, alignItems: "center" }]}>
            <ActivityIndicator color={colors.violet500} />
            <Text style={styles.meta}>O assistente está respondendo…</Text>
          </View>
        )}
      </ScrollView>

      <View style={styles.composer}>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <View style={styles.inputRow}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Escreva sua pergunta…"
            placeholderTextColor={colors.inkSoft}
            maxLength={MAX_CHARS}
            multiline
            style={styles.input}
          />
          <Pressable onPress={() => send(input)} disabled={busy || !input.trim()} accessibilityRole="button"
            style={[styles.send, (busy || !input.trim()) && { opacity: 0.5 }]}>
            <Text style={styles.sendText}>{busy ? "…" : "Enviar"}</Text>
          </Pressable>
        </View>
        <Text style={styles.meta}>
          {input.length}/{MAX_CHARS}
          {remaining !== null ? ` · ${remaining === 1 ? "Resta 1 mensagem hoje." : `Restam ${remaining} mensagens hoje.`}` : ""}
          {" · Não compartilhe dados pessoais."}
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  log: { padding: 16, gap: 10, paddingBottom: 24 },
  bubble: { borderRadius: radius.md, padding: 12, maxWidth: "88%", gap: 8 },
  bot: { backgroundColor: colors.white, alignSelf: "flex-start", borderWidth: 1, borderColor: colors.lavender100 },
  botError: { borderColor: colors.danger },
  crisis: { backgroundColor: "#fdf3dc", borderColor: colors.yellow500 },
  user: { backgroundColor: colors.violet700, alignSelf: "flex-end" },
  botText: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  userText: { color: colors.white, fontSize: 15, lineHeight: 21 },
  suggestions: { gap: 8 },
  suggestion: { alignSelf: "flex-start", borderWidth: 1, borderColor: colors.violet300, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.white },
  suggestionText: { color: colors.violet800, fontWeight: "600" },
  sources: { borderTopWidth: 1, borderTopColor: colors.lavender100, paddingTop: 6, gap: 2 },
  sourcesTitle: { color: colors.inkSoft, fontWeight: "700", fontSize: 12 },
  source: { color: colors.inkSoft, fontSize: 12 },
  retry: { color: colors.violet700, fontWeight: "700" },
  meta: { color: colors.inkSoft, fontSize: 12 },
  composer: { padding: 12, gap: 6, borderTopWidth: 1, borderTopColor: colors.lavender100, backgroundColor: colors.white },
  inputRow: { flexDirection: "row", gap: 8, alignItems: "flex-end" },
  input: {
    flex: 1, maxHeight: 120, borderWidth: 1, borderColor: colors.violet300, borderRadius: radius.sm, paddingHorizontal: 12,
    paddingVertical: 10, fontSize: 15, color: colors.ink, backgroundColor: colors.lavender050,
  },
  send: { backgroundColor: colors.violet700, borderRadius: radius.sm, paddingHorizontal: 16, paddingVertical: 12 },
  sendText: { color: colors.white, fontWeight: "700" },
  error: { color: colors.danger, fontSize: 13 },
  headerLink: { color: colors.violet700, fontWeight: "700" },
});
