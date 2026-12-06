import { updateNativeAnimationBlending, type NativeBlendRow } from "./native-blending.ts";
import type { AnimationState, TrackEntry } from '@esotericsoftware/spine-core';

/** Main interaction is native track0; optional native skin rows own companion tracks. */
export class InteractionPlayback {
  private state: AnimationState;
  private story?: {name:string;loop:boolean};
  private active=false;
  private returning?: TrackEntry;
  private afterEntry?: TrackEntry;
  private blendRows?: readonly NativeBlendRow[];
  private blendListener = { start: (entry: TrackEntry) => {
    if (entry.trackIndex === 0 && entry.animation)
      updateNativeAnimationBlending(this.state, this.blendRows, entry.animation.name);
  }};
  readonly mix=.30000001192092896;
  constructor(state: AnimationState, blendRows?: readonly NativeBlendRow[]) {
    this.state=state;
    this.blendRows=blendRows;
    state.addListener(this.blendListener);
  }
  setBlendingRows(rows: readonly NativeBlendRow[] | undefined): void {
    this.blendRows=rows;
    const name=this.state.getCurrent(0)?.animation?.name;
    if(name)updateNativeAnimationBlending(this.state, rows, name);
  }
  dispose(): void { this.state.removeListener(this.blendListener); }
  private refresh() {
    if(this.returning && this.state.getCurrent(0)===this.returning) {
      this.active=false;
      this.returning=undefined;
    }
  }
  get isActive(): boolean { this.refresh(); return this.active; }
  setStory(name:string,loop:boolean): void {
    this.refresh();
    this.story={name,loop};
    if(this.active) {
      if(this.returning) {
        const animation=this.state.data.skeletonData.findAnimation(name)!;
        this.returning.animation=animation;
        this.returning.loop=loop;
        this.returning.animationStart=0;
        this.returning.animationEnd=animation.duration;
      }
      return;
    }
    this.state.setAnimation(0,name,loop);
  }
  play(name:string,loop:boolean): void {
    this.refresh();
    if(!this.active) {
      const previous=this.state.getCurrent(0);
      if(previous?.animation) this.story={name:previous.animation.name,loop:previous.loop};
    }
    this.active=true;
    this.returning=undefined;
    this.afterEntry=undefined;
    this.state.setAnimation(0,name,loop).mixDuration=this.mix;
    this.state.update(0);
  }
  end(name:string,after?:string): void {
    this.play(name,false);
    let tail=this.state.getCurrent(0)!;
    if(after) {
      const duration=tail.animation!.duration;
      this.afterEntry=this.state.addAnimation(0,after,true,duration);
      this.afterEntry.mixDuration=this.mix;
      tail=this.afterEntry;
    }
    if(this.story) {
      this.returning=this.state.addAnimation(0,this.story.name,this.story.loop,tail.animation!.duration);
      this.returning.mixDuration=this.mix;
    }
  }
  /** Only the queued Smash End2 entry owns this notification, once. */
  takeEnd2(entry:TrackEntry): boolean {
    if(entry!==this.afterEntry)return false;
    this.afterEntry=undefined;
    return true;
  }
  cancel(): void {
    this.refresh();
    if(this.active) {
      if(this.story) this.state.setAnimation(0,this.story.name,this.story.loop).mixDuration=this.mix;
      else this.state.clearTrack(0);
    }
    this.active=false;
    this.returning=undefined;
    this.afterEntry=undefined;
  }
}
