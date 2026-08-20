export {};

// Cloudflare's generated Worker types also declare a global Element for
// HTMLRewriter. Because this Next.js tsconfig typechecks browser and Worker code
// together, that declaration can hide the browser DOM append(Node...) overload.
// Restore the DOM overload for client components without changing runtime code.
declare global {
  interface Element {
    append(...nodes: (Node | string)[]): void;
  }
}
