// The shipped EisiaFridge battle skeleton references an absent atlas region.
// Unity's quiet SkeletonDataAsset lookup leaves this slot empty.
export function nativeEmptySlot(assetId: string, error: unknown): boolean {
  return assetId === "ccc8ce8bccda09307034" &&
    /\bRegion not found in atlas: BOdy \(region attachment: BOdy\)(?:\r?\n|$)/.test(String(error));
}
