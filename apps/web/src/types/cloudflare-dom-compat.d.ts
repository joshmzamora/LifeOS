export {};

// Cloudflare's generated Worker types also declare a global Element for
// HTMLRewriter. Because this Next.js tsconfig typechecks browser and Worker code
// together, those declarations can hide the browser DOM append/prepend/before/after(Node...)
// overloads. Restore the DOM overloads for client components without changing
// runtime behavior.
declare global {
  interface Element {
    append(...nodes: (Node | string)[]): void;
    prepend(...nodes: (Node | string)[]): void;
    before(...nodes: (Node | string)[]): void;
    after(...nodes: (Node | string)[]): void;
  }
}
