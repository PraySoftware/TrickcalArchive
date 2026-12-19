import {Application, Assets} from 'pixi.js';
import {Spine} from '@esotericsoftware/spine-pixi';
import {useAtlasDimensions} from '../actors/atlas-size.ts';

export interface TheaterSpineHandle {
  play(anim: string, returnTo?: string): void;
  destroy(): void;
}

export interface TheaterSpineItem {
  skeletonUrl: string;
  atlasUrl: string;
  animation: string;
  skin?: string;
  scale?: number;
  anchorX?: number;
  anchorY?: number;
  offsetX?: number;
  offsetY?: number;
  flipX?: boolean;
  timeScale?: number;
}

export interface TheaterSpineOptions extends TheaterSpineItem {
  width: number;
  height: number;
}

function configureSpine(
  spine: Spine,
  item: TheaterSpineItem,
  width: number,
  height: number,
): (name: string) => string | undefined {
  if (item.skin && spine.skeleton.data.findSkin(item.skin)) {
    spine.skeleton.setSkinByName(item.skin);
    spine.skeleton.setSlotsToSetupPose();
  } else {
    const defaultSkin =
      spine.skeleton.data.findSkin('Normal') ??
      spine.skeleton.data.findSkin('default') ??
      spine.skeleton.data.skins[0];
    if (defaultSkin) {
      spine.skeleton.setSkin(defaultSkin);
      spine.skeleton.setSlotsToSetupPose();
    }
  }

  const pickAnim = (name: string) =>
    spine.skeleton.data.findAnimation(name)?.name ??
    spine.skeleton.data.findAnimation('Idle_1')?.name ??
    spine.skeleton.data.findAnimation('Idle')?.name ??
    spine.skeleton.data.animations[0]?.name;

  const baseAnim = pickAnim(item.animation);
  if (baseAnim) {
    spine.state.setAnimation(0, baseAnim, true);
  }
  if (item.timeScale !== undefined) {
    spine.state.timeScale = item.timeScale;
  }
  spine.skeleton.updateWorldTransform();

  const scale = item.scale ?? 0.5;
  spine.scale.set(item.flipX ? -scale : scale, scale);
  spine.x = width * (item.anchorX ?? 0.5) + (item.offsetX ?? 0);
  spine.y = height * (item.anchorY ?? 0.96) + (item.offsetY ?? 0);
  return pickAnim;
}

export async function mountTheaterSpineGroup(
  host: HTMLElement,
  width: number,
  height: number,
  items: readonly TheaterSpineItem[],
): Promise<TheaterSpineHandle> {
  if (!items.length) return {play() {}, destroy() {}};
  const urls = Array.from(new Set(items.flatMap(it => [it.skeletonUrl, it.atlasUrl])));
  await Assets.load(urls);
  if (!host.isConnected) {
    return {play() {}, destroy() {}};
  }
  for (const it of items) {
    useAtlasDimensions(Assets.get(it.atlasUrl));
  }

  const app = new Application({
    width,
    height,
    backgroundAlpha: 0,
    antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });

  const view = app.view as HTMLCanvasElement;
  view.className = 'theater-spine-canvas';
  host.replaceChildren(view);

  const mounted: {spine: Spine; item: TheaterSpineItem; pickAnim: (name: string) => string | undefined}[] = [];
  for (const item of items) {
    const spine = Spine.from(item.skeletonUrl, item.atlasUrl);
    const pickAnim = configureSpine(spine, item, width, height);
    app.stage.addChild(spine);
    mounted.push({spine, item, pickAnim});
  }

  let destroyed = false;

  return {
    play(anim: string, returnTo?: string) {
      if (destroyed) return;
      for (const m of mounted) {
        const target = m.pickAnim(anim);
        if (!target) continue;
        const back = m.pickAnim(returnTo ?? m.item.animation);
        m.spine.state.setAnimation(0, target, false);
        if (back) {
          m.spine.state.addAnimation(0, back, true, 0);
        }
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const m of mounted) {
        try {
          m.spine.destroy({children: true, texture: false, baseTexture: false});
        } catch {
          // ignore
        }
      }
      try {
        app.destroy(true, {children: true, texture: false, baseTexture: false});
      } catch {
        // ignore
      }
    },
  };
}

export async function mountTheaterSpine(
  host: HTMLElement,
  opts: TheaterSpineOptions,
): Promise<TheaterSpineHandle> {
  return mountTheaterSpineGroup(host, opts.width, opts.height, [opts]);
}
