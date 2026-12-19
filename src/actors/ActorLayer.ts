import {
  Assets,
  Container,
  Point,
  type FederatedPointerEvent,
  type IDestroyOptions,
  type DisplayObject,
} from "pixi.js";
import { Spine } from "@esotericsoftware/spine-pixi";
import type {
  AnimationStateListener,
  Bone,
} from "@esotericsoftware/spine-core";
import { useAtlasDimensions } from "./atlas-size.ts";
import { resolveCapabilities } from "./capabilities.ts";
import {
  GestureMachine,
  type Gesture,
  type GestureConfig,
  type GestureEvent,
} from "./gestures.ts";
import { RevisionGate } from "./lifecycle.ts";
import { GestureInputGate } from "./input-gate.ts";
import { installManualPose, advancePose } from "./pose.ts";
import { InteractionPlayback } from "./playback.ts";
import { followPosition, verifiedSkeletonScale } from "./deformation.ts";
import { DeferredInteractionEnd } from "./end-gate.ts";
import { PinchBounce, easeInElastic17 } from "./bounce.ts";
import {nativeStorySkin} from '../engine/actor-variants.ts';
import {nativeStoryAnimation,nativeBattleStanding} from './native-animation.ts';
import type {NativeBlendRow} from './native-blending.ts';
import { withStoryClips, type StorySpineClip } from './story-clip.ts';
import { nativeEmptySlot } from './native-empty-slot.ts';

export interface ActorAsset {
  id: string;
  skeletonUrl: string;
  atlasUrl: string;
  authoredClips?: StorySpineClip[];
  scale?: number;
  /** Original Unity SkeletonDataAsset import scale, independent of display scale. */
  unitySkeletonScale?: number;
}
export interface ActorPose {
  slot: number;
  asset: ActorAsset;
  x: number;
  y: number;
  scale: number;
  flip: boolean;
  alpha: number;
  animation?: string;
  loop?: boolean;
  skin?: string;
  nativeSkinDefault?:string;
  nativeMotion?:{requested?:string;characterType:number};
  blendingRows?:readonly NativeBlendRow[];
  tint?: number;
  gestures?: Gesture[];
}
export interface ActorLayerOptions {
  onInteraction?: (event: {
    slot: number;
    gesture: string;
    phase: string;
  }) => void;
  onSpineEvent?: (event: { slot: number; name: string }) => void;
  /** Return true to defer release until the current voice ends. apply is once-only and revision guarded. */
  onEndRequest?: (event: {slot:number;gesture:Gesture;apply:()=>void}) => boolean;
  /** Calibration only; defaults are provisional until the target scene is measured. */
  interactionTuning?: Partial<GestureConfig> & {
    touchRadius?: number;
    unitsPerWorldUnit?: number;
  };
}
type Capabilities = ReturnType<typeof resolveCapabilities>;
type Actor = {
  pose: ActorPose;
  key: string;
  view: Container;
  spine: Spine;
  capabilities: Capabilities;
  listener: AnimationStateListener;
  playback: InteractionPlayback;
  deformationScale?: number;
  endGate: DeferredInteractionEnd;
  suppressEvents?: boolean;
  deformation?: { bone: Bone; x: number; y: number };
  bounce?: {bone:Bone;origin:Point;motion:PinchBounce;restore?:{x:number;y:number}};
};
type Session = {
  actor: Actor;
  pointer: number;
  global: Point;
  origin: Point;
  region: "head" | "pinch" | "tickle";
  bone: Bone;
  gesture?: Gesture;
  canvas?: HTMLCanvasElement;
  offset: Point;
  boneOrigin: Point;
};
type Diagnostic = { kind: string; slot?: number; [key: string]: unknown };
const assetKey = (asset: ActorAsset) =>
  JSON.stringify([asset.id, asset.skeletonUrl, asset.atlasUrl, asset.authoredClips ?? []]);
function createActorSpine(asset: ActorAsset): Spine {
  useAtlasDimensions(Assets.get(asset.atlasUrl));
  const stock = Spine.from(asset.skeletonUrl, asset.atlasUrl, {autoUpdate:false});
  if (!asset.authoredClips?.length) return stock;
  try {
    return new Spine(withStoryClips(stock.skeleton.data, asset.authoredClips), {autoUpdate:false});
  } finally {
    stock.destroy({children:true,texture:false,baseTexture:false});
  }
}
const bounded = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

