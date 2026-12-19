import type {UILayout} from './prefab.ts';
import {SETTINGS_ROOT} from './language-layout.ts';

export const PERF_OPTION_ROOT = SETTINGS_ROOT + '/ContentsGroup/ModeOptionGroup/PerfOverlay';

/** Clones native EpisodeAnother row inside ModeOptionGroup to toggle the Performance Panel with 100% native sprites. */
export function withPerfSettings(source: UILayout): UILayout {
  const layout = structuredClone(source);
  const from = SETTINGS_ROOT + '/ContentsGroup/ModeOptionGroup/EpisodeAnother';
  if (layout.nodes.some(n => n.path === PERF_OPTION_ROOT)) return layout;
  const sourceNodes = source.nodes.filter(n => n.path === from || n.path.startsWith(from + '/'));
  if (!sourceNodes.length) return layout;

  const ids = new Map<string, string>();
  for (const n of sourceNodes) {
    for (const id of [n.gameObjectId, ...(n.components ?? [])]) {
      if (id) ids.set(id, `web-perf:${PERF_OPTION_ROOT}:${id}`);
    }
  }
  const remap = (value: any): any =>
    typeof value === 'string'
      ? (ids.get(value) ?? (value.startsWith(from) ? PERF_OPTION_ROOT + value.slice(from.length) : value))
      : Array.isArray(value)
        ? value.map(remap)
        : value && typeof value === 'object'
          ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v)]))
          : value;

  const clonedNodes = sourceNodes.map(n => remap(n));
  layout.nodes.push(...clonedNodes);
  layout.images.push(...source.images.filter(n => n.path === from || n.path.startsWith(from + '/')).map(remap));
  layout.texts.push(...source.texts.filter(n => n.path === from || n.path.startsWith(from + '/')).map(remap));
  layout.components ??= [];
  layout.components.push(
    ...(source.components ?? [])
      .filter(c => (c.path === from || c.path.startsWith(from + '/')) && c.className !== 'StringBind')
      .map(remap),
  );

  const root = clonedNodes.find(n => n.path === PERF_OPTION_ROOT)!;
  const parent = layout.nodes.find(n => n.path === SETTINGS_ROOT + '/ContentsGroup/ModeOptionGroup');
  if (parent && parent.components?.[0] && root.components?.[0]) {
    root.transform.m_Father = {m_FileID: 0, m_PathID: parent.components[0]};
    parent.transform.m_Children ??= [];
    parent.transform.m_Children.push({m_FileID: 0, m_PathID: root.components[0]});
  }
  return layout;
}
