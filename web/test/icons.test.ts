import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  BookmarkIcon,
  BrandMark,
  CheckIcon,
  ChevronLeftIcon,
  CloseIcon,
  CrosshairIcon,
  EyeIcon,
  GripIcon,
  HistoryIcon,
  HomeIcon,
  MapIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from "../src/components/icons.tsx";

const webRoot = resolve(import.meta.dir, "..");

describe("inline SVG icon helpers", () => {
  const icons = [
    ["HistoryIcon", HistoryIcon],
    ["PinIcon", PinIcon],
    ["ChevronLeftIcon", ChevronLeftIcon],
    ["PlusIcon", PlusIcon],
    ["CheckIcon", CheckIcon],
    ["SearchIcon", SearchIcon],
    ["CloseIcon", CloseIcon],
    ["CrosshairIcon", CrosshairIcon],
    ["MapIcon", MapIcon],
    ["HomeIcon", HomeIcon],
    ["EyeIcon", EyeIcon],
    ["BookmarkIcon", BookmarkIcon],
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

  test("the brand mark is a decorative svg on its own 48px grid", () => {
    const node = BrandMark({ size: 30 });
    expect(node.type).toBe("svg");
    expect(node.props.viewBox).toBe("0 0 48 48");
    expect(node.props.width).toBe(30);
    expect(node.props["aria-hidden"]).toBe("true");
  });
});

describe("adaptive theme and zero external CDN requests", () => {
  const html = readFileSync(resolve(webRoot, "index.html"), "utf8");
  const css = readFileSync(resolve(webRoot, "src/style.css"), "utf8");

  test("index.html declares adaptive light/dark color-scheme and theme-color", () => {
    expect(html).toContain('name="color-scheme" content="light dark"');
    expect(html).toContain('media="(prefers-color-scheme: light)"');
    expect(html).toContain('media="(prefers-color-scheme: dark)"');
  });

  test("index.html and style.css contain zero external CDN requests", () => {
    expect(html).not.toMatch(/https?:\/\//i);
    const cssWithoutSvgNs = css.replaceAll("http://www.w3.org/2000/svg", "");
    expect(cssWithoutSvgNs).not.toMatch(/https?:\/\//i);
    expect(css).not.toMatch(/@import\b/i);
  });

  test("style.css defines the Mediterranean blue and gold palette, light and dark", () => {
    expect(css).toContain(":root");
    expect(css).toContain("@media (prefers-color-scheme: dark)");
    expect(css).toContain("--accent: #1e4e79");
    expect(css).toContain("--gold: #e0a83b");
    expect(css).toContain("--bg: #f5f3ec");
    expect(css).toContain("--bg: #0b1b2c");
  });

  test("fonts are self-hosted, not loaded from a CDN", () => {
    expect(css).toContain('url("./fonts/dm-sans-latin.woff2")');
    expect(css).toContain('url("./fonts/fraunces-latin.woff2")');
  });
});
