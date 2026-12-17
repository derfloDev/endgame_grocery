// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import viteConfig from "../vite.config";

const viteConfigSource = readFileSync(path.resolve(import.meta.dirname, "../vite.config.ts"), "utf8");
const serviceWorkerSource = readFileSync(
  path.resolve(import.meta.dirname, "./sw/service-worker.js"),
  "utf8"
);

describe("vite worker config", () => {
  it("lets Android share images and text with the installed app", () => {
    expect(viteConfigSource).toMatch(/share_target:\s*\{/);
    expect(viteConfigSource).toMatch(/action:\s*"\/share-target"/);
    expect(viteConfigSource).toMatch(/method:\s*"POST"/);
    expect(viteConfigSource).toMatch(/enctype:\s*"multipart\/form-data"/);
    expect(viteConfigSource).toMatch(/params:\s*\{\s*title:\s*"title",\s*text:\s*"text",\s*url:\s*"url",\s*files:\s*\[\{\s*name:\s*"image",\s*accept:\s*\["image\/\*"\]\s*\}\]\s*\}/);
  });

  it("sends credentials with the PWA manifest request", () => {
    expect(viteConfigSource).toMatch(/useCredentials:\s*true/);
  });

  it("keeps transformers and onnxruntime out of optimizeDeps", () => {
    expect(viteConfig.optimizeDeps?.exclude).toEqual(
      expect.arrayContaining(["@huggingface/transformers", "onnxruntime-web"])
    );
  });

  it("bundles workers as ES modules", () => {
    expect(viteConfig.worker).toEqual({ format: "es" });
  });

  it("aliases onnxruntime-web to the self-contained ort.min.js build", () => {
    // ort-web.min.js (the default browser entry) depends on onnxruntime-common as an
    // external UMD parameter that does not exist in Worker module context, causing the
    // registerBackend crash. ort.min.js bundles everything inline with no external deps.
    expect(viteConfigSource).toContain("find: /^onnxruntime-web$/");
    expect(viteConfigSource).toMatch(/replacement:\s*["']onnxruntime-web\/dist\/ort\.min\.js["']/);
  });

  it("defines the app version from the root package.json", () => {
    expect(String(viteConfig.define?.__APP_VERSION__)).toMatch(/^"\d+\.\d+\.\d+"$/);
  });

  it("registers svgr for custom SVG React icon imports", () => {
    expect(viteConfigSource).toMatch(/from\s+["']vite-plugin-svgr["']/);
    expect(viteConfigSource).toMatch(/svgr\(\)/);
  });

  it("uses injectManifest for the custom push-aware service worker", () => {
    expect(viteConfigSource).toMatch(/strategies:\s*["']injectManifest["']/);
    expect(viteConfigSource).toMatch(/srcDir:\s*["']src\/sw["']/);
    expect(viteConfigSource).toMatch(/filename:\s*["']service-worker\.js["']/);
  });

  it("precaches JSON assets for offline locale delivery", () => {
    expect(viteConfigSource).toMatch(/globPatterns:\s*\[[^\]]*json[^\]]*\]/);
  });

  it("enables the module service worker in Vite dev mode", () => {
    expect(viteConfigSource).toMatch(/devOptions:\s*\{/);
    expect(viteConfigSource).toMatch(/enabled:\s*true/);
    expect(viteConfigSource).toMatch(/type:\s*["']module["']/);
  });

  it("registers precaching and push handlers in the custom service worker", () => {
    expect(serviceWorkerSource).toMatch(/precache\(precacheManifest/);
    expect(serviceWorkerSource).toMatch(/addRoute\(\)/);
    expect(serviceWorkerSource).toMatch(/createNavigationHandler/);
    expect(serviceWorkerSource).toMatch(/const precacheManifest = self\.__WB_MANIFEST/);
    expect(serviceWorkerSource).toMatch(/precache\(precacheManifest \|\| \[\]\)/);
    expect(serviceWorkerSource).toMatch(/addEventListener\(["']push["']/);
    expect(serviceWorkerSource).toMatch(/console\.log\(["']Push event received["']/);
    expect(serviceWorkerSource).toMatch(/showNotification/);
    expect(serviceWorkerSource).toMatch(/addEventListener\(["']notificationclick["']/);
  });

  it("keeps both install icons at their required sizes and purpose", () => {
    expect(viteConfigSource).toMatch(/src:\s*["']\/icon-192\.png["'][\s\S]*?sizes:\s*["']192x192["'][\s\S]*?purpose:\s*["']any maskable["']/);
    expect(viteConfigSource).toMatch(/src:\s*["']\/icon-512\.png["'][\s\S]*?sizes:\s*["']512x512["'][\s\S]*?purpose:\s*["']any maskable["']/);
  });

  it("excludes the lazy icon worker chunk from the service worker precache", () => {
    expect(viteConfigSource).toMatch(/globIgnores:\s*\[[^\]]*iconWorker-\*/);
  });

  it("splits the React runtime into its own startup chunk", () => {
    const output = viteConfig.build?.rollupOptions?.output;
    const manualChunks = output && !Array.isArray(output) ? output.manualChunks : undefined;

    expect(typeof manualChunks).toBe("function");
    expect((manualChunks as (id: string) => string | undefined)('/node_modules/react/index.js')).toBe(
      "react-vendor"
    );
  });

  it("serves the precached app shell for offline navigations", () => {
    expect(serviceWorkerSource).toMatch(/createHandlerBoundToURL\(["']\/index\.html["']\)/);
    expect(serviceWorkerSource).toMatch(/new NavigationRoute\(/);
  });
});

  it("precaches self-hosted WOFF2 fonts for offline rendering", () => {
    expect(viteConfigSource).toMatch(/globPatterns:\s*\[[^\]]*woff2[^\]]*\]/i);
  });

  it("ships a small 192x192 install icon", () => {
    const icon = readFileSync(path.resolve(import.meta.dirname, "../public/icon-192.png"));
    // PNG signature, then the IHDR chunk with width and height.
    expect(icon.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(icon.readUInt32BE(16)).toBe(192);
    expect(icon.readUInt32BE(20)).toBe(192);
    expect(icon.length).toBeLessThan(15 * 1024);
    // Still declared as maskable in the manifest.
    expect(viteConfigSource).toMatch(/src: "\/icon-192\.png",\s+sizes: "192x192",\s+type: "image\/png",\s+purpose: "any maskable"/);
  });

  it("preloads the primary font so text does not wait for the stylesheet", () => {
    const indexHtml = readFileSync(path.resolve(import.meta.dirname, "../index.html"), "utf8");
    expect(indexHtml).toContain(
      '<link rel="preload" href="/fonts/exo-2-latin.woff2" as="font" type="font/woff2" crossorigin />'
    );
  });

  it("drops onnxruntime's unused bundled WASM binary from the build output", () => {
    const plugins = (viteConfig.plugins ?? []).flat() as Array<{ name?: string; generateBundle?: (options: unknown, bundle: Record<string, unknown>) => void }>;
    const plugin = plugins.find((candidate) => candidate?.name === "endgame:drop-unused-ort-wasm");
    const bundle: Record<string, unknown> = {
      "assets/ort-wasm-simd-threaded.asyncify-DMmc6YqF.wasm": {},
      "assets/iconWorker-abc.js": {},
      "assets/iconEmbeddings-abc.bin": {}
    };

    plugin?.generateBundle?.({}, bundle);

    expect(plugin).toBeDefined();
    expect(Object.keys(bundle)).toEqual(["assets/iconWorker-abc.js", "assets/iconEmbeddings-abc.bin"]);
  });

  it("ships the precomputed icon embeddings with the worker instead of computing them at runtime", () => {
    const worker = readFileSync(path.resolve(import.meta.dirname, "./workers/iconWorker.ts"), "utf8");

    expect(worker).toContain('iconEmbeddings.bin?url');
    expect(worker).not.toMatch(/ICON_DB\.map\(/);
  });