/** Seven fixed story slots. Scene coordinates refer to the unmodified skeleton origin. */
export class ActorLayer extends Container {
  private actors = new Map<number, Actor>();
  private failedAssets = new Set<string>();
  private gate = new RevisionGate();
  private diagnostics: Diagnostic[] = [];
  private enabled = true;
  private blocked = false;
  private dead = false;
  private session: Session | null = null;
  private machine: GestureMachine;
  private options: ActorLayerOptions;
  private radius: number;
  private units: number;
  private suppressCanvas: HTMLCanvasElement | null = null;
  private inputGate = new GestureInputGate();
  private inputRoots = new Set<DisplayObject>();
  constructor(options: ActorLayerOptions = {}) {
    super();
    this.options = options;
    this.machine = new GestureMachine(options.interactionTuning);
    this.radius = options.interactionTuning?.touchRadius ?? 70;
    this.units = options.interactionTuning?.unitsPerWorldUnit ?? 100;
    if (
      !Number.isFinite(this.radius) ||
      this.radius <= 0 ||
      !Number.isFinite(this.units) ||
      this.units <= 0
    )
      throw new Error("Invalid actor interaction calibration");
    this.eventMode = "passive";
    if(typeof window!=='undefined')window.addEventListener('blur',this.blur);
  }
  private report(value: Diagnostic) {
    this.diagnostics.push(value);
    if (this.diagnostics.length > 256) this.diagnostics.shift();
  }
  /** Original skeleton origin; no bounds-derived pivot. Caller may animate this transform. */
  getActorView(slot: number): Container | undefined {
    return this.actors.get(slot)?.view;
  }
  /** Returns true only for a native release belonging to an accepted actor gesture. */
  consumeAdvance(event?: FederatedPointerEvent | Event): boolean {
    if (this.dead || !this.inputGate.consumeAdvance(event)) return false;
    // Pixi dispatches capture and bubble listeners at the same target when
    // the retargeted tap is the stage itself; stopPropagation alone is insufficient.
    event?.stopImmediatePropagation();
    event?.preventDefault();
    return true;
  }
  private guardTap = (event: FederatedPointerEvent) => {
    this.consumeAdvance(event);
  };
  private trackPointer = (event: FederatedPointerEvent) => {
    this.inputGate.nextPointer(event);
  };
  private attachInputRoot(root: DisplayObject) {
    if (this.inputRoots.has(root)) return;
    this.inputRoots.add(root);
    root.on("pointertapcapture", this.guardTap);
    // Pixi 7 notifyListeners has a single-listener fast path that ignores a
    // flag set in the preceding AT_TARGET capture pass. Keeping this guard
    // in the bubble list makes other tap listeners use the checked array path.
    root.on("pointertap", this.guardTap);
    root.on("pointerdowncapture", this.trackPointer);
  }
  /** Live SkeletonGraphic-equivalent color, separate from wrapper alpha/transform. */
  getColor(
    slot: number,
  ): { r: number; g: number; b: number; a: number } | undefined {
    return this.actors.get(slot)?.spine.skeleton.color;
  }
  /** Changes attachments only; preserves both track entries, time, pointer state and transform. */
  setSkin(slot: number, skin: string): boolean {
    const actor = this.actors.get(slot);
    if (this.dead || !actor) return false;
    const skeleton = actor.spine.skeleton;
    if (!skeleton.data.findSkin(skin)) {
      this.report({ kind: "missing-skin", slot, skin });
      return false;
    }
    actor.suppressEvents = true;
    try {
      skeleton.setSkinByName(skin);
      skeleton.setSlotsToSetupPose();
      // Reapply the current animation pose without state.update(0), which may advance queued entries.
      actor.spine.state.apply(skeleton);
      skeleton.updateWorldTransform();
      actor.pose = { ...actor.pose, skin };
      return true;
    } finally {
      actor.suppressEvents = false;
    }
  }
  /** Updates the current story animation or the return queued behind an active interaction. */
  playAnimation(slot: number, name: string, loop = true): boolean {
    const actor = this.actors.get(slot);
    if (this.dead || !actor) return false;
    if (!actor.spine.skeleton.data.findAnimation(name)) {
      this.report({ kind: "missing-animation", slot, animation: name });
      return false;
    }
    actor.pose = { ...actor.pose, animation: name, loop };
    this.clearBounce(actor);
    if(actor.endGate.pending) {
      actor.endGate.invalidate();
      actor.playback.cancel();
    }
    actor.playback.setStory(name, loop);
    return true;
  }
  restoreMonitorPhase(slot:number,elapsed:(names:string[],animation:string,asset:ActorAsset)=>number):void{
    const actor=this.actors.get(slot),current=actor?.spine.state.getCurrent(0)?.animation;
    if(!actor||!current)return;
    const seconds=elapsed(actor.spine.skeleton.data.animations.map(a=>a.name),current.name,actor.pose.asset);
    if(seconds<=0)return;
    actor.suppressEvents=true;
    try{advancePose(actor.spine,seconds);}finally{actor.suppressEvents=false;}
  }
  getDiagnostics(): unknown[] {
    return structuredClone([
      ...this.diagnostics,
      ...[...this.actors.values()].map((actor) => ({
        kind: "actor-state",
        slot: actor.pose.slot,
        asset: actor.pose.asset.id,
        x: actor.view.x,
        y: actor.view.y,
        scale: actor.view.scale.x,
        alpha: actor.view.alpha,
        skin: actor.spine.skeleton.skin?.name ?? null,
        animation: actor.spine.state.getCurrent(0)?.animation?.name ?? null,
        candidates: actor.capabilities.candidates,
        enabled: actor.capabilities.enabled,
        hitRegions: actor.capabilities.enabled.map((gesture) => {
          const action = actor.capabilities.actions[gesture]!,
            bone = actor.spine.skeleton.findBone(action.bone)!;
          const global = actor.spine.toGlobal(
            new Point(bone.worldX, bone.worldY),
          );
          return {
            gesture,
            bone: action.bone,
            x: bone.worldX,
            y: bone.worldY,
            globalX: global.x,
            globalY: global.y,
            radius: this.radius,
          };
        }),
      })),
    ]);
  }

