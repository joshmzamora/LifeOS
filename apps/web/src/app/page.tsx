import { ContextualTodayCompanion } from "@/components/contextual-today-companion";
import { DesktopWebChrome } from "@/components/desktop-web-chrome";
import { GymSurface } from "@/components/gym-surface";
import { LifeOSApp } from "@/components/lifeos-app";
import { MobileQuietAssistant } from "@/components/mobile-quiet-assistant";
import { MobileSelectedDateBridge } from "@/components/mobile-selected-date-bridge";
import { NativeContextInteractions } from "@/components/native-context-interactions";
import { NativeRuntimePolish } from "@/components/native-runtime-polish";
import { NativeSystemBehavior } from "@/components/native-system-behavior";
import { NativeTactileBridge } from "@/components/native-tactile-bridge";
import { NativeTabletChrome } from "@/components/native-tablet-chrome";
import { NoteContextApproval } from "@/components/note-context-approval";
import { NotesSurface } from "@/components/notes-surface";
import { OfflineMutationStatus } from "@/components/offline-mutation-status";
import { OutlookCalendarIntegration } from "@/components/outlook-calendar-integration";
import { PersonalProfileBootstrap } from "@/components/personal-profile-bootstrap";
import { ProactiveWhatNowSurface } from "@/components/proactive-what-now-surface";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { TabletMoreNotes } from "@/components/tablet-more-notes";
import { TodoSurface } from "@/components/todo-surface";
import { UnifiedMobileNavigation } from "@/components/unified-mobile-navigation";
import { UniversalCommand } from "@/components/universal-command";
import { UtdIntegrationSurface } from "@/components/utd-integration-surface";
import { WeekNativeCalendarBridge } from "@/components/week-native-calendar-bridge";
import { WorkspacePersonalStateSync } from "@/components/workspace-personal-state-sync";
import "./native-tablet.css";
import "./utd-hub-shell.css";
import "./mobile-polish.css";
import "./phone-final.css";
import "./simple-native-mobile.css";
import "./simple-native-composer.css";
import "./mobile-sheet-polish.css";
import "./quiet-mobile-add.css";
import "./desktop-web.css";
import "./desktop-web-responsive.css";
import "./today-clean.css";
import "./today-hierarchy.css";
import "./iphone-coordinator-fixes.css";
import "./todo-native-shell.css";
import "./native-tactile.css";
import "./native-system-behavior.css";
import "./week-apple-native.css";
import "./week-native-direct.css";
import "./native-ui-clean.css";
import "./native-navigation-clean.css";
import "./today-native-focus.css";
import "./add-item-native.css";
import "./inbox-settings-native.css";
import "./inbox-settings-native-structure.css";
import "./native-secondary-surfaces.css";
import "./native-ui-consistency.css";

export default function Home() {
  return (
    <>
      <PersonalProfileBootstrap />
      <WorkspacePersonalStateSync />
      <LifeOSApp />
      <WeekNativeCalendarBridge />
      <TodoSurface />
      <DesktopWebChrome />
      <NativeContextInteractions />
      <NativeTactileBridge />
      <NativeSystemBehavior />
      <NativeRuntimePolish />
      <MobileSelectedDateBridge />
      <MobileQuietAssistant />
      <NativeTabletChrome />
      <TabletMoreNotes />
      <UtdIntegrationSurface />
      <OutlookCalendarIntegration />
      <GymSurface />
      <NotesSurface />
      <NoteContextApproval />
      <UnifiedMobileNavigation />
      <ProactiveWhatNowSurface />
      <ContextualTodayCompanion />
      <UniversalCommand />
      <OfflineMutationStatus />
      <ServiceWorkerRegistrar />
    </>
  );
}
