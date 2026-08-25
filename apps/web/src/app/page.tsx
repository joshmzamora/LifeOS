import "./desktop-todo-simple.css";
import "./dark-theme.css";
import "./responsive-presentation.css";
import "./apps-navigation-responsive.css";
import "./today-desktop-dashboard.css";
import "./calendar-profile-compare-fullscreen.css";
import "./calendar-profile-compare-time-align.css";
import "./desktop-typography-scale.css";
import "./remove-eyebrows.css";
import "./desktop-calendar-controls.css";
import "./desktop-calendar-outlook-final.css";
import "./mobile-bugfixes.css";
import "./mobile-calendar-refinement.css";
import "./mobile-calendar-focus.css";
import "./mobile-todo-accessibility.css";
import "./mobile-quick-add-hidden.css";
import "./mobile-today-recreation-order.css";
import "./gym-location-auto-find-disabled.css";
import "./mobile-gym-accessibility.css";
import "./mobile-routine-accessibility.css";
import "./mobile-calendar-compare-accessibility.css";
import "./mobile-utd-accessibility.css";
import { AddFlowEnhancer } from "@/components/add-flow-enhancer";
import { AppearanceController } from "@/components/appearance-controller";
import { AppearanceSettingsSurface } from "@/components/appearance-settings-surface";
import { CalendarClassesOnly } from "@/components/calendar-classes-only";
import { CalendarDirectAddBridge } from "@/components/calendar-direct-add-bridge";
import { CalendarEventDropPersistence } from "@/components/calendar-event-drop-persistence";
import { CalendarInteractionLayer } from "@/components/calendar-interaction-layer";
import { CalendarProfileCompare } from "@/components/calendar-profile-compare";
import { ContextualTodayCompanion } from "@/components/contextual-today-companion";
import { DailyHealthSurface } from "@/components/daily-health-dashboard";
import { DesktopCalendarWidthFix } from "@/components/desktop-calendar-width-fix";
import { DesktopWebChrome } from "@/components/desktop-web-chrome";
import { GymSurfaceWithoutLocationAutoFind } from "@/components/gym-surface-without-location-auto-find";
import { LifeOSApp } from "@/components/lifeos-app";
import { MobileCalendarFocus } from "@/components/mobile-calendar-focus";
import { MobileDesktopChrome } from "@/components/mobile-desktop-chrome";
import { MobileDiningToday } from "@/components/mobile-dining-today";
import { MobileProfilesSurface } from "@/components/mobile-profiles-surface";
import { MobileQuietAssistant } from "@/components/mobile-quiet-assistant";
import { MobileSelectedDateBridge } from "@/components/mobile-selected-date-bridge";
import { MobileUsabilityBridge } from "@/components/mobile-usability-bridge";
import { NativeContextInteractions } from "@/components/native-context-interactions";
import { NativeRuntimePolish } from "@/components/native-runtime-polish";
import { NativeTactileBridge } from "@/components/native-tactile-bridge";
import { NativeTabletChrome } from "@/components/native-tablet-chrome";
import { NoteContextApproval } from "@/components/note-context-approval";
import { NotesSurface } from "@/components/notes-surface";
import { OfflineMutationStatus } from "@/components/offline-mutation-status";
import { OutlookCalendarExperience } from "@/components/outlook-calendar-experience";
import { OutlookCalendarIntegration } from "@/components/outlook-calendar-integration";
import { PersonalProfileBootstrap } from "@/components/personal-profile-bootstrap";
import { ProactiveWhatNowSurface } from "@/components/proactive-what-now-surface";
import { ResponsiveNativeSystemBehavior } from "@/components/responsive-native-system-behavior";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { SettingsVersionSurface } from "@/components/settings-version-surface";
import { SharedCalendarEvent } from "@/components/shared-calendar-event";
import { ShoppingKindSwitchBridge } from "@/components/shopping-kind-switch-bridge";
import { TabletMoreNotes } from "@/components/tablet-more-notes";
import { TodayRecreationHours } from "@/components/today-recreation-hours";
import { TodoSurface } from "@/components/todo-surface";
import { UnifiedMobileNavigation } from "@/components/unified-mobile-navigation";
import { UniversalCommand } from "@/components/universal-command";
import { UtdIntegrationSurface } from "@/components/utd-integration-surface";
import { WeekNativeCalendarBridge } from "@/components/week-native-calendar-bridge";
import { WorkspacePersonalStateSync } from "@/components/workspace-personal-state-sync";

const APPEARANCE_INIT = `(() => {
  try {
    const value = localStorage.getItem("lifeos.appearance.v1");
    const appearance = value === "light" || value === "dark" || value === "system" ? value : "system";
    const resolved = appearance === "system"
      ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : appearance;
    const root = document.documentElement;
    root.dataset.lifeosAppearance = appearance;
    root.dataset.lifeosTheme = resolved;
    root.style.colorScheme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolved === "dark" ? "#151917" : "#f4f1e8");
  } catch {}
})();`;

export default function Home() {
  return (
    <>
      <script id="lifeos-appearance-init" dangerouslySetInnerHTML={{ __html: APPEARANCE_INIT }} />
      <AppearanceController />
      <PersonalProfileBootstrap />
      <WorkspacePersonalStateSync />
      <LifeOSApp />
      <MobileDesktopChrome />
      <MobileDiningToday />
      <TodayRecreationHours />
      <MobileProfilesSurface />
      <AppearanceSettingsSurface />
      <CalendarClassesOnly />
      <CalendarDirectAddBridge />
      <CalendarEventDropPersistence />
      <AddFlowEnhancer />
      <ShoppingKindSwitchBridge />
      <WeekNativeCalendarBridge />
      <OutlookCalendarExperience />
      <CalendarProfileCompare />
      <SharedCalendarEvent />
      <CalendarInteractionLayer />
      <MobileCalendarFocus />
      <DesktopCalendarWidthFix />
      <TodoSurface />
      <DesktopWebChrome />
      <NativeContextInteractions />
      <NativeTactileBridge />
      <ResponsiveNativeSystemBehavior />
      <NativeRuntimePolish />
      <MobileSelectedDateBridge />
      <MobileUsabilityBridge />
      <MobileQuietAssistant />
      <NativeTabletChrome />
      <TabletMoreNotes />
      <UtdIntegrationSurface />
      <OutlookCalendarIntegration />
      <DailyHealthSurface />
      <GymSurfaceWithoutLocationAutoFind />
      <NotesSurface />
      <NoteContextApproval />
      <SettingsVersionSurface />
      <UnifiedMobileNavigation />
      <ProactiveWhatNowSurface />
      <ContextualTodayCompanion />
      <UniversalCommand />
      <OfflineMutationStatus />
      <ServiceWorkerRegistrar />
    </>
  );
}
