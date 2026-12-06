export interface NativeStoryAnimation {
    name: string;
    source: "authored" | "native-default";
    availability: "loaded" | "deferred" | "missing";
}
/** DialogueHero.SetSpineSetting RVA 0x79936f4: HasHeroAnimation checks both
 * decoded animations and the original lazy-name list before selecting a native
 * default. Literal18606 is Idle_1; literal18581 is Idle. This route is only for
 * authored frame Motions; custom MoveType18 retains its requested clip. */
export function nativeStoryAnimation(requested: string | undefined, battleStanding: boolean, loaded: readonly string[], deferred: readonly string[] = []): NativeStoryAnimation {
    const availability = (name: string): NativeStoryAnimation["availability"] =>
        loaded.includes(name) ? "loaded" : deferred.includes(name) ? "deferred" : "missing";
    const authored = !!requested && availability(requested) !== "missing";
    const name = authored ? requested! : battleStanding ? "Idle" : "Idle_1";
    return { name, source: authored ? "authored" : "native-default", availability: availability(name) };
}
/** Failed preparation preloads both defaults, in order, without changing the
 * chosen animation or treating the failed requested clip as successfully loaded. */
export function prepareNativeStoryAnimation(name: string, load: (name: string) => boolean): boolean {
    if (load(name)) return true;
    load("Idle_1");
    load("Idle");
    return false;
}

/** DialogueHeroModel.IsBattleStanding RVA0x7995398; includes monster routes4/5. */
export function nativeBattleStanding(type: number): boolean {
    return (type | 2) === 3 || (type & ~1) === 4;
}
