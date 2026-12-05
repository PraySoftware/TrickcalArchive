import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ListMusic, Heart, Play, Pencil, Trash2, X, Check } from 'lucide-react';
import type { Track } from './types.ts';
import type { Playlist } from './listening.ts';

function Header({ title }: { title: string }) {
  return (
    <div className="game-header">
      <Dialog.Title>{title}</Dialog.Title>
      <Dialog.Close className="header-close" aria-label="关闭歌单窗口">
        <X />
      </Dialog.Close>
    </div>
  );
}
function NewList({ onCreate }: { onCreate: (name: string) => void }) {
  const [name, setName] = useState('');
  return (
    <form
      className="playlist-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) {
          onCreate(name.trim());
          setName('');
        }
      }}
    >
      <input
        aria-label="新歌单名称"
        placeholder="新歌单名称"
        maxLength={40}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button className="cream-button" type="submit" disabled={!name.trim()}>
        新建歌单
      </button>
    </form>
  );
}
export function PlaylistManager({
  lists,
  favorites,
  onCreate,
  onRename,
  onDelete,
  onSelect,
}: {
  lists: Playlist[];
  favorites: string[];
  onCreate: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string, play: boolean) => void;
}) {
  const [open, setOpen] = useState(false),
    [edit, setEdit] = useState<string | null>(null),
    [name, setName] = useState(''),
    [remove, setRemove] = useState<string | null>(null);
  const choose = (id: string, play: boolean) => {
    onSelect(id, play);
    setOpen(false);
  };
  const row = (list: Playlist, builtin = false) => (
    <div className="playlist-row" key={list.id}>
      {builtin ? <Heart size={20} /> : <ListMusic size={20} />}
      {edit === list.id ? (
        <form
          className="rename-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) {
              onRename(list.id, name.trim());
              setEdit(null);
            }
          }}
        >
          <input
            aria-label="修改歌单名称"
            autoFocus
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button className="icon-button" aria-label="保存歌单名称">
            <Check size={18} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="取消改名"
            onClick={() => setEdit(null)}
          >
            <X size={17} />
          </button>
        </form>
      ) : (
        <>
          <button
            className="playlist-name"
            onClick={() => choose(list.id, false)}
            aria-label={`打开歌单 ${list.name}`}
          >
            <b>{list.name}</b>
            <small>{list.trackIds.length} 首</small>
          </button>
          <button
            className="icon-button"
            aria-label={`播放歌单 ${list.name}`}
            disabled={!list.trackIds.length}
            onClick={() => choose(list.id, true)}
          >
            <Play size={18} />
          </button>
          {!builtin && (
            <>
              <button
                className="icon-button"
                aria-label={`重命名歌单 ${list.name}`}
                onClick={() => {
                  setEdit(list.id);
                  setName(list.name);
                }}
              >
                <Pencil size={16} />
              </button>
              <button
                className="icon-button"
                aria-label={`删除歌单 ${list.name}`}
                onClick={() => setRemove(list.id)}
              >
                <Trash2 size={16} />
              </button>
            </>
          )}
        </>
      )}
      {remove === list.id && (
        <div className="delete-list">
          <span>删除此歌单？</span>
          <button
            onClick={() => {
              onDelete(list.id);
              setRemove(null);
            }}
          >
            删除
          </button>
          <button onClick={() => setRemove(null)}>取消</button>
        </div>
      )}
    </div>
  );
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button className="scene-button" aria-label="收藏歌单">
          <Heart size={19} />
          <span>歌单</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="scene-dialog playlist-dialog" aria-describedby={undefined}>
          <Header title="收藏歌单" />
          <div className="playlist-body">
            <NewList onCreate={onCreate} />
            <div className="playlists-scroll">
              {row({ id: 'favorites', name: '我喜欢的音乐', trackIds: favorites }, true)}
              {lists.map((list) => row(list))}
            </div>
            <p className="local-note">歌单仅保存在此浏览器中</p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function AddToPlaylist({
  track,
  lists,
  favorites,
  onClose,
  onToggle,
  onFavorite,
  onCreate,
}: {
  track: Track | null;
  lists: Playlist[];
  favorites: string[];
  onClose: () => void;
  onToggle: (id: string, trackId: string) => void;
  onFavorite: (id: string) => void;
  onCreate: (name: string, trackId?: string) => void;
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
        <Dialog.Content className="scene-dialog playlist-dialog" aria-describedby={undefined}>
          <Header title="加入歌单" />
          {track && (
            <div className="playlist-body">
              <p className="dialog-track-name">{track.name}</p>
              <NewList onCreate={(name) => onCreate(name, track.id)} />
              <div className="playlists-scroll">
                {[{ id: 'favorites', name: '我喜欢的音乐', trackIds: favorites }, ...lists].map(
                  (list) => (
                    <button
                      className="playlist-choice"
                      key={list.id}
                      aria-pressed={list.trackIds.includes(track.id)}
                      onClick={() =>
                        list.id === 'favorites' ? onFavorite(track.id) : onToggle(list.id, track.id)
                      }
                    >
                      {list.id === 'favorites' ? <Heart size={19} /> : <ListMusic size={19} />}
                      <span>{list.name}</span>
                      <span className="choice-check">
                        {list.trackIds.includes(track.id) && <Check size={17} />}
                      </span>
                    </button>
                  ),
                )}
              </div>
              <Dialog.Close className="cream-button done-button">完成</Dialog.Close>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function RepeatSettings({
  track,
  count,
  onClose,
  onSave,
}: {
  track: Track | null;
  count: number | null;
  onClose: () => void;
  onSave: (id: string, count: number | null) => void;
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
        <Dialog.Content className="scene-dialog playlist-dialog" aria-describedby={undefined}>
          <Header title="循环次数" />
          {track && (
            <RepeatForm
              key={track.id + ':' + count}
              track={track}
              count={count}
              onSave={(n) => {
                onSave(track.id, n);
                onClose();
              }}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function RepeatForm({
  track,
  count,
  onSave,
}: {
  track: Track;
  count: number | null;
  onSave: (n: number | null) => void;
}) {
  const [finite, setFinite] = useState(count !== null),
    [number, setNumber] = useState(String(count ?? 3));
  return (
    <form
      className="playlist-body repeat-form"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(number);
        if (!finite || (Number.isInteger(n) && n >= 1 && n <= 9999)) onSave(finite ? n : null);
      }}
    >
      <p className="dialog-track-name">{track.name}</p>
      <label>
        <input
          type="radio"
          name="repeat-rule"
          checked={!finite}
          onChange={() => setFinite(false)}
        />
        跟随播放模式
      </label>
      <label>
        <input type="radio" name="repeat-rule" checked={finite} onChange={() => setFinite(true)} />
        播放指定轮数后换曲
      </label>
      <div className="repeat-number">
        <input
          type="number"
          aria-label="播放轮数"
          min={1}
          max={9999}
          step={1}
          required={finite}
          disabled={!finite}
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <span>轮</span>
      </div>
      <p className="local-note">包含当前这一轮；AB循环时按A–B区间计数。</p>
      <button type="submit" className="cream-button done-button">
        保存
      </button>
    </form>
  );
}
