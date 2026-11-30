import * as Linking from "expo-linking";
import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { Button, Notice } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { acceptCurrent, hasAcceptedCurrent, PRIVACY_URL, TERMS_URL } from "@/lib/legal";
import { supabase } from "@/lib/supabase";
import { colors, radius } from "@/theme";

/** Pede o aceite dos Termos/Política vigentes a quem ainda não aceitou esta versão. */
export function ConsentGate() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [pending, setPending] = useState(false);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!userId) return;
    let active = true;
    // null = sem a migration ou sem rede: não bloqueia o uso.
    hasAcceptedCurrent().then((accepted) => { if (active) setPending(accepted === false); }).catch(() => undefined);
    return () => { active = false; };
  }, [userId]);

  async function accept() {
    if (!checked) { setError("Marque a caixa para aceitar."); return; }
    setSaving(true);
    try {
      await acceptCurrent();
      setPending(false);
    } catch (err) {
      setError(friendlyError(err, "Não foi possível registrar o aceite."));
    }
    setSaving(false);
  }

  return (
    <Modal visible={pending} transparent animationType="fade" onRequestClose={() => undefined}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>Atualizamos nossos termos</Text>
          <Text style={styles.text}>
            Para continuar, leia e aceite a versão atual dos{" "}
            <Text style={styles.link} onPress={() => Linking.openURL(TERMS_URL)}>Termos de Uso</Text> e da{" "}
            <Text style={styles.link} onPress={() => Linking.openURL(PRIVACY_URL)}>Política de Privacidade</Text>.
          </Text>
          <Pressable onPress={() => { setChecked(!checked); setError(""); }} accessibilityRole="checkbox"
            accessibilityState={{ checked }} style={styles.check}>
            <View style={[styles.box, checked && styles.boxOn]}>{checked ? <Text style={styles.tick}>✓</Text> : null}</View>
            <Text style={[styles.text, { flex: 1 }]}>Li e aceito os Termos de Uso e a Política de Privacidade.</Text>
          </Pressable>
          {error ? <Notice kind="error">{error}</Notice> : null}
          <Button title="Aceitar e continuar" onPress={accept} loading={saving} />
          <Button title="Sair da conta" variant="secondary" onPress={() => { supabase.auth.signOut(); }} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(28,21,48,0.6)", justifyContent: "center", padding: 20 },
  card: { backgroundColor: colors.white, borderRadius: radius.lg, padding: 20, gap: 14 },
  title: { fontSize: 20, fontWeight: "800", color: colors.violet900 },
  text: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  link: { color: colors.violet700, fontWeight: "700" },
  check: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.violet300, alignItems: "center", justifyContent: "center", marginTop: 1 },
  boxOn: { backgroundColor: colors.violet700, borderColor: colors.violet700 },
  tick: { color: colors.white, fontWeight: "800", fontSize: 13 },
});
