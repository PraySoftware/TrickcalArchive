export interface Track {
  id: string;
  name: string;
  filename: string;
  url: string;
  category: string;
  duration: number;
  sampleRate: number;
  channels: number;
  samples: number;
  bytes: number;
  source: string;
  sourceSha256: string;
  labelBasis: string;
  nameKey?: string;
  recordUid?: number;
  description?: string;
  composer?: string;
  gameNames?: Record<string, string>;
}
export interface Background {
  id: string;
  name: string;
  url: string;
  people: boolean;
}
export interface Library {
  tracks: Track[];
  backgrounds: Background[];
  defaultTrack: string;
  character: {
    skeletonUrl: string;
    atlasUrl: string;
    version: string;
    skin: string;
    animation: string;
  };
  counts: { tracks: number; verifiedBundles: number; unresolved: number };
}
export type LoopMode = 'off' | 'track' | 'ab';
