type Json=Record<string,any>;
export interface FilterDefinition {
  id:string;seed:number;phaseDurations:Record<string,number>;emitters:FilterEmitter[];
}
export interface FilterEmitter {
  objectKey:string;path:string;phase:string;order:number;particle:Json;renderer:Json;transform:Json;pixelScale:number;
  sprites:{url:string;name:string;width:number;height:number;pivot:{x:number;y:number}}[];
  material:{shaderName:string;shaderProperties:string[];data:Json;blend:Json;textureUrl?:string};
}
