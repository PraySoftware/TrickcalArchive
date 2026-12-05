import type { Spine } from '@esotericsoftware/spine-pixi';

/** spine-pixi 4.1.55 applies animations during render traversal by default.
 * Actors own the pose phase so rendering cannot erase follow-bone edits or emit
 * an animation event a second time. Keep the runtime's real geometry builder.
 */
export function installManualPose(spine: Spine): void {
  const renderer = spine as unknown as {
    updateSpineTransform(): void;
    updateGeometry(): void;
    sortChildren(): void;
  };
  renderer.updateSpineTransform = () => {
    renderer.updateGeometry();
    renderer.sortChildren();
  };
}
export function advancePose(spine: Spine, dt: number): void {
  spine.update(dt);
  spine.state.apply(spine.skeleton);
  spine.skeleton.updateWorldTransform();
}
