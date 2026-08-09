interface AppleDeviceDetails {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
}

interface InstallContext extends AppleDeviceDetails {
  navigatorStandalone?: boolean;
  displayModeStandalone: boolean;
}

export function isAppleMobileDevice({ userAgent, platform, maxTouchPoints = 0 }: AppleDeviceDetails): boolean {
  return /iPhone|iPad|iPod/i.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1);
}

export function isMobileDevice(context: AppleDeviceDetails): boolean {
  return (
    isAppleMobileDevice(context) ||
    /Android|Mobile|Tablet|Silk|Kindle/i.test(context.userAgent) ||
    (/CrOS/i.test(context.userAgent) && context.coarsePointer === true)
  );
}

export function shouldRequireMobileInstall(context: InstallContext): boolean {
  return isMobileDevice(context) && !context.navigatorStandalone && !context.displayModeStandalone;
}
