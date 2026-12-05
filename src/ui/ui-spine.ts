export interface UISpineAsset {
  id: string;
  skeletonUrl: string;
  atlasUrl: string;
  scale?: number;
  skin?: string;
  animation?: string;
  loop?: boolean;
  sourceGraphic?: Record<string, unknown>;
}
export interface UISpineSetup {
  scale: number;
  skin?: string;
  animation?: string;
  loop: boolean;
  issues: string[];
}
export function resolveUISpineSetup(
  asset: UISpineAsset,
  animations: readonly string[],
  skins: readonly string[],
): UISpineSetup {
  const result: UISpineSetup = {
    scale: asset.scale ?? 1,
    loop: asset.loop ?? false,
    issues: [],
  };
  if (!Number.isFinite(result.scale) || result.scale <= 0) {
    result.scale = 1;
    result.issues.push("invalid-ui-spine-scale");
  }
  if (asset.animation) {
    if (animations.includes(asset.animation))
      result.animation = asset.animation;
    else result.issues.push("missing-ui-spine-animation");
  }
  if (asset.skin) {
    if (skins.includes(asset.skin)) result.skin = asset.skin;
    else result.issues.push("missing-ui-spine-skin");
  }
  return result;
}
