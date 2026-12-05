import { useEffect, useRef } from 'react';
import type { Background } from './types.ts';

type Theme = 'bakery' | 'forest' | 'kingdom' | 'palace';
const themes: Record<string, Theme> = {
  Fairy_bakery_afternoon: 'bakery',
  Fairy_forest_night: 'forest',
  Fairy_kingdom_afternoon: 'kingdom',
  Dragon_diamondpalace_afternoon: 'palace',
};
const images = new Map<string, Promise<HTMLImageElement>>();
function load(url: string) {
  if (!images.has(url))
    images.set(
      url,
      new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(Error(url));
        image.src = url;
      }),
    );
  return images.get(url)!;
}
const rand = (i: number) => {
  const n = Math.sin(i * 127.1 + 31.7) * 43758.5453;
  return n - Math.floor(n);
};
const cycle = (n: number) => n - Math.floor(n);

export default function SceneEffects({ background }: { background: Background }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let disposed = false,
      raf = 0,
      previous = 0,
      elapsed = 0,
      frames = 0;
    let textures: Record<string, HTMLImageElement> | undefined;
    let imageWidth = 1593,
      imageHeight = 1020;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const theme = themes[background.id];
    canvas.dataset.theme = theme ?? 'none';
    const draw = () => {
      if (!textures || !theme) return;
      const width = canvas.clientWidth,
        height = canvas.clientHeight,
        dpr = Math.min(devicePixelRatio, 1.5);
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.save();
      const origin = canvas.getBoundingClientRect();
      for (const node of document.querySelectorAll(
        '.library-panel,.player-panel',
      )) {
        const box = node.getBoundingClientRect();
        if (box.width && box.height) {
          const clip = new Path2D();
          clip.rect(0, 0, width, height);
          clip.roundRect(box.x - origin.x, box.y - origin.y, box.width, box.height, 20);
          ctx.clip(clip, 'evenodd');
        }
      }
      // The same centered cover transform as the actual background; anchors survive aspect changes.
      const scale = Math.max(width / imageWidth, height / imageHeight);
      ctx.translate((width - imageWidth * scale) / 2, (height - imageHeight * scale) / 2);
      ctx.scale(imageWidth * scale, imageHeight * scale);
      const t = elapsed;
      const sprite = (
        name: string,
        x: number,
        y: number,
        size: number,
        alpha: number,
        rotation = 0,
        ratio = 1,
      ) => {
        const image = textures![name];
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rotation);
        ctx.scale(1, imageWidth / imageHeight);
        ctx.globalAlpha = alpha;
        ctx.drawImage(image, -size / 2, (-size * ratio) / 2, size, size * ratio);
        ctx.restore();
      };
      const haze = (x: number, y: number, rx: number, ry: number, color: string, alpha: number) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(rx, ry);
        const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, 'transparent');
        ctx.globalAlpha = alpha;
        ctx.fillStyle = gradient;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      };
      const ray = (
        x: number,
        y: number,
        dx: number,
        length: number,
        color: string,
        alpha: number,
      ) => {
        ctx.save();
        const gradient = ctx.createLinearGradient(x, y, x + dx, y + length);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, 'transparent');
        ctx.globalAlpha = alpha;
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.moveTo(x - 0.012, y);
        ctx.lineTo(x + 0.025, y);
        ctx.lineTo(x + dx + 0.12, y + length);
        ctx.lineTo(x + dx - 0.08, y + length);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      ctx.globalCompositeOperation = 'screen';
      if (theme === 'bakery') {
        const light = 0.8 + 0.2 * Math.sin(t * 0.24);
        ray(0.79, 0.02, -0.32, 0.81, '#ffeeb5', 0.13 * light);
        ray(0.94, 0.02, -0.38, 0.84, '#fff5c5', 0.09 * light);
        haze(0.77, 0.24, 0.4, 0.5, '#ffdb8b', 0.07 * light);
        for (let i = 0; i < 46; i++) {
          const x = 0.24 + rand(i + 2) * 0.74 + Math.sin(t * 0.18 + i) * 0.018;
          const y = cycle(rand(i + 83) + t * (0.009 + rand(i) * 0.009));
          sprite(
            'flash',
            x,
            y,
            0.005 + rand(i + 16) * 0.006,
            (0.22 + 0.28 * rand(i + 9)) * (0.6 + 0.4 * Math.sin(t * 0.8 + i) ** 2),
          );
        }
      } else if (theme === 'forest') {
        ray(0.62, 0.02, -0.16, 0.68, '#b6ebeb', 0.045);
        for (let i = 0; i < 3; i++)
          haze(
            0.32 + i * 0.24 + Math.sin(t * 0.065 + i) * 0.08,
            0.72 + i * 0.025,
            0.38,
            0.065,
            '#b8e4d8',
            0.065,
          );
        for (let i = 0; i < 34; i++) {
          const x = 0.13 + rand(i + 4) * 0.78 + Math.sin(t * (0.15 + rand(i) * 0.15) + i) * 0.025;
          const y = 0.34 + rand(i + 49) * 0.43 + Math.cos(t * 0.22 + i) * 0.025;
          const blink = 0.17 + 0.83 * (0.5 + 0.5 * Math.sin(t * (0.6 + rand(i + 23)) + i * 2)) ** 2;
          sprite('glow', x, y, 0.016 + rand(i + 30) * 0.01, blink * 0.6);
          sprite('flash', x, y, 0.005, blink * 0.85);
        }
      } else if (theme === 'kingdom') {
        haze(0.6, 0.16, 0.45, 0.48, '#fff5c5', 0.075);
        for (let i = 0; i < 17; i++) {
          const p = cycle(rand(i + 45) + t * (0.023 + rand(i + 20) * 0.013));
          const x = cycle(rand(i + 3) + p * 0.26) + Math.sin(p * 12 + i) * 0.025;
          ctx.globalCompositeOperation = 'source-over';
          sprite(
            'leaf',
            x,
            p * 1.2 - 0.1,
            0.014 + rand(i + 25) * 0.013,
            0.55,
            Math.sin(p * 7 + i) * 0.9,
            0.45 + Math.abs(Math.cos(p * 8 + i)) * 0.45,
          );
        }
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < 16; i++)
          sprite('flash', rand(i + 77), cycle(rand(i + 90) - t * 0.012), 0.004, 0.25);
      } else {
        for (let i = 0; i < 4; i++)
          ray(0.16 + i * 0.2, -0.02, 0.11, 0.77, '#b9efff', 0.045 + 0.012 * Math.sin(t * 0.2 + i));
        haze(0.52, 0.38, 0.53, 0.4, '#a0dbff', 0.055);
        for (let i = 0; i < 29; i++) {
          const blink = (0.5 + 0.5 * Math.sin(t * 0.75 + i * 2.6)) ** 4;
          const x = 0.08 + rand(i + 8) * 0.85,
            y = 0.16 + rand(i + 71) * 0.55 + Math.sin(t * 0.12 + i) * 0.012;
          sprite('glow', x, y, 0.012 + rand(i) * 0.016, 0.15 + blink * 0.25);
          sprite('flare', x, y, 0.015, blink * 0.7, i % 2 ? Math.PI / 2 : 0, 0.2);
        }
        for (let i = 0; i < 3; i++) {
          const p = cycle(t * 0.11 + i / 3);
          ctx.globalAlpha = (1 - p) * 0.12;
          ctx.strokeStyle = '#c8f4ff';
          ctx.lineWidth = 0.0007;
          ctx.beginPath();
          ctx.ellipse(
            0.32 + i * 0.2,
            0.64 + rand(i) * 0.025,
            0.03 + p * 0.09,
            0.002 + p * 0.012,
            0,
            0,
            Math.PI * 2,
          );
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
      canvas.dataset.frame = String(++frames);
    };
    const tick = (now: number) => {
      if (disposed || document.hidden || reduced.matches) return;
      raf = requestAnimationFrame(tick);
      if (now - previous < 1000 / 30) return;
      elapsed += Math.min((now - previous) / 1000, 0.06);
      previous = now;
      draw();
    };
    const restart = () => {
      cancelAnimationFrame(raf);
      canvas.dataset.motion = reduced.matches ? 'reduced' : document.hidden ? 'hidden' : 'running';
      draw();
      if (!disposed && !document.hidden && !reduced.matches) {
        previous = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };
    const observer = new ResizeObserver(() => draw());
    observer.observe(canvas);
    document.addEventListener('visibilitychange', restart);
    reduced.addEventListener('change', restart);
    void Promise.all(
      ['leaf', 'flash', 'flare', 'glow'].map(
        async (name) => [name, await load(`/assets/ambient/${name}.png`)] as const,
      ),
    )
      .then(async (entries) => {
        const image = await load(background.url);
        if (disposed) return;
        imageWidth = image.naturalWidth;
        imageHeight = image.naturalHeight;
        textures = Object.fromEntries(entries);
        restart();
      })
      .catch(() => {
        canvas.dataset.motion = 'unavailable';
      });
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener('visibilitychange', restart);
      reduced.removeEventListener('change', restart);
    };
  }, [background]);
  return (
    <canvas className="scene-effects" ref={ref} aria-hidden="true" data-scene={background.id} />
  );
}
