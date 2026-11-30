import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { RichText } from "@/components/RichText";
import { Button, Card } from "@/components/ui";
import { normalize, TOPICS } from "@/lib/faq";
import { colors, radius } from "@/theme";

/** SAC: perguntas frequentes por tópico, com busca, e atalho para o assistente. */
export default function Sac() {
  const [topic, setTopic] = useState("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const terms = useMemo(() => normalize(search.trim()).split(/\s+/).filter(Boolean), [search]);
  const total = TOPICS.reduce((sum, item) => sum + item.items.length, 0);

  const visible = useMemo(() => TOPICS
    .filter((item) => topic === "all" || item.id === topic)
    .map((item) => ({
      ...item,
      items: item.items.filter((faq) => {
        const hay = normalize(`${faq.q} ${faq.a.join(" ")} ${item.title}`);
        return terms.every((term) => hay.includes(term));
      }),
    }))
    .filter((item) => item.items.length), [topic, terms]);
  const found = visible.reduce((sum, item) => sum + item.items.length, 0);

  const openChat = (question?: string) => router.push({ pathname: "/chat", params: question ? { q: question } : {} });

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={{ gap: 4 }}>
        <Text style={styles.title}>Como podemos ajudar?</Text>
        <Text style={styles.subtitle}>Encontre respostas rápidas ou converse com o assistente.</Text>
      </View>

      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Buscar nas perguntas frequentes"
        placeholderTextColor={colors.inkSoft}
        style={styles.search}
        returnKeyType="search"
        accessibilityLabel="Buscar nas perguntas frequentes"
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {[{ id: "all", title: "Todos", icon: "", count: total }, ...TOPICS.map((item) => ({ ...item, count: item.items.length }))].map((chip) => {
          const selected = chip.id === topic;
          return (
            <Pressable key={chip.id} onPress={() => setTopic(chip.id)} accessibilityRole="button" accessibilityState={{ selected }}
              style={[styles.chip, selected && styles.chipSelected]}>
              <Text style={[styles.chipText, selected && { color: colors.white }]}>
                {chip.icon ? `${chip.icon} ` : ""}{chip.title} · {chip.count}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {terms.length ? <Text style={styles.meta}>{found === 1 ? "1 pergunta encontrada." : `${found} perguntas encontradas.`}</Text> : null}

      {visible.map((item) => (
        <View key={item.id} style={{ gap: 8 }}>
          <View style={styles.topicHead}>
            <Text style={styles.topicIcon}>{item.icon}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.topicTitle}>{item.title}</Text>
              <Text style={styles.meta}>{item.summary}</Text>
            </View>
          </View>
          {item.items.map((faq) => {
            const key = `${item.id}:${faq.q}`;
            const expanded = terms.length > 0 || Boolean(open[key]);
            return (
              <Pressable key={key} onPress={() => setOpen({ ...open, [key]: !open[key] })} style={styles.faq}
                accessibilityRole="button" accessibilityState={{ expanded }}>
                <View style={styles.faqHead}>
                  <Text style={styles.question}>{faq.q}</Text>
                  <Text style={styles.chevron}>{expanded ? "−" : "+"}</Text>
                </View>
                {expanded && faq.a.map((paragraph) => <RichText key={paragraph} style={styles.answer}>{paragraph}</RichText>)}
              </Pressable>
            );
          })}
        </View>
      ))}

      {!visible.length && (
        <Card>
          <Text style={styles.text}>Não encontramos nada com esses termos.</Text>
          <Button title="Perguntar ao assistente" onPress={() => openChat(search.trim() || undefined)} />
        </Card>
      )}

      <Card style={styles.cta}>
        <Text style={styles.ctaTitle}>Não encontrou o que procurava?</Text>
        <Text style={styles.ctaText}>O assistente responde dúvidas sobre a plataforma e sobre música.</Text>
        <Button title="Falar com o assistente" onPress={() => openChat()} />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, paddingBottom: 40 },
  title: { fontSize: 22, fontWeight: "800", color: colors.violet900 },
  subtitle: { color: colors.inkSoft, fontSize: 15 },
  text: { color: colors.ink, fontSize: 15 },
  meta: { color: colors.inkSoft, fontSize: 13 },
  search: {
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.violet300, borderRadius: radius.sm,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.ink,
  },
  chips: { gap: 8 },
  chip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.violet300, backgroundColor: colors.white },
  chipSelected: { backgroundColor: colors.violet700, borderColor: colors.violet700 },
  chipText: { color: colors.violet800, fontWeight: "600" },
  topicHead: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 6 },
  topicIcon: { fontSize: 24 },
  topicTitle: { fontSize: 17, fontWeight: "800", color: colors.ink },
  faq: { backgroundColor: colors.white, borderRadius: radius.md, padding: 14, gap: 8, borderWidth: 1, borderColor: colors.lavender100 },
  faqHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  question: { flex: 1, color: colors.ink, fontWeight: "700", fontSize: 15 },
  chevron: { color: colors.violet700, fontSize: 20, fontWeight: "800" },
  answer: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 },
  cta: { backgroundColor: colors.violet800, borderColor: colors.violet800 },
  ctaTitle: { color: colors.white, fontSize: 17, fontWeight: "800" },
  ctaText: { color: colors.violet300 },
});
