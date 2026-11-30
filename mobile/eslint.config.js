// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    // Resolve o atalho "@/..." do tsconfig.json.
    settings: { "import/resolver": { typescript: { project: "./tsconfig.json" } } },
    rules: {
      "@typescript-eslint/array-type": "off",
      // As telas carregam dados com `useEffect(() => { load(); })`, que grava o
      // estado depois do await: fica como aviso em vez de erro.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
]);
