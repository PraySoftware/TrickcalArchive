import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Users, Plus, X, Trash2, Check, Settings2 } from 'lucide-react';
import * as Slider from '@radix-ui/react-slider';
import {
  loadCharacterIndex,
  loadCharacterUnit,
  type CharacterEntry,
  type CharacterSummary,
  type CharacterUnit,
} from './characters-model.ts';
export function CharacterManager({
  entries,
  onChange,
  selected,
  onSelected,
}: {
  selected: string;
  onSelected: (id: string) => void;
  entries: CharacterEntry[];
  onChange: (v: CharacterEntry[]) => void;
}) {
  const [open, setOpen] = useState(false),
    [tab, setTab] = useState<'cast' | 'add'>('cast'),
    [catalog, setCatalog] = useState<CharacterSummary[]>([]),
    [query, setQuery] = useState(''),
    [units, setUnits] = useState<Record<number, CharacterUnit>>({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    loadCharacterIndex()
      .then((v) => {
        if (live) setCatalog(v.units);
      })
      .catch((e) => {
        if (live) setError(String(e));
      });
    return () => {
      live = false;
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    Promise.all([...new Set(entries.map((e) => e.unitId))].map(loadCharacterUnit))
      .then((values) => {
        if (live) setUnits(Object.fromEntries(values.map((u) => [u.id, u])));
      })
      .catch((e) => {
        if (live) setError(String(e));
      });
    return () => {
      live = false;
    };
  }, [open, entries]);
  const entry = entries.find((e) => e.id === selected) ?? entries[0],
    unit = entry && units[entry.unitId],
    outfit = unit?.outfits.find((o) => o.id === entry.outfitId) ?? unit?.outfits[0];
  const update = (patch: Partial<CharacterEntry>) => {
    if (entry) onChange(entries.map((e) => (e.id === entry.id ? { ...e, ...patch } : e)));
  };
  const add = async (summary: CharacterSummary) => {
    setBusy(true);
    setError('');
    try {
      const u = await loadCharacterUnit(summary.id),
        o = u.outfits.find((o) => o.id === summary.defaultOutfit) ?? u.outfits[0];
      if (!o) throw Error('人物暂无可用便装');
      const e = {
        id: crypto.randomUUID(),
        unitId: u.id,
        outfitId: o.id,
        animation: o.defaultAnimation,
        loop: true,
      };
      onChange([...entries, e]);
      setUnits((v) => ({ ...v, [u.id]: u }));
      onSelected(e.id);
      setTab('cast');
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button className="scene-button" aria-label="角色">
          <Users size={19} />
          <span>角色{entries.length > 0 ? ` · ${entries.length}` : ''}</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="scene-dialog characters-dialog">
          <div className="game-header">
            <Dialog.Title>人物</Dialog.Title>
            <Dialog.Close className="header-close" aria-label="关闭人物设置">
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description className="dialog-description">
            邀请人物，选择喜欢的便装和动作。
          </Dialog.Description>
          <div className="character-tabs">
            <button className={tab === 'cast' ? 'selected' : ''} onClick={() => setTab('cast')}>
              场上人物 · {entries.length}
            </button>
            <button className={tab === 'add' ? 'selected' : ''} onClick={() => setTab('add')}>
              <Plus size={18} />
              添加人物
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          {tab === 'add' ? (
            <>
              <input
                className="character-search"
                aria-label="搜索人物"
                placeholder="寻找人物…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="roster-grid">
                {catalog
                  .filter((u) => u.name.includes(query) || String(u.id).includes(query))
                  .map((u) => (
                    <button
                      key={u.id}
                      onClick={() => void add(u)}
                      disabled={busy}
                      aria-label={`添加${u.name}`}
                    >
                      <img src={u.portrait ?? ''} alt="" loading="lazy" />
                      <span>{u.name}</span>
                      <small>{u.outfitCount} 套便装</small>
                    </button>
                  ))}
              </div>
            </>
          ) : entries.length === 0 ? (
            <div className="empty-cast">
              <Users size={45} />
              <p>还没有人物</p>
              <button className="cream-button" onClick={() => setTab('add')}>
                添加人物
              </button>
            </div>
          ) : (
            <div className="cast-editor">
              <div className="cast-list">
                {entries.map((e, i) => {
                  const u = units[e.unitId],
                    o = u?.outfits.find((o) => o.id === e.outfitId);
                  return (
                    <button
                      className={entry?.id === e.id ? 'selected' : ''}
                      key={e.id}
                      onClick={() => onSelected(e.id)}
                      aria-label={`选择场上人物${i + 1}`}
                    >
                      <img src={o?.portrait ?? ''} alt="" />
                      <span>
                        {u?.name ?? '载入中'}
                        <small>#{i + 1}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="cast-detail">
                {unit && outfit ? (
                  <>
                    <div className="cast-heading">
                      <h3>{unit.name}</h3>
                      <button
                        className="icon-button"
                        aria-label="移除人物"
                        onClick={() => onChange(entries.filter((e) => e.id !== entry.id))}
                      >
                        <Trash2 size={19} />
                      </button>
                    </div>
                    <h4>便装</h4>
                    <div className="outfit-grid">
                      {unit.outfits.map((o) => (
                        <button
                          className={outfit.id === o.id ? 'selected' : ''}
                          key={o.id}
                          onClick={() =>
                            update({
                              outfitId: o.id,
                              animation: o.animations.some((a) => a.name === entry.animation)
                                ? entry.animation
                                : o.defaultAnimation,
                            })
                          }
                        >
                          <img src={o.portrait ?? ''} alt="" loading="lazy" />
                          <span>{o.name}</span>
                          {outfit.id === o.id && <Check size={18} />}
                        </button>
                      ))}
                    </div>
                    <label className="animation-label">
                      动作
                      <select
                        aria-label="人物动作"
                        value={entry.animation}
                        onChange={(e) => update({ animation: e.target.value })}
                      >
                        {outfit.animations.map((a) => (
                          <option key={a.name}>{a.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="animation-loop">
                      <input
                        type="checkbox"
                        checked={entry.loop}
                        onChange={(e) => update({ loop: e.target.checked })}
                      />
                      循环动作
                    </label>
                    <div className="transform-settings">
                      <h4>位置与层级</h4>
                      <label>
                        旋转 <output>{entry.rotation ?? 0}°</output>
                      </label>
                      <Slider.Root
                        className="slider"
                        min={-180}
                        max={180}
                        step={1}
                        value={[entry.rotation ?? 0]}
                        onValueChange={(v) => update({ rotation: v[0] })}
                      >
                        <Slider.Track className="slider-track">
                          <Slider.Range className="slider-fill" />
                        </Slider.Track>
                        <Slider.Thumb className="slider-thumb" aria-label="人物旋转" />
                      </Slider.Root>
                      <label>
                        大小 <output>{Math.round((entry.size ?? 1) * 100)}%</output>
                      </label>
                      <Slider.Root
                        className="slider"
                        min={0.5}
                        max={2}
                        step={0.05}
                        value={[entry.size ?? 1]}
                        onValueChange={(v) => update({ size: v[0] })}
                      >
                        <Slider.Track className="slider-track">
                          <Slider.Range className="slider-fill" />
                        </Slider.Track>
                        <Slider.Thumb className="slider-thumb" aria-label="人物大小" />
                      </Slider.Root>
                      <div className="layer-actions">
                        <button
                          className="cream-button"
                          onClick={() =>
                            update({ order: Math.max(...entries.map((e, i) => e.order ?? i)) + 1 })
                          }
                        >
                          置于最前
                        </button>
                        <button
                          className="cream-button"
                          onClick={() =>
                            update({ order: Math.min(...entries.map((e, i) => e.order ?? i)) - 1 })
                          }
                        >
                          置于最后
                        </button>
                        <button
                          className="cream-button"
                          onClick={() =>
                            update({
                              position: undefined,
                              baseScale: undefined,
                              rotation: 0,
                              size: 1,
                              order: undefined,
                            })
                          }
                        >
                          重置位置
                        </button>
                      </div>
                    </div>
                    <p className="interaction-hint">
                      布置模式中可直接拖动人物及旋转、缩放手柄；退出布置后恢复互动。
                    </p>
                  </>
                ) : (
                  <p>正在载入便装…</p>
                )}
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function PlayerSettings({
  width,
  onWidth,
  interactions,
  onInteractions,
}: {
  width: number | null;
  onWidth: (v: number | null) => void;
  interactions: boolean;
  onInteractions: (v: boolean) => void;
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button className="scene-button" aria-label="设置">
          <Settings2 size={19} />
          <span>设置</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="scene-dialog settings-dialog">
          <div className="game-header">
            <Dialog.Title>播放设置</Dialog.Title>
            <Dialog.Close className="header-close" aria-label="关闭播放设置">
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description className="dialog-description">
            按照自己的习惯，布置这段旋律。
          </Dialog.Description>
          <div className="setting-card">
            <label id="width-label">
              控制器宽度 <strong>{width === null ? '自动' : `${width} px`}</strong>
            </label>
            <Slider.Root
              className="slider"
              aria-labelledby="width-label"
              min={720}
              max={1600}
              step={20}
              value={[width ?? 1100]}
              onValueChange={(v) => onWidth(v[0])}
            >
              <Slider.Track className="slider-track">
                <Slider.Range className="slider-fill" />
              </Slider.Track>
              <Slider.Thumb className="slider-thumb" aria-label="控制器宽度" />
            </Slider.Root>
            <button className="cream-button" onClick={() => onWidth(null)}>
              恢复自动
            </button>
          </div>
          <div className="scene-options">
            <span>人物互动</span>
            <button
              role="switch"
              aria-label="人物互动"
              aria-checked={interactions}
              onClick={() => onInteractions(!interactions)}
            >
              <span />
              {interactions ? '开启' : '关闭'}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
