import { useCallback, useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";

import { Avatar, Button, Card, Chips, ErrorState, Field, Loading, Notice } from "@/components/ui";
import { changeEmail, changePassword, fetchAccount, FieldError, updateProfile, type Account } from "@/lib/account";
import { fetchInstruments, type Instrument } from "@/lib/content";
import { friendlyError } from "@/lib/errors";
import { colors } from "@/theme";

type Feedback = { kind: "success" | "error"; text: string } | null;
type Errors = Record<string, string>;

/** Mesmo formulário da página "Meu perfil" do site: perfil, e-mail e senha. */
export default function AccountEdit() {
  const [account, setAccount] = useState<Account | null>(null);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [loadError, setLoadError] = useState("");

  const [profile, setProfile] = useState({ displayName: "", avatarUrl: "", instrumentSlug: "" });
  const [email, setEmail] = useState({ email: "", currentPassword: "" });
  const [password, setPassword] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [errors, setErrors] = useState<Record<"profile" | "email" | "password", Errors>>({ profile: {}, email: {}, password: {} });
  const [feedback, setFeedback] = useState<Record<"profile" | "email" | "password", Feedback>>({ profile: null, email: null, password: null });
  const [busy, setBusy] = useState<"" | "profile" | "email" | "password">("");

  const load = useCallback(async () => {
    try {
      const [data, list] = await Promise.all([fetchAccount(), fetchInstruments().catch(() => [] as Instrument[])]);
      setAccount(data);
      setInstruments(list);
      setProfile({ displayName: data.displayName, avatarUrl: data.avatarUrl, instrumentSlug: data.instrumentSlug });
      setLoadError("");
    } catch (err) {
      setLoadError(friendlyError(err, "Não foi possível carregar seus dados."));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function submit(section: "profile" | "email" | "password", action: () => Promise<string>) {
    setBusy(section);
    setErrors((prev) => ({ ...prev, [section]: {} }));
    setFeedback((prev) => ({ ...prev, [section]: null }));
    try {
      const message = await action();
      setFeedback((prev) => ({ ...prev, [section]: { kind: "success", text: message } }));
    } catch (err) {
      if (err instanceof FieldError) setErrors((prev) => ({ ...prev, [section]: { [err.field]: err.message } }));
      else setFeedback((prev) => ({ ...prev, [section]: { kind: "error", text: friendlyError(err, "Não foi possível salvar.") } }));
    } finally {
      setBusy("");
    }
  }

  if (loadError) return <ErrorState message={loadError} onRetry={load} />;
  if (!account) return <Loading />;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Card>
          <Text style={styles.title}>Perfil</Text>
          <View style={styles.preview}>
            <Avatar name={profile.displayName || account.displayName} url={profile.avatarUrl.trim() || null} size={64} />
            <Text style={styles.hint}>É assim que você aparece na comunidade e no ranking.</Text>
          </View>
          <Field label="Nome de exibição" value={profile.displayName} maxLength={80} autoComplete="name"
            onChangeText={(displayName) => setProfile({ ...profile, displayName })} error={errors.profile.displayName} />
          <Field label="Link da foto de perfil (opcional)" value={profile.avatarUrl} maxLength={500}
            placeholder="https://exemplo.com/minha-foto.jpg" autoCapitalize="none" keyboardType="url"
            onChangeText={(avatarUrl) => setProfile({ ...profile, avatarUrl })} error={errors.profile.avatarUrl} />
          {instruments.length > 0 && (
            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Instrumento principal</Text>
              <Chips
                options={instruments.map((item) => ({ value: item.slug, label: item.name }))}
                value={profile.instrumentSlug}
                onChange={(instrumentSlug) => setProfile({ ...profile, instrumentSlug })}
              />
            </View>
          )}
          {feedback.profile && <Notice kind={feedback.profile.kind}>{feedback.profile.text}</Notice>}
          <Button title="Salvar perfil" loading={busy === "profile"} onPress={() => submit("profile", async () => {
            await updateProfile(account, profile);
            await load();
            return "Perfil atualizado com sucesso.";
          })} />
        </Card>

        <Card>
          <Text style={styles.title}>E-mail</Text>
          <Text style={styles.hint}>
            E-mail atual: <Text style={styles.strong}>{account.email}</Text>
            {account.pendingEmail ? ` · aguardando confirmação de ${account.pendingEmail}` : ""}
          </Text>
          <Field label="Novo e-mail" value={email.email} keyboardType="email-address" autoCapitalize="none" autoComplete="email"
            onChangeText={(value) => setEmail({ ...email, email: value })} error={errors.email.email} />
          <Field label="Senha atual" value={email.currentPassword} secure autoComplete="current-password"
            onChangeText={(value) => setEmail({ ...email, currentPassword: value })} error={errors.email.currentPassword} />
          {feedback.email && <Notice kind={feedback.email.kind}>{feedback.email.text}</Notice>}
          <Button title="Alterar e-mail" loading={busy === "email"} onPress={() => submit("email", async () => {
            const pending = await changeEmail(account, email.email, email.currentPassword);
            setAccount({ ...account, pendingEmail: pending });
            setEmail({ email: "", currentPassword: "" });
            return "Enviamos um link de confirmação. O e-mail só muda depois que você confirmar.";
          })} />
        </Card>

        <Card>
          <Text style={styles.title}>Senha</Text>
          <Field label="Senha atual" value={password.currentPassword} secure autoComplete="current-password"
            onChangeText={(value) => setPassword({ ...password, currentPassword: value })} error={errors.password.currentPassword} />
          <Field label="Nova senha" value={password.newPassword} secure autoComplete="new-password" maxLength={72}
            placeholder="8+ caracteres, letras e números"
            onChangeText={(value) => setPassword({ ...password, newPassword: value })} error={errors.password.newPassword} />
          <Field label="Confirmar nova senha" value={password.confirmPassword} secure autoComplete="new-password" maxLength={72}
            onChangeText={(value) => setPassword({ ...password, confirmPassword: value })} error={errors.password.confirmPassword} />
          {feedback.password && <Notice kind={feedback.password.kind}>{feedback.password.text}</Notice>}
          <Button title="Alterar senha" loading={busy === "password"} onPress={() => submit("password", async () => {
            await changePassword(account, password.currentPassword, password.newPassword, password.confirmPassword);
            setPassword({ currentPassword: "", newPassword: "", confirmPassword: "" });
            return "Senha alterada com sucesso.";
          })} />
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 40 },
  title: { fontSize: 17, fontWeight: "800", color: colors.ink },
  label: { color: colors.ink, fontWeight: "600", fontSize: 14 },
  hint: { color: colors.inkSoft, fontSize: 13, flexShrink: 1 },
  strong: { color: colors.ink, fontWeight: "700" },
  preview: { flexDirection: "row", alignItems: "center", gap: 12 },
});
