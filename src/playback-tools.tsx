import { Component, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  History,
  ListOrdered,
  EyeOff,
  X,
  Trash2,
  ArrowUp,
  ArrowDown,
  Play,
  Check,
} from 'lucide-react';
import { engine } from './audio-engine.ts';
import {
  EQ_FREQUENCIES,
  decodeEqualizer,
  decodeEQPresets,
  decodeHistory,
  type Equalizer,
  type EQPreset,
  type HistoryEntry,
  type QueuedTrack,
} from './playback-features-model.ts';
import type { Library, Track } from './types.ts';
function read(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return '';
  } catch {
    return '浏览器未能保存设置，请检查可用存储空间。';
  }
}
function Header({ children }: { children: React.ReactNode }) {
  return (
    <div className="game-header">
      <Dialog.Title>{children}</Dialog.Title>
      <Dialog.Close className="header-close" aria-label="关闭音乐工具">
        <X />
      </Dialog.Close>
    </div>
  );
}
function EQCurve({ value, onChange }: { value: Equalizer; onChange: (v: Equalizer) => void }) {
  const svg = useRef<SVGSVGElement>(null),
    drag = useRef<{ index: number; pointer: number } | null>(null);
  const x = (frequency: number) => 36 + (Math.log(frequency / 20) / Math.log(1000)) * 568,
    y = (gain: number) => 128 - gain * 7;
  const change = (index: number, event: React.PointerEvent<SVGSVGElement>) => {
    const point = svg.current!.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const py = point.matrixTransform(svg.current!.getScreenCTM()!.inverse()).y,
      gain = Math.round(Math.max(-12, Math.min(12, (128 - py) / 7)) * 10) / 10;
    onChange({ ...value, gains: value.gains.map((g, i) => (i === index ? gain : g)) });
  };
  return (
    <>
      <svg
        className="eq-curve"
        ref={svg}
        viewBox="0 0 640 258"
        aria-label="EQ增益曲线"
        onPointerMove={(e) => {
          if (drag.current?.pointer === e.pointerId) change(drag.current.index, e);
        }}
        onPointerUp={(e) => {
          if (drag.current?.pointer !== e.pointerId) return;
          drag.current = null;
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            e.currentTarget.releasePointerCapture(e.pointerId);
        }}
        onPointerCancel={(e) => {
          if (drag.current?.pointer === e.pointerId) drag.current = null;
        }}
        onLostPointerCapture={(e) => {
          if (drag.current?.pointer === e.pointerId) drag.current = null;
        }}
      >
        {[12, 6, 0, -6, -12].map((db) => (
          <g key={db}>
            <line
              x1="36"
              x2="604"
              y1={y(db)}
              y2={y(db)}
              className={db === 0 ? 'eq-zero' : 'eq-grid'}
            />
            <text x="7" y={y(db) + 4}>
              {db > 0 ? '+' : ''}
              {db}
            </text>
          </g>
        ))}
        {EQ_FREQUENCIES.map((f) => (
          <g key={f}>
            <line x1={x(f)} x2={x(f)} y1="36" y2="215" className="eq-grid" />
            <text x={x(f)} y="240" textAnchor="middle">
              {f >= 1000 ? f / 1000 + 'k' : f}
            </text>
          </g>
        ))}
        <path
          d={(() => {
            let path = `M 36 ${y(value.gains[0])} L ${x(EQ_FREQUENCIES[0])} ${y(value.gains[0])}`;
            for (let i = 1; i < value.gains.length; i++) {
              const mid = (x(EQ_FREQUENCIES[i - 1]) + x(EQ_FREQUENCIES[i])) / 2;
              path += ` C ${mid} ${y(value.gains[i - 1])}, ${mid} ${y(value.gains[i])}, ${x(EQ_FREQUENCIES[i])} ${y(value.gains[i])}`;
            }
            return path + ` L 604 ${y(value.gains.at(-1)!)}`;
          })()}
          fill="none"
          stroke="#78ad30"
          strokeWidth="3"
        />
        {value.gains.map((g, i) => (
          <g key={i}>
            <circle
              cx={x(EQ_FREQUENCIES[i])}
              cy={y(g)}
              r="18"
              fill="transparent"
              role="slider"
              tabIndex={0}
              aria-label={`EQ ${EQ_FREQUENCIES[i]}Hz`}
              aria-valuemin={-12}
              aria-valuemax={12}
              aria-valuenow={g}
              onKeyDown={(e) => {
                if (
                  ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'Home', 'End'].includes(e.key)
                ) {
                  e.preventDefault();
                  const n =
                    e.key === 'Home'
                      ? -12
                      : e.key === 'End'
                        ? 12
                        : Math.max(
                            -12,
                            Math.min(
                              12,
                              g + (e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 0.5 : -0.5),
                            ),
                          );
                  onChange({ ...value, gains: value.gains.map((v, k) => (k === i ? n : v)) });
                }
              }}
              onPointerDown={(e) => {
                if (drag.current) return;
                e.preventDefault();
                drag.current = { index: i, pointer: e.pointerId };
                svg.current!.setPointerCapture(e.pointerId);
              }}
            />
            <circle
              cx={x(EQ_FREQUENCIES[i])}
              cy={y(g)}
              r="6"
              className="eq-point"
              pointerEvents="none"
            />
          </g>
        ))}
      </svg>
      <div className="eq-values">
        {value.gains.map((g, i) => (
          <label key={i}>
            {EQ_FREQUENCIES[i] >= 1000 ? EQ_FREQUENCIES[i] / 1000 + 'k' : EQ_FREQUENCIES[i]}
            <input
              type="number"
              step=".5"
              min="-12"
              max="12"
              aria-label={`EQ ${EQ_FREQUENCIES[i]}Hz数值`}
              value={g}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                if (Number.isFinite(n))
                  onChange({
                    ...value,
                    gains: value.gains.map((v, k) =>
                      k === i ? Math.max(-12, Math.min(12, n)) : v,
                    ),
                  });
              }}
            />
          </label>
        ))}
      </div>
    </>
  );
}
export function EqualizerDialog() {
  const [eq, setEQ] = useState(() => decodeEqualizer(read('tap.eq'))),
    [presets, setPresets] = useState(() => decodeEQPresets(read('tap.eqPresets'))),
    [selected, setSelected] = useState(() => {
      const id = read('tap.eqSelected');
      return typeof id === 'string' && presets.some((p) => p.id === id) ? id : '';
    }),
    [name, setName] = useState(() => presets.find((p) => p.id === selected)?.name ?? ''),
    [error, setError] = useState('');
  useEffect(() => {
    engine.setEqualizer(eq);
    setError(write('tap.eq', eq));
  }, [eq]);
  useEffect(() => {
    setError(write('tap.eqPresets', { version: 1, presets }));
    write('tap.eqSelected', selected);
  }, [presets, selected]);
  const change = (next: Equalizer) => {
    setEQ(next);
  };
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button className="icon-button utility-button" aria-label="EQ均衡器" title="EQ均衡器">
          EQ
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="scene-dialog eq-dialog">
          <Header>均衡器</Header>
          <Dialog.Description className="dialog-description">
            拖动曲线上的圆点，调整各频段的声音。
          </Dialog.Description>
          <div className="eq-body">
            <div className="eq-toolbar">
              <button
                className={`cream-button ${eq.enabled ? 'selected' : ''}`}
                role="switch"
                aria-label="启用EQ"
                aria-checked={eq.enabled}
                onClick={() => setEQ({ ...eq, enabled: !eq.enabled })}
              >
                {eq.enabled ? <Check size={16} /> : null}EQ {eq.enabled ? '开启' : '关闭'}
              </button>
              <button
                className="cream-button"
                onClick={() => {
                  change({ ...eq, gains: Array(10).fill(0) });
                }}
              >
                恢复平直
              </button>
            </div>
            <EQCurve value={eq} onChange={change} />
            <div className="eq-preset-select">
              <label>
                预设
                <select
                  aria-label="EQ预设"
                  value={selected}
                  onChange={(e) => {
                    const p = presets.find((p) => p.id === e.target.value);
                    setSelected(e.target.value);
                    if (p) {
                      setEQ({ ...eq, gains: [...p.gains] });
                      setName(p.name);
                    }
                  }}
                >
                  <option value="">自定义</option>
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="icon-button"
                aria-label="删除EQ预设"
                disabled={!selected}
                onClick={() => {
                  setPresets((v) => v.filter((p) => p.id !== selected));
                  setSelected('');
                }}
              >
                <Trash2 size={18} />
              </button>
            </div>
            <form
              className="eq-preset-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!name.trim()) return;
                const p = {
                  id: crypto.randomUUID(),
                  name: name.trim().slice(0, 40),
                  gains: [...eq.gains],
                };
                setPresets((v) => [...v, p]);
                setSelected(p.id);
              }}
            >
              <input
                aria-label="EQ预设名称"
                placeholder="预设名称"
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button className="cream-button" disabled={!name.trim()}>
                存为新预设
              </button>
              <button
                type="button"
                className="cream-button"
                disabled={!selected || !name.trim()}
                onClick={() =>
                  setPresets((v) =>
                    v.map((p) =>
                      p.id === selected ? { ...p, name: name.trim(), gains: [...eq.gains] } : p,
                    ),
                  )
                }
              >
                更新预设
              </button>
            </form>
            {error && <p role="alert">{error}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function HistoryDialog({ library, onPlay }: { library: Library; onPlay: (t: Track) => void }) {
  const [visible, setVisible] = useState(50);
  const trackMap = useMemo(() => new Map(library.tracks.map((t) => [t.id, t])), [library]);
  const [open, setOpen] = useState(false),
    [entries, setEntries] = useState(() =>
      decodeHistory(
        read('tap.history'),
        library.tracks.map((t) => t.id),
      ),
    ),
    [error, setError] = useState('');
  useEffect(() => {
    const record = (track: Track) => {
      if (!library.tracks.some((t) => t.id === track.id)) return;
      setEntries((previous) => {
        const next = [{ trackId: track.id, playedAt: Date.now() }, ...previous];
        setError(write('tap.history', { version: 1, entries: next }));
        return next;
      });
    };
    engine.onTrackStarted = record;
    return () => {
      if (engine.onTrackStarted === record) engine.onTrackStarted = undefined;
    };
  }, []);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (value) setVisible(50);
      }}
    >
      <Dialog.Trigger asChild>
        <button className="icon-button utility-button" aria-label="播放历史" title="播放历史">
          <History size={18} />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="scene-dialog history-dialog">
          <Header>播放历史</Header>
          <Dialog.Description className="dialog-description">
            播放历史保存在当前浏览器。
          </Dialog.Description>
          <div className="history-toolbar">
            <span>{entries.length} 条记录</span>
            <button
              className="cream-button"
              disabled={!entries.length}
              onClick={() => {
                setEntries([]);
                setError(write('tap.history', { version: 1, entries: [] }));
              }}
            >
              清空历史
            </button>
          </div>
          <div className="utility-track-list">
            {entries.slice(0, visible).map((entry, i) => {
              const track = trackMap.get(entry.trackId)!;
              return (
                <button
                  className="history-row"
                  key={entry.playedAt + '-' + i}
                  aria-label={`重播 ${track.name}`}
                  onClick={() => {
                    onPlay(track);
                    setOpen(false);
                  }}
                >
                  <Play size={15} />
                  <span>
                    {track.name}
                    <small>
                      {new Date(entry.playedAt).toLocaleString('zh-CN', {
                        month: 'numeric',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </small>
                  </span>
                </button>
              );
            })}
            {entries.length > visible && (
              <button
                className="cream-button history-more"
                onClick={() => setVisible((v) => v + 50)}
              >
                加载更早的记录
              </button>
            )}
            {!entries.length && <p className="empty">还没有播放记录。</p>}
          </div>
          {error && <p role="alert">{error}</p>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function QueueDialog({
  items,
  library,
  onRemove,
  onMove,
  onClear,
  onPlay,
}: {
  items: QueuedTrack[];
  library: Library;
  onRemove: (id: string) => void;
  onMove: (id: string, d: number) => void;
  onClear: () => void;
  onPlay: (id: string) => void;
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button className="icon-button utility-button" aria-label="播放队列" title="播放队列">
          <ListOrdered size={18} />
          {items.length > 0 && <small>{items.length}</small>}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="scene-dialog queue-dialog">
          <Header>接下来播放</Header>
          <Dialog.Description className="dialog-description">
            优先播放这里的歌曲，之后回到原歌单。
          </Dialog.Description>
          <div className="history-toolbar">
            <span>{items.length} 首待播放</span>
            <button className="cream-button" disabled={!items.length} onClick={onClear}>
              清空队列
            </button>
          </div>
          <div className="utility-track-list">
            {items.map((item, i) => {
              const track = library.tracks.find((t) => t.id === item.trackId)!;
              return (
                <div className="queue-row" key={item.id}>
                  <button
                    className="queue-track"
                    aria-label={`立即播放队列 ${track.name}`}
                    onClick={() => onPlay(item.id)}
                  >
                    <Play size={15} />
                    <span>{track.name}</span>
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`上移队列 ${i + 1}`}
                    disabled={i === 0}
                    onClick={() => onMove(item.id, -1)}
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`下移队列 ${i + 1}`}
                    disabled={i === items.length - 1}
                    onClick={() => onMove(item.id, 1)}
                  >
                    <ArrowDown size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`移出队列 ${i + 1}`}
                    onClick={() => onRemove(item.id)}
                  >
                    <X size={16} />
                  </button>
                </div>
              );
            })}
            {!items.length && <p className="empty">在曲库里点击“下一首播放”，即可临时插入歌曲。</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
class EqualizerBoundary extends Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <button
        className="icon-button utility-button"
        aria-label="重置均衡器"
        title="均衡器遇到错误，点击重置当前EQ"
        onClick={() => {
          write('tap.eq', decodeEqualizer(null));
          location.reload();
        }}
      >
        EQ !
      </button>
    ) : (
      this.props.children
    );
  }
}
export function PlaybackTools({
  library,
  items,
  onRemove,
  onMove,
  onClear,
  onPlay,
  onChoose,
  onHide,
}: {
  library: Library;
  items: QueuedTrack[];
  onRemove: (id: string) => void;
  onMove: (id: string, d: number) => void;
  onClear: () => void;
  onPlay: (id: string) => void;
  onChoose: (t: Track) => void;
  onHide: () => void;
}) {
  return (
    <div className="player-utilities">
      <EqualizerBoundary>
        <EqualizerDialog />
      </EqualizerBoundary>
      <HistoryDialog library={library} onPlay={onChoose} />
      <QueueDialog
        items={items}
        library={library}
        onRemove={onRemove}
        onMove={onMove}
        onClear={onClear}
        onPlay={onPlay}
      />
      <button
        className="icon-button utility-button"
        aria-label="隐藏控件"
        title="隐藏控件（H）"
        onClick={onHide}
      >
        <EyeOff size={18} />
      </button>
    </div>
  );
}
export function TrackQueueDialog({
  track,
  onNext,
  onLater,
  onClose,
}: {
  track: Track | null;
  onNext: (t: Track) => void;
  onLater: (t: Track) => void;
  onClose: () => void;
}) {
  return (
    <Dialog.Root
      open={!!track}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="scene-dialog queue-action-dialog">
          <Header>播放队列</Header>
          <Dialog.Description className="dialog-description">{track?.name}</Dialog.Description>
          <div className="queue-action-buttons">
            <button
              className="cream-button"
              onClick={() => {
                if (track) onNext(track);
                onClose();
              }}
            >
              下一首播放
            </button>
            <button
              className="cream-button"
              onClick={() => {
                if (track) onLater(track);
                onClose();
              }}
            >
              加入队尾
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
