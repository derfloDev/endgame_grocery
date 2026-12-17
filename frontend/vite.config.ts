import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import svgr from "vite-plugin-svgr";

const currentDir = dirname(fileURLToPath(import.meta.url));
const rootPackageJson = JSON.parse(readFileSync(resolve(currentDir, "../package.json"), "utf8"));

/**
 * Keeps onnxruntime-web's bundled 23.5 MB WASM binary out of `dist`.
 *
 * transformers.js points onnxruntime at the version-pinned jsDelivr copy whenever it runs in a
 * (non-service) worker, which is the only place the icon model runs, and the CSP allows exactly that
 * host. onnxruntime still carries a `new URL(".wasm", import.meta.url)` fallback that makes Vite emit
 * the file, but the fallback is never reached while `env.backends.onnx.wasm.wasmPaths` is set.
 * Should the CDN setup change, remove this plugin so the local copy is shipped again.
 */
function dropUnusedOrtWasm() {
  return {
    name: "endgame:drop-unused-ort-wasm",
    generateBundle(_options: unknown, bundle: Record<string, unknown>) {
      for (const fileName of Object.keys(bundle)) {
        if (/(^|\/)ort-wasm[^/]*\.wasm$/.test(fileName)) {
          delete bundle[fileName];
        }
      }
    }
  };
}

export default defineConfig({
  envDir: "..",
  define: {
    __APP_VERSION__: JSON.stringify(rootPackageJson.version)
  },
  resolve: {
    // ort-web.min.js (the "browser" entry of onnxruntime-web) depends on onnxruntime-common as an
    // external UMD parameter — self.ort — which is never set in a Worker module context, causing the
    // "registerBackend" crash. ort.min.js is the self-contained build: it bundles onnxruntime-common
    // inline and calls its factory with no arguments, so it works in any context without globals.
    alias: [
      {
        find: /^onnxruntime-web$/,
        replacement: "onnxruntime-web/dist/ort.min.js"
      }
    ]
  },
  optimizeDeps: {
    // Both packages ship their own worker/WASM loading path and must stay out of Vite pre-bundling.
    exclude: ["@huggingface/transformers", "onnxruntime-web"]
  },
  worker: {
    // transformers.js relies on the worker bundle staying ESM so ONNX runtime can register its backend.
    format: "es"
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/[/\\]node_modules[/\\](?:react|react-dom|scheduler)[/\\]/.test(id)) {
            return "react-vendor";
          }
        }
      }
    }
  },
  test: {
    hookTimeout: 20000,
    testTimeout: 20000,
    setupFiles: "./src/test/setup.ts"
  },
  server: {
    proxy: {
      "/api": "http://localhost:4000"
    }
  },
  plugins: [
    dropUnusedOrtWasm(),
    react(),
    svgr(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src/sw",
      filename: "service-worker.js",
      registerType: "autoUpdate",
      devOptions: {
        enabled: true,
        type: "module"
      },
      // Keep manifest-link credentials, but they do not prove install-time precache access.
      // The selected Access policy exposes /service-worker.js and all documented static
      // precache resources publicly; app/API routes stay protected (see docs/SETUP.md, Cloudflare and reverse proxy).
      // Workbox is bundled. Worker/shell edge-cache bypass is a separate account setting.
      useCredentials: true,
      includeAssets: ["icon-192.png", "icon-512.png"],
      manifest: {
        name: "Endgame Grocery",
        short_name: "Grocery",
        description: "Shared grocery planning with offline reads and queued sync.",
        theme_color: "#132238",
        background_color: "#f5f0e8",
        display: "standalone",
        start_url: "/",
        // Android lists the installed app in its share sheet. The service worker answers the POST
        // (src/sw/shareTargetHandler.js) and opens /share; without it nginx redirects to /share.
        share_target: {
          action: "/share-target",
          method: "POST",
          enctype: "multipart/form-data",
          params: { title: "title", text: "text", url: "url", files: [{ name: "image", accept: ["image/*"] }] }
        },
        icons: [
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any maskable"
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable"
          }
        ]
      },
      injectManifest: {
        // Keep local WOFF2 fonts in the offline shell so typography remains available without a network connection.
        // The icon-matching worker in iconWorkerClient.ts loads on first use, so skip downloading it during the initial precache.
        // Hashed app chunks fetched for the page are reused from the HTTP cache during precache install.
        globIgnores: ["**/assets/iconWorker-*.js"],
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest,json,woff2}"]
      }
    })
  ]
});
