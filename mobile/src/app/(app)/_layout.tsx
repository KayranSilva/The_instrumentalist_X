import { Stack } from "expo-router";

import { ConsentGate } from "@/components/ConsentGate";
import { colors } from "@/theme";

export default function AppLayout() {
  return (
    <>
    <ConsentGate />
    <Stack
      screenOptions={{
        headerTintColor: colors.violet700,
        headerTitleStyle: { color: colors.ink, fontWeight: "700" },
        headerStyle: { backgroundColor: colors.white },
        contentStyle: { backgroundColor: colors.lavender050 },
        headerBackTitle: "Voltar",
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="lesson/[id]" options={{ title: "Aula" }} />
      <Stack.Screen name="pdf/[id]" options={{ title: "Partitura" }} />
      <Stack.Screen name="profile/[id]" options={{ title: "Perfil" }} />
      <Stack.Screen name="group/[id]" options={{ title: "Grupo" }} />
      <Stack.Screen name="payments" options={{ title: "Planos e pagamentos" }} />
      <Stack.Screen name="instrument" options={{ title: "Instrumento principal", presentation: "modal" }} />
      <Stack.Screen name="admin/index" options={{ title: "Painel administrativo" }} />
      <Stack.Screen name="admin/form" options={{ title: "Conteúdo" }} />
      <Stack.Screen name="admin/users" options={{ title: "Usuários" }} />
      <Stack.Screen name="admin/exercise" options={{ title: "Exercício" }} />
      <Stack.Screen name="admin/plans" options={{ title: "Planos" }} />
      <Stack.Screen name="admin/billing" options={{ title: "Assinaturas e pagamentos" }} />
      <Stack.Screen name="account-edit" options={{ title: "Editar minhas informações" }} />
      <Stack.Screen name="practice/[id]" options={{ title: "Praticar com microfone" }} />
      <Stack.Screen name="sac" options={{ title: "SAC" }} />
      <Stack.Screen name="chat" options={{ title: "Assistente" }} />
      <Stack.Screen name="privacy" options={{ title: "Privacidade e dados" }} />
    </Stack>
    </>
  );
}
