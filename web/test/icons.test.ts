import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  BookmarkIcon,
  CheckIcon,
  ChevronLeftIcon,
  CloseIcon,
  CrosshairIcon,
  EyeIcon,
  GripIcon,
  HistoryIcon,
  HomeIcon,
  LeafIcon,
  MapIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from "../src/components/icons.tsx";

const webRoot = resolve(import.meta.dir, "..");

describe("inline SVG icon helpers", () => {
  const icons = [
    ["LeafIcon", LeafIcon],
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

  test("style.css defines light palette and dark obsidian/mint palette tokens", () => {
    expect(css).toContain(":root");
    expect(css).toContain("@media (prefers-color-scheme: dark)");
    expect(css).toContain("#0b120e");
    expect(css).toContain("#5ee0a0");
    expect(css).toContain("#f4b860");
    expect(css).toContain("#8ea8ff");
    expect(css).toContain("#f29b9b");
  });
});
