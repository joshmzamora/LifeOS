import { DEFAULT_ICON } from "@/lib/brand/mark";
import { manifestResponse } from "@/lib/brand/manifest";

/** The manifest of the app itself. A route and not app/manifest.ts, which would win over the pages in app/get. */
export const dynamic = "force-static";
export const GET = () => manifestResponse(DEFAULT_ICON);
