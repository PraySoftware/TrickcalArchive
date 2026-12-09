import {Geometry,Mesh,Shader,Texture,WRAP_MODES} from 'pixi.js';
import type {FilterEmitter,FilterParticle} from './filters.ts';

export const NATIVE_PARTICLE_SHADERS=new Set([
  'Shader Graphs/FX_Glitch_OldTV',
  'Shader Graphs/FX_Simple_Dissolve_Step',
  'Shader Graphs/FX_Simple_Dissolve_Smoothstep',
  'Shader Graphs/FX_UV_Offset_ab',
  'Shader Graphs/FX_Simple_Dissolve_Gradient',
  'Shader Graphs/FX_TEX_Tint_Front',
  'Shader Graphs/FX_TEX_Tint',
]);

/** Recovered literal GLSL300ES fragment for Shader Graphs/FX_TEX_Tint (supports _Main_Tex_Alpha red-channel alpha & _Main_Tex_Mul gain). */
const FX_TEX_TINT_FRAGMENT=`#version 300 es
precision highp float;
precision highp int;
#define UNITY_UNIFORM uniform
uniform vec2 _GlobalMipBias;
UNITY_UNIFORM float _Main_Tex_Mul;
UNITY_UNIFORM vec2 _Main_Tex_Tiling;
UNITY_UNIFORM float _Main_Tex_Alpha;
uniform mediump sampler2D _Main_Tex;
in highp vec4 vs_INTERP0;
in highp vec4 vs_INTERP1;
layout(location = 0) out mediump vec4 SV_Target0;
void main() {
  vec4 tex = texture(_Main_Tex, vs_INTERP0.xy * _Main_Tex_Tiling, _GlobalMipBias.x);
  float alpha = (_Main_Tex_Alpha != 0.0) ? tex.r : tex.a;
  vec3 rgb = tex.rgb * _Main_Tex_Mul;
  SV_Target0 = vec4(rgb, alpha) * vs_INTERP1;
  return;
}`;

export function needsTexTintShader(emitter:FilterEmitter):boolean {
  if(emitter.material.shaderName!=='Shader Graphs/FX_TEX_Tint')return false;
  const saved=emitter.material.data?.m_SavedProperties as {m_Floats?:[string,number][];m_Colors?:[string,{r:number;g:number}] []}|undefined;
  const floats=Object.fromEntries(saved?.m_Floats??[]);
  const colors=Object.fromEntries(saved?.m_Colors??[]);
  const tiling=colors._Main_Tex_Tiling;
  return Boolean(floats._Main_Tex_Alpha)||((floats._Main_Tex_Mul??1)!==1)||Boolean(tiling&&(tiling.r!==1||tiling.g!==1));
}

/** Transport bridge for literal GLES3 fragment shaders exported from Unity Shader Graphs. */
const vertex=`#version 300 es
precision highp float;
in vec2 aVertexPosition;
in vec2 aTextureCoord;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform vec4 particleColor;
uniform vec4 customData;
uniform float customInput;
out vec4 vs_INTERP0;
out vec4 vs_INTERP1;
out vec4 vs_INTERP2;
void main(){
  vec3 p=projectionMatrix*translationMatrix*vec3(aVertexPosition,1.0);
  gl_Position=vec4(p.xy,0.0,1.0);
  vs_INTERP0=vec4(aTextureCoord.x,1.0-aTextureCoord.y,0.0,0.0);
  vs_INTERP1=mix(particleColor,customData,customInput);
  vs_INTERP2=particleColor;
}`;

export interface NativeParticleMesh {
  view:Mesh<Shader>;
  update:(particle:FilterParticle,texture:Texture,textures?:Map<string,Texture>)=>void;
  dispose:()=>void;
}

