export {};

declare global {
  /**
   * Cloudflare Workers' HTMLRewriter types add global Element.before/after
   * overloads that accept string/Response/ReadableStream. During the Next.js
   * browser build those overloads can mask the standard DOM ChildNode
   * overloads, even though these calls run in the browser. Re-declare the
   * browser signatures here so DOM nodes such as HTMLButtonElement remain
   * valid insertion arguments during type checking.
   */
  interface Element {
    before(...nodes: Array<Node | string>): void;
    after(...nodes: Array<Node | string>): void;
  }
}
