import { Animation, RotateTimeline, ScaleTimeline, TranslateTimeline, type SkeletonData, type Timeline } from '@esotericsoftware/spine-core';

export type StoryTrackKind = 'rotate' | 'translate' | 'scale';
export type StoryCurve = 'stepped' | [number, number, number, number];
export interface StoryKeyframe { time: number; x: number; y?: number; curve?: StoryCurve }
export interface StoryBoneTrack { bone: string; kind: StoryTrackKind; keys: StoryKeyframe[] }
export interface StorySpineClip { name: string; base?: string; duration: number; tracks: StoryBoneTrack[] }

function compileTrack(data: SkeletonData, track: StoryBoneTrack, duration: number): {timeline:Timeline;empty:boolean} {
  const bone = data.findBone(track.bone);
  if (!bone) throw Error('Unknown Spine bone: ' + track.bone);
  const frames = track.keys.length;
  const channels = track.kind === 'rotate' ? 1 : 2;
  const curves = track.keys.slice(0, -1).filter(key => Array.isArray(key.curve)).length * channels;
  const capacity = Math.max(1, frames);
  const timeline = track.kind === 'rotate' ? new RotateTimeline(capacity, curves, bone.index)
    : track.kind === 'translate' ? new TranslateTimeline(capacity, curves, bone.index)
    : track.kind === 'scale' ? new ScaleTimeline(capacity, curves, bone.index) : undefined;
  if (!timeline) throw Error('Unknown Spine track: ' + track.kind);
  let previous = -1, bezier = 0;
  track.keys.forEach((key, index) => {
    if (!Number.isFinite(key.time) || key.time < 0 || key.time > duration || key.time <= previous ||
      !Number.isFinite(key.x) || (!(timeline instanceof RotateTimeline) && !Number.isFinite(key.y)) ||
      (key.curve !== undefined && key.curve !== 'stepped' && !Array.isArray(key.curve))) throw Error('Invalid Spine keyframe: ' + track.bone);
    previous = key.time;
    if (timeline instanceof RotateTimeline) timeline.setFrame(index, key.time, key.x);
    else timeline.setFrame(index, key.time, key.x, key.y!);
    const next = track.keys[index + 1];
    if (key.curve === 'stepped' && next) timeline.setStepped(index);
    if (Array.isArray(key.curve)) {
      const [x1, y1, x2, y2] = key.curve;
      if (key.curve.length !== 4 || !key.curve.every(Number.isFinite) || x1 < 0 || x1 > x2 || x2 > 1 ||
        Math.max(Math.abs(y1), Math.abs(y2)) > 4) throw Error('Invalid Spine Bezier handles: ' + track.bone);
      if (!next) return;
      const dt = next.time - key.time;
      for (let channel = 0; channel < channels; channel++) {
        const from = channel === 0 ? key.x : key.y!, to = channel === 0 ? next.x : next.y!;
        const dv = to - from;
        timeline.setBezier(bezier++, index, channel, key.time, from, key.time + dt * x1, from + dv * y1,
          key.time + dt * x2, from + dv * y2, next.time, to);
      }
    }
  });
  return {timeline,empty:frames===0};
}

/** An edited timeline owns its channels. All other source timelines remain intact. */
export function compileStoryClip(data: SkeletonData, clip: StorySpineClip): Animation {
  if (!/^StoryClip_[a-zA-Z0-9_]+$/.test(clip.name) || !Number.isFinite(clip.duration) || clip.duration <= 0) {
    throw Error('Invalid authored Spine clip: ' + clip.name);
  }
  const base = clip.base ? data.findAnimation(clip.base) : null;
  if (clip.base && !base) throw Error('Unknown base Spine animation: ' + clip.base);
  const edited = clip.tracks.map(track => compileTrack(data, track, clip.duration));
  const properties = edited.flatMap(({timeline}) => timeline.getPropertyIds());
  const replaced = new Set(properties);
  if (properties.length !== replaced.size) throw Error('Duplicate Spine channels: ' + clip.name);
  const inherited = base?.timelines.filter(timeline => !timeline.getPropertyIds().some(id => replaced.has(id))) ?? [];
  // An empty edited track intentionally suppresses its inherited channel.
  return new Animation(clip.name, [...inherited, ...edited.filter(track=>!track.empty).map(track=>track.timeline)], clip.duration);
}

export function withStoryClips(data: SkeletonData, clips: readonly StorySpineClip[]): SkeletonData {
  const names = new Set(data.animations.map(animation => animation.name));
  const authored = clips.map(clip => {
    if (names.has(clip.name)) throw Error('Duplicate Spine animation: ' + clip.name);
    names.add(clip.name);
    return compileStoryClip(data, clip);
  });
  return Object.assign(Object.create(Object.getPrototypeOf(data)), data, { animations: [...data.animations, ...authored] });
}

