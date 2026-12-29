import type { PlacardStylingSettings } from '../types/placard';

export function applyCompactPlacardHeader(
  settings: PlacardStylingSettings,
  hideHeaderDetails: boolean
): PlacardStylingSettings {
  if (!hideHeaderDetails) return settings;
  return {
    ...settings,
    showHeader: false,
    showEmiratesLogo: false,
    showInbound: false,
    showRemarks: false,
  };
}