  /** Decode before committing a wardrobe preference. Loader success alone only proves bytes arrived. */
  static validateAsset(asset:ActorAsset,skin?:string):void {
    let spine:Spine|undefined;
    try {
      spine=createActorSpine(asset);
      if(skin&&!spine.skeleton.data.findSkin(skin))throw Error('Missing outfit skin '+skin);
    } finally { spine?.destroy({children:true,texture:false,baseTexture:false}); }
  }
  /** Keep the wrapper and Color identities: active source move jobs hold references to both. */
  async replaceAssets(replacements:ReadonlyMap<number,Pick<ActorPose,'asset'|'skin'|'nativeSkinDefault'|'blendingRows'>>):Promise<void>{
    if(this.dead)return;
    const revision=this.gate.begin();
    const changes=[...this.actors.values()].flatMap(actor=>{
      const next=replacements.get(actor.pose.slot);
      return next&&(actor.key!==assetKey(next.asset)||actor.pose.skin!==next.skin)?[{actor,next}]:[];
    });
    await Promise.all(changes.map(({next})=>Assets.load([next.asset.skeletonUrl,next.asset.atlasUrl])));
    if(!this.gate.isCurrent(revision))return;
    const staged:{actor:Actor;next:Pick<ActorPose,'asset'|'skin'|'nativeSkinDefault'|'blendingRows'>;spine:Spine}[]=[];
    try {
      for(const {actor,next} of changes){
        const spine=createActorSpine(next.asset);
        staged.push({actor,next,spine});installManualPose(spine);
        const skinName=next.nativeSkinDefault?nativeStorySkin(next.skin,next.nativeSkinDefault,spine.skeleton.data.skins.map(s=>s.name)):next.skin;
        const skin=skinName?spine.skeleton.data.findSkin(skinName):spine.skeleton.data.defaultSkin;
        if(next.skin&&!skin)throw Error('Missing outfit skin '+next.skin);
        if(skin)spine.skeleton.setSkin(skin);
        spine.skeleton.setSlotsToSetupPose();
        actor.spine.state.tracks.forEach((old,index)=>{
          if(!old?.animation)return;
          // Wardrobe changes terminate the old costume's reaction (and its queued End2).
          // Resume the authored story instead of stranding a copied End without its return queue.
          if(index===0&&(actor.playback.isActive||actor.pose.nativeMotion)){
            const motion=actor.pose.nativeMotion;
            const story=motion?nativeStoryAnimation(motion.requested,nativeBattleStanding(motion.characterType),spine.skeleton.data.animations.map(a=>a.name)).name:actor.pose.animation;
            if(story&&spine.skeleton.data.findAnimation(story))spine.state.setAnimation(0,story,actor.pose.loop??true);
            else this.report({kind:'missing-animation',slot:actor.pose.slot,animation:story});
            return;
          }
          if(spine.skeleton.data.findAnimation(old.animation.name)){
            const entry=spine.state.setAnimation(index,old.animation.name,old.loop);
            entry.trackTime=old.trackTime;entry.timeScale=old.timeScale;
          }else this.report({kind:'missing-animation',slot:actor.pose.slot,animation:old.animation.name});
        });
        spine.skeleton.color=actor.spine.skeleton.color;
        advancePose(spine,0);
      }
    } catch(error) {
      for(const item of staged)item.spine.destroy({children:true,texture:false,baseTexture:false});
      throw error;
    }
    this.cancelInteraction();
    for(const {actor,next,spine} of staged){
      this.clearBounce(actor);actor.endGate.invalidate();this.restoreBone(actor);
      const old=actor.spine,index=actor.view.getChildIndex(old);
      old.state.removeListener(actor.listener);
      actor.view.removeChild(old);actor.view.addChildAt(spine,index);
      actor.playback.dispose();actor.spine=spine;actor.key=assetKey(next.asset);actor.pose={...actor.pose,...next};
      actor.playback=new InteractionPlayback(spine.state,next.blendingRows);actor.playback.setBlendingRows(next.blendingRows);
      actor.deformationScale=verifiedSkeletonScale(next.asset.unitySkeletonScale);
      actor.capabilities=resolveCapabilities(spine.skeleton.data.animations.map(a=>a.name),spine.skeleton.data.bones.map(b=>b.name),actor.pose.gestures);
      spine.state.addListener(actor.listener);
      old.destroy({children:true,texture:false,baseTexture:false});
    }
  }

