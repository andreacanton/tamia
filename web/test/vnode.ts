import type { VNode } from "preact";

export type El = VNode<Record<string, unknown>>;

export function collectNodes(node: unknown, out: El[] = []): El[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const child of node) collectNodes(child, out);
    return out;
  }
  const vnode = node as El;
  if (typeof vnode.type === "function") {
    const rendered = (vnode.type as (props: Record<string, unknown>) => unknown)(vnode.props ?? {});
    collectNodes(rendered, out);
    return out;
  }
  if (typeof vnode.type === "string") {
    out.push(vnode);
  }
  const children = (vnode.props as { children?: unknown } | undefined)?.children;
  if (children !== undefined) collectNodes(children, out);
  return out;
}

export function textContent(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  if (typeof node === "object") {
    const vnode = node as El;
    if (typeof vnode.type === "function") {
      return textContent((vnode.type as (props: Record<string, unknown>) => unknown)(vnode.props ?? {}));
    }
    return textContent((vnode.props as { children?: unknown } | undefined)?.children);
  }
  return "";
}
