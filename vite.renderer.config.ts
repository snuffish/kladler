import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { DEFAULT_KEYS } from "./src/shared/default-keys.ts";

/** `vite preview` has the page in a browser, for the visual tests and the demo, where no preload gives it its keys. */
const previewKeys: Plugin = {
  name: "preview-keys",
  configurePreviewServer({ middlewares }) {
    middlewares.use((req, res, next) => {
      if (!/^\/(index\.html)?(\?|$)/.test(req.url ?? "")) return next();
      readFile(resolve(import.meta.dirname, "dist/renderer/index.html"), "utf8").then((html) => {
        res.setHeader("Content-Type", "text/html");
        res.end(html.replace("<head>", `<head><script>moonvaneKeys = ${JSON.stringify(DEFAULT_KEYS)}</script>`));
      }, next);
    });
  },
};

// MoonVane's renderer (src/renderer) to dist/renderer, which main serves on app://kladler.
export default defineConfig({
  root: "src/renderer",
  base: "/",
  plugins: [react(), previewKeys],
  build: {
    outDir: "../../dist/renderer",
    emptyOutDir: true,
    // The main window's page and the menu-bar panel's (plan M2), the phone's and the Tour's example's, sharing chunks.
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "src/renderer/index.html"),
        panel: resolve(import.meta.dirname, "src/renderer/panel.html"),
        phone: resolve(import.meta.dirname, "src/renderer/phone.html"),
        example: resolve(import.meta.dirname, "src/renderer/example.html"),
      },
      // React has its own chunk so the answer panel can share it with the main window cleanly.
      output: {
        // Shiki and its grammars load only when code is first coloured (decisions 0024, 0032): their own folder, so the
        // bundle budget counts them apart from what the window loads.
        chunkFileNames: (chunk) =>
          chunk.moduleIds.some((id) =>
            /node_modules[\\/](@shikijs|oniguruma-to-es|regex)|src[\\/]renderer[\\/]code[\\/]highlight(-core|\.worker)/.test(
              id,
            ),
          )
            ? "assets/highlight/[name]-[hash].js"
            : "assets/[name]-[hash].js",
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
            // Small modules of the first paint that later chunks share too. As a file each, their imports weigh more
            // than some of them do. The shared styles are in it because every page starts from it, so they come before a
            // view's own and that view's rules win. In a file of styles alone, Vite links them after the views'.
            {
              name: "small",
              test: /src[\\/](ui[\\/](tokens|spark|components)\.css$|ui[\\/]components[\\/](Kbd|Button|PlanIcon|StatusRing|Divider|EmptyState|KeysFooter|ReportButton)\.tsx?$|renderer[\\/](error-text|fuzzy|lazy-view|in-view|use-gone|panel-size|\w+[\\/]place|settings[\\/]section-names)\.tsx?$|shared[\\/](copied|folders|key-map|landing|limits)\.tsx?$)/,
              priority: 1,
            },
            // What every menu and dialog of the first paint starts from, and the Tour's switch too: one file, as above.
            { name: "primitives", test: /@ui-sdk[\\/].*[\\/](use-primitive|env|sides|popup)\.js$/, priority: 1 },
          ],
        },
      },
    },
    // The page's CSP allows scripts from 'self' only; keep everything in files.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    // Electron 45 runs Chromium 142. Targeting it keeps light-dark() as written instead of a polyfill.
    target: "chrome142",
    cssTarget: "chrome142",
  },
  worker: {
    format: "es",
    rollupOptions: {
      output: {
        entryFileNames: "assets/highlight/[name]-[hash].js",
        chunkFileNames: "assets/highlight/[name]-[hash].js",
      },
    },
  },
});
