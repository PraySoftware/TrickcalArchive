import {
  Assets,
  Container,
  Sprite,
  NineSlicePlane,
  TilingSprite,
  Text,
  TextMetrics,
  Graphics,
  Rectangle,
  Texture,
  type IDestroyOptions,
} from "pixi.js";
import { resolveRect, childOrder, type RectTransform } from "./layout.ts";
import { slicedGeometry,preferredSpriteSize } from "./sliced-geometry.ts";
import type { AnimationSample } from '../render/prefab-animation.ts';
import {characterEffectProgress,sampleEffectGradient,type5OffsetY} from '../render/tmp-effect.ts';
import { multiplyGraphicColor } from "./colors.ts";
import { gridCells,distributeMainAxis } from "./runtime-layout.ts";
import { Spine } from "@esotericsoftware/spine-pixi";
import { useAtlasDimensions } from "../actors/atlas-size.ts";
import { resolveUISpineSetup, type UISpineAsset } from "./ui-spine.ts";
import { SdfImageView } from "./sdf-image.ts";
import type { UISdfAsset } from "./sdf-model.ts";
import {
  TmpFontLibrary,
  TmpTextBox,
  layoutTmpText,
  type TmpFontFile,
} from "../render/tmp-text.ts";
export type { UISpineAsset } from "./ui-spine.ts";
export type { RectTransform } from "./layout.ts";
export interface UILayoutNode {
  path: string;
  gameObjectId?: string;
  active: boolean;
  transform: RectTransform;
  components?: string[];
}
export interface UILayout {
  runtimeLayout?: boolean;
  components?: {
    path: string;
    className: string;
    data: Record<string, any>;
    componentId?: string;
  }[];
  nodes: UILayoutNode[];
  images: {
    path: string;
    spriteKey: string;
    spriteName?: string;
    image: Record<string, any>;
  }[];
  texts: {
    path: string;
    style: Record<string, any>;
    fontKey?: string;
    materialKey?: string;
  }[];
  [key: string]: unknown;
}
export interface UISprite {
  url: string;
  width: number;
  height: number;
  border?: number[];
  [key: string]: unknown;
}
export interface UIManifest {
  strings?:Record<string,string>;
  uiRawImages?: Record<string, {url:string;width:number;height:number;uvRect:{x:number;y:number;width:number;height:number};color:{r:number;g:number;b:number;a:number}}>;
  ui: Record<string, UISprite>;
  uiSpines?: Record<string, UISpineAsset>;
  tmpFonts?: TmpFontFile;
  tmpFontLibrary?: TmpFontLibrary;
  uiSdfs?: Record<string, UISdfAsset>;
  sdfRendering?: "shader" | "source-sprite";
  fontFamilies?: Record<string, string>;
  /** Repeated card layouts can measure canvas labels without rasterizing every trial size. */
  measureCanvasLabels?: boolean;
  [key: string]: unknown;
}
type Entry = {
  node: UILayoutNode;
  view: Container;
  rect: RectTransform;
  width: number;
  height: number;
  image?: Sprite | NineSlicePlane | TilingSprite;
  text?: Text;
  tmpText?: TmpTextBox;
  rawText?: string;
  imageData?: Record<string, any>;
  textData?: Record<string, any>;
  meta?: UISprite;
  mask?: Graphics;
  spine?: Spine;
  sdf?: SdfImageView;
  imageRevision?: number;
  rawUV?: {x:number;y:number;width:number;height:number};
  textEffect?: {settings:Record<string,any>;enabled:boolean;start?:number};
  lastTmpLayoutKey?: string;
  canvasLayout?: {styleID:number; text:string; w:number; h:number; width:number; height:number};
  preferredWidth?: number;
  preferredHeight?: number;
  minimumWidth?:number;
  minimumHeight?:number;
};
const parentPath = (path: string) => path.slice(0, path.lastIndexOf("/"));
const color = (c: any) =>
  (Math.round((c?.r ?? 1) * 255) << 16) |
  (Math.round((c?.g ?? 1) * 255) << 8) |
  Math.round((c?.b ?? 1) * 255);

