/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { collectNodes, textContent } from "./vnode.ts";
import { AppHeader, syncIndicator } from "../src/components/app-header.tsx";
import type { Place } from "@tamia/domain";

describe("syncIndicator", () => {
  test("nothing when synced, a cloud when offline or failed, syncing while a sync runs", () => {
    expect(syncIndicator("idle", 0)).toBe("synced");
    expect(syncIndicator("syncing", 2)).toBe("syncing");
    expect(syncIndicator("syncing", 0)).toBe("syncing");
    expect(syncIndicator("idle", 3)).toBe("offline");
    expect(syncIndicator("error", 0)).toBe("offline");
  });
});

describe("AppHeader", () => {
  const places: Place[] = [
    { id: "p1", name: "Bottega Alfa", radius: 100, position: null, favorite: false },
    { id: "p2", name: "Mercato Beta", radius: 150, position: null, favorite: false },
  ];
  const base = { places, syncStatus: "idle" as const, pendingCount: 0, logoDrawing: false as const, onLogoCycle: () => {}, detectedPlaceId: null, onSelectMode: () => {} };

  test("renders wordmark, Luoghi link and chips, with no sync, history or banner controls", () => {
    let selectedMode: unknown = null;
    const tree = AppHeader({ ...base, mode: "home", detectedPlaceId: "p2", onSelectMode: (m) => (selectedMode = m) });
    const nodes = collectNodes(tree);
    expect(nodes.some((n) => n.type === "h1" && textContent(n) === "Tamia")).toBe(true);

    const luoghi = nodes.find((n) => n.type === "a" && n.props.href === "#/luoghi");
    expect(textContent(luoghi)).toContain("Luoghi");

    const casa = nodes.find((n) => n.type === "button" && textContent(n).includes("Casa"));
    const beta = nodes.find((n) => n.type === "button" && textContent(n).includes("Mercato Beta"));
    const alfa = nodes.find((n) => n.type === "button" && textContent(n).includes("Bottega Alfa"));
    expect(casa?.props["aria-pressed"]).toBe(true);
    expect(beta?.props["aria-pressed"]).toBe(false);
    (beta!.props.onClick as () => void)();
    expect(selectedMode).toEqual({ placeId: "p2" });
    // The GPS dot is on the detected place only.
    expect(collectNodes(beta).some((n) => n.props.class === "mode-chip-gps")).toBe(true);
    expect(collectNodes(alfa).some((n) => n.props.class === "mode-chip-gps")).toBe(false);

    expect(nodes.filter((n) => n.type === "button" && !String(n.props.class).includes("mode-chip"))).toEqual([]);
    expect(textContent(tree)).not.toContain("Sincronizz");
    expect(nodes.some((n) => n.props["data-testid"] === "store-context-banner")).toBe(false);
    expect(tree.props.class).not.toContain("is-store");
    expect(tree.props["data-sync"]).toBe("synced");
  });

  test("Store mode: blue header, active place chip, Casa goes back Home", () => {
    let selectedMode: unknown = null;
    const tree = AppHeader({ ...base, mode: { placeId: "p1" }, onSelectMode: (m) => (selectedMode = m) });
    const nodes = collectNodes(tree);
    expect(tree.props.class).toContain("is-store");
    const alfa = nodes.find((n) => n.type === "button" && textContent(n).includes("Bottega Alfa"));
    const casa = nodes.find((n) => n.type === "button" && textContent(n).includes("Casa"));
    expect(alfa?.props["aria-pressed"]).toBe(true);
    expect(casa?.props["aria-pressed"]).toBe(false);
    (casa!.props.onClick as () => void)();
    expect(selectedMode).toBe("home");
  });

  test("shows a crossed-out cloud named Offline when offline or on error, and nothing when synced", () => {
    for (const [syncStatus, pendingCount] of [["idle", 2], ["error", 0]] as const) {
      const tree = AppHeader({ ...base, mode: "home", syncStatus, pendingCount });
      const icon = collectNodes(tree).find((n) => n.props.role === "img");
      expect(icon?.props["aria-label"]).toBe("Offline");
      expect(tree.props["data-sync"]).toBe("offline");
    }
    const synced = AppHeader({ ...base, mode: "home" });
    expect(collectNodes(synced).some((n) => n.props.role === "img")).toBe(false);
  });

  test("while syncing the header is not synced; the logo redraws itself and is named only once `logoDrawing`", () => {
    const syncing = { ...base, mode: "home" as const, syncStatus: "syncing" as const, pendingCount: 1 };
    const still = AppHeader(syncing);
    expect(still.props["data-sync"]).toBe("syncing");
    expect(collectNodes(still).some((n) => n.props.role === "img")).toBe(false);

    let cycles = 0;
    const nodes = collectNodes(AppHeader({ ...syncing, logoDrawing: "sync" as const, onLogoCycle: () => cycles++ }));
    const logo = nodes.find((n) => n.props.role === "img");
    expect(logo?.props["aria-label"]).toBe("Sincronizzazione in corso");
    expect(logo?.props.class).toContain("is-drawing");
    expect(collectNodes(logo).some((n) => n.type === "svg")).toBe(true);
    (logo!.props.onAnimationIteration as () => void)();
    expect(cycles).toBe(1);
  });
});
