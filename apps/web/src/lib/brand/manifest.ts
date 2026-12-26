import type { MetadataRoute } from "next";
import { APPLE_STARTUP_IMAGES } from "@/app/apple-startup-images";
import { DEFAULT_ICON, ICON_COLORS, iconId, type IconLook } from "./mark";

const DESCRIPTION = "Food, gym, chores, and what to do tonight, for the people you live with.";

/** What installs from the page of one icon. `start_url` tells the app which icon it was added with. */
export function manifestFor(look: IconLook): MetadataRoute.Manifest {
  const id = iconId(look);
  const start = id === iconId(DEFAULT_ICON) ? "/" : `/?icon=${id}`;
  return {
    name: "Pod",
    short_name: "Pod",
    description: DESCRIPTION,
    id: start,
    start_url: start,
    scope: "/",
    shortcuts: [
      { name: "Gym", url: "/?view=utd#gym" },
      { name: "Dining", url: "/?view=utd#dining" },
      { name: "Events", url: "/?view=upcoming" },
    ],
    display: "standalone",
    background_color: ICON_COLORS[look.color].ground,
    theme_color: "#0b0b0d",
    orientation: "portrait-primary",
    categories: ["productivity", "lifestyle"],
    icons: [
      { src: `/icons/${id}-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `/icons/${id}-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `/icons/${id}-maskable.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

export function manifestResponse(look: IconLook): Response {
  return new Response(JSON.stringify(manifestFor(look)), { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
}

/** Everything iPhone reads from a page when it is added to the Home Screen. */
export function installMetadata(look: IconLook) {
  const id = iconId(look);
  return {
    description: DESCRIPTION,
    applicationName: "Pod",
    manifest: id === iconId(DEFAULT_ICON) ? "/manifest.webmanifest" : `/get/${id}/app.webmanifest`,
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent" as const,
      title: "Pod",
      startupImage: APPLE_STARTUP_IMAGES.map(({ file, media }) => ({ url: `/launch/${look.color}-${file}`, media })),
    },
    icons: {
      icon: [{ url: `/icons/${id}-192.png`, sizes: "192x192", type: "image/png" }],
      apple: [{ url: `/icons/${id}-180.png`, sizes: "180x180", type: "image/png" }],
    },
  };
}
