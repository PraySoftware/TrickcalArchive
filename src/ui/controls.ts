import {
  Container,
  Rectangle,
  Graphics,
  type IDestroyOptions,
} from "pixi.js";
import { PrefabView, type UILayout, type UIManifest } from "./prefab.ts";
import {ButtonBindings} from "./button-bindings.ts";
import type {ButtonSoundCue} from "./button-effects.ts";
export interface ControlsState {
  auto: boolean;
  hasPrevious: boolean;
  interaction: boolean;
  aside: boolean;
  hidden: boolean;
  /** Temporary window suppression does not change the user's expanded-menu state. */
  suppressed?:boolean;
  progress: number;
}
export interface ControlsOptions {
  layout: UILayout;
  manifest: UIManifest;
  width: number;
  height: number;
  onAction: (action: string, value?: unknown) => void;
  onSound?: (cue: ButtonSoundCue) => void;
}
const ROOT = "WindowDialogue/UI/DefaultUI",
  MENU = ROOT + "/MenuButton";
const BUTTONS: Record<string, string> = {
  AutoButton: "auto",
  PrevButton: "previous",
  "MenuButton/MenuBtn": "menu",
  "MenuButton/CloseBtn": "menu",
  "MenuButton/ScrollList/SkipBtn": "skip",
  "MenuButton/ScrollList/LogBtn": "history",
  "MenuButton/ScrollList/HideBtn": "hide",
  "MenuButton/ScrollList/SettingBtn": "settings",
  "MenuButton/ScrollList/SkinBtn": "aside",
  "MenuButton/ScrollList/InteractBtn": "interaction",
};
export class StoryControls extends Container {
  private view?: PrefabView;
  private buttonBindings: ButtonBindings;
  private open = false;
  private dead = false;
  private pending?: Promise<void>;
  private state: ControlsState = {
    auto: false,
    hasPrevious: false,
    interaction: true,
    aside: false,
    hidden: false,
    progress: 0,
  };
  private lastMaskWidth = -1;
  private activeAutoSprite?: string;
  private defaultAutoSprite?: string;
  private autoTintTargets: { active: { path: string; color: { r: number; g: number; b: number; a?: number } }[]; default: { path: string; color: { r: number; g: number; b: number; a?: number } }[] } = { active: [], default: [] };
  private progressMask = new Graphics();
  constructor(private options: ControlsOptions) {
    super();
    this.buttonBindings = new ButtonBindings(cue => this.options.onSound?.(cue));
    this.eventMode = "passive";
  }
  load(): Promise<void> {
    if (this.pending) return this.pending;
    this.pending = this.initialize();
    return this.pending;
  }
  private async initialize() {
    const view = await PrefabView.create(
      this.options.layout,
      this.options.manifest,
      ROOT,
      this.options.width,
      this.options.height,
    );
    if (this.dead) {
      view.destroy({ children: true });
      return;
    }
    this.view = view;
    this.addChild(view);
    for (const [path, action] of Object.entries(BUTTONS)) {
      const node = view.getNode(ROOT + "/" + path);
      if (!node) continue;
      node.eventMode = "static";
      node.interactiveChildren = false;
      node.cursor = "pointer";
      this.buttonBindings.bind(view, this.options.layout, ROOT + "/" + path, () => {
        if (action === "menu") {
          this.setMenuOpen(!this.open);
          this.options.onAction("menu", this.open);
        } else this.options.onAction(action,
          action === "auto" ? !this.state.auto : action === "aside" ? !this.state.aside : action === "interaction" ? !this.state.interaction : undefined);
      });
    }
    const labels: Record<string, string> = {
      SkipBtn: "跳过",
      LogBtn: "对话记录",
      HideBtn: "观看",
      SettingBtn: "回放设置",
      SkinBtn: "显示便装",
      InteractBtn: "相互作用",
    };
    // The source ScrollList has zero serialized height; its runtime layout fits its children.
    const listPath = MENU + "/ScrollList";
    let contentHeight = 0;
    for (const node of this.options.layout.nodes) {
      if (
        node.path.startsWith(listPath + "/") &&
        node.path.split("/").length === listPath.split("/").length + 1
      ) {
        const t = node.transform;
        contentHeight = Math.max(
          contentHeight,
          -(t.m_AnchoredPosition?.y ?? 0) + (t.m_SizeDelta?.y ?? 0) / 2 + 50,
        );
      }
    }
    const listSource = this.options.layout.nodes.find(
      (n) => n.path === listPath,
    );
    view.setRect(listPath, {
      m_SizeDelta: {
        x: listSource?.transform.m_SizeDelta?.x ?? 0,
        y: contentHeight,
      },
    });
    for (const [name, text] of Object.entries(labels))
      view.setText(MENU + "/ScrollList/" + name + "/Text", text);
    view.setText(ROOT + "/AutoButton/Base/Text", "自动");
    view.setText(ROOT + "/AutoButton/Base/TextShadow", "自动");
    const fill = view.getNode(ROOT + "/ProgressBar/Fill");
    if (fill) {
      fill.addChild(this.progressMask);
      fill.mask = this.progressMask;
    }
    const autoBase = ROOT + "/AutoButton/Base";
    this.activeAutoSprite = this.options.layout.images.find(
      (i) => i.path === autoBase,
    )?.spriteKey;
    this.defaultAutoSprite = this.options.layout.images.find(
      (i) => i.path === MENU + "/MenuBtn/Base",
    )?.spriteKey;
    const handler = this.options.layout.components?.find(
      (c) =>
        c.path === ROOT + "/AutoButton" &&
        c.className === "UIElementStateHandler",
    );
    for (const mode of ["Active", "Default"] as const) {
      const elementState = handler?.data.States?.find(
        (s: { Name: string }) => s.Name === mode,
      );
      const list = mode === "Active" ? this.autoTintTargets.active : this.autoTintTargets.default;
      for (const module of elementState?.TextTintModules ?? []) {
        const target = String(module.Target.m_PathID),
          node = this.options.layout.nodes.find((n) =>
            n.components?.includes(target),
          );
        if (node) list.push({ path: node.path, color: module.Color });
      }
    }
    this.updateHitAreas();
    this.refresh();
    view.applySourceStrings();
    this.relocalize();
  }
  private updateHitAreas() {
    const v = this.view;
    if (!v) return;
    for (const path of Object.keys(BUTTONS)) {
      const full = ROOT + "/" + path,
        node = v.getNode(full),
        rect = v.getRect(full);
      if (node && rect)
        node.hitArea = new Rectangle(
          0,
          0,
          Math.max(0, rect.width),
          Math.max(0, rect.height),
        );
    }
  }
  relocalize(){
    this.view?.relocalize();
    this.view?.setText(MENU+'/ScrollList/SettingBtn/Text',this.options.manifest.strings?.Dialogue_Setting_Popup??'回放设置');
  }
  resize(width: number, height: number) {
    this.options.width = width;
    this.options.height = height;
    this.view?.resize(width, height);
    this.lastMaskWidth = -1;
    this.updateHitAreas();
    this.refresh();
  }
  setState(state: ControlsState) {
    const progress = Number.isFinite(state.progress)
      ? Math.max(0, Math.min(1, state.progress))
      : 0;
    const nextOpen = state.hidden ? false : this.open;
    if (
      this.state.auto === state.auto &&
      this.state.hasPrevious === state.hasPrevious &&
      this.state.interaction === state.interaction &&
      this.state.aside === state.aside &&
      this.state.hidden === state.hidden &&
      Boolean(this.state.suppressed) === Boolean(state.suppressed) &&
      Math.abs(this.state.progress - progress) < 1e-4 &&
      this.open === nextOpen
    ) {
      return;
    }
    this.state = { ...state, progress };
    this.open = nextOpen;
    this.refresh();
  }
  setMenuOpen(open: boolean) {
    this.open = open;
    this.refresh();
  }
  isMenuOpen() {
    return this.open;
  }
  getNode(path: string) {
    return this.view?.getNode(path);
  }
  getDiagnostics() {
    return [...(this.view?.getDiagnostics() ?? []), ...this.buttonBindings.getDiagnostics()];
  }
  tick(dt: number) {
    if(this.dead)return;
    this.view?.tick(dt);
    this.buttonBindings.tick(dt);
  }
  private refresh() {
    const v = this.view;
    if (!v) return;
    this.visible = !this.state.hidden&&!this.state.suppressed;
    for (const name of [
      "AutoNextButton",
      "MindButton",
      "MindButtonManga",
      "MindRevertButton",
    ])
      v.setActive(ROOT + "/" + name, false);
    v.setActive(ROOT + "/AutoButton", true);
    v.setActive(ROOT + "/PrevButton", this.state.hasPrevious);
    v.setActive(MENU + "/MenuBtn", !this.open);
    v.setActive(MENU + "/CloseBtn", this.open);
    v.setActive(MENU + "/ScrollList", this.open);
    // DialogueUILayer.UpdateOptionButton ties progress visibility to m_isOpenOption.
    v.setActive(ROOT + "/ProgressBar", this.open);
    // The MenuButton's background is its own Image; preserve the source art only while expanded.
    const menu = v.getNode(MENU);
    if (menu)
      for (const child of menu.children)
        if (child instanceof Graphics || child.name === null)
          child.visible = this.open;
    const auto = v.getNode(ROOT + "/AutoButton");
    const autoBase = ROOT + "/AutoButton/Base";
    const wantedSprite = this.state.auto ? this.activeAutoSprite : this.defaultAutoSprite;
    if (wantedSprite) void v.setSprite(autoBase, wantedSprite);
    const tints = this.state.auto ? this.autoTintTargets.active : this.autoTintTargets.default;
    for (const item of tints) v.setTextColor(item.path, item.color);
    if (auto)
      auto.accessibleTitle = this.state.auto ? "停止自动播放" : "自动播放";
    for (const [name, on] of [
      ["SkinBtn", this.state.aside],
      ["InteractBtn", this.state.interaction],
    ] as const) {
      const n = v.getNode(MENU + "/ScrollList/" + name);
      if (n) n.accessibleTitle = on ? "已开启" : "已关闭";
      const path = MENU + "/ScrollList/" + name;
      void v.setSprite(
        path + "/Base",
        on ? "Dialogue_Button_Active2" : "Dialogue_Button_Default2",
      );
      const icon =
        name === "SkinBtn" ? "Dialogue_Icon_Skin" : "Dialogue_Icon_Interaction";
      void v.setSprite(path + "/Base/Icon", on ? icon : icon + "2");
    }
    const maskWidth = this.options.width * this.state.progress;
    if (Math.abs(maskWidth - this.lastMaskWidth) > 0.25) {
      this.lastMaskWidth = maskWidth;
      this.progressMask
        .clear()
        .beginFill(0xffffff)
        .drawRect(0, 0, maskWidth, 10)
        .endFill();
    }
  }
  override destroy(options?: boolean | IDestroyOptions) {
    this.dead = true;
    this.buttonBindings.destroy();
    this.view?.destroy({ children: true });
    this.view = undefined;
    if (!this.progressMask.destroyed) this.progressMask.destroy();
    super.destroy(options);
  }
}
