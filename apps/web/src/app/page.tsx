import { AddFlowEnhancer } from "@/components/add-flow-enhancer";
import { CalendarRoutineLayer } from "@/components/calendar-routine-layer";
import { ContextualTodayCompanion } from "@/components/contextual-today-companion";
import { DesktopCalendarWidthFix } from "@/components/desktop-calendar-width-fix";
import { DesktopWebChrome } from "@/components/desktop-web-chrome";
import { GymSurface } from "@/components/gym-surface";
import { LifeOSApp } from "@/components/lifeos-app";
import { MobileQuietAssistant } from "@/components/mobile-quiet-assistant";
import { MobileSelectedDateBridge } from "@/components/mobile-selected-date-bridge";
import { MobileUsabilityBridge } from "@/components/mobile-usability-bridge";
import { NativeContextInteractions } from "@/components/native-context-interactions";
import { NativeRuntimePolish } from "@/components/native-runtime-polish";
import { NativeSystemBehavior } from "@/components/native-system-behavior";
import { NativeTactileBridge } from "@/components/native-tactile-bridge";
import { NativeTabletChrome } from "@/components/native-tablet-chrome";
import { NoteContextApproval } from "@/components/note-context-approval";
import { NotesSurface } from "@/components/notes-surface";
import { OfflineMutationStatus } from "@/components/offline-mutation-status";
import { OutlookCalendarExperience } from "@/components/outlook-calendar-experience";
import { OutlookCalendarIntegration } from "@/components/outlook-calendar-integration";
import { PersonalProfileBootstrap } from "@/components/personal-profile-bootstrap";
import { ProactiveWhatNowSurface } from "@/components/proactive-what-now-surface";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { SettingsVersionSurface } from "@/components/settings-version-surface";
import { ShoppingEntryAutoOpenBridge } from "@/components/shopping-entry-auto-open-bridge";
import { ShoppingKindSwitchBridge } from "@/components/shopping-kind-switch-bridge";
import { TabletMoreNotes } from "@/components/tablet-more-notes";
import { TodoAddKindPickerBridge } from "@/components/todo-add-kind-picker-bridge";
import { TodoSurface } from "@/components/todo-surface";
import { UnifiedMobileNavigation } from "@/components/unified-mobile-navigation";
import { UniversalCommand } from "@/components/universal-command";
import { UtdIntegrationSurface } from "@/components/utd-integration-surface";
import { WeekNativeCalendarBridge } from "@/components/week-native-calendar-bridge";
import { WorkspacePersonalStateSync } from "@/components/workspace-personal-state-sync";

export default function Home() {
  return (
    <>
      <PersonalProfileBootstrap />
      <WorkspacePersonalStateSync />
      <LifeOSApp />
      <TodoAddKindPickerBridge />
      <AddFlowEnhancer />
      <ShoppingEntryAutoOpenBridge />
      <ShoppingKindSwitchBridge />
      <WeekNativeCalendarBridge />
      <OutlookCalendarExperience />
      <CalendarRoutineLayer />
      <DesktopCalendarWidthFix />
      <TodoSurface />
      <DesktopWebChrome />
      <NativeContextInteractions />
      <NativeTactileBridge />
      <NativeSystemBehavior />
      <NativeRuntimePolish />
      <MobileSelectedDateBridge />
      <MobileUsabilityBridge />
      <MobileQuietAssistant />
      <NativeTabletChrome />
      <TabletMoreNotes />
      <UtdIntegrationSurface />
      <OutlookCalendarIntegration />
      <GymSurface />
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
