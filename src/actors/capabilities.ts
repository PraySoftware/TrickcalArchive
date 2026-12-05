import type { Gesture } from "./gestures.ts";
export type Actions = {
  bone: string;
  start?: string;
  during?: string;
  end: string;
  after?: string;
};
export function resolveCapabilities(
  animations: readonly string[],
  bones: readonly string[],
  requested?: readonly Gesture[],
): {
  candidates: Gesture[];
  enabled: Gesture[];
  unavailable: Gesture[];
  actions: Partial<Record<Gesture, Actions>>;
} {
  const definitions: Record<Gesture, Actions> = {
    pinch: {
      bone: "Character_Ball_Move",
      start: "Touch_Idle",
      end: "Touch_End",
    },
    pat: { bone: "Character_Pat", start: "Pat_Idle", end: "Pat_End" },
    tickle: {
      bone: "Character_Tickle",
      start: "Tickle_Idle_1",
      during: "Tickle_Idle_2",
      end: "Tickle_End",
    },
    smash: { bone: "Character_Pat", end: "Smash_End_1", after: "Smash_End_2" },
  };
  const candidates: Gesture[] = [],
    actions: Partial<Record<Gesture, Actions>> = {};
  for (const gesture of Object.keys(definitions) as Gesture[]) {
    const a = definitions[gesture];
    if (
      bones.includes(a.bone) &&
      [a.start, a.during, a.end].every(
        (name) => !name || animations.includes(name),
      )
    ) {
      candidates.push(gesture);
      actions[gesture] = {
        ...a,
        after: a.after && animations.includes(a.after) ? a.after : undefined,
      };
    }
  }
  const enabled = [...new Set(requested ?? [])].filter((g) =>
    candidates.includes(g),
  );
  return {
    candidates,
    enabled,
    unavailable: [...new Set(requested ?? [])].filter(
      (g) => !candidates.includes(g),
    ),
    actions,
  };
}
