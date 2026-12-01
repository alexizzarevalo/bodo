import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const outDir = path.join(root, "dist", "web");

await mkdir(outDir, { recursive: true });

const result = await Bun.build({
  entrypoints: [path.join(root, "src", "web", "main.tsx")],
  outdir: outDir,
  target: "browser",
  minify: true,
  sourcemap: "none",
  naming: "[name].[ext]",
});

if (!result.success) {
  for (const log of result.logs) {
    console.error(log);
  }
  process.exit(1);
}

await copyFile(
  path.join(root, "src", "web", "index.html"),
  path.join(outDir, "index.html")
);

await copyFile(
  path.join(root, "src", "web", "styles.css"),
  path.join(outDir, "styles.css")
);

await copyFile(
  path.join(root, "src", "web", "manifest.json"),
  path.join(outDir, "manifest.json")
);

console.log(`Built web assets to ${outDir}`);
