export interface LifeOSPersonalizationLayers {
  profileId: string | null;
  integrationIds: string[];
  preferenceKeys: string[];
  learnedRuleIds: string[];
}

export const EMPTY_PERSONALIZATION_LAYERS: LifeOSPersonalizationLayers = {
  profileId: null,
  integrationIds: [],
  preferenceKeys: [],
  learnedRuleIds: [],
};

export function describePersonalizationLayers(layers: LifeOSPersonalizationLayers): string[] {
  const descriptions: string[] = [];
  if (layers.profileId) descriptions.push(`Profile: ${layers.profileId}`);
  if (layers.integrationIds.length > 0) descriptions.push(`${layers.integrationIds.length} integration${layers.integrationIds.length === 1 ? "" : "s"}`);
  if (layers.preferenceKeys.length > 0) descriptions.push(`${layers.preferenceKeys.length} explicit preference${layers.preferenceKeys.length === 1 ? "" : "s"}`);
  if (layers.learnedRuleIds.length > 0) descriptions.push(`${layers.learnedRuleIds.length} learned behavior rule${layers.learnedRuleIds.length === 1 ? "" : "s"}`);
  return descriptions;
}

export function mergePersonalizationLayers(
  base: LifeOSPersonalizationLayers,
  patch: Partial<LifeOSPersonalizationLayers>,
): LifeOSPersonalizationLayers {
  return {
    profileId: patch.profileId === undefined ? base.profileId : patch.profileId,
    integrationIds: patch.integrationIds ?? base.integrationIds,
    preferenceKeys: patch.preferenceKeys ?? base.preferenceKeys,
    learnedRuleIds: patch.learnedRuleIds ?? base.learnedRuleIds,
  };
}
