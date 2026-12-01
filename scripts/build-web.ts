import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const outDir = path.join(root, "dist", "web");

await mkdir(outDir, { recursive: true });

const [jsResult, cssProc] = await Promise.all([
  Bun.build({
    entrypoints: [path.join(root, "src", "web", "main.tsx")],
    outdir: outDir,
    target: "browser",
    minify: true,
    sourcemap: "none",
    naming: "[name].[ext]",
  }),
  (async () => {
    const proc = Bun.spawn(
      [
        path.join(root, "node_modules", ".bin", "tailwindcss"),
        "-i",
        path.join(root, "src", "web", "styles.css"),
        "-o",
        path.join(outDir, "styles.css"),
        "--minify",
      ],
      { cwd: root, stdout: "pipe", stderr: "pipe" }
    );
    const stderr = await new Response(proc.stderr).text();
    const exit = await proc.exited;
    return { exit, stderr };
  })(),
]);

if (!jsResult.success) {
  for (const log of jsResult.logs) {
    console.error(log);
  }
  process.exit(1);
}

if (cssProc.exit !== 0) {
  console.error("Tailwind build failed:\n" + cssProc.stderr);
  process.exit(1);
}

await Promise.all([
  copyFile(path.join(root, "src", "web", "index.html"), path.join(outDir, "index.html")),
  copyFile(path.join(root, "src", "web", "manifest.json"), path.join(outDir, "manifest.json")),
  copyFile(path.join(root, "src", "web", "favicon.svg"), path.join(outDir, "favicon.svg")),
]);

console.log(`Built web assets to ${outDir}`);
