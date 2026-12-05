import { useEffect, useRef, useState } from 'react';
import { Application } from 'pixi.js';
import type { Spine } from '@esotericsoftware/spine-pixi';
import { SpatialEditor } from './spatial-editor.ts';
import { CharacterSound } from './character-sound.ts';
import { InteractionEffects } from './render/interaction-effects.ts';
import { ActorLayer, type ActorPose } from './actors/ActorLayer.ts';
import { loadCharacterUnit, layoutCharacters, type CharacterEntry } from './characters-model.ts';
export default function SpineStage({
  entries,
  interactions,
  arranging,
  selectedId,
  onSelect,
  onPlace,
}: {
  entries: CharacterEntry[];
  interactions: boolean;
  arranging: boolean;
  selectedId: string;
  onSelect: (id: string) => void;
  onPlace: (
    id: string,
    position: NonNullable<CharacterEntry['position']>,
    baseScale: number,
    rotation: number,
    size: number,
  ) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    runtime = useRef<{ app: Application; layer: ActorLayer; refresh: () => void }>(),
    latest = useRef({ entries, interactions, arranging, selectedId, onSelect, onPlace }),
    [error, setError] = useState('');
  latest.current = { entries, interactions, arranging, selectedId, onSelect, onPlace };
  useEffect(() => {
    let dead = false,
      revision = 0,
      lastSignature = '',
      configuredSignature = '',
      pendingApply: Promise<void> | undefined,
      frame = 0;
    const app = new Application({
      backgroundAlpha: 0,
      antialias: true,
      resolution: Math.min(devicePixelRatio, 2),
      autoDensity: true,
      width: innerWidth,
      height: innerHeight,
    });
    const canvas = app.view as HTMLCanvasElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    host.current?.appendChild(canvas);
    const events: unknown[] = [];
    const effectDefinitions = Object.fromEntries(
      [1, 2, 3, 4].map((i) => [
        `FX_StandingUI_DutchRub_${i}`,
        `/data/interactions/FX_StandingUI_DutchRub_${i}.runtime.json`,
      ]),
    );
    let effects: InteractionEffects;
    const sound = new CharacterSound(
      () => latest.current.entries,
      (slot, effectId) => {
        void effects.play({ slot, effectId, bone: 'Character_Pat', front: true });
      },
      (slot) => layer.cancelPendingEnd(slot),
    );

    const layer = new ActorLayer({
      onInteraction: (event) => {
        events.push({ ...event, time: performance.now() });
        if (events.length > 100) events.shift();
        sound.enter(event);
      },
      onEndRequest: ({ slot, apply }) => sound.deferEnd(slot, apply),
    });
    effects = new InteractionEffects({
      definitions: effectDefinitions,
      getActorView: (slot) => layer.getActorView(slot),
      getBonePosition: (slot, name) => {
        const spine = layer.getActorView(slot)?.children[0] as Spine | undefined;
        const bone = spine?.skeleton.findBone(name);
        return bone ? { x: bone.worldX, y: bone.worldY } : undefined;
      },
    });
    app.stage.addChild(layer);
    const editor = new SpatialEditor(
      app,
      (slot) => layer.getActorView(slot),
      () => latest.current,
    );
    const debug = (window as unknown as { audioPlayer: Record<string, unknown> }).audioPlayer;
    if (debug) {
      debug.spatialEditor = editor;
      debug.actors = layer;
      debug.actorApp = app;
      debug.gestureEvents = events;
      debug.interactionEffects = effects;
      debug.characterSound = sound;
    }
    let wasBlocked = false;
    const block = () => {
      const blocked =
        !latest.current.interactions ||
        latest.current.arranging ||
        !!document.querySelector('[role="dialog"][data-state="open"]');
      if (blocked && !wasBlocked) {
        sound.clear();
        effects.clear();
      }
      wasBlocked = blocked;
      layer.setBlocked(!!document.querySelector('[role="dialog"][data-state="open"]'));
      layer.setInteractionsEnabled(latest.current.interactions && !latest.current.arranging);
      canvas.style.pointerEvents =
        latest.current.interactions || latest.current.arranging ? 'auto' : 'none';
      canvas.style.cursor = latest.current.arranging ? 'grab' : '';
    };
    const refresh = async () => {
      const run = ++revision;
      block();
      try {
        const selected = await Promise.all(
          latest.current.entries.map(async (entry) => {
            const unit = await loadCharacterUnit(entry.unitId),
              outfit = unit.outfits.find((o) => o.id === entry.outfitId);
            if (!outfit) throw Error(`${unit.name}的便装已不可用，请重新选择`);
            return { entry, outfit };
          }),
        );
        if (dead || run !== revision) return;
        const width = innerWidth,
          height = innerHeight;
        if (app.screen.width !== width || app.screen.height !== height)
          app.renderer.resize(width, height);
        const library = document.querySelector('.library-panel')?.getBoundingClientRect(),
          player = document.querySelector('.player-panel')!.getBoundingClientRect(),
          title = document.querySelector('.now-playing')!.getBoundingClientRect();
        const left = width < 600 ? 12 : 28,
          right = library && library.left > width * 0.45 ? library.left - 20 : width - left;
        const bottom = player.left > right ? height - 20 : player.top - 14;
        const top = Math.min(Math.max(120, title.bottom + 16), bottom - 120);
        const area = {
          x: left,
          y: top,
          width: Math.max(100, right - left),
          height: Math.max(90, bottom - top),
        };
        const layout = layoutCharacters(
          selected.map((s) => s.outfit.bounds),
          area,
        );
        const poses: ActorPose[] = selected.map(({ entry, outfit }, i) => ({
          slot: i,
          asset: outfit.actor,
          ...layout[i],
          ...(entry.position
            ? {
                x: area.x + entry.position.x * area.width,
                y: area.y + entry.position.y * area.height,
              }
            : {}),
          scale: (entry.baseScale ?? layout[i].scale) * (entry.size ?? 1),
          rotation: ((entry.rotation ?? 0) * Math.PI) / 180,
          flip: false,
          alpha: 1,
          animation: outfit.animations.some((a) => a.name === entry.animation)
            ? entry.animation
            : outfit.defaultAnimation,
          loop: entry.loop,
          skin: outfit.skin,
          gestures: outfit.gestures,
        }));
        const order = selected
          .map((s, i) => ({ id: s.entry.id, slot: i, order: s.entry.order ?? i }))
          .sort((a, b) => a.order - b.order || a.slot - b.slot);
        const sortedPoses = order.map((item) => poses[item.slot]);
        const signature = JSON.stringify(sortedPoses);
        if (signature === configuredSignature && signature === lastSignature) return;
        if (signature !== lastSignature) {
          lastSignature = signature;
          sound.clear();
          effects.clear();
          sound.prepare();
          editor.configure([], area);
          pendingApply = layer.apply(sortedPoses);
        }
        // A newer identical refresh must finish the pending layout registration.
        // It invalidates this request's revision, but must not strand a visible actor.
        await pendingApply;
        if (dead || run !== revision) return;
        editor.configure(order, area);
        block();
        const states = layer.getDiagnostics().filter((d: any) => d.kind === 'actor-state');
        if (states.length !== selected.length) throw Error('部分人物资源加载失败，请重新选择便装');
        configuredSignature = signature;
        setError('');
      } catch (e) {
        if (!dead && run === revision) setError(String(e));
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => void refresh());
    };
    runtime.current = { app, layer, refresh: schedule };
    app.ticker.add(() => {
      if (!document.hidden) {
        const dt = Math.min(app.ticker.deltaMS / 1000, 0.05);
        layer.tick(dt);
        sound.tick();
        effects.tick(dt);
        editor.tick();
      }
    });
    const observer = new ResizeObserver(schedule);
    for (const selector of ['.player-panel', '.library-panel', '.now-playing']) {
      const el = document.querySelector(selector);
      if (el) observer.observe(el);
    }
    const mutation = new MutationObserver(() => {
      block();
      schedule();
    });
    mutation.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      dead = true;
      ++revision;
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutation.disconnect();
      window.removeEventListener('resize', schedule);
      runtime.current = undefined;
      sound.destroy();
      effects.destroy();
      editor.destroy();
      if (debug?.actors === layer) {
        delete debug.spatialEditor;
        delete debug.actors;
        delete debug.actorApp;
        delete debug.gestureEvents;
        delete debug.interactionEffects;
        delete debug.characterSound;
      }
      app.destroy(true, { children: true, texture: false, baseTexture: false });
    };
  }, []);
  useEffect(() => {
    runtime.current?.layer.setInteractionsEnabled(interactions && !arranging);
    runtime.current?.refresh();
  }, [entries, interactions, arranging]);
  return (
    <div className="actor-scene" ref={host} aria-label="场景人物">
      {arranging && (
        <div className="placement-hint">拖人物移动 · 拖顶部手柄旋转 · 拖右下角缩放</div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