/** RectTransform-driven view. Ancestors transform the subtree but never draw. */
export class PrefabView extends Container {
  private tmpLibrary?: TmpFontLibrary;
  private entries = new Map<string, Entry>();
  private hiddenMaskPaths = new Set<string>();
  private protectedTransforms = new Map<string, { position?: boolean; scale?: boolean; rotation?: boolean }>();
  private screenWidth: number;
  private screenHeight: number;
  private updateDepth=0;
  private layoutPending=false;
  private diagnostics: {
    kind: string;
    path?: string;
    [key: string]: unknown;
  }[] = [];
  private layout: UILayout;
  private manifest: UIManifest;
  private subtree: string;
  private constructor(
    layout: UILayout,
    manifest: UIManifest,
    subtree: string,
    width: number,
    height: number,
  ) {
    super();
    this.layout = layout;
    this.manifest = manifest;
    this.subtree = subtree;
    this.screenWidth = width;
    this.screenHeight = height;
    this.eventMode = "passive";
    this.tmpLibrary =
      manifest.tmpFontLibrary ??
      (manifest.tmpFonts ? new TmpFontLibrary(manifest.tmpFonts) : undefined);
  }
  static async create(
    layout: UILayout,
    manifest: UIManifest,
    subtree: string,
    width: number,
    height: number,
  ): Promise<PrefabView> {
    const result = new PrefabView(layout, manifest, subtree, width, height);
    try {
      await result.build();
      return result;
    } catch (error) {
      result.destroy({ children: true });
      throw error;
    }
  }
  private async build() {
    if (!this.layout.nodes.some((n) => n.path === this.subtree))
      throw Error(`Unknown UI subtree ${this.subtree}`);
    for (const c of this.layout.components ?? []) {
      if (c.data.m_Enabled !== 0 && c.data.m_ShowMaskGraphic === 0) {
        this.hiddenMaskPaths.add(c.path);
      }
    }
    const nodes = this.layout.nodes
      .filter(
        (n) =>
          n.path === this.subtree ||
          n.path.startsWith(this.subtree + "/") ||
          this.subtree.startsWith(n.path + "/"),
      )
      .sort((a, b) => a.path.split("/").length - b.path.split("/").length);
    for (const node of nodes) {
      const view = new Container();
      view.name = node.path;
      view.eventMode = "passive";
      view.visible =
        node.path === this.subtree || this.subtree.startsWith(node.path + "/")
          ? true
          : node.active;
      const entry: Entry = {
        node,
        view,
        rect: structuredClone(node.transform),
        width: 0,
        height: 0,
      };
      this.entries.set(node.path, entry);
      (this.entries.get(parentPath(node.path))?.view ?? this).addChild(view);
    }
    // Unity serializes sibling draw order in each Transform's child references.
    for (const entry of this.entries.values()) {
      const ids = entry.node.transform.m_Children ?? [];
      entry.view.children.sort((a, b) => {
        const ea = this.entries.get(a.name ?? ""),
          eb = this.entries.get(b.name ?? "");
        return (
          childOrder(ids, ea?.node.components?.[0] ?? "") -
          childOrder(ids, eb?.node.components?.[0] ?? "")
        );
      });
    }
    await Promise.all(Object.entries(this.manifest.uiRawImages ?? {}).filter(([path])=>path===this.subtree||path.startsWith(this.subtree+'/')).map(async([path,raw])=>{
      const entry=this.entries.get(path);if(!entry)return;
      const texture=await Assets.load<Texture>(raw.url);if(this.destroyed)return;
      const image=new TilingSprite(texture);image.tint=color(raw.color);image.alpha=raw.color.a;image.eventMode='none';
      entry.image=image;entry.rawUV={...raw.uvRect};entry.imageData={m_Color:{...raw.color}};entry.view.addChildAt(image,0);
    }));
    await Promise.all(
      this.layout.images
        .filter(
          (i) =>
            i.path === this.subtree || i.path.startsWith(this.subtree + "/"),
        )
        .map(async (data) => {
          const e = this.entries.get(data.path);
          if (!e || !data.image.m_Enabled) return;
          const meta = this.manifest.ui[data.spriteKey];
          if (!meta) {
            this.diagnostics.push({
              kind: "missing-sprite",
              path: data.path,
              key: data.spriteKey,
            });
            return;
          }
          try {
            const texture = await Assets.load<Texture>(meta.url);
            if (this.destroyed) return;
            e.meta = meta;
            e.imageData = data.image;
            const border = meta.border ?? [0, 0, 0, 0],
              ppu = data.image.m_PixelsPerUnitMultiplier || 1;
            const image =
              data.image.m_Type === 1
                ? new NineSlicePlane(
                    texture,
                    border[0],
                    border[3],
                    border[2],
                    border[1],
                  )
                : data.image.m_Type === 2
                  ? new TilingSprite(texture)
                  : new Sprite(texture);
            image.tint = color(data.image.m_Color);
            image.alpha = data.image.m_Color?.a ?? 1;
            image.eventMode = "none";
            e.image = image;
            e.view.addChildAt(image, 0);
          } catch (error) {
            this.diagnostics.push({
              kind: "sprite-load-failed",
              path: data.path,
              message: String(error),
            });
          }
        }),
    );
    await Promise.all(
      Object.entries(this.manifest.uiSdfs ?? {})
        .filter(
          ([path]) =>
            path === this.subtree || path.startsWith(this.subtree + "/"),
        )
        .map(async ([path, sdf]) => {
          const entry = this.entries.get(path),
            meta = sdf.sprites.SourceSprite;
          if (!entry || !meta?.url) {
            this.diagnostics.push({ kind: "missing-sdf-source-sprite", path });
            return;
          }
          try {
            if (
              (sdf.renderMode ?? this.manifest.sdfRendering ?? "shader") ===
              "shader"
            ) {
              const view = await SdfImageView.create(sdf);
              if (this.destroyed) {
                view.destroy({ children: true });
                return;
              }
              if (entry.image) {
                entry.view.removeChild(entry.image);
                entry.image.destroy({ texture: false, baseTexture: false });
                entry.image = undefined;
              }
              entry.sdf = view;
              entry.view.addChildAt(view, 0);
              this.diagnostics.push({
                kind: "sdf-sliced-mask-inferred",
                path,
                message:
                  "Native shader/default material and UVs verified; eight outer-cell direction masks inferred from source expansion, pending pixel comparison",
              });
              return;
            }
            const texture = await Assets.load<Texture>(meta.url);
            if (this.destroyed) return;
            const border = meta.border ?? [0, 0, 0, 0],
              ppu = sdf.pixelsPerUnitMultiplier || 1;
            const image = new NineSlicePlane(
              texture,
              border[0],
              border[3],
              border[2],
              border[1],
            );
            const regular = multiplyGraphicColor(
              sdf.settings.MainColor,
              sdf.settings.RegularColor,
            );
            image.tint = color(regular);
            image.alpha = regular.a ?? 1;
            image.visible =
              sdf.settings.RenderRegular !== 0 &&
              sdf.settings.RenderRegular !== false;
            image.eventMode = "none";
            if (entry.image) {
              entry.view.removeChild(entry.image);
              entry.image.destroy({ texture: false, baseTexture: false });
            }
            entry.image = image;
            entry.meta = { ...meta, url: meta.url };
            entry.imageData = {
              m_Color: regular,
              m_Type: 1,
              m_PixelsPerUnitMultiplier: ppu,
              m_PreserveAspect: sdf.preserveAspect,
            };
            entry.view.addChildAt(image, 0);
            this.diagnostics.push({
              kind: "sdf-source-sprite-mode",
              path,
              sourceSprite: meta.url,
              settings: sdf.settings,
            });
          } catch (error) {
            this.diagnostics.push({
              kind: "sdf-source-load-failed",
              path,
              message: String(error),
            });
          }
        }),
    );
    for (const data of this.layout.texts) {
      const e = this.entries.get(data.path);
      const effect=this.layout.components?.find(c=>c.path===data.path&&c.className==='TextMeshProEffect');
      if(e&&effect?.data.Type===5)e.textEffect={settings:effect.data,enabled:false};
      if (
        !e ||
        !(
          data.path === this.subtree || data.path.startsWith(this.subtree + "/")
        ) ||
        !data.style.m_Enabled
      )
        continue;
      e.textData = {...data.style,fontName:data.style.fontName??this.tmpLibrary?.fontNameForKey(data.fontKey)};
      const s = e.textData,
        weight = s.m_fontStyle ?? 0;
      const fontKey = String(s.m_fontAsset?.m_PathID ?? "");
      if (this.tmpLibrary) {
        e.tmpText = new TmpTextBox(this.tmpLibrary, {
          fontName: s.fontName ?? "SystemFontOthers",
          materialKey: data.materialKey ?? s.materialKey,
          kerning: s.m_enableKerning !== 0,
          characterSpacing: s.m_characterSpacing ?? 0,
          lineSpacing: s.m_lineSpacing ?? 0,
        });
        e.rawText = "";
        e.tmpText.alpha = s.m_fontColor?.a ?? 1;
        e.view.addChild(e.tmpText);
        await e.tmpText.ready;
        continue;
      }
      e.text = new Text("", {
        fontFamily: this.manifest.fontFamilies?.[fontKey] ?? [
          "ONE Mobile POP",
          "KN Bobohei",
          "DFP-Pop1-W9",
        ],
        fontSize: s.m_fontSize ?? 32,
        fontWeight:
          weight & 1 ? "bold" : (String(s.m_fontWeight ?? 400) as "400"),
        fontStyle: weight & 2 ? "italic" : "normal",
        fill: color(s.m_fontColor),
        align:
          s.m_HorizontalAlignment === 2
            ? "center"
            : s.m_HorizontalAlignment === 4
              ? "right"
              : "left",
        wordWrap: true,
        breakWords: true,
        letterSpacing: s.m_characterSpacing ?? 0,
      });
      e.text.alpha = s.m_fontColor?.a ?? 1;
      e.text.eventMode = "none";
      e.view.addChild(e.text);
      this.diagnostics.push({
        kind: "tmp-material-not-rendered",
        path: data.path,
        material: s.m_sharedMaterial,
        fontAsset: s.m_fontAsset,
      });
    }
    await Promise.all(
      Object.entries(this.manifest.uiSpines ?? {})
        .filter(
          ([path]) =>
            path === this.subtree || path.startsWith(this.subtree + "/"),
        )
        .map(async ([path, asset]) => {
          const entry = this.entries.get(path);
          if (!entry) {
            this.diagnostics.push({
              kind: "missing-ui-spine-node",
              path,
              asset: asset.id,
            });
            return;
          }
          let spine: Spine | undefined;
          try {
            await Assets.load([asset.skeletonUrl, asset.atlasUrl]);
            if (this.destroyed) return;
            useAtlasDimensions(Assets.get(asset.atlasUrl));
            spine = Spine.from(asset.skeletonUrl, asset.atlasUrl, {
              autoUpdate: false,
            });
            const setup = resolveUISpineSetup(
              asset,
              spine.skeleton.data.animations.map((a) => a.name),
              spine.skeleton.data.skins.map((s) => s.name),
            );
            for (const kind of setup.issues)
              this.diagnostics.push({
                kind,
                path,
                asset: asset.id,
                animation: asset.animation,
                skin: asset.skin,
                scale: asset.scale,
              });
            spine.scale.set(setup.scale);
            spine.eventMode = "none";
            if (setup.skin) {
              spine.skeleton.setSkinByName(setup.skin);
              spine.skeleton.setSlotsToSetupPose();
            }
            if (setup.animation)
              spine.state.setAnimation(0, setup.animation, setup.loop);
            const graphic = asset.sourceGraphic;
            const c = graphic?.m_Color as
              { r?: number; g?: number; b?: number; a?: number } | undefined;
            if (c)
              spine.skeleton.color.set(c.r ?? 1, c.g ?? 1, c.b ?? 1, c.a ?? 1);
            spine.visible =
              graphic?.m_Enabled !== 0 && graphic?.m_Enabled !== false;
            spine.update(0);
            entry.spine = spine;
            entry.view.addChildAt(spine, entry.image ? 1 : 0);
            this.diagnostics.push({
              kind: "ui-spine-loaded",
              path,
              asset: asset.id,
              scale: setup.scale,
              animation: setup.animation ?? null,
              skin: setup.skin ?? null,
              animations: spine.skeleton.data.animations.map((a) => a.name),
              skins: spine.skeleton.data.skins.map((s) => s.name),
            });
          } catch (error) {
            spine?.destroy({
              children: true,
              texture: false,
              baseTexture: false,
            });
            this.diagnostics.push({
              kind: "ui-spine-load-failed",
              path,
              asset: asset.id,
              message: String(error),
            });
          }
        }),
    );
    this.resize(this.screenWidth, this.screenHeight);
  }
  /** Apply related source-property changes atomically; consumers see final geometry on return. */
  batchUpdate<T>(update:()=>T):T {
    this.updateDepth++;
    try{return update();}
    finally {
      this.updateDepth--;
      if(!this.updateDepth&&this.layoutPending){this.layoutPending=false;if(!this.destroyed)this.resize(this.screenWidth,this.screenHeight);}
    }
  }
  resize(width: number, height: number) {
    this.screenWidth = width;
    this.screenHeight = height;
    if(this.updateDepth){this.layoutPending=true;return;}
    this.placeEntries();
    if (this.layout.runtimeLayout)
      for (let pass = 0; pass < 4; pass++) {
        this.runtimeLayoutPass();
        this.placeEntries();
      }
  }
  /** Protect transform axes owned by active tweens/animations so layout passes cannot snap them back. */
  protectTransform(path: string, axes: { position?: boolean; scale?: boolean; rotation?: boolean } | null) {
    if (!axes || (!axes.position && !axes.scale && !axes.rotation)) this.protectedTransforms.delete(path);
    else this.protectedTransforms.set(path, { ...axes });
  }
  private placeEntries() {
    const width = this.screenWidth,
      height = this.screenHeight;
    for (const e of this.entries.values()) {
      const parent = this.entries.get(parentPath(e.node.path));
      const r = resolveRect(
        e.rect,
        parent?.width ?? width,
        parent?.height ?? height,
      );
      e.width = r.width;
      e.height = r.height;
      const locked = this.protectedTransforms.get(e.node.path);
      if (!locked?.position) e.view.position.set(r.x + r.pivotX, r.y + r.pivotY);
      e.view.pivot.set(r.pivotX, r.pivotY);
      if (!locked?.scale) {
        const scale = e.rect.m_LocalScale;
        e.view.scale.set(scale?.x ?? 1, scale?.y ?? 1);
      }
      if (!locked?.rotation) {
        const q = e.rect.m_LocalRotation;
        e.view.rotation = q ? -Math.atan2(2 * q.w * q.z, 1 - 2 * q.z * q.z) : 0;
      }
      this.layoutVisual(e);
    }
  }
  /** Rebuild one source LayoutGroup without enabling unrelated scene fitters. */
  rebuildLayout(root:string){
    for(let pass=0;pass<4;pass++){this.runtimeLayoutPass(root);this.placeEntries();}
  }
  private runtimeLayoutPass(root?:string) {
    const components = (this.layout.components ?? []).filter(c=>!root||c.path===root||c.path.startsWith(root+'/'));
    // Each node only needs its own layout components. Avoid scanning the entire prefab per node.
    const byPath=new Map<string,typeof components>();
    for(const component of components){const list=byPath.get(component.path);if(list)list.push(component);else byPath.set(component.path,[component]);}
    const at=(path:string)=>byPath.get(path)??[];
    const children = (e: Entry) =>
      e.view.children
        .map((v) => this.entries.get(v.name ?? ""))
        .filter(
          (c): c is Entry =>
            !!c &&
            c.view.visible &&
            !at(c.node.path).some(
              (x) => x.path === c.node.path && x.data.m_IgnoreLayout,
            ),
        );
    const kind = (c: { className?: string; data: Record<string, any> }) =>
      c.className ??
      (
        {
          "348253180598357110": "VerticalLayoutGroup",
          "-8091456346061954500": "HorizontalLayoutGroup",
          "6236441469479178695": "GridLayoutGroup",
          "-5392852106782294089": "ContentSizeFitter",
        } as Record<string, string>
      )[String(c.data.m_Script?.m_PathID)];
    const preferred = (e: Entry) => {
      const element = at(e.node.path).find(
        (c) => c.path === e.node.path && "m_PreferredWidth" in c.data,
      )?.data;
      let width =
          e.preferredWidth ??
          Math.max(0, e.node.transform.m_SizeDelta?.x ?? e.width),
        height =
          e.preferredHeight ??
          Math.max(0, e.node.transform.m_SizeDelta?.y ?? e.height);
        if(e.image&&e.meta){
          // These exported UGUI sprites use PPU100 on a reference-PPU100 canvas.
          const size=preferredSpriteSize(e.meta,Number(e.imageData?.m_Type??0));
          width=e.preferredWidth??size.width;height=e.preferredHeight??size.height;
        }
      if (e.tmpText && e.textData && this.tmpLibrary) {
          const options = {
            width: 1e8,
          fontSize: e.textData.m_enableAutoSizing
            ? (e.textData.m_fontSizeMax ?? e.textData.m_fontSize ?? 32)
            : (e.textData.m_fontSize ?? 32),
          fontName: e.textData.fontName??"SystemFontOthers",
          kerning:e.textData.m_enableKerning!==0,
          characterSpacing:e.textData.m_characterSpacing??0,
          lineSpacing:e.textData.m_lineSpacing??0,
          };
          // TMP's preferred width is unconstrained; measuring it inside the previous
          // layout cell feeds wrapping back into ContentSizeFitter and shrinks each pass.
          width = layoutTmpText(this.tmpLibrary, e.rawText ?? "", options).measuredWidth;
          height = layoutTmpText(this.tmpLibrary, e.rawText ?? "", {...options,width:root?1e8:e.width>1?e.width:1e8}).measuredHeight;
      }
      if (e.text) {
        width = e.text.text ? (e.canvasLayout?.width ?? e.text.width) : 0;
        height = e.text.text ? (e.canvasLayout?.height ?? e.text.height) : 0;
      }
      width = Math.max(
        element?.m_MinWidth ?? 0,
        (element?.m_PreferredWidth ?? -1) >= 0
          ? element!.m_PreferredWidth
          : width,
      );
      height = Math.max(
        element?.m_MinHeight ?? 0,
        (element?.m_PreferredHeight ?? -1) >= 0
          ? element!.m_PreferredHeight
          : height,
      );
      return { width, height,minWidth:Math.max(e.minimumWidth??0,element?.m_MinWidth??0),minHeight:Math.max(e.minimumHeight??0,element?.m_MinHeight??0) };
    };
    const setSize = (e: Entry, width: number, height: number) => {
      const parent = this.entries.get(parentPath(e.node.path));
      const min = e.rect.m_AnchorMin ?? { x: 0.5, y: 0.5 },
        max = e.rect.m_AnchorMax ?? min;
      e.rect.m_SizeDelta = {
        x: width - (parent?.width ?? this.screenWidth) * (max.x - min.x),
        y: height - (parent?.height ?? this.screenHeight) * (max.y - min.y),
      };
      e.width = width;
      e.height = height;
    };
    // Bottom-up preferred sizes feed ContentSizeFitter; top-down placement follows below.
    for (const e of [...this.entries.values()].reverse()) {
      const group = at(e.node.path).find(
          (c) =>
            c.path === e.node.path &&
            [
              "HorizontalLayoutGroup",
              "VerticalLayoutGroup",
              "GridLayoutGroup",
            ].includes(kind(c)),
        ),
        items = children(e);
      if (group) {
        const d = group.data,
          p = d.m_Padding ?? {},
          left = p.m_Left ?? 0,
          right = p.m_Right ?? 0,
          top = p.m_Top ?? 0,
          bottom = p.m_Bottom ?? 0;
        if (kind(group) === "GridLayoutGroup") {
          const columns =
            d.m_Constraint === 1
              ? Math.max(1, d.m_ConstraintCount)
              : Math.max(
                  1,
                  Math.min(
                    items.length,
                    Math.floor(
                      (e.width - left - right + d.m_Spacing.x) /
                        (d.m_CellSize.x + d.m_Spacing.x),
                    ),
                  ),
                );
          e.preferredWidth =
            left +
            right +
            columns * d.m_CellSize.x +
            Math.max(0, columns - 1) * d.m_Spacing.x;
          e.preferredHeight =
            top +
            bottom +
            Math.ceil(items.length / columns) * d.m_CellSize.y +
            Math.max(0, Math.ceil(items.length / columns) - 1) * d.m_Spacing.y;
          e.minimumWidth=e.preferredWidth;e.minimumHeight=e.preferredHeight;
        } else {
          const vertical = kind(group) === "VerticalLayoutGroup",
            sizes = items.map(item=>{
              const p=preferred(item);
              return {...p,
                width:d.m_ChildControlWidth?p.width:Math.max(0,item.node.transform.m_SizeDelta?.x??item.width),
                height:d.m_ChildControlHeight?p.height:Math.max(0,item.node.transform.m_SizeDelta?.y??item.height),
                minWidth:d.m_ChildControlWidth?p.minWidth:Math.max(0,item.node.transform.m_SizeDelta?.x??item.width),
                minHeight:d.m_ChildControlHeight?p.minHeight:Math.max(0,item.node.transform.m_SizeDelta?.y??item.height)};
            }),
            spacing = d.m_Spacing ?? 0;
          e.preferredWidth =
            left +
            right +
            (vertical
              ? Math.max(0, ...sizes.map((s) => s.width))
              : sizes.reduce((n, s) => n + s.width, 0) +
                Math.max(0, items.length - 1) * spacing);
          e.preferredHeight =
            top +
            bottom +
            (vertical
              ? sizes.reduce((n, s) => n + s.height, 0) +
                Math.max(0, items.length - 1) * spacing
              : Math.max(0, ...sizes.map((s) => s.height)));
          e.minimumWidth=left+right+(vertical?Math.max(0,...sizes.map(s=>s.minWidth)):sizes.reduce((n,s)=>n+s.minWidth,0)+Math.max(0,items.length-1)*spacing);
          e.minimumHeight=top+bottom+(vertical?sizes.reduce((n,s)=>n+s.minHeight,0)+Math.max(0,items.length-1)*spacing:Math.max(0,...sizes.map(s=>s.minHeight)));
        }
      }
      const fitter = at(e.node.path).find(
        (c) => c.path === e.node.path && kind(c) === "ContentSizeFitter",
      )?.data;
      if (fitter) {
        const size = preferred(e);
        setSize(
          e,
          fitter.m_HorizontalFit ? size.width : e.width,
          fitter.m_VerticalFit ? size.height : e.height,
        );
      }
    }
    for (const e of this.entries.values()) {
      const group = at(e.node.path).find(
        (c) =>
          c.path === e.node.path &&
          [
            "HorizontalLayoutGroup",
            "VerticalLayoutGroup",
            "GridLayoutGroup",
          ].includes(kind(c)),
      );
      if (!group) continue;
      let items = children(e);
      const d = group.data;
      if (d.m_ReverseArrangement) items = items.reverse();
      let cells: { x: number; y: number; width: number; height: number }[];
      if (kind(group) === "GridLayoutGroup")
        cells = gridCells(items.length, e.width, e.height, d as any);
      else {
        const vertical = kind(group) === "VerticalLayoutGroup",
          p = d.m_Padding ?? {},
          left = p.m_Left ?? 0,
          right = p.m_Right ?? 0,
          top = p.m_Top ?? 0,
          bottom = p.m_Bottom ?? 0,
          spacing = d.m_Spacing ?? 0,
          alignment = d.m_ChildAlignment ?? 0,
          aw = Math.max(0, e.width - left - right),
          ah = Math.max(0, e.height - top - bottom);
        const sizes = items.map((item) => {
          const pref = preferred(item);
          return {
            width: d.m_ChildControlWidth
              ? d.m_ChildForceExpandWidth
                ? Math.max(pref.minWidth,aw)
                : Math.max(pref.minWidth,Math.min(aw, pref.width))
              : Math.max(0, item.node.transform.m_SizeDelta?.x ?? item.width),
            height: d.m_ChildControlHeight
              ? d.m_ChildForceExpandHeight
                ? Math.max(pref.minHeight,ah)
                : pref.height
              : Math.max(0, item.node.transform.m_SizeDelta?.y ?? item.height),
          };
        });
        const main = vertical ? "height" : "width",
          available = vertical ? ah : aw;
        const control=vertical?d.m_ChildControlHeight:d.m_ChildControlWidth,force=vertical?d.m_ChildForceExpandHeight:d.m_ChildForceExpandWidth;
        const allocations=distributeMainAxis(available-Math.max(0,items.length-1)*spacing,items.map((item,index)=>{
          const p=preferred(item),element=at(item.node.path).find(c=>'m_PreferredWidth' in c.data)?.data;
          return {min:control?(vertical?p.minHeight:p.minWidth):sizes[index][main],preferred:control?(vertical?p.height:p.width):sizes[index][main],flexible:Math.max(force?1:0,control?(vertical?element?.m_FlexibleHeight??0:element?.m_FlexibleWidth??0):0)};
        }));
        const total=allocations.reduce((n,size)=>n+size,0)+Math.max(0,sizes.length-1)*spacing;
        let cursor =
          ((available - total) *
            (vertical ? Math.floor(alignment / 3) : alignment % 3)) /
          2;
        cells = sizes.map((size,index) => {
          const allocated=allocations[index],mainAlignment=(vertical?Math.floor(alignment/3):alignment%3)/2;
          const mainOffset=control?0:(allocated-size[main])*mainAlignment;
          if(control)size[main]=allocated;
          const x =
              left +
              (vertical ? ((aw - size.width) * (alignment % 3)) / 2 : cursor+mainOffset),
            y =
              top +
              (vertical
                ? cursor+mainOffset
                : ((ah - size.height) * Math.floor(alignment / 3)) / 2);
          cursor += allocated + spacing;
          return { x, y, ...size };
        });
      }
      for (let i = 0; i < items.length; i++) {
        const item = items[i],
          cell = cells[i],
          pivot = item.rect.m_Pivot ?? { x: 0.5, y: 0.5 };
        if (!cell) continue;
        item.rect = {
          ...item.rect,
          m_AnchorMin: { x: 0, y: 1 },
          m_AnchorMax: { x: 0, y: 1 },
          m_AnchoredPosition: {
            x: cell.x + cell.width * pivot.x,
            y: -(cell.y + cell.height * (1 - pivot.y)),
          },
          m_SizeDelta: { x: cell.width, y: cell.height },
        };
      }
    }
  }
  private layoutVisual(e: Entry) {
    const w = Math.max(0, e.width),
      h = Math.max(0, e.height);
    e.sdf?.setSize(w, h);
    // Our node coordinates are top-left, while Unity SkeletonGraphic's raw origin is its RectTransform pivot.
    if (e.spine) {
      const pivot = e.rect.m_Pivot ?? { x: 0.5, y: 0.5 };
      e.spine.position.set(e.width * pivot.x, e.height * (1 - pivot.y));
    }
    if (e.image) {
      // UGUI keeps the stencil while optionally hiding the mask Graphic itself.
      // Scroll containers install their clipping mask independently of this image.
      e.image.renderable = !this.hiddenMaskPaths.has(e.node.path);
      e.image.position.set(0);
      let iw = w,
        ih = h;
      if (
        e.imageData?.m_PreserveAspect &&
        e.meta &&
        e.image instanceof Sprite &&
        !(e.image instanceof TilingSprite)
      ) {
        const s = Math.min(w / e.meta.width, h / e.meta.height);
        iw = e.meta.width * s;
        ih = e.meta.height * s;
        e.image.position.set((w - iw) / 2, (h - ih) / 2);
      }
      e.image.width = iw;
      e.image.height = ih;
      if (e.image instanceof NineSlicePlane && e.meta) {
        const geometry = slicedGeometry(iw, ih, e.meta.width, e.meta.height,
          e.meta.border ?? [0, 0, 0, 0], e.imageData?.m_PixelsPerUnitMultiplier || 1);
        e.image.geometry.getBuffer('aVertexPosition').update(geometry.positions);
        e.image.geometry.getBuffer('aTextureCoord').update(geometry.uvs);
      }
      if (e.image instanceof TilingSprite)
        e.image.tileScale.set(
          1 / (e.imageData?.m_PixelsPerUnitMultiplier || 1),
        );
      if(e.rawUV && e.image instanceof TilingSprite){
        const uv=e.rawUV;
        e.image.tileScale.set(w/(e.image.texture.width*uv.width),h/(e.image.texture.height*uv.height));
        // Unity RawImage UVs use a bottom-left origin; Pixi textures use top-left.
        e.image.tilePosition.set(-uv.x*w/uv.width,uv.y*h/uv.height);
      }
      if (e.imageData?.m_Type === 3) {
        const g = e.mask ?? new Graphics();
        if (!e.mask) {
          e.mask = g;
          e.view.addChild(g);
          e.image.mask = g;
        }
        g.clear().beginFill(0xffffff);
        const amount = Math.max(0, Math.min(1, e.imageData.m_FillAmount ?? 1)),
          method = e.imageData.m_FillMethod ?? 0,
          origin = e.imageData.m_FillOrigin ?? 0;
        if (method === 0)
          g.drawRect(origin ? w * (1 - amount) : 0, 0, w * amount, h);
        else if (method === 1)
          g.drawRect(0, origin ? 0 : h * (1 - amount), w, h * amount);
        else if (amount > 0) {
          const centers =
            method === 2
              ? [
                  [0, h],
                  [0, 0],
                  [w, 0],
                  [w, h],
                ]
              : method === 3
                ? [
                    [0, h / 2],
                    [w / 2, 0],
                    [w, h / 2],
                    [w / 2, h],
                  ]
                : [
                    [w / 2, h / 2],
                    [w / 2, h / 2],
                    [w / 2, h / 2],
                    [w / 2, h / 2],
                  ];
          const [cx, cy] = centers[origin % 4],
            start = ((-90 + origin * 90) * Math.PI) / 180,
            sweep =
              (((method === 2 ? 90 : method === 3 ? 180 : 360) *
                amount *
                Math.PI) /
                180) *
              (e.imageData.m_FillClockwise ? 1 : -1);
          g.moveTo(cx, cy)
            .arc(cx, cy, Math.hypot(w, h) * 2, start, start + sweep, sweep < 0)
            .lineTo(cx, cy);
          this.diagnostics.some(
            (d) =>
              d.kind === "radial-fill-needs-calibration" &&
              d.path === e.node.path,
          ) ||
            this.diagnostics.push({
              kind: "radial-fill-needs-calibration",
              path: e.node.path,
            });
        }
        g.endFill();
      }
    }
    if (e.tmpText && e.textData) {
      const s = e.textData,
        m = s.m_margin ?? {},
        left = m.x ?? 0,
        top = m.y ?? 0,
        right = m.z ?? 0,
        bottom = m.w ?? 0;
      const availableW = Math.max(1, w - left - right),
        availableH = Math.max(0, h - top - bottom),
        align =
          s.m_HorizontalAlignment === 2
            ? "center"
            : s.m_HorizontalAlignment === 4
              ? "right"
              : "left";
      let raw = e.rawText ?? "";
      if (s.m_fontStyle & 1) raw = "<b>" + raw + "</b>";
      if (s.m_fontStyle & 2) raw = "<i>" + raw + "</i>";
      let size = s.m_enableAutoSizing
        ? (s.m_fontSizeMax ?? s.m_fontSize ?? 32)
        : (s.m_fontSize ?? 32);
      const min = s.m_fontSizeMin ?? size;
      const fillHex = color(s.m_fontColor);
      const fallbackKey = this.tmpLibrary?.source.fallbackOrder?.join(",") ?? "";
      const tmpKey = `${raw}\0${Math.round(availableW * 4)}\0${Math.round(availableH * 4)}\0${size}\0${min}\0${s.m_enableAutoSizing ? 1 : 0}\0${align}\0${fillHex}\0${fallbackKey}`;
      if (e.lastTmpLayoutKey !== tmpKey) {
        e.lastTmpLayoutKey = tmpKey;
        e.tmpText.setText(
          raw,
          availableW,
          size,
          align,
          undefined,
          fillHex,
        );
        if (s.m_enableAutoSizing)
          while (
            size > min &&
            (e.tmpText.measuredHeight > availableH ||
              e.tmpText.measuredWidth > availableW)
          ) {
            size = Math.max(min, size - 0.5);
            e.tmpText.setText(
              raw,
              availableW,
              size,
              align,
              undefined,
              fillHex,
            );
          }
      }
      const y =
        s.m_VerticalAlignment === 512
          ? (availableH - e.tmpText.measuredHeight) / 2
          : s.m_VerticalAlignment === 1024
            ? availableH - e.tmpText.measuredHeight
            : 0;
      e.tmpText.position.set(left, top + y);
    }
    if (e.text && e.textData) {
      const s = e.textData,
        m = s.m_margin ?? {},
        left = m.x ?? 0,
        top = m.y ?? 0,
        right = m.z ?? 0,
        bottom = m.w ?? 0;
      const availableW = Math.max(1, w - left - right),
        availableH = Math.max(0, h - top - bottom);
      if (this.manifest.measureCanvasLabels) {
        const label = e.text, style = label.style;
        const cached = e.canvasLayout;
        if (cached && cached.styleID === style.styleID && cached.text === label.text &&
            cached.w === w && cached.h === h) return;
        style.wordWrapWidth = availableW;
        // Text.width / height draw a new texture on each fontSize change.
        // Measure on the shared canvas instead, then draw once at render time.
        const measure = (size: number) => {
          style.fontSize = size;
          const metrics = TextMetrics.measureText(label.text || " ", style);
          return {width: Math.ceil(metrics.width) * Math.abs(label.scale.x),
                  height: Math.ceil(metrics.height) * Math.abs(label.scale.y)};
        };
        const max = (s.m_enableAutoSizing ? s.m_fontSizeMax : undefined) ?? s.m_fontSize ?? 32;
        const min = s.m_enableAutoSizing ? s.m_fontSizeMin ?? max : max;
        let size = measure(max);
        if (max > min && (size.width > availableW || size.height > availableH)) {
          let lo = 1, hi = Math.ceil((max - min) * 2);
          while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            const trial = measure(max - mid / 2);
            if (trial.width > availableW || trial.height > availableH) lo = mid + 1;
            else hi = mid;
          }
          size = measure(Math.max(min, max - lo / 2));
        }
        e.canvasLayout = {styleID: style.styleID, text: label.text, w, h, ...size};
        const ax = s.m_HorizontalAlignment === 2 ? 0.5 : s.m_HorizontalAlignment === 4 ? 1 : 0;
        const ay = s.m_VerticalAlignment === 512 ? 0.5 : s.m_VerticalAlignment === 1024 ? 1 : 0;
        label.position.set(left + ax * (availableW - size.width), top + ay * (availableH - size.height));
        return;
      }
      e.text.style.wordWrapWidth = availableW;
      e.text.style.fontSize = s.m_fontSize ?? 32;
      if (s.m_enableAutoSizing) {
        let size = s.m_fontSizeMax ?? s.m_fontSize ?? 32;
        const min = s.m_fontSizeMin ?? size;
        e.text.style.fontSize = size;
        while (
          size > min &&
          (e.text.height > availableH || e.text.width > availableW)
        ) {
          size = Math.max(min, size - 0.5);
          e.text.style.fontSize = size;
        }
      }
      const x =
        s.m_HorizontalAlignment === 2
          ? (availableW - e.text.width) / 2
          : s.m_HorizontalAlignment === 4
            ? availableW - e.text.width
            : 0;
      const y =
        s.m_VerticalAlignment === 512
          ? (availableH - e.text.height) / 2
          : s.m_VerticalAlignment === 1024
            ? availableH - e.text.height
            : 0;
      e.text.position.set(left + x, top + y);
    }
  }
  getNode(path: string): Container | undefined {
    return this.entries.get(path)?.view;
  }
  /** Apply a full source clip sample together, so layout cannot reset animated transforms midway. */
  applyAnimation(samples:readonly AnimationSample[],clock=0,isolatedImageSizes=false){
    let layoutChanged=false;
    const translated=new Set<Entry>();
    const resized=new Set<Entry>();
    for(const s of samples){
      const e=this.entries.get(s.path);if(!e)continue;
      if(s.property.startsWith('m_AnchoredPosition.')){
        const axis=s.property.slice(-1);if(axis==='z')continue;
        const position=e.rect.m_AnchoredPosition??e.rect.m_LocalPosition??{x:0,y:0};
        if(position[axis as 'x'|'y']===s.value)continue;
        e.rect.m_AnchoredPosition={...position,[axis]:s.value};translated.add(e);
        // LayoutGroups own direct-child positions. Preserve their full solve when needed.
        const controlled=this.layout.runtimeLayout&&(this.layout.components??[]).some(c=>
          c.path===parentPath(e.node.path)&&(['HorizontalLayoutGroup','VerticalLayoutGroup','GridLayoutGroup'].includes(c.className)||
          ['348253180598357110','-8091456346061954500','6236441469479178695'].includes(String(c.data.m_Script?.m_PathID))));
        if(controlled)layoutChanged=true;
      }else if(s.property.startsWith('m_SizeDelta.')){
        const axis=s.property.slice(-1) as 'x'|'y';
        if((e.rect.m_SizeDelta?.[axis]??0)===s.value)continue;
        e.rect.m_SizeDelta={x:0,y:0,...e.rect.m_SizeDelta,[axis]:s.value};
        // A decorative leaf outside layout groups cannot affect sibling geometry.
        if(isolatedImageSizes && e.image && !e.rect.m_Children?.length){
          translated.add(e);
          resized.add(e);
        }else layoutChanged=true;
      }else if(s.property.startsWith('m_Pivot.')){
        const axis=s.property.slice(-1) as 'x'|'y';
        if((e.rect.m_Pivot?.[axis]??.5)===s.value)continue;
        e.rect.m_Pivot={x:.5,y:.5,...e.rect.m_Pivot,[axis]:s.value};layoutChanged=true;
      }
    }
    if(layoutChanged)this.resize(this.screenWidth,this.screenHeight);
    else for(const e of translated){
      const parent=this.entries.get(parentPath(e.node.path));
      const r=resolveRect(e.rect,parent?.width??this.screenWidth,parent?.height??this.screenHeight);
      e.view.position.set(r.x+r.pivotX,r.y+r.pivotY);
      if(resized.has(e)){
        e.width=r.width;e.height=r.height;
        e.view.pivot.set(r.pivotX,r.pivotY);
        this.layoutVisual(e);
      }
    }
    const dirty=new Set<Entry>();
    const quaternions=new Map<Entry,{x:number;y:number;z:number;w:number}>();
    for(const s of samples){
      const e=this.entries.get(s.path);if(!e)continue;
      const p=s.property,v=s.value;
      if(p==='m_Alpha')e.view.alpha=v;
      else if(p==='m_IsActive')e.view.visible=v>0;
      else if(p==='scale.x')e.view.scale.x=v;
      else if(p==='scale.y')e.view.scale.y=v;
      else if(p==='euler.z')e.view.rotation=-v*Math.PI/180;
      else if(p.startsWith('quaternion.')){
        const q=quaternions.get(e)??{x:0,y:0,z:0,w:1,...e.rect.m_LocalRotation};(q as any)[p.slice(-1)]=v;quaternions.set(e,q);
      }
      else if(p==='m_fontColor.a'){if(e.tmpText)e.tmpText.alpha=v;if(e.text)e.text.alpha=v;for(const ch of e.view.children)if(ch instanceof TmpTextBox)ch.alpha=v;}
      else if(p==='m_Color.a'){if(e.image)e.image.alpha=v;}
      else if(/^m_Color\.[rgb]$/.test(p)&&e.image){
        const c=e.imageData!.m_Color={...e.imageData!.m_Color,[p.slice(-1)]:v};e.image.tint=color(c);
      }else if(p==='m_FillAmount'&&e.imageData){e.imageData.m_FillAmount=v;dirty.add(e);}
      else if(p.startsWith('m_UVRect.')&&e.rawUV){(e.rawUV as any)[p.slice('m_UVRect.'.length)]=v;dirty.add(e);}
      else if(p==='m_Enabled'&&e.textEffect){
        const effect=e.textEffect,enabled=v>0;
        if(!enabled)effect.start=undefined;
        else if(!effect.enabled||clock<(effect.start??0))effect.start=clock;
        effect.enabled=enabled;
      }
      else if(p==='Amplitude'&&e.textEffect)e.textEffect.settings.Amplitude=v;
    }
    for(const e of dirty)this.layoutVisual(e);
    for(const [e,q] of quaternions)e.view.rotation=-Math.atan2(2*(q.w*q.z+q.x*q.y),1-2*(q.y*q.y+q.z*q.z));
    for(const e of this.entries.values())if(e.textEffect&&e.tmpText){
      const effect=e.textEffect,settings=effect.settings;
      if(!effect.enabled){e.tmpText.modulateGlyphs(()=>({color:[1,1,1,1],offsetY:0}));continue;}
      const t=effect.enabled?Math.min(1,Math.max(0,(clock-(effect.start??clock))/settings.DurationInSeconds)):0;
      e.tmpText.modulateGlyphs((index,count,pointSize)=>{
        const progress=characterEffectProgress(t,index,count,settings.CharacterDurationRatio);
        return {color:sampleEffectGradient(settings.Gradient,progress),offsetY:effect.enabled?type5OffsetY(pointSize,settings.Amplitude,progress):0};
      });
    }
  }
  setPreferredSize(path:string,width:number,height:number){
    const e=this.entries.get(path);if(!e)return;
    e.preferredWidth=width;e.preferredHeight=height;this.resize(this.screenWidth,this.screenHeight);
  }
  /** StringBind Type0 static labels use the original locale; runtime parameterized text stays caller-owned. */
  applySourceStrings(except:readonly string[]=[]){
    const skipped=new Set(except),strings=this.manifest.strings;if(!strings)return;
    for(const c of this.layout.components??[]){
      const d=c.data;if(c.className!=='StringBind'||d.m_Enabled===0||d.Type!==0||(d.m_params?.length??0)>0)continue;
      const value=strings[d.stringTableKey];if(typeof value!=='string'||/\{\d+(?:[^}]*)\}/.test(value))continue;
      const id=String(d.text_UI?.m_PathID??'0');
      const path=this.layout.nodes.find(n=>n.components?.includes(id))?.path??c.path;
      if(this.entries.has(path)&&!skipped.has(path))this.setText(path,value);
    }
  }
  relocalize(except:readonly string[]=[]){
    this.applySourceStrings(except);
    for(const entry of this.entries.values())if(entry.tmpText||entry.text){entry.lastTmpLayoutKey=undefined;this.layoutVisual(entry);}
  }
  registerSprites(sprites:Record<string,UISprite>){Object.assign(this.manifest.ui,sprites);}
  async setSprite(path: string, spriteKey: string): Promise<void> {
    const entry = this.entries.get(path),
      meta = this.manifest.ui[spriteKey];
    if (!entry || !meta) return;
    const sourceImage=entry.imageData ?? this.layout.components?.find(c=>c.path===path&&(c.className==='Image'||String(c.data.m_Script?.m_PathID)==='-7030229213176759517'))?.data;
    if(!entry.image&&!sourceImage)return;
    const revision = (entry.imageRevision ?? 0) + 1;
    entry.imageRevision = revision;
    // A request for the currently visible sprite must still cancel another
    // pending state load (OFF -> ON -> OFF before ON has resolved).
    if (entry.meta === meta) return;
    try {
      const texture = await Assets.load<Texture>(meta.url);
      if (
        this.destroyed ||
        entry.imageRevision !== revision ||
        this.entries.get(path) !== entry
      )
        return;
      if(!entry.image){
        entry.image=new Sprite(texture);entry.image.eventMode='none';entry.imageData=structuredClone(sourceImage);
        entry.image.tint=color(sourceImage?.m_Color);entry.image.alpha=sourceImage?.m_Color?.a??1;entry.view.addChildAt(entry.image,0);
      }else entry.image.texture = texture;
      entry.meta = meta;
      if (entry.image instanceof NineSlicePlane) {
        const b = meta.border ?? [0, 0, 0, 0],
          ppu = entry.imageData?.m_PixelsPerUnitMultiplier || 1;
        entry.image.leftWidth = b[0];
        entry.image.topHeight = b[3];
        entry.image.rightWidth = b[2];
        entry.image.bottomHeight = b[1];
      }
      this.layoutVisual(entry);
    } catch (error) {
      this.diagnostics.push({
        kind: "sprite-state-load-failed",
        path,
        message: String(error),
      });
    }
  }
  /** Unity Graphic.color changes source vertex color, independently of CanvasRenderer modulation. */
  setGraphicColor(path:string,rgba:{r:number;g:number;b:number;a:number}):boolean {
    const e=this.entries.get(path);if(!e?.image||!e.imageData)return false;
    e.imageData.m_Color={...rgba};e.image.tint=color(rgba);e.image.alpha=rgba.a;return true;
  }
  /** CanvasRenderer color modulation affects this Graphic, not its children or source vertex color. */
  setGraphicModulation(path:string,rgba:{r:number;g:number;b:number;a:number}):boolean {
    const entry=this.entries.get(path);if(!entry)return false;
    if(!entry.image){
      const source=this.layout.components?.find(c=>c.path===path&&c.className==='Image')?.data;
      // UGUI Image with no sprite uses Graphic's white quad. The source Skip/
      // End close targets are transparent quads; their child icons stay separate.
      if(!source||String(source.m_Sprite?.m_PathID??'0')!=='0'||![0,1].includes(source.m_Type))return false;
      entry.imageData=structuredClone(source);entry.image=new Sprite(Texture.WHITE);entry.image.eventMode='none';entry.view.addChildAt(entry.image,0);this.layoutVisual(entry);
    }
    const mixed=multiplyGraphicColor(entry.imageData?.m_Color,rgba);
    entry.image.tint=color({r:Math.max(0,Math.min(1,mixed.r)),g:Math.max(0,Math.min(1,mixed.g)),b:Math.max(0,Math.min(1,mixed.b))});
    entry.image.alpha=Math.max(0,Math.min(1,mixed.a));return true;
  }
  setTextColor(
    path: string,
    rgba: { r: number; g: number; b: number; a?: number },
  ) {
    const entry = this.entries.get(path);
    const nextA = rgba.a ?? 1;
    const prev = entry?.textData?.m_fontColor;
    if (
      prev &&
      prev.r === rgba.r &&
      prev.g === rgba.g &&
      prev.b === rgba.b &&
      (entry?.tmpText?.alpha ?? entry?.text?.alpha ?? 1) === nextA
    ) {
      return;
    }
    if (entry?.tmpText) {
      entry.tmpText.alpha = nextA;
      entry.textData = { ...entry.textData, m_fontColor: { ...rgba } };
      this.layoutVisual(entry);
    }
    if (entry?.text) {
      entry.text.style.fill = color(rgba);
      entry.text.alpha = nextA;
      entry.textData = { ...entry.textData, m_fontColor: { ...rgba } };
    }
  }
  getSpine(path: string): Spine | undefined {
    return this.entries.get(path)?.spine;
  }
  tick(dtSeconds: number): void {
    if (this.destroyed || !Number.isFinite(dtSeconds) || dtSeconds < 0) return;
    for (const entry of this.entries.values()) entry.spine?.update(dtSeconds);
  }
  setActive(path: string, active: boolean) {
    const e = this.entries.get(path);
    if (e && e.view.visible !== active) {
      e.view.visible = active;
      if (this.layout.runtimeLayout)
        this.resize(this.screenWidth, this.screenHeight);
    }
  }
  setText(path: string, text: string) {
    const e = this.entries.get(path);
    if((e?.tmpText&&e.rawText===text)||(e?.text&&e.text.text===text))return;
    if (e?.tmpText) {
      e.rawText = text;
      if (this.layout.runtimeLayout)
        this.resize(this.screenWidth, this.screenHeight);
      else this.layoutVisual(e);
    }
    if (e?.text) {
      e.text.text = text;
      this.layoutVisual(e);
    }
  }
  setTextReveal(path:string,count:number):boolean {
    const text=this.entries.get(path)?.tmpText;if(!text)return false;
    text.reveal(count);return true;
  }
  setRect(path: string, overrides: Partial<RectTransform>) {
    const e = this.entries.get(path);
    if (e) {
      e.rect = { ...e.rect, ...structuredClone(overrides) };
      this.resize(this.screenWidth, this.screenHeight);
    }
  }
  getRect(path: string) {
    const e = this.entries.get(path);
    return e ? { width: e.width, height: e.height } : undefined;
  }
  getDiagnostics() {
    return structuredClone([
      ...this.diagnostics,
      ...[...this.entries.values()].flatMap(
        (e) =>
          e.tmpText?.diagnostics.map((d) => ({
            kind: "tmp-" + d.code,
            path: e.node.path,
            ...d,
          })) ?? [],
      ),
    ]);
  }
  override destroy(options?: boolean | IDestroyOptions) {
    for (const entry of this.entries.values()) {
      // Pixi Text owns its raster canvas. The texture:false policy below
      // protects shared sprite atlases but would also retain every ticket label.
      if (entry.text && !entry.text.destroyed) entry.text.destroy();
      if (entry.spine) {
        entry.spine.autoUpdate = false;
        entry.spine.state.clearListeners();
        entry.spine.state.clearTracks();
      }
    }
    this.entries.clear();
    super.destroy(
      typeof options === "object"
        ? { ...options, children: true, texture: false, baseTexture: false }
        : { children: true, texture: false, baseTexture: false },
    );
  }
}
