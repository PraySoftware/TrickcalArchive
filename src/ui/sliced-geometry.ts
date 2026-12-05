/** Unity Image sliced borders: UVs stay in sprite pixels; only geometry uses PPU. */
export function preferredSpriteSize(sprite:{width:number;height:number;border?:readonly number[]},imageType:number){
  if(imageType===1||imageType===2){
    const [left=0,bottom=0,right=0,top=0]=sprite.border??[];
    return {width:left+right,height:bottom+top};
  }
  return {width:sprite.width,height:sprite.height};
}
export function slicedGeometry(width:number,height:number,textureWidth:number,textureHeight:number,border:readonly number[],ppu=1){
  const [left,bottom,right,top]=border;
  const unit=ppu>0?ppu:1;
  const sx=Math.min(1,width/((left+right)/unit||1));
  const sy=Math.min(1,height/((top+bottom)/unit||1));
  const xs=[0,left/unit*sx,width-right/unit*sx,width];
  const ys=[0,top/unit*sy,height-bottom/unit*sy,height];
  const us=[0,left/textureWidth,1-right/textureWidth,1];
  const vs=[0,top/textureHeight,1-bottom/textureHeight,1];
  const positions=new Float32Array(32),uvs=new Float32Array(32);
  for(let y=0;y<4;y++)for(let x=0;x<4;x++){
    const i=(y*4+x)*2;positions[i]=xs[x];positions[i+1]=ys[y];uvs[i]=us[x];uvs[i+1]=vs[y];
  }
  return {positions,uvs};
}
