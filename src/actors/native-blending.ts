import type { AnimationState } from "@esotericsoftware/spine-core";

/** Original SpineAnimationBlending table fields, selected by source SkinUid. */
export interface NativeBlendRow {
    Ani: string;
    TrackIndex: number;
    GroupUid: number;
}
/** SpineClientExtensions.UpdateAnimationBlending RVA0x6fc6520.
 * No skin context leaves unrelated tracks alone. A known skin without a matching
 * group clears tracks1+. These are ordinary replace tracks, not additive layers. */
export function updateNativeAnimationBlending(state: AnimationState, rows: readonly NativeBlendRow[] | undefined, mainName: string): void {
    if (rows === undefined) return;
    let found = false, group = 0;
    const companions: NativeBlendRow[] = [];
    if (!mainName.includes("Track_")) {
        for (const row of rows) {
            if (row.TrackIndex === 0) {
                if (!found && row.Ani === mainName) { found = true; group = row.GroupUid; }
            } else if (found && row.GroupUid === group && row.Ani && state.data.skeletonData.findAnimation(row.Ani)) {
                companions.push(row);
            }
        }
    }
    for (const row of companions)
        if (state.getCurrent(row.TrackIndex)?.animation?.name !== row.Ani)
            state.setAnimation(row.TrackIndex, row.Ani, true);
    // Native cleanup uses configured companion count+1, not an invented maxtrack.
    for (let index = companions.length + 1; index < state.tracks.length; index++) {
        const entry = state.getCurrent(index);
        if (entry) {
            entry.trackTime = 0;
            state.clearTrack(index);
        }
    }
}
