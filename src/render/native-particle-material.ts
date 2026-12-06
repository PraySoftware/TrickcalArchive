import {Geometry,Mesh,Shader,Texture,WRAP_MODES} from 'pixi.js';
import type {FilterEmitter,FilterParticle} from './filters.ts';

/** Transport bridge for the literal GLES fragment exported from the game. */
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

export interface NativeParticleMesh {view:Mesh<Shader>;update:(particle:FilterParticle,texture:Texture)=>void;dispose:()=>void}
export function createNativeParticleMesh(emitter:FilterEmitter):NativeParticleMesh {
  const source=emitter.material.nativeShader;
  if(!['Shader Graphs/FX_Glitch_OldTV','Shader Graphs/FX_Simple_Dissolve_Step'].includes(emitter.material.shaderName)||source?.language!=='GLSL300ES')throw new Error('Unverified native particle fragment');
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
  const floats=Object.fromEntries(saved?.m_Floats??[]),colors=Object.fromEntries((saved?.m_Colors??[]).map(([name,c])=>[name,[c.r,c.g,c.b,c.a]]));
  const transform=emitter.material.textureTransform??{},scale=transform.m_Scale as {x?:number;y?:number}|undefined,offset=transform.m_Offset as {x?:number;y?:number}|undefined;
  const textureRole=emitter.material.textureRole??'_MainTex',customInput=emitter.material.shaderName==='Shader Graphs/FX_Simple_Dissolve_Step'?1:0;
  const shader=Shader.from(vertex,fragment,{...floats,...colors,_RGB:(colors._RGB??[0,0]).slice(0,2),_MainTex_UV_Offset:(colors._MainTex_UV_Offset??[0,0]).slice(0,2),
    [textureRole+'_ST']:[scale?.x??1,scale?.y??1,offset?.x??0,offset?.y??0],_GlobalMipBias:[0,0],_TimeParameters:[0,0,1,0],[textureRole]:Texture.WHITE,particleColor:[1,1,1,1],customData:[0,0,0,0],customInput});
  const geometry=new Geometry().addAttribute('aVertexPosition',[0,0,1,0,1,1,0,1],2).addAttribute('aTextureCoord',[0,0,1,0,1,1,0,1],2).addIndex([0,1,2,0,2,3]);
  const view=new Mesh(geometry,shader);view.eventMode='none';
  return {view,update:(p,texture)=>{
    const time=p.nativeShader?.time??0;shader.uniforms._TimeParameters=[time,Math.sin(time),Math.cos(time),0];shader.uniforms[textureRole]=texture;
    shader.uniforms.particleColor=p.nativeShader?.color??[1,1,1,p.alpha];
    shader.uniforms.customData=p.nativeShader?.customData??[0,0,0,0];
    const uv=texture._uvs;geometry.getBuffer('aTextureCoord').update(new Float32Array([uv.x0,uv.y0,uv.x1,uv.y1,uv.x2,uv.y2,uv.x3,uv.y3]));
    const sampler=emitter.material.textures?.[textureRole]?.sampler;
    if(sampler?.wrapU===0&&sampler.wrapV===0)texture.baseTexture.wrapMode=WRAP_MODES.REPEAT;
    view.position.set(p.x,p.y);view.pivot.set(p.anchorX,p.anchorY);view.scale.set(p.width,p.height);view.rotation=p.rotation;
    view.blendMode=p.blend==='add'?1:0;
  },dispose:()=>{view.destroy({children:true,texture:false,baseTexture:false});geometry.destroy();shader.destroy();}};
}
