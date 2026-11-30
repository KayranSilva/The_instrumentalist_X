import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";

import { formatDuration } from "@/lib/content";
import { SUPABASE_URL } from "@/lib/supabase";
import { colors, radius } from "@/theme";

/** Vídeo enviado pelo painel (MP4/WEBM/MOV). */
export function VideoPlayer({ url }: { url: string }) {
  const player = useVideoPlayer(url);
  return (
    <VideoView
      player={player}
      style={styles.frame}
      contentFit="contain"
      nativeControls
      fullscreenOptions={{ enable: true }}
    />
  );
}

/** Áudio enviado pelo painel (MP3/WAV/OGG), com controles próprios. */
export function AudioPlayer({ url }: { url: string }) {
  const player = useAudioPlayer(url, { updateInterval: 500 });
  const status = useAudioPlayerStatus(player);
  const duration = status.duration || 0;
  const progress = duration ? Math.min(status.currentTime / duration, 1) : 0;

  function toggle() {
    if (status.playing) {
      player.pause();
      return;
    }
    if (duration && status.currentTime >= duration - 0.5) player.seekTo(0);
    player.play();
  }

  return (
    <View style={styles.audio}>
      <Pressable
        onPress={toggle}
        disabled={!status.isLoaded}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? "Pausar" : "Tocar"}
        style={[styles.audioButton, !status.isLoaded && { opacity: 0.5 }]}
      >
        <Text style={styles.audioIcon}>{status.playing ? "❚❚" : "▶"}</Text>
      </Pressable>
      <View style={{ flex: 1, gap: 6 }}>
        <View style={styles.bar}><View style={[styles.barFill, { width: `${progress * 100}%` }]} /></View>
        <Text style={styles.time}>
          {formatDuration(Math.floor(status.currentTime)) || "00:00"} / {formatDuration(Math.floor(duration)) || "--:--"}
        </Text>
      </View>
    </View>
  );
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** YouTube/Vimeo: iframe numa página com origem https (o YouTube recusa
 *  embeds sem Referer, que é o que acontece ao abrir a URL direto). */
const EXTERNAL_KEY = "ti_consent_external";

/** YouTube/Vimeo recebem o IP de quem assiste: só carregam com permissão (LGPD). */
export function EmbedPlayer({ url }: { url: string }) {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    AsyncStorage.getItem(EXTERNAL_KEY).then((value) => setAllowed(value === "yes")).catch(() => setAllowed(false));
  }, []);
  if (allowed === null) return <View style={styles.frame} />;
  if (!allowed) {
    const service = url.includes("vimeo") ? "Vimeo" : "YouTube";
    return (
      <View style={[styles.frame, styles.gate]}>
        <Text style={styles.gateText}>Este vídeo é exibido pelo {service}, que recebe seu endereço IP e pode usar cookies próprios.</Text>
        <Pressable
          accessibilityRole="button"
          style={styles.gateButton}
          onPress={() => { setAllowed(true); AsyncStorage.setItem(EXTERNAL_KEY, "yes").catch(() => undefined); }}
        >
          <Text style={styles.gateButtonText}>Permitir e carregar vídeo</Text>
        </Pressable>
      </View>
    );
  }
  return <EmbedFrame url={url} />;
}

function EmbedFrame({ url }: { url: string }) {
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style></head>
<body><iframe src="${escapeAttribute(url)}" referrerpolicy="strict-origin-when-cross-origin"
allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></body></html>`;
  return (
    <View style={styles.frame}>
      <WebView
        source={{ html, baseUrl: SUPABASE_URL }}
        originWhitelist={["*"]}
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        mediaPlaybackRequiresUserAction={false}
        style={{ backgroundColor: "#000" }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: "100%", aspectRatio: 16 / 9, backgroundColor: "#000", borderRadius: radius.md, overflow: "hidden" },
  audio: {
    flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: colors.violet800,
    borderRadius: radius.md, padding: 16,
  },
  audioButton: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.yellow500, alignItems: "center", justifyContent: "center" },
  audioIcon: { color: colors.violet900, fontSize: 18, fontWeight: "800" },
  bar: { height: 8, borderRadius: 999, backgroundColor: colors.violet700, overflow: "hidden" },
  barFill: { height: "100%", backgroundColor: colors.yellow400 },
  time: { color: colors.violet300, fontSize: 13 },
  gate: { alignItems: "center", justifyContent: "center", gap: 12, padding: 16, backgroundColor: colors.violet800 },
  gateText: { color: colors.white, textAlign: "center", fontSize: 14, lineHeight: 20 },
  gateButton: { backgroundColor: colors.yellow500, borderRadius: radius.sm, paddingHorizontal: 16, paddingVertical: 10 },
  gateButtonText: { color: colors.violet900, fontWeight: "800" },
});