function parseUniformTypes(fragment:string){
  const types=new Map<string,string>();
  const samplers:string[]=[];
  for(const match of fragment.matchAll(/UNITY_UNIFORM\s+(float|vec2|vec3|vec4)\s+([A-Za-z0-9_]+)/g)){
    types.set(match[2],match[1]);
  }
  for(const match of fragment.matchAll(/uniform\s+(?:lowp|mediump|highp)?\s*sampler2D\s+([A-Za-z0-9_]+)/g)){
    samplers.push(match[1]);
  }
  return {types,samplers};
}

export function createNativeParticleMesh(emitter:FilterEmitter):NativeParticleMesh {
  const source=emitter.material.nativeShader??(emitter.material.shaderName==='Shader Graphs/FX_TEX_Tint'?{language:'GLSL300ES',fragment:FX_TEX_TINT_FRAGMENT,sourceSha256:'recovered-fx-tex-tint'}:undefined);
  if(!NATIVE_PARTICLE_SHADERS.has(emitter.material.shaderName)||source?.language!=='GLSL300ES'){
    throw new Error('Unverified native particle fragment: '+emitter.material.shaderName);
  }
  const {types,samplers}=parseUniformTypes(source.fragment);
  const fragment=source.fragment
    .replace('#define HLSLCC_ENABLE_UNIFORM_BUFFERS 1','#define HLSLCC_ENABLE_UNIFORM_BUFFERS 0')
    .replace('#define UNITY_SUPPORTS_UNIFORM_LOCATION 1','#define UNITY_SUPPORTS_UNIFORM_LOCATION 0')
    .replace(/\btexture\(/g,'sourceTexture(')
    // Unity texture coordinates start at the bottom; exported PNGs start at top.
    .replace('void main()',`vec4 sourceTexture(sampler2D tex,vec2 uv,float bias){return texture(tex,vec2(uv.x,1.0-uv.y),bias);}
void main()`)
    // Unity's source uses SrcAlpha blending; Pixi's normal blend expects PMA.
    .replace(/return\s*;/g,'SV_Target0.rgb *= SV_Target0.a; return;');
  const saved=emitter.material.data.m_SavedProperties as {m_Floats?:[string,number][];m_Colors?:[string,{r:number;g:number;b:number;a:number}][]}|undefined;
  const floats=Object.fromEntries(saved?.m_Floats??[]);
  const rawColors=Object.fromEntries((saved?.m_Colors??[]).map(([name,c])=>[name,[c.r,c.g,c.b,c.a]]));
  const typedColors:Record<string,number[]>={};
  for(const [name,rgba] of Object.entries(rawColors)){
    const t=types.get(name);
    typedColors[name]=t==='vec2'?rgba.slice(0,2):t==='vec3'?rgba.slice(0,3):rgba;
  }
  const transform=emitter.material.textureTransform??{},scale=transform.m_Scale as {x?:number;y?:number}|undefined,offset=transform.m_Offset as {x?:number;y?:number}|undefined;
  const textureRole=emitter.material.textureRole??(samplers[0]||'_MainTex');
  const customInput=/\bvs_INTERP2\b/.test(source.fragment)?1:0;
  const uniforms:Record<string,unknown>={
    _Main_Tex_Mul:1,
    _Main_Tex_Alpha:0,
    _Main_Tex_Tiling:[1,1],
    ...floats,
    ...typedColors,
    _RGB:(rawColors._RGB??[0,0]).slice(0,2),
    _MainTex_UV_Offset:(rawColors._MainTex_UV_Offset??[0,0]).slice(0,2),
    [textureRole+'_ST']:[scale?.x??1,scale?.y??1,offset?.x??0,offset?.y??0],
    _GlobalMipBias:[0,0],
    _TimeParameters:[0,0,1,0],
    [textureRole]:Texture.WHITE,
    particleColor:[1,1,1,1],
    customData:[0,0,0,0],
    customInput,
  };
  for(const slot of samplers){
    if(!(slot in uniforms))uniforms[slot]=Texture.WHITE;
    const slotTransform=emitter.material.textures?.[slot]?.transform as {m_Scale?:{x?:number;y?:number};m_Offset?:{x?:number;y?:number}}|undefined;
    if(slotTransform&&!((slot+'_ST') in uniforms)){
      uniforms[slot+'_ST']=[slotTransform.m_Scale?.x??1,slotTransform.m_Scale?.y??1,slotTransform.m_Offset?.x??0,slotTransform.m_Offset?.y??0];
    }
  }
  const shader=Shader.from(vertex,fragment,uniforms);
  const geometry=new Geometry()
    .addAttribute('aVertexPosition',new Float32Array([0,0,1,0,1,1,0,1]),2)
    .addAttribute('aTextureCoord',new Float32Array([0,0,1,0,1,1,0,1]),2)
    .addIndex(new Uint16Array([0,1,2,0,2,3]));
  const view=new Mesh(geometry,shader);view.eventMode='none';
  let wasMesh=false,meshVertLen=0,meshIdxLen=0;
  return {
    view,
    update:(p,texture,textures)=>{
      const time=p.nativeShader?.time??0;
      shader.uniforms._TimeParameters=[time,Math.sin(time),Math.cos(time),0];
      shader.uniforms[textureRole]=texture;
      for(const slot of samplers){
        const info=emitter.material.textures?.[slot];
        const tex=slot===textureRole?texture:(info?.url&&textures?.get(info.url))||Texture.WHITE;
        shader.uniforms[slot]=tex;
        if(info?.sampler?.wrapU===0&&info?.sampler?.wrapV===0)tex.baseTexture.wrapMode=WRAP_MODES.REPEAT;
      }
      const primarySampler=emitter.material.textures?.[textureRole]?.sampler;
      if(primarySampler?.wrapU===0&&primarySampler?.wrapV===0)texture.baseTexture.wrapMode=WRAP_MODES.REPEAT;
      shader.uniforms.particleColor=p.nativeShader?.color??[1,1,1,p.alpha];
      shader.uniforms.customData=p.nativeShader?.customData??[0,0,0,0];
      if(p.mesh){
        const pos=new Float32Array(p.mesh.positions),idx=new Uint16Array(p.mesh.indices);
        const uvRect=texture._uvs;
        const uvs=new Float32Array(p.mesh.uvs.length);
        if(p.textureFrame){
          const du=uvRect.x1-uvRect.x0,dv=uvRect.y3-uvRect.y0;
          for(let k=0;k<p.mesh.uvs.length;k+=2){uvs[k]=uvRect.x0+p.mesh.uvs[k]*du;uvs[k+1]=uvRect.y0+p.mesh.uvs[k+1]*dv;}
        }else uvs.set(p.mesh.uvs);
        geometry.getBuffer('aVertexPosition').update(pos);
        geometry.getBuffer('aTextureCoord').update(uvs);
        if(!wasMesh||meshVertLen!==pos.length||meshIdxLen!==idx.length){
          geometry.getIndex().update(idx);
          meshVertLen=pos.length;meshIdxLen=idx.length;
        }
        wasMesh=true;
        view.position.set(0,0);view.pivot.set(0,0);view.scale.set(1,1);view.rotation=0;view.skew.set(0);
      }else{
        if(wasMesh){
          geometry.getBuffer('aVertexPosition').update(new Float32Array([0,0,1,0,1,1,0,1]));
          geometry.getIndex().update(new Uint16Array([0,1,2,0,2,3]));
          wasMesh=false;meshVertLen=0;meshIdxLen=0;
        }
        const uv=texture._uvs;
        geometry.getBuffer('aTextureCoord').update(new Float32Array([uv.x0,uv.y0,uv.x1,uv.y1,uv.x2,uv.y2,uv.x3,uv.y3]));
        view.position.set(p.x,p.y);view.pivot.set(p.anchorX,p.anchorY);view.scale.set(p.width,p.height);view.rotation=p.rotation;view.skew.set(0);
      }
      view.blendMode=p.blend==='add'?1:0;
    },
    dispose:()=>{view.destroy({children:true,texture:false,baseTexture:false});geometry.destroy();shader.destroy();},
  };
}
