type PointerInput = {
  type?: string;
  pointerId?: number;
  button?: number;
  pointerType?: string;
  detail?: number;
};
const nativeInput = (event: unknown): PointerInput | undefined => {
  if (!event || typeof event !== "object") return undefined;
  const native = (event as { nativeEvent?: unknown }).nativeEvent ?? event;
  return native && typeof native === "object"
    ? (native as PointerInput)
    : undefined;
};
/** Identity-based consumption; never retain pooled Pixi event objects or wall-clock deadlines. */
export class GestureInputGate {
  private claims = new Map<number, { button: number; pointerType?: string }>();
  private clicks = new Map<number, { button: number; pointerType?: string }>();
  private releases = new WeakSet<object>();
  claim(pointerId: number, button: number, pointerType?: string) {
    this.claims.set(pointerId, { button, pointerType });
  }
  nextPointer(event: unknown) {
    const input = nativeInput(event);
    if (typeof input?.pointerId !== "number") return;
    this.claims.delete(input.pointerId);
    this.clicks.delete(input.pointerId);
  }
  end(event: unknown) {
    const input = nativeInput(event);
    if (
      typeof input?.pointerId !== "number" ||
      !["pointerup", "pointercancel"].includes(input.type ?? "")
    )
      return;
    const claim = this.claims.get(input.pointerId);
    if (
      !claim ||
      (input.type !== "pointercancel" && claim.button !== (input.button ?? 0))
    )
      return;
    this.claims.delete(input.pointerId);
    if (input.type === "pointercancel") {
      this.clicks.delete(input.pointerId);
      return;
    }
    this.releases.add(input);
    this.clicks.set(input.pointerId, {
      ...claim,
      pointerType: input.pointerType ?? claim.pointerType,
    });
  }
  consumeAdvance(event: unknown): boolean {
    const input = nativeInput(event);
    if (!input) return false;
    // This also handles release-to-stage when the actor's up callback never ran.
    this.end(input);
    return this.releases.has(input);
  }
  consumeClick(event: unknown): boolean {
    const input = nativeInput(event);
    if (!input || input.type !== "click" || !(input.detail! > 0)) return false;
    const id =
      typeof input.pointerId === "number"
        ? input.pointerId
        : [...this.clicks].find(
            ([, value]) =>
              value.pointerType === "mouse" &&
              value.button === (input.button ?? 0),
          )?.[0];
    if (id === undefined || this.clicks.get(id)?.button !== (input.button ?? 0))
      return false;
    this.clicks.delete(id);
    return true;
  }
  clear() {
    this.claims.clear();
    this.clicks.clear();
    this.releases = new WeakSet();
  }
}