  async apply(poses: readonly (ActorPose | null)[]): Promise<void> {
    if (this.dead) return;
    const revision = this.gate.begin();
    this.cancelInteraction();
    const wanted = new Map<number, ActorPose>();
    for (const value of poses) {
      if (!value) continue;
      if (
        !Number.isInteger(value.slot) ||
        value.slot < 0 ||
        value.slot > 6 ||
        ![
          value.x,
          value.y,
          value.scale,
          value.alpha,
          value.asset.scale ?? 1,
        ].every(Number.isFinite) ||
        value.scale < 0 ||
        (value.asset.scale ?? 1) <= 0
      ) {
        this.report({ kind: "invalid-pose", slot: value.slot });
        continue;
      }
      if (wanted.has(value.slot))
        this.report({ kind: "duplicate-slot", slot: value.slot });
      wanted.set(value.slot, {
        ...value,
        asset: { ...value.asset },
        gestures: value.gestures ? [...value.gestures] : undefined,
      });
    }
    for (const [slot, actor] of this.actors) {
      const pose = wanted.get(slot);
      if (!pose || actor.key !== assetKey(pose.asset)) {
        this.removeActor(actor);
        this.actors.delete(slot);
      }
    }
    await Promise.all(
      [...wanted.values()].map(async (pose) => {
        let actor = this.actors.get(pose.slot);
        if (actor) {
          this.applyPose(actor, pose);
          return;
        }
        if (this.failedAssets.has(assetKey(pose.asset))) return;
        let loaded = false;
        try {
          await Assets.load([pose.asset.skeletonUrl, pose.asset.atlasUrl]);
          loaded = true;
          if (!this.gate.isCurrent(revision)) return;
          const spine = createActorSpine(pose.asset);
          installManualPose(spine);
          const view = new Container();
          view.eventMode = "static";
          view.interactiveChildren = false;
          view.cursor = "pointer";
          view.addChild(spine);
          const capabilities = resolveCapabilities(
            spine.skeleton.data.animations.map((a) => a.name),
            spine.skeleton.data.bones.map((b) => b.name),
            pose.gestures,
          );
          const listener: AnimationStateListener = {
            start: (entry) => {
              if(this.dead || !actor || this.actors.get(pose.slot)!==actor || !actor.playback.takeEnd2(entry))return;
              try { this.options.onInteraction?.({slot:pose.slot,gesture:'smash',phase:'end2'}); }
              catch(error) { this.report({kind:'callback-failed',slot:pose.slot,message:String(error)}); }
            },
            event: (_entry, event) => {
              if (this.dead || this.actors.get(pose.slot) !== actor) return;
              try {
                if (actor?.suppressEvents) return;
                this.options.onSpineEvent?.({
                  slot: pose.slot,
                  name: event.data.name,
                });
              } catch (error) {
                this.report({
                  kind: "callback-failed",
                  slot: pose.slot,
                  message: String(error),
                });
              }
            },
          };
          actor = {
            pose,
            key: assetKey(pose.asset),
            view,
            spine,
            capabilities,
            listener,
            playback: new InteractionPlayback(spine.state,pose.blendingRows),
            endGate: new DeferredInteractionEnd(),
          };
          spine.state.addListener(listener);
          const record = actor;
          view.hitArea = {
            contains: (x: number, y: number) =>
              this.canHit(record) &&
              this.hit(record, new Point(x, y)) !== null &&
              !this.occluded(record, record.spine.toGlobal(new Point(x, y))),
          };
          view.on("pointerdown", (e: FederatedPointerEvent) =>
            this.pointerDown(record, e),
          );
          view.on("globalpointermove", (e: FederatedPointerEvent) => {
            if (
              this.session?.actor === record &&
              this.session.pointer === e.pointerId
            )
              this.session.global.copyFrom(e.global);
          });
          view.on("pointerup", (e: FederatedPointerEvent) =>
            this.pointerEnd(e, false),
          );
          view.on("pointerupoutside", (e: FederatedPointerEvent) =>
            this.pointerEnd(e, false),
          );
          view.on("pointercancel", (e: FederatedPointerEvent) =>
            this.pointerEnd(e, true),
          );
          view.on("pointertap", (e: FederatedPointerEvent) => {
            this.consumeAdvance(e);
          });
          this.actors.set(pose.slot, record);
          this.addChild(view);
          this.applyPose(record, pose);
          this.report({
            kind: "capabilities",
            slot: pose.slot,
            asset: pose.asset.id,
            skins: spine.skeleton.data.skins.map((s) => s.name),
            animations: spine.skeleton.data.animations.map((a) => a.name),
            candidates: capabilities.candidates,
            enabled: capabilities.enabled,
            permissionSpecified: pose.gestures !== undefined,
          });
          if (!pose.gestures)
            this.report({
              kind: "interaction-permission-unknown",
              slot: pose.slot,
              candidates: capabilities.candidates,
            });
        } catch (error) {
          if (loaded) this.failedAssets.add(assetKey(pose.asset));
          if (loaded && nativeEmptySlot(pose.asset.id, error)) return;
          if (this.gate.isCurrent(revision))
            this.report({
              kind: "load-failed",
              slot: pose.slot,
              asset: pose.asset.id,
              message: String(error),
            });
        }
      }),
    );
    if (this.gate.isCurrent(revision))
      for (const pose of wanted.values()) {
        const a = this.actors.get(pose.slot);
        if (a) this.setChildIndex(a.view, this.children.length - 1);
      }
  }

