import {
  Assets,
  Container,
  Geometry,
  Mesh,
  Program,
  Shader,
  type Texture,
  type Renderer,
  type IDestroyOptions,
} from "pixi.js";
import {
  buildSdfGrid,
  sdfLayers,
  type UISdfAsset,
  type SdfLayerKind,
} from "./sdf-model.ts";

const vertex = `#version 100
precision highp float;
attribute vec2 aVertexPosition;attribute vec2 aTextureCoord;
uniform mat3 translationMatrix;uniform mat3 projectionMatrix;
varying vec2 vTextureCoord;
void main(){vTextureCoord=aTextureCoord;gl_Position=vec4((projectionMatrix*translationMatrix*vec3(aVertexPosition,1.0)).xy,0.0,1.0);}`;
// Port of native-sdf-ui.glsl.txt, no-keyword branch. Native uv.z and uv.w are
// constant within each layer and are uniforms here; source vertex color is retained.
const fragment = `#version 100
#extension GL_OES_standard_derivatives : enable
precision highp float;
varying vec2 vTextureCoord;uniform sampler2D uSampler;
uniform vec4 uColor;uniform float uWidth;uniform float uMode;uniform float uWorldAlpha;
uniform float uDistanceSoftness;uniform float uShadowSoftness;
void main(){
 vec4 result;
 if(uMode>0.0){
  float distance=1.0-texture2D(uSampler,vTextureCoord).a;
  float aa=max((abs(dFdx(distance))+abs(dFdy(distance)))*uDistanceSoftness,0.0001);
  float width=min(uWidth,0.999000013);
  float coverage=clamp((width-distance)/aa,0.0,1.0);
  if(uMode>1.0){
   float lower=max(width-uShadowSoftness*.5,0.0);
   float upper=min(width+aa+uShadowSoftness*.5,1.0);
   coverage=clamp((upper-distance)/(upper-lower),0.0,1.0);
  }
  coverage=coverage*coverage*(3.0-2.0*coverage);
  result=vec4(uColor.rgb,uColor.a*coverage);
 }else{result=texture2D(uSampler,vTextureCoord)*uColor;}
 result.rgb*=result.a;
 gl_FragColor=result*uWorldAlpha;
}`;
export function sdfShaderSources(version: 1 | 2) {
  if (version === 1) return { vertex, fragment };
  return {
    vertex: vertex
      .replace("#version 100", "#version 300 es")
      .replaceAll("attribute ", "in ")
      .replaceAll("varying ", "out "),
    fragment: fragment
      .replace(
        "#version 100\n#extension GL_OES_standard_derivatives : enable",
        "#version 300 es",
      )
      .replace(
        "precision highp float;",
        "precision highp float;\nout vec4 fragmentColor;",
      )
      .replaceAll("varying ", "in ")
      .replaceAll("texture2D(", "texture(")
      .replaceAll("gl_FragColor", "fragmentColor"),
  };
}
class SdfMesh extends Mesh<Shader> {
  private contextVersion = 0;
  override _render(renderer: Renderer) {
    const version = renderer.context.webGLVersion === 2 ? 2 : 1;
    if (version === 1 && !renderer.gl.getExtension("OES_standard_derivatives"))
      throw Error("SDF Image requires OES_standard_derivatives in WebGL1");
    if (this.contextVersion !== version) {
      const src = sdfShaderSources(version);
      this.shader.program = Program.from(src.vertex, src.fragment);
      this.contextVersion = version;
    }
    this.shader.uniforms.uWorldAlpha = this.worldAlpha;
    super._render(renderer);
  }
}
/** Independent shadow/outline/regular meshes using the shipped source and alpha SDF. */
export class SdfImageView extends Container {
  private meshes: {
    kind: SdfLayerKind;
    mesh: SdfMesh;
    geometry: Geometry;
    shader: Shader;
  }[] = [];
  readonly asset: UISdfAsset;
  private constructor(asset: UISdfAsset, source: Texture, sdf: Texture) {
    super();
    this.asset = asset;
    this.eventMode = "none";
    for (const layer of sdfLayers(asset)) {
      const geometry = new Geometry()
        .addAttribute("aVertexPosition", new Float32Array(32), 2)
        .addAttribute("aTextureCoord", new Float32Array(32), 2);
      const indices: number[] = [];
      for (let y = 0; y < 3; y++)
        for (let x = 0; x < 3; x++) {
          const i = y * 4 + x;
          indices.push(i, i + 1, i + 5, i, i + 5, i + 4);
        }
      geometry.addIndex(indices);
      const shader = new Shader(Program.from(vertex, fragment), {
        uSampler: layer.kind === "regular" ? source : sdf,
        uColor: layer.color,
        uMode: layer.kind === "regular" ? 0 : layer.kind === "outline" ? 1 : 2,
        uWidth: layer.width,
        uWorldAlpha: 1,
        uDistanceSoftness: 1,
        uShadowSoftness: 0,
      });
      const mesh = new SdfMesh(geometry, shader);
      mesh.name = "sdf-" + layer.kind;
      mesh.eventMode = "none";
      this.addChild(mesh);
      this.meshes.push({ kind: layer.kind, mesh, geometry, shader });
    }
  }
  static async create(asset: UISdfAsset) {
    const source = asset.sprites.SourceSprite,
      sdf = asset.sprites.SDFSprite;
    if (!source?.url || !sdf?.url)
      throw Error("SDF Image requires both source and SDF sprite URLs");
    if ((asset.imageType ?? 1) !== 1)
      throw Error("SDF Image currently supports source sliced geometry only");
    const textures = await Promise.all([
      Assets.load<Texture>(source.url),
      Assets.load<Texture>(sdf.url),
    ]);
    return new SdfImageView(asset, textures[0], textures[1]);
  }
  setSize(width: number, height: number) {
    for (const { kind, geometry } of this.meshes) {
      const grid = buildSdfGrid(
        this.asset,
        Math.max(0, width),
        Math.max(0, height),
        kind,
      );
      const positions = new Float32Array(32),
        uvs = new Float32Array(32);
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          const i = (y * 4 + x) * 2;
          positions[i] = grid.x[x];
          positions[i + 1] = grid.y[y];
          uvs[i] = grid.u[x];
          uvs[i + 1] = grid.v[y];
        }
      geometry.getBuffer("aVertexPosition").update(positions);
      geometry.getBuffer("aTextureCoord").update(uvs);
    }
  }
  override destroy(options?: boolean | IDestroyOptions) {
    for (const item of this.meshes) {
      item.mesh.destroy();
      item.geometry.destroy();
      item.shader.destroy();
    }
    this.meshes = [];
    super.destroy(options);
  }
}
