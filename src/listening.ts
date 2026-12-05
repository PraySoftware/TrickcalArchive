export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
}
export function decodePlaylists(value: unknown, knownIds: string[]): Playlist[] {
  if (
    !value ||
    typeof value !== 'object' ||
    !('version' in value) ||
    value.version !== 1 ||
    !('lists' in value) ||
    !Array.isArray(value.lists)
  )
    return [];
  const seen = new Set<string>(),
    known = new Set(knownIds),
    result: Playlist[] = [];
  for (const list of value.lists) {
    if (
      !list ||
      typeof list.id !== 'string' ||
      !list.id ||
      list.id === 'favorites' ||
      seen.has(list.id) ||
      typeof list.name !== 'string' ||
      !list.name.trim() ||
      !Array.isArray(list.trackIds)
    )
      continue;
    seen.add(list.id);
    result.push({
      id: list.id,
      name: list.name.trim().slice(0, 40),
      trackIds: [
        ...new Set<string>(
          list.trackIds.filter((id: unknown) => typeof id === 'string' && known.has(id)),
        ),
      ],
    });
  }
  return result;
}
export function decodeRepeatCounts(value: unknown, knownIds: string[]): Record<string, number> {
  const known = new Set(knownIds);
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([id, n]) =>
        known.has(id) && typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 9999,
    ),
  );
}
export const passedLoops = (start: number, end: number, offset: number, elapsed: number) =>
  Math.max(0, Math.floor((offset - start + Math.max(0, elapsed)) / (end - start) + 1e-9));
export const remainingPlayback = (
  start: number,
  end: number,
  offset: number,
  count: number,
  completed: number,
) => Math.max(0, (count - completed) * (end - start) - (offset - start));

export class ShuffleQueue {
  private history: string[] = [];
  private cursor = -1;
  private bag: string[] = [];
  private scope = '';
  private random: () => number;
  constructor(random: () => number = Math.random) {
    this.random = random;
  }
  reset(current: string, ids: string[]) {
    this.scope = '';
    this.ensure(ids, current);
  }
  private shuffled(ids: string[]) {
    const copy = [...ids];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
  private ensure(ids: string[], current: string) {
    const scope = JSON.stringify(ids);
    if (scope === this.scope) return;
    this.scope = scope;
    this.history = ids.includes(current) ? [current] : [];
    this.cursor = this.history.length - 1;
    this.bag = this.shuffled(ids.filter((id) => id !== current));
  }
  select(id: string, ids: string[]) {
    this.ensure(ids, id);
    if (this.history[this.cursor] === id) return;
    this.history = this.history.slice(0, this.cursor + 1);
    this.history.push(id);
    this.cursor = this.history.length - 1;
    this.bag = this.bag.filter((x) => x !== id);
  }
  private refill(current: string, ids: string[]) {
    if (!this.bag.length) {
      this.bag = this.shuffled(ids);
      if (this.bag.at(-1) === current && this.bag.length > 1)
        [this.bag[0], this.bag[this.bag.length - 1]] = [this.bag.at(-1)!, this.bag[0]];
    }
  }
  peek(current: string, ids: string[]): string | undefined {
    ids = [...new Set(ids)];
    this.ensure(ids, current);
    if (!ids.length) return;
    if (ids.includes(current) && this.history[this.cursor] !== current) this.select(current, ids);
    if (this.cursor < this.history.length - 1) return this.history[this.cursor + 1];
    this.refill(current, ids);
    return this.bag.at(-1);
  }
  next(current: string, ids: string[], direction: number): string | undefined {
    ids = [...new Set(ids)];
    this.ensure(ids, current);
    if (!ids.length) return;
    if (ids.includes(current) && this.history[this.cursor] !== current) this.select(current, ids);
    if (direction < 0)
      return this.cursor > 0
        ? this.history[--this.cursor]
        : ids.includes(current)
          ? current
          : ids[0];
    if (this.cursor < this.history.length - 1) return this.history[++this.cursor];
    this.refill(current, ids);
    const id = this.bag.pop()!;
    this.history.push(id);
    this.cursor = this.history.length - 1;
    return id;
  }
}