  private applyPose(actor: Actor, pose: ActorPose) {
    if(pose.nativeMotion)pose={...pose,animation:nativeStoryAnimation(pose.nativeMotion.requested,nativeBattleStanding(pose.nativeMotion.characterType),actor.spine.skeleton.data.animations.map(a=>a.name)).name};
    this.clearBounce(actor);
    actor.endGate.invalidate();
    const interrupted = actor.playback.isActive;
    actor.playback.cancel();
    const previous = actor.pose;
    actor.playback.setBlendingRows(pose.blendingRows);
    actor.pose = pose;
    actor.deformationScale = verifiedSkeletonScale(pose.asset.unitySkeletonScale);
    if(actor.deformationScale===undefined) this.report({kind:'interaction-bone-units-unverified',slot:pose.slot,asset:pose.asset.id,unitySkeletonScale:pose.asset.unitySkeletonScale ?? null});
    const spine = actor.spine,
      skeleton = spine.skeleton;
    actor.view.position.set(pose.x, pose.y);
    const scale = pose.scale * (pose.asset.scale ?? 1);
    actor.view.scale.set(pose.flip ? -scale : scale, scale);
    actor.view.alpha = bounded(pose.alpha, 0, 1);
    actor.view.visible = pose.alpha > 0 && scale > 0;
    const tint = pose.tint ?? 0xffffff;
    skeleton.color.set(
      ((tint >> 16) & 255) / 255,
      ((tint >> 8) & 255) / 255,
      (tint & 255) / 255,
      1,
    );
    if (previous.skin !== pose.skin || !spine.state.getCurrent(0)) {
      const name=pose.nativeSkinDefault?nativeStorySkin(pose.skin,pose.nativeSkinDefault,skeleton.data.skins.map(s=>s.name)):pose.skin;
      const skin = name
        ? skeleton.data.findSkin(name)
        : skeleton.data.defaultSkin;
      if (skin || !pose.skin) {
        if (skin) skeleton.setSkin(skin);
        else skeleton.skin = null;
        skeleton.setSlotsToSetupPose();
      } else
        this.report({ kind: "missing-skin", slot: pose.slot, skin: pose.skin });
    }
    const animation = pose.animation;
    if (animation) {
      if (!skeleton.data.findAnimation(animation))
        this.report({ kind: "missing-animation", slot: pose.slot, animation });
      else if (
        previous.animation !== animation ||
        previous.loop !== pose.loop ||
        interrupted ||
        !spine.state.getCurrent(0)
      )
        actor.playback.setStory(animation, pose.loop ?? true);
    } else if (previous.animation) {
      spine.state.clearTrack(0);
      skeleton.setToSetupPose();
    }
    actor.capabilities = resolveCapabilities(
      skeleton.data.animations.map((a) => a.name),
      skeleton.data.bones.map((b) => b.name),
      pose.gestures,
    );
    if (actor.capabilities.unavailable.length)
      this.report({
        kind: "missing-gesture-resources",
        slot: pose.slot,
        gestures: actor.capabilities.unavailable,
      });
    advancePose(spine, 0);
  }
  private canHit(actor: Actor): boolean {
    return (
      !this.dead &&
      this.enabled &&
      !this.blocked &&
      this.worldVisible &&
      this.worldAlpha > 0 &&
      actor.view.worldVisible &&
      actor.view.worldAlpha > 0 &&
      actor.pose.alpha > 0 &&
      actor.pose.scale > 0 &&
      actor.capabilities.enabled.length > 0
    );
  }
  private hit(
    actor: Actor,
    point: Point,
  ): { region: Session["region"]; bone: Bone } | null {
    let best: { region: Session["region"]; bone: Bone } | null = null,
      bestDistance = this.radius;
    for (const gesture of actor.capabilities.enabled) {
      const action = actor.capabilities.actions[gesture];
      if (!action) continue;
      const bone = actor.spine.skeleton.findBone(action.bone);
      if (!bone) continue;
      const distance = Math.hypot(point.x - bone.worldX, point.y - bone.worldY);
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = {
          region: gesture === "pat" || gesture === "smash" ? "head" : gesture,
          bone,
        };
      }
    }
    return best;
  }
  private consume(event: FederatedPointerEvent) {
    event.stopPropagation();
    event.preventDefault();
  }
  private occluded(actor: Actor, global: Point): boolean {
    const index = this.getChildIndex(actor.view);
    for (let i = index + 1; i < this.children.length; i++) {
      const front = this.children[i];
      if (!front.worldVisible || front.worldAlpha <= 0) continue;
      for (const spine of (front as Container).children ?? [])
        for (const mesh of (spine as Container).children ?? []) {
          const shape = mesh as typeof mesh & {
            containsPoint?: (point: Point) => boolean;
          };
          if (
            shape.worldVisible &&
            shape.worldAlpha > 0 &&
            shape.containsPoint?.(global)
          )
            return true;
        }
    }
    return false;
  }
  private pointerDown(actor: Actor, event: FederatedPointerEvent) {
    if (this.session || event.button !== 0 || !this.canHit(actor)) return;
    const local = actor.spine.toLocal(event.global),
      hit = this.hit(actor, local);
    if (!hit || this.occluded(actor, event.global)) return;
    const normalized = { x: local.x / this.units, y: local.y / this.units };
    const commands = this.machine.press(
      event.pointerId,
      hit.region,
      actor.capabilities.enabled,
      normalized,
    );
    if (!this.machine.isActive) return;
    if(hit.region==='pinch')this.clearBounce(actor);
    this.cancelPendingEnd();
    actor.endGate.invalidate();
    this.consume(event);
    this.inputGate.claim(event.pointerId, event.button, event.pointerType);
    this.attachInputRoot(event.manager.rootTarget);
    const target = event.nativeEvent?.target;
    const canvas =
      typeof HTMLCanvasElement !== "undefined" &&
      target instanceof HTMLCanvasElement
        ? target
        : undefined;
    this.session = {
      actor,
      pointer: event.pointerId,
      global: new Point(event.global.x, event.global.y),
      origin: new Point(local.x, local.y),
      region: hit.region,
      bone: hit.bone,
      canvas,
      offset: new Point(),
      boneOrigin: new Point(hit.bone.data.x, hit.bone.data.y),
    };
    if (this.suppressCanvas !== canvas) {
      this.detachCanvas();
      this.suppressCanvas = canvas ?? null;
      canvas?.addEventListener("click", this.suppressClick, true);
      canvas?.addEventListener("pointerup", this.markTerminal, true);
      canvas?.addEventListener("pointercancel", this.markTerminal, true);
      canvas?.addEventListener("lostpointercapture", this.nativeCancel);
    }
    try {
      canvas?.setPointerCapture(event.pointerId);
    } catch {
      /* Synthetic pointers may have no native capture. */
    }
    window.addEventListener("pointerup", this.nativeUp);
    window.addEventListener("pointercancel", this.nativeCancel);
    window.addEventListener("blur", this.blur);
    this.dispatch(commands);
  }
  private pointerEnd(event: FederatedPointerEvent, cancel: boolean) {
    if (this.session?.pointer !== event.pointerId) return;
    this.inputGate.end(event);
    this.consume(event);
    this.finish(cancel);
  }
  private nativeUp = (event: PointerEvent) => {
    if (this.session?.pointer === event.pointerId) this.finish(false);
  };
  private nativeCancel = (event: PointerEvent) => {
    if (this.session?.pointer === event.pointerId) this.finish(true);
  };
  private blur = () => this.cancelInteraction();
  private markTerminal = (event: PointerEvent) => {
    this.inputGate.end(event);
  };
  private suppressClick = (event: MouseEvent) => {
    if (this.inputGate.consumeClick(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  private detachCanvas() {
    this.suppressCanvas?.removeEventListener("click", this.suppressClick, true);
    this.suppressCanvas?.removeEventListener(
      "pointerup",
      this.markTerminal,
      true,
    );
    this.suppressCanvas?.removeEventListener(
      "pointercancel",
      this.markTerminal,
      true,
    );
    this.suppressCanvas?.removeEventListener(
      "lostpointercapture",
      this.nativeCancel,
    );
    this.suppressCanvas = null;
  }
  private dispatch(commands: GestureEvent[], session = this.session) {
    if (!session) return;
    const actor = session.actor;
    for (const command of commands) {
      session.gesture = command.gesture;
      const action = actor.capabilities.actions[command.gesture];
      if (!action) continue;
      if (command.phase === "start" && action.start)
        actor.playback.play(action.start, true);
      if (
        command.phase === "during" &&
        command.gesture === "tickle" &&
        action.during
      )
        actor.playback.play(action.during, true);
      if (command.phase === "end") {
        actor.playback.end(action.end, action.after);
      }
      if (command.phase === "cancel")
        actor.playback.cancel();
      try {
        this.options.onInteraction?.({
          slot: actor.pose.slot,
          gesture: command.gesture,
          phase: command.phase,
        });
      } catch (error) {
        this.report({
          kind: "callback-failed",
          slot: actor.pose.slot,
          message: String(error),
        });
      }
      if (this.session !== session) break;
    }
  }
  private restoreBone(actor: Actor) {
    const d = actor.deformation;
    if (d) {
      d.bone.x = d.x;
      d.bone.y = d.y;
      actor.deformation = undefined;
    }
  }
  private clearBounce(actor:Actor) {
    const bounce=actor.bounce;
    if(!bounce)return;
    bounce.motion.cancel();
    bounce.bone.x=bounce.origin.x;
    bounce.bone.y=bounce.origin.y;
    actor.bounce=undefined;
    actor.spine.skeleton.updateWorldTransform();
  }
  private tickBounce(actor:Actor,unscaledDt:number) {
    const bounce=actor.bounce;
    if(!bounce)return;
    const position=bounce.motion.tick(unscaledDt);
    if(!position){actor.bounce=undefined;return;}
    bounce.restore={x:bounce.bone.x,y:bounce.bone.y};
    bounce.bone.x=position.x;
    bounce.bone.y=position.y;
    actor.spine.skeleton.updateWorldTransform();
    if(bounce.motion.remaining===0)actor.bounce=undefined;
  }
  private finish(cancel: boolean) {
    const session = this.session;
    if (!session) return;
    // Capture the actual dragged local position before restoring the manual pose.
    const releaseBounce=!cancel && session.gesture==='pinch' && session.actor.deformationScale!==undefined
      ? {bone:session.bone,origin:session.boneOrigin.clone(),motion:new PinchBounce(session.boneOrigin,{x:session.bone.x,y:session.bone.y},easeInElastic17)}
      : undefined;
    this.restoreBone(session.actor);
    const actor=session.actor;
    const commands=cancel ? this.machine.cancel() : this.machine.release(session.pointer);
    if(cancel) {
      actor.endGate.invalidate();
      this.dispatch(commands,session);
    } else {
      const end=commands.find(command=>command.phase==='end');
      if(end)actor.endGate.request(()=>{
        if(this.dead || this.actors.get(actor.pose.slot)!==actor)return;
        this.dispatch(commands,session);
        advancePose(actor.spine,0);
      },apply=>{
        try {return this.options.onEndRequest?.({slot:actor.pose.slot,gesture:end.gesture,apply})??false;}
        catch(error) {this.report({kind:'callback-failed',slot:actor.pose.slot,message:String(error)});return false;}
      });
      else this.dispatch(commands,session);
    }
    this.session = null;
    advancePose(session.actor.spine, 0);
    if(releaseBounce)actor.bounce=releaseBounce;
    try {
      if (session.canvas?.hasPointerCapture(session.pointer))
        session.canvas.releasePointerCapture(session.pointer);
    } catch {
      /* Canvas may have detached. */
    }
    window.removeEventListener("pointerup", this.nativeUp);
    window.removeEventListener("pointercancel", this.nativeCancel);
  }
  /** Silent visual cancellation when another voice replaces the pending release. */
  cancelPendingEnd(slot?:number):void {
    for(const actor of this.actors.values()) {
      if((slot!==undefined && actor.pose.slot!==slot)||!actor.endGate.pending)continue;
      actor.endGate.invalidate();
      this.restoreBone(actor);
      actor.playback.cancel();
      advancePose(actor.spine,0);
    }
  }
  private cancelInteraction() {
    this.finish(true);
    this.cancelPendingEnd();
    for(const actor of this.actors.values())this.clearBounce(actor);
  }
  tick(dtSeconds: number): void {
    if (this.dead || !Number.isFinite(dtSeconds) || dtSeconds < 0) return;
    const dt = Math.min(dtSeconds, 0.1);
    for (const actor of this.actors.values()) {
      this.restoreBone(actor);
      const bounce=actor.bounce;
      if(bounce?.restore) {
        bounce.bone.x=bounce.restore.x;
        bounce.bone.y=bounce.restore.y;
        bounce.restore=undefined;
      }
      advancePose(actor.spine, dt);
      this.tickBounce(actor,dtSeconds);
    }
    const session = this.session;
    if (!session) return;
    if (!this.canHit(session.actor)) {
      this.cancelInteraction();
      return;
    }
    const local = session.actor.spine.toLocal(session.global);
    const inside =
      Math.hypot(
        local.x - session.bone.worldX,
        local.y - session.bone.worldY,
      ) <= this.radius;
    this.dispatch(
      this.machine.tick(
        dt,
        { x: local.x / this.units, y: local.y / this.units },
        inside,
      ),
    );
    if (this.session !== session) return;
    if ((session.gesture === "pinch" || session.gesture === "pat") && session.actor.deformationScale!==undefined) {
      const bone = session.bone;
      const position = followPosition({
        gesture: session.gesture,
        gap: {x: local.x-session.origin.x,y: local.y-session.origin.y},
        origin: session.boneOrigin,
        current: {x: session.boneOrigin.x+session.offset.x,y:session.boneOrigin.y+session.offset.y},
        worldRotation: bone.getWorldRotationX(),
        unitySkeletonScale: session.actor.deformationScale,
        magnitude: this.units,
        dt,
      });
      session.offset.set(position.x-session.boneOrigin.x,position.y-session.boneOrigin.y);
      session.actor.deformation = { bone, x: bone.x, y: bone.y };
      bone.x = position.x;
      bone.y = position.y;
      session.actor.spine.skeleton.updateWorldTransform();
    }
  }
  setInteractionsEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.cancelInteraction();
  }
  setBlocked(blocked: boolean) {
    this.blocked = blocked;
    if (blocked) this.cancelInteraction();
  }
  private removeActor(actor: Actor) {
    this.clearBounce(actor);
    actor.endGate.invalidate();
    this.restoreBone(actor);
    actor.spine.state.removeListener(actor.listener);
    actor.spine.state.clearTracks();
    actor.view.removeAllListeners();
    actor.playback.dispose();actor.view.destroy({ children: true, texture: false, baseTexture: false });
  }
  clear(): void {
    this.gate.invalidate();
    this.cancelInteraction();
    for (const actor of this.actors.values()) this.removeActor(actor);
    this.actors.clear();
    this.detachCanvas();
  }
  override destroy(options?: boolean | IDestroyOptions): void {
    if (this.dead) return;
    this.dead = true;
    this.gate.dispose();
    this.clear();
    for (const root of this.inputRoots) {
      root.off("pointertapcapture", this.guardTap);
      root.off("pointertap", this.guardTap);
      root.off("pointerdowncapture", this.trackPointer);
    }
    this.inputRoots.clear();
    this.inputGate.clear();
    if(typeof window!=='undefined')window.removeEventListener('blur',this.blur);
    super.destroy(options);
  }
}
