import { Text, type StyleProp, type TextStyle } from "react-native";

/** Texto com **negrito** (único realce usado no SAC e nas respostas do assistente). */
export function RichText({ children, style }: { children: string; style?: StyleProp<TextStyle> }) {
  const parts = children.split(/\*\*(.+?)\*\*/g);
  return (
    <Text style={style}>
      {parts.map((part, index) => (index % 2 ? <Text key={index} style={{ fontWeight: "800" }}>{part}</Text> : part))}
    </Text>
  );
}
