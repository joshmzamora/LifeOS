/** The app itself for the website's demo. Only ever shown in a frame on /get (next.config.ts). */
import type { Metadata } from "next";
import { PodDemo } from "@/components/pod-demo";
import { bootDemo } from "@/lib/demo/demo-boot";

export const metadata: Metadata = { title: "Pod demo", robots: { index: false } };

export default function Demo() {
  return (
    <>
      {/* First, so the app never sees a frame without storage. The Worker build wraps inner functions in __name. */}
      <script id="pod-demo-boot" dangerouslySetInnerHTML={{ __html: `(() => { const __name = (named) => named; (${bootDemo.toString()})(); })();` }} />
      <PodDemo />
    </>
  );
}
