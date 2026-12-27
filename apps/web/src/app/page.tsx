"use client";

/**
 * Root component mount and PWA helper composition; avoid slow sequential startup requests.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
import { useState, useSyncExternalStore } from "react";
import { MobileProfilesSurface } from "@/components/mobile-profiles-surface";
import { MobilePwaLaunchScreen } from "@/components/mobile-pwa-launch-screen";
import { AppearanceController } from "@/components/appearance-controller";
import { LifeOSApp } from "@/components/lifeos-app";
import { LifeOSHaptics } from "@/components/lifeos-haptics";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { WorkspacePersonalStateSync } from "@/components/workspace-personal-state-sync";
import { PersonalProfileBootstrap } from "@/components/personal-profile-bootstrap";

// The layout stamps this before paint. Never start repositories or sync for an
// anonymous workspace while a fresh install is still choosing its first profile.
const subscribe = () => () => {};
const pending = () => document.documentElement.hasAttribute("data-lifeos-new");
const server = () => null;

export default function Home() {
  const first = useSyncExternalStore(subscribe, pending, server);
  const [started, setStarted] = useState(false);
  if (first === null) return <MobilePwaLaunchScreen ready={false} />;
  if (first && !started) return (
    <div className="app-shell">
      <MobileProfilesSurface onFirstChoice={() => setStarted(true)} />
    </div>
  );
  return (
    <>
      <AppearanceController />
      <PersonalProfileBootstrap />
      <WorkspacePersonalStateSync />
      <LifeOSApp />
      <LifeOSHaptics />
      <ServiceWorkerRegistrar />
    </>
  );
}
