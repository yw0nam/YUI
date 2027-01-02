import "../src/styles.css";
import "./preview.css";
import type { Preview } from "@storybook/react-vite";
import { type Locale, setLocale } from "../src/ui/i18n";

const preview: Preview = {
  globalTypes: {
    theme: {
      description: "YUI theme (Dawn light / Hearth dark)",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [
          { value: "dawn", title: "Dawn (Day)" },
          { value: "hearth", title: "Hearth (Night)" },
        ],
        dynamicTitle: true,
      },
    },
    locale: {
      description: "YUI UI locale",
      toolbar: {
        title: "Locale",
        icon: "globe",
        items: [
          { value: "en", title: "English" },
          { value: "ko", title: "한국어" },
          { value: "ja", title: "日本語" },
        ],
        dynamicTitle: true,
      },
    },
    textScale: {
      description: "YUI text scale (--yui-text-scale)",
      toolbar: {
        title: "Text Scale",
        icon: "typography",
        items: [
          { value: "1", title: "100%" },
          { value: "1.4", title: "140%" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    theme: "dawn",
    locale: "en",
    textScale: "1",
  },
  decorators: [
    (Story, context) => {
      const theme = (context.globals.theme as "dawn" | "hearth") || "dawn";
      const locale = (context.globals.locale as Locale) || "en";
      const textScale = String(context.globals.textScale || "1");
      const surface = (context.parameters.surface as "panel" | "floating") || "panel";

      document.documentElement.dataset.theme = theme;
      document.documentElement.style.setProperty("--yui-text-scale", textScale);
      setLocale(locale);

      return (
        <div className="sb-yui-canvas" data-surface={surface} lang={locale}>
          <Story key={`${theme}:${locale}:${textScale}`} />
        </div>
      );
    },
  ],
  parameters: {
    layout: "fullscreen",
  },
};

export default preview;
