import React, {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { createRoot } from 'react-dom/client';
import * as Slider from '@radix-ui/react-slider';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Music2,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Repeat1,
  Heart,
  Search,
  Volume2,
  VolumeX,
  Image as ImageIcon,
  X,
  ListMusic,
  Users,
  Check,
  ChevronRight,
  LoaderCircle,
  Shuffle,
  ListPlus,
  ArrowLeft,
  Move,
  Eye,
  ListEnd,
} from 'lucide-react';
import { engine } from './audio-engine.ts';
import { formatTime, parseTime } from './audio-model.ts';
import { spectrumBands } from './spectrum.ts';
import SceneEffects from './scene-effects.tsx';
import { ShuffleQueue, decodePlaylists, decodeRepeatCounts, type Playlist } from './listening.ts';
import { PlaylistManager, AddToPlaylist, RepeatSettings } from './playlists.tsx';
import type { Library, Track } from './types.ts';
import { PlaybackTools, TrackQueueDialog } from './playback-tools.tsx';
import { nextTrackId, type QueuedTrack } from './playback-features-model.ts';
import './styles.css';
import { CharacterManager, PlayerSettings } from './characters.tsx';
import { decodeCharacters, decodeWidth } from './characters-model.ts';

const SpineStage = lazy(() => import('./spine-stage.tsx'));
const usePlayback = () => useSyncExternalStore(engine.subscribe, engine.snapshot);
function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage may be disabled. */
  }
}
function Range({
  value,
  min = 0,
  max = 1,
  step = 0.001,
  onChange,
  label,
  disabled = false,
}: {
  value: number[];
  min?: number;
  max?: number;
  step?: number;
  onChange: (v: number[]) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Slider.Root
      className="slider"
      min={min}
      max={Math.max(min + 0.001, max)}
      step={step}
      value={value}
      onValueChange={onChange}
      disabled={disabled}
      minStepsBetweenThumbs={1}
    >
      <Slider.Track className="slider-track">
        <Slider.Range className="slider-fill" />
      </Slider.Track>
      {value.map((_, i) => (
        <Slider.Thumb
          key={i}
          className="slider-thumb"
          aria-label={value.length > 1 ? `${label} ${i ? 'B' : 'A'}` : label}
        />
      ))}
    </Slider.Root>
  );
}
function Spectrum({ active = true }: { active?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!active) return;
    let frame = 0,
      last = 0;
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (time - last < 32) return;
      last = time;
      const canvas = ref.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect(),
        dpr = Math.min(devicePixelRatio, 2);
      if (
        canvas.width !== Math.round(rect.width * dpr) ||
        canvas.height !== Math.round(rect.height * dpr)
      ) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      const bands = spectrumBands(engine.fft(), engine.diagnostics().sampleRate),
        n = bands.length,
        w = rect.width / n;
      for (let i = 0; i < n; i++) {
        const h = Math.max(2, bands[i] * rect.height);
        ctx.fillStyle = i > 58 ? '#b8d96b' : i > 26 ? '#8ebc46' : '#62a735';
        ctx.beginPath();
        ctx.roundRect(i * w, rect.height - h, Math.max(2, w - 3), h, 2);
        ctx.fill();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return <canvas ref={ref} className="spectrum" role="img" aria-label="实时音乐频谱" />;
}
function TimeField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  const [text, setText] = useState(formatTime(value, true));
  useEffect(() => setText(formatTime(value, true)), [value]);
  const commit = () => {
    const n = parseTime(text);
    if (n !== undefined) onChange(n);
    else setText(formatTime(value, true));
  };
  return (
    <label className="time-field">
      <b>{label}</b>
      <input
        aria-label={`${label}点时间`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit();
            e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}
function Player({
  adjacent,
  shuffle,
  onShuffle,
  onAdd,
  onRepeat,
  tools,
  hidden,
}: {
  adjacent: (direction: number) => void;
  shuffle: boolean;
  onShuffle: (value: boolean) => void;
  onAdd: () => void;
  onRepeat: () => void;
  tools: React.ReactNode;
  hidden: boolean;
}) {
  const s = usePlayback(),
    [position, setPosition] = useState(0);
  useEffect(() => {
    if (hidden) return;
    setPosition(engine.position());
    const timer = setInterval(() => setPosition(engine.position()), 80);
    return () => clearInterval(timer);
  }, [hidden]);
  const ab = s.mode === 'ab';
  const setMode = (mode: 'off' | 'track' | 'ab') => {
    onShuffle(false);
    engine.setLoop(mode);
    save('tap.loop', mode);
  };
  return (
    <footer className={`player-panel ${ab ? 'has-ab' : ''}`}>
      <div className="spectrum-heading">
        <span>{s.repeatCount !== null && `第${engine.round()}/${s.repeatCount}轮`}</span>
        {tools}
      </div>
      <Spectrum active={!hidden} />
      <div className="timeline">
        <time>{formatTime(position)}</time>
        <div className="seek-wrap">
          {ab && (
            <div
              className="ab-region"
              style={{
                left: `${(s.a / s.duration) * 100}%`,
                width: `${((s.b - s.a) / s.duration) * 100}%`,
              }}
            />
          )}
          <Range
            label="播放进度"
            value={[position]}
            max={s.duration}
            step={1 / (s.track?.sampleRate ?? 44100)}
            onChange={(v) => {
              engine.seek(v[0]);
              setPosition(engine.position());
            }}
            disabled={s.loading || !s.track}
          />
        </div>
        <time>{formatTime(s.duration)}</time>
      </div>
      <div className="transport">
        <div className="loop-tools">
          <button
            className={`soft-button ${s.mode === 'track' ? 'selected' : ''}`}
            aria-label={
              s.mode === 'ab' ? '全曲循环' : s.mode === 'track' || shuffle ? '单曲循环' : '顺序播放'
            }
            onClick={() => setMode(s.mode === 'track' ? 'off' : 'track')}
            aria-pressed={s.mode === 'track'}
            title="单曲无缝循环"
          >
            {s.mode === 'track' ? <Repeat1 size={20} /> : <Repeat size={20} />}
            <span>
              {s.mode === 'ab'
                ? '全曲循环'
                : s.mode === 'track' || shuffle
                  ? '单曲循环'
                  : '顺序播放'}
            </span>
          </button>
          <button
            className={`ab-button ${ab ? 'selected' : ''}`}
            onClick={() => setMode(ab ? 'track' : 'ab')}
            aria-pressed={ab}
          >
            A–B <span>循环</span>
          </button>
          <button
            className={`soft-button shuffle-button ${shuffle ? 'selected' : ''}`}
            aria-label="随机播放"
            aria-pressed={shuffle}
            onClick={() => onShuffle(!shuffle)}
          >
            <Shuffle size={18} />
            <span>随机</span>
          </button>
          <div className="player-track-actions">
            <button
              className="icon-button"
              aria-label="加入歌单"
              title="加入歌单"
              disabled={s.loading || !s.track}
              onClick={onAdd}
            >
              <ListPlus size={19} />
            </button>
            <button
              className={`icon-button ${s.repeatCount !== null ? 'configured' : ''}`}
              aria-label="循环次数"
              title={s.repeatCount === null ? '设置循环次数' : `${s.repeatCount}轮后换曲`}
              disabled={s.loading || !s.track}
              onClick={onRepeat}
            >
              <Repeat size={19} />
              {s.repeatCount !== null && <small>{s.repeatCount}</small>}
            </button>
          </div>
        </div>
        <div className="play-tools">
          <button className="icon-button" aria-label="上一首" onClick={() => adjacent(-1)}>
            <SkipBack fill="currentColor" />
          </button>
          <button
            className="play-button"
            aria-label={s.playing ? '暂停' : '播放'}
            disabled={s.loading || !s.track}
            onClick={() => engine.toggle()}
          >
            {s.loading ? (
              <LoaderCircle className="spinner" />
            ) : s.playing ? (
              <Pause fill="currentColor" />
            ) : (
              <Play fill="currentColor" />
            )}
          </button>
          <button className="icon-button" aria-label="下一首" onClick={() => adjacent(1)}>
            <SkipForward fill="currentColor" />
          </button>
        </div>
        <div className="volume-tools">
          <button
            className="icon-button"
            aria-label={s.volume ? '静音' : '恢复音量'}
            onClick={() => {
              const v = s.volume ? 0 : 0.7;
              engine.setVolume(v);
              save('tap.volume', v);
            }}
          >
            {s.volume ? <Volume2 size={21} /> : <VolumeX size={21} />}
          </button>
          <Range
            label="音量"
            value={[s.volume]}
            onChange={(v) => {
              engine.setVolume(v[0]);
              save('tap.volume', v[0]);
            }}
          />
          <span className="volume-percent">{Math.round(s.volume * 100)}%</span>
        </div>
      </div>
      {ab && (
        <div className="ab-editor">
          <div className="ab-fields">
            <TimeField label="A" value={s.a} onChange={(n) => engine.setRange(n, s.b)} />
            <button onClick={() => engine.setRange(engine.position(), s.b)}>设为当前</button>
            <span className="ab-arrow">→</span>
            <TimeField label="B" value={s.b} onChange={(n) => engine.setRange(s.a, n)} />
            <button onClick={() => engine.setRange(s.a, engine.position())}>设为当前</button>
          </div>
          <Range
            label="循环范围"
            value={[s.a, s.b]}
            max={s.duration}
            step={1 / (s.track?.sampleRate ?? 44100)}
            onChange={(v) => engine.setRange(v[0], v[1])}
          />
          <span className="range-duration">循环 {formatTime(s.b - s.a, true)}</span>
        </div>
      )}
    </footer>
  );
}
function App({ library }: { library: Library }) {
  const s = usePlayback(),
    [query, setQuery] = useState(''),
    [category, setCategory] = useState('全部'),
    [favorites, setFavorites] = useState<string[]>(() => {
      const value = read<unknown>('tap.favorites', []),
        known = new Set(library.tracks.map((t) => t.id));
      return Array.isArray(value)
        ? [...new Set(value.filter((id): id is string => typeof id === 'string' && known.has(id)))]
        : [];
    }),
    [bg, setBg] = useState(() => read('tap.background', library.backgrounds[0].id)),
    [characters, setCharacters] = useState(() =>
      decodeCharacters(JSON.stringify(read('tap.characters', null))),
    ),
    [arranging, setArranging] = useState(false),
    [selectedCharacter, setSelectedCharacter] = useState(''),
    [controllerWidth, setControllerWidth] = useState(() =>
      decodeWidth(read('tap.controllerWidth', null)),
    ),
    [interactions, setInteractions] = useState(() => read('tap.interactions', true)),
    [sceneEffects, setSceneEffects] = useState(() => read('tap.sceneEffects', true)),
    [bloom, setBloom] = useState(() => read('tap.bloom', true)),
    [shuffle, setShuffle] = useState(() => read('tap.shuffle', false)),
    [lists, setLists] = useState<Playlist[]>(() =>
      decodePlaylists(
        read('tap.playlists', null),
        library.tracks.map((t) => t.id),
      ),
    ),
    [repeatCounts, setRepeatCounts] = useState(() =>
      decodeRepeatCounts(
        read('tap.repeatCounts', {}),
        library.tracks.map((t) => t.id),
      ),
    ),
    [playlistId, setPlaylistId] = useState<string | null>(() => {
      const id = read<string | null>('tap.activePlaylist', null);
      return id === 'favorites' || lists.some((l) => l.id === id) ? id : null;
    }),
    [addingTrack, setAddingTrack] = useState<Track | null>(null),
    [repeatTrack, setRepeatTrack] = useState<Track | null>(null),
    [storageError, setStorageError] = useState(''),
    [listOpen, setListOpen] = useState(true),
    [upNext, setUpNext] = useState<QueuedTrack[]>([]),
    [queueActionTrack, setQueueActionTrack] = useState<Track | null>(null),
    [uiHidden, setUiHidden] = useState(false);
  const resumeAnchor = useRef<string | null>(null);
  const randomQueue = useRef(new ShuffleQueue());
  const trackIndex = useMemo(() => new Map(library.tracks.map((t) => [t.id, t])), [library]);
  const activeList =
    playlistId === 'favorites'
      ? { id: 'favorites', name: '我喜欢的音乐', trackIds: favorites }
      : lists.find((l) => l.id === playlistId);
  const background = library.backgrounds.find((x) => x.id === bg) ?? library.backgrounds[0];
  const queue = activeList
    ? activeList.trackIds.map((id) => trackIndex.get(id)).filter((t): t is Track => !!t)
    : library.tracks.filter(
        (t) =>
          category === '全部' ||
          (category === '收藏' ? favorites.includes(t.id) : t.category === category),
      );
  const tracks = queue.filter((t) =>
    `${t.name} ${t.filename} ${Object.values(t.gameNames ?? {}).join(' ')}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const choose = (track: Track, ids = queue.map((t) => t.id)) => {
    resumeAnchor.current = null;
    randomQueue.current.select(track.id, ids);
    void engine.load(track, true, repeatCounts[track.id] ?? null);
  };
  const playQueued = (item: QueuedTrack) => {
    if (resumeAnchor.current === null) resumeAnchor.current = s.track?.id ?? null;
    setUpNext((previous) => previous.filter((v) => v.id !== item.id));
    const track = trackIndex.get(item.trackId);
    if (track) void engine.load(track, true, repeatCounts[track.id] ?? null);
  };
  const enqueue = (track: Track, next: boolean) => {
    const item = { id: crypto.randomUUID(), trackId: track.id };
    setUpNext((previous) => (next ? [item, ...previous] : [...previous, item]));
    // A temporary queue should advance after this song, including from single-repeat mode.
    if (s.mode !== 'off') engine.setLoop('off');
  };
  const adjacent = (direction: number) => {
    if (direction > 0 && upNext.length) {
      playQueued(upNext[0]);
      return;
    }
    const ids = queue.map((t) => t.id),
      current = resumeAnchor.current ?? s.track?.id ?? '';
    let id: string | undefined;
    if (shuffle) id = randomQueue.current.next(current, ids, direction);
    else if (direction > 0) id = nextTrackId(s.track?.id ?? '', ids, [], resumeAnchor.current);
    else {
      const at = ids.indexOf(current);
      id = ids[(at - 1 + ids.length) % ids.length];
    }
    const track = id && trackIndex.get(id);
    if (track) choose(track);
  };
  const hideControls = () => {
    setArranging(false);
    setUiHidden(true);
  };
  useEffect(() => {
    if (!s.playing || s.loading || !s.track) return;
    const ids = queue.map((t) => t.id),
      current = resumeAnchor.current ?? s.track.id;
    const predicted =
      upNext[0]?.trackId ??
      (shuffle
        ? randomQueue.current.peek(current, ids)
        : nextTrackId(s.track.id, ids, [], resumeAnchor.current));
    engine.prefetch(predicted ? trackIndex.get(predicted) : undefined);
  }, [
    s.track?.id,
    s.playing,
    s.loading,
    shuffle,
    JSON.stringify(queue.map((t) => t.id)),
    JSON.stringify(upNext),
  ]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.isComposing ||
        target?.isContentEditable ||
        target?.closest('input,textarea,select,[role="textbox"]') ||
        document.querySelector('[role="dialog"],[role="alertdialog"]')
      )
        return;
      if (event.code === 'KeyH') {
        event.preventDefault();
        setArranging(false);
        setUiHidden((value) => !value);
      } else if (event.key === 'Escape') setUiHidden(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const changeShuffle = (value: boolean) => {
    setShuffle(value);
    save('tap.shuffle', value);
    if (value) {
      randomQueue.current.reset(
        s.track?.id ?? '',
        queue.map((t) => t.id),
      );
      engine.setLoop('off');
      save('tap.loop', 'off');
    }
  };
  const persistLists = (update: (lists: Playlist[]) => Playlist[]) => setLists(update);
  useEffect(() => {
    try {
      localStorage.setItem('tap.playlists', JSON.stringify({ version: 1, lists }));
      localStorage.setItem('tap.favorites', JSON.stringify(favorites));
      localStorage.setItem('tap.repeatCounts', JSON.stringify(repeatCounts));
      localStorage.setItem('tap.activePlaylist', JSON.stringify(playlistId));
      setStorageError('');
    } catch {
      setStorageError('浏览器未能保存歌单或循环设置，请检查可用存储空间。');
    }
  }, [lists, favorites, repeatCounts, playlistId]);
  const createList = (name: string, trackId?: string) =>
    persistLists((previous) => [
      ...previous,
      {
        id: crypto.randomUUID(),
        name: name.trim().slice(0, 40),
        trackIds: trackId ? [trackId] : [],
      },
    ]);
  const openList = (id: string, play: boolean) => {
    const list = id === 'favorites' ? { trackIds: favorites } : lists.find((l) => l.id === id);
    setPlaylistId(id);
    setQuery('');
    setCategory('全部');
    setListOpen(true);
    if (play && list?.trackIds.length) {
      const ids = list.trackIds;
      const next = shuffle ? randomQueue.current.next(s.track?.id ?? '', ids, 1) : ids[0];
      const track = library.tracks.find((t) => t.id === next);
      if (track) choose(track, ids);
    }
  };
  useEffect(() => {
    engine.setVolume(read('tap.volume', 0.7));
    engine.setLoop(shuffle ? 'off' : read('tap.loop', 'track'));
    const id = new URLSearchParams(location.search).get('track');
    void engine.load(
      library.tracks.find((t) => t.id === (id ?? library.defaultTrack)) ?? library.tracks[0],
      false,
      repeatCounts[id ?? library.defaultTrack] ?? null,
    );
    return () => {
      engine.onEnded = undefined;
    };
  }, [library]);
  useEffect(() => {
    engine.onEnded = () => adjacent(1);
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.code !== 'Space' && e.key !== ' ') ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.isComposing
      )
        return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (
        target?.isContentEditable ||
        target?.closest('input,textarea,select,[role="textbox"]') ||
        document.querySelector('[role="dialog"],[role="alertdialog"]')
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) engine.toggle();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  const favorite = (id: string) => {
    setFavorites((previous) => {
      const next = previous.includes(id) ? previous.filter((x) => x !== id) : [...previous, id];
      return next;
    });
  };
  return (
    <main
      className={`app ${listOpen ? 'library-open' : ''} ${s.mode === 'ab' ? 'ab-open' : ''} ${controllerWidth !== null ? 'custom-controller-width' : ''} ${uiHidden ? 'ui-hidden' : ''}`}
      style={
        {
          backgroundImage: `url("${background.url}")`,
          '--controller-width': `${controllerWidth ?? 1100}px`,
        } as React.CSSProperties
      }
    >
      {uiHidden && (
        <button
          className="restore-controls"
          aria-label="显示控件"
          title="显示控件（H）"
          onClick={() => setUiHidden(false)}
        >
          <Eye size={20} />
        </button>
      )}
      <div className="scene-shade" />
      {bloom && (
        <div
          className="background-glow"
          style={{ backgroundImage: `url("${background.url}")` }}
          aria-hidden="true"
        />
      )}
      {sceneEffects && <SceneEffects background={background} />}
      <header className="topbar">
        <nav aria-label="场景与显示">
          <PlaylistManager
            lists={lists}
            favorites={favorites}
            onCreate={createList}
            onRename={(id, name) =>
              persistLists((previous) => previous.map((l) => (l.id === id ? { ...l, name } : l)))
            }
            onDelete={(id) => {
              persistLists((previous) => previous.filter((l) => l.id !== id));
              if (playlistId === id) setPlaylistId(null);
            }}
            onSelect={openList}
          />
          <Dialog.Root>
            <Dialog.Trigger asChild>
              <button className="scene-button" aria-label="切换场景">
                <ImageIcon size={19} />
                <span>切换场景</span>
              </button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="dialog-overlay" />
              <Dialog.Content className="scene-dialog">
                <div className="game-header">
                  <Dialog.Title>选择场景</Dialog.Title>
                  <Dialog.Close className="header-close" aria-label="关闭场景选择">
                    <X />
                  </Dialog.Close>
                </div>
                <Dialog.Description className="dialog-description">
                  让音乐，带你回到艾利亚斯。
                </Dialog.Description>
                <div className="background-grid">
                  {library.backgrounds.map((x) => (
                    <button
                      key={x.id}
                      className={bg === x.id ? 'active' : ''}
                      onClick={() => {
                        setBg(x.id);
                        save('tap.background', x.id);
                      }}
                    >
                      <img src={x.url} alt="" />
                      <span>
                        {x.name}
                        {bg === x.id && <Check size={18} />}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="scene-options">
                  <span>场景特效</span>
                  <button
                    role="switch"
                    aria-label="场景特效"
                    aria-checked={sceneEffects}
                    onClick={() => {
                      setSceneEffects(!sceneEffects);
                      save('tap.sceneEffects', !sceneEffects);
                    }}
                  >
                    <span />
                    {sceneEffects ? '开启' : '关闭'}
                  </button>
                </div>
                <div className="scene-options">
                  <span>背景辉光</span>
                  <button
                    role="switch"
                    aria-label="背景辉光"
                    aria-checked={bloom}
                    onClick={() => {
                      setBloom(!bloom);
                      save('tap.bloom', !bloom);
                    }}
                  >
                    <span />
                    {bloom ? '开启' : '关闭'}
                  </button>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <CharacterManager
            entries={characters}
            selected={selectedCharacter}
            onSelected={setSelectedCharacter}
            onChange={(v) => {
              setCharacters(v);
              save('tap.characters', { version: 1, entries: v });
            }}
          />
          <button
            className={`scene-button ${arranging ? 'active' : ''}`}
            aria-label="布置人物"
            aria-pressed={arranging}
            disabled={!characters.length}
            onClick={() => setArranging(!arranging)}
          >
            <Move size={19} />
            <span>{arranging ? '完成布置' : '布置'}</span>
          </button>
          <PlayerSettings
            width={controllerWidth}
            onWidth={(v) => {
              setControllerWidth(v);
              save('tap.controllerWidth', v);
            }}
            interactions={interactions}
            onInteractions={(v) => {
              setInteractions(v);
              save('tap.interactions', v);
            }}
          />
          <button
            className={`scene-button ${listOpen ? 'active' : ''}`}
            aria-label="曲库"
            onClick={() => setListOpen(!listOpen)}
            aria-pressed={listOpen}
          >
            <ListMusic size={20} />
            <span>曲库</span>
          </button>
        </nav>
      </header>
      <section className="now-playing">
        <div className="eyebrow">
          <span />
          游戏原声 · {s.track?.category ?? '音乐'}
        </div>
        <h2>{s.track?.name ?? '让故事，在旋律中继续'}</h2>
        <p className="source-name">{s.track?.filename ?? '正在读取曲库'}</p>
      </section>
      {characters.length > 0 && (
        <Suspense fallback={<span className="character-loading">正在邀请人物…</span>}>
          <SpineStage
            entries={characters}
            interactions={interactions}
            arranging={arranging}
            selectedId={selectedCharacter}
            onSelect={setSelectedCharacter}
            onPlace={(id, position, actualScale, rotation, size) =>
              setCharacters((previous) => {
                const next = previous.map((e) =>
                  e.id === id
                    ? { ...e, position, rotation, size, baseScale: actualScale / size }
                    : e,
                );
                save('tap.characters', { version: 1, entries: next });
                return next;
              })
            }
          />
        </Suspense>
      )}
      {listOpen && (
        <aside className="library-panel">
          <div className="game-header">
            <h2>
              {activeList ? (
                <button
                  className="return-library"
                  aria-label="返回全部音乐"
                  onClick={() => setPlaylistId(null)}
                >
                  <ArrowLeft size={18} />
                </button>
              ) : (
                <Music2 size={20} />
              )}
              <span>{activeList?.name ?? '音乐目录'}</span>
            </h2>
            <span className="count">{activeList ? queue.length : library.counts.tracks} 首</span>
            <button
              className="mobile-close"
              aria-label="关闭曲库"
              onClick={() => setListOpen(false)}
            >
              <X />
            </button>
          </div>
          <div className="library-content">
            <label className="search">
              <Search size={18} />
              <input
                aria-label="搜索音乐"
                placeholder="寻找一段熟悉的旋律…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button aria-label="清空搜索" onClick={() => setQuery('')}>
                  <X size={16} />
                </button>
              )}
            </label>
            {!activeList && (
              <div className="categories" aria-label="音乐分类">
                {['全部', '大厅', '剧情', '活动', '战斗', '迷你游戏', '收藏'].map((c) => (
                  <button
                    key={c}
                    aria-pressed={category === c}
                    className={category === c ? 'active' : ''}
                    onClick={() => {
                      if (c === '收藏') {
                        setPlaylistId('favorites');
                        setCategory('全部');
                      } else setCategory(c);
                    }}
                  >
                    {c === '收藏' && <Heart size={12} />} {c}
                  </button>
                ))}
              </div>
            )}
            <div className="track-list">
              {tracks.map((track, i) => (
                <div
                  key={track.id}
                  className={`track-row ${s.track?.id === track.id ? 'current' : ''}`}
                >
                  <button
                    className="track-select"
                    aria-label={`播放 ${track.name}`}
                    onClick={() => choose(track)}
                  >
                    <span className="track-index">
                      {s.track?.id === track.id ? (
                        s.playing ? (
                          <span className="mini-equalizer">▥</span>
                        ) : (
                          <Play size={14} fill="currentColor" />
                        )
                      ) : (
                        String(i + 1).padStart(2, '0')
                      )}
                    </span>
                    <span className="track-description">
                      <b>{track.name}</b>
                      <small>{track.filename}</small>
                    </span>
                    <time>{formatTime(track.duration)}</time>
                  </button>
                  <button
                    className="favorite"
                    aria-label={`队列操作 ${track.name}`}
                    title="下一首播放／加入队尾"
                    onClick={() => setQueueActionTrack(track)}
                  >
                    <ListEnd size={17} />
                  </button>
                  <button
                    className="favorite add-track"
                    aria-label={`加入歌单 ${track.name}`}
                    onClick={() => setAddingTrack(track)}
                  >
                    <ListPlus size={17} />
                  </button>
                  <button
                    className={`favorite ${favorites.includes(track.id) ? 'active' : ''}`}
                    aria-label={`${favorites.includes(track.id) ? '取消收藏' : '收藏'} ${track.name}`}
                    aria-pressed={favorites.includes(track.id)}
                    onClick={() => favorite(track.id)}
                  >
                    <Heart
                      size={17}
                      fill={favorites.includes(track.id) ? 'currentColor' : 'none'}
                    />
                  </button>
                </div>
              ))}
              {!tracks.length && (
                <p className="empty">
                  这里还没有旋律。
                  <br />
                  试试其他关键词或分类吧。
                </p>
              )}
            </div>
          </div>
        </aside>
      )}
      {s.error && (
        <div className="error-message" role="alert">
          {s.error}
          <button onClick={() => s.track && choose(s.track)}>重试</button>
        </div>
      )}
      {s.loading && (
        <div className="loading-pill">
          <LoaderCircle size={16} className="spinner" />
          正在加载 {s.track?.filename}
          <b>{Math.round(s.progress * 100)}%</b>
        </div>
      )}
      <Player
        hidden={uiHidden}
        adjacent={adjacent}
        shuffle={shuffle}
        onShuffle={changeShuffle}
        onAdd={() => setAddingTrack(s.track)}
        onRepeat={() => setRepeatTrack(s.track)}
        tools={
          <PlaybackTools
            library={library}
            items={upNext}
            onRemove={(id) => setUpNext((v) => v.filter((x) => x.id !== id))}
            onMove={(id, d) =>
              setUpNext((v) => {
                const items = [...v],
                  i = items.findIndex((x) => x.id === id),
                  j = i + d;
                if (i >= 0 && j >= 0 && j < items.length)
                  [items[i], items[j]] = [items[j], items[i]];
                return items;
              })
            }
            onClear={() => setUpNext([])}
            onPlay={(id) => {
              const item = upNext.find((x) => x.id === id);
              if (item) playQueued(item);
            }}
            onChoose={(track) => choose(track)}
            onHide={hideControls}
          />
        }
      />
      <TrackQueueDialog
        track={queueActionTrack}
        onNext={(t) => enqueue(t, true)}
        onLater={(t) => enqueue(t, false)}
        onClose={() => setQueueActionTrack(null)}
      />
      <AddToPlaylist
        track={addingTrack}
        lists={lists}
        favorites={favorites}
        onClose={() => setAddingTrack(null)}
        onFavorite={favorite}
        onCreate={createList}
        onToggle={(id, trackId) =>
          persistLists((previous) =>
            previous.map((l) =>
              l.id !== id
                ? l
                : {
                    ...l,
                    trackIds: l.trackIds.includes(trackId)
                      ? l.trackIds.filter((x) => x !== trackId)
                      : [...l.trackIds, trackId],
                  },
            ),
          )
        }
      />
      <RepeatSettings
        track={repeatTrack}
        count={repeatTrack ? (repeatCounts[repeatTrack.id] ?? null) : null}
        onClose={() => setRepeatTrack(null)}
        onSave={(id, count) => {
          setRepeatCounts((previous) => {
            const next = { ...previous };
            if (count === null) delete next[id];
            else next[id] = count;
            return next;
          });
          if (engine.snapshot().track?.id === id) engine.setRepeatCount(count);
        }}
      />
      {storageError && (
        <div className="error-message" role="alert">
          {storageError}
        </div>
      )}
      <div className="scene-credit">
        ELIAS ORIGINAL SOUNDTRACK <span>✦</span>
      </div>
    </main>
  );
}
async function boot() {
  try {
    const response = await fetch('/data/library.json');
    if (!response.ok) throw Error('曲库读取失败');
    const library: Library = await response.json();
    Object.assign(window, { audioPlayer: { engine, library } });
    createRoot(document.getElementById('root')!).render(<App library={library} />);
  } catch (error) {
    document.getElementById('root')!.textContent = `无法打开曲库：${String(error)}`;
  }
}
void boot();
