import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ArchiveIcon,
  BoxIcon,
  BrandMark,
  CheckIcon,
  ChevronLeftIcon,
  CloseIcon,
  CrosshairIcon,
  GripIcon,
  ChevronDownIcon,
  CloudOffIcon,
  HomeIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from "../src/components/icons.tsx";

const webRoot = resolve(import.meta.dir, "..");

describe("inline SVG icon helpers", () => {
  const icons = [
    ["ArchiveIcon", ArchiveIcon],
    ["BoxIcon", BoxIcon],
    ["ChevronDownIcon", ChevronDownIcon],
    ["CloudOffIcon", CloudOffIcon],
    ["PinIcon", PinIcon],
    ["ChevronLeftIcon", ChevronLeftIcon],
    ["PlusIcon", PlusIcon],
    ["CheckIcon", CheckIcon],
    ["SearchIcon", SearchIcon],
    ["CloseIcon", CloseIcon],
    ["CrosshairIcon", CrosshairIcon],
    ["HomeIcon", HomeIcon],
    ["GripIcon", GripIcon],
    ["TrashIcon", TrashIcon],
  ] as const;

  test("every icon returns an accessible inline svg element", () => {
    for (const [name, Icon] of icons) {
      let node = Icon({ size: 20, class: "custom-cls" });
      if (typeof node.type === "function") {
        node = (node.type as (props: Record<string, unknown>) => typeof node)(node.props as Record<string, unknown>);
      }
      expect(node.type, name).toBe("svg");
      expect(node.props.viewBox, name).toBe("0 0 24 24");
      expect(node.props.width, name).toBe(20);
      expect(node.props.height, name).toBe(20);
      expect(node.props["aria-hidden"], name).toBe("true");
      expect(node.props.class, name).toBe("custom-cls");
    }
  });
});

describe("brand", () => {
  const icon = readFileSync(resolve(webRoot, "public/icon.svg"), "utf8");
  const meander = "M20 100V20H100V100H40V40H80V80H60";

  test("the header mark is a decorative svg on its own 120px grid", () => {
    const node = BrandMark({});
    expect(node.type).toBe("svg");
    expect(node.props.viewBox).toBe("0 0 120 120");
    expect(node.props["aria-hidden"]).toBe("true");
  });

  test("the app icon draws the meander inside the maskable safe circle", () => {
    expect(icon).toContain(meander);
    const scale = Number(icon.match(/scale\(([\d.]+)\)/)![1]);
    // The stroked meander spans 15..105: its corners are the farthest points from the centre.
    expect(Math.hypot(45, 45) * scale).toBeLessThanOrEqual(0.4 * 120);
  });

  test("the manifest takes the palette", () => {
    const manifest = JSON.parse(readFileSync(resolve(webRoot, "public/manifest.webmanifest"), "utf8"));
    expect(manifest.theme_color).toBe("#1E4E79");
    expect(manifest.background_color).toBe("#F5F3EC");
  });
});

describe("adaptive theme and zero external CDN requests", () => {
  const html = readFileSync(resolve(webRoot, "index.html"), "utf8");
  const tokens = readFileSync(resolve(webRoot, "src/tokens.css"), "utf8");
  const css = readFileSync(resolve(webRoot, "src/style.css"), "utf8");
  const withoutSvgNs = (s: string) => s.replaceAll("http://www.w3.org/2000/svg", "");

  test("index.html declares adaptive light/dark color-scheme and theme-color", () => {
    expect(html).toContain('name="color-scheme" content="light dark"');
    expect(html).toContain('media="(prefers-color-scheme: light)"');
    expect(html).toContain('media="(prefers-color-scheme: dark)"');
  });

  test("index.html and the stylesheets contain zero external CDN requests", () => {
    for (const source of [html, tokens, css]) {
      expect(withoutSvgNs(source)).not.toMatch(/https?:\/\//i);
      expect(source).not.toMatch(/@import\b/i);
    }
  });

  test("tokens.css defines the light and dark palette", () => {
    const [light, dark] = tokens.split("@media (prefers-color-scheme: dark)");
    expect(light).toContain("--bg: #f5f3ec");
    expect(light).toContain("--accent: #1e4e79");
    expect(light).toContain("--gold: #e0a83b");
    expect(dark).toContain("--bg: #0b1b2c");
    expect(dark).toContain("--card: #13283f");
  });

  test("style.css takes every colour from the tokens", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|%23[0-9a-f]{3,8}|rgba?\(|hsla?\(/i);
  });

  test("every variable used is defined", () => {
    // Tokens, plus the properties style.css registers itself because a script moves them.
    const registered = [...css.matchAll(/@property (--[\w-]+)/g)].map(([, name]) => name);
    for (const [, name] of css.matchAll(/var\((--[\w-]+)/g)) if (!registered.includes(name)) expect(tokens).toContain(`${name}:`);
  });

  test("fonts are self-hosted with their licences", () => {
    for (const file of ["instrument-sans-latin.woff2", "young-serif-latin.woff2"]) {
      expect(tokens).toContain(`url("./fonts/${file}")`);
    }
    for (const file of ["OFL-InstrumentSans.txt", "OFL-YoungSerif.txt"]) {
      expect(readFileSync(resolve(webRoot, "src/fonts", file), "utf8")).toContain("SIL Open Font License");
    }
  });
});
