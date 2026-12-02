import { existsSync } from "node:fs";
import path from "node:path";

const ICON_DIR = path.join(path.dirname(require.resolve("lucide-react/package.json")), "dist", "esm", "icons");
const cache = new Map<string, string | null>();

type IconNode = Array<[string, Record<string, string>]>;

const escape = (v: string) => v.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A Lucide icon as SVG markup, for the icons T3 projects are given. Null when there is no such icon. */
export async function lucideSvg(name: string): Promise<string | null> {
  if (!/^[a-z0-9-]{1,64}$/.test(name)) return null;
  if (cache.has(name)) return cache.get(name)!;
  const file = path.join(ICON_DIR, `${name}.mjs`);
  let svg: string | null = null;
  if (existsSync(file)) {
    const { __iconData } = (await import(file)) as { __iconData?: { node: IconNode } };
    if (__iconData) {
      const body = __iconData.node
        .map(([tag, attrs]) => {
          const list = Object.entries(attrs)
            .filter(([k]) => k !== "key")
            .map(([k, v]) => `${k}="${escape(String(v))}"`)
            .join(" ");
          return `<${tag} ${list}/>`;
        })
        .join("");
      svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
    }
  }
  cache.set(name, svg);
  return svg;
}
