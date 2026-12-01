import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const webSrc = path.join(root, "src", "web");

const STATIC_FILES = [
  "index.html",
  "manifest.json",
  "sw.js",
  "favicon.svg",
  "favicon.ico",
  "icon.svg",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "apple-touch-icon.png",
];

export async function buildWeb(outDir: string, opts: { dev?: boolean } = {}): Promise<void> {
  await mkdir(outDir, { recursive: true });

  await Promise.all([
    (async () => {
      const result = await Bun.build({
        entrypoints: [path.join(webSrc, "main.tsx")],
        outdir: outDir,
        target: "browser",
        minify: !opts.dev,
        sourcemap: opts.dev ? "inline" : "none",
        naming: "[name].[ext]",
      });
      if (!result.success) throw new Error(result.logs.map(String).join("\n"));
    })(),
    (async () => {
      const proc = Bun.spawn(
        [
          path.join(root, "node_modules", ".bin", "tailwindcss"),
          "-i",
          path.join(webSrc, "styles.css"),
          "-o",
          path.join(outDir, "styles.css"),
          ...(opts.dev ? [] : ["--minify"]),
        ],
        { cwd: root, stdout: "ignore", stderr: "pipe" }
      );
      const stderr = await new Response(proc.stderr).text();
      if ((await proc.exited) !== 0) throw new Error("Tailwind build failed:\n" + stderr);
    })(),
    ...STATIC_FILES.map((file) =>
      copyFile(path.join(webSrc, file), path.join(outDir, file))
    ),
  ]);
}

if (import.meta.main) {
  const outDir = path.join(root, "dist", "web");
  try {
    await buildWeb(outDir);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
  console.log(`Built web assets to ${outDir}`);
}
