import {cameraTarget, type CameraState} from './model.ts';

export type {CameraState} from './model.ts';

const identity = ():CameraState => ({x:0,y:0,scaleX:1,scaleY:1,rotation:0});
const keys = ['x','y','scaleX','scaleY','rotation'] as const;
const supported = new Set([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21]);
const defaults:Record<number,number> = {8:1.5,9:2,10:3,11:.8,12:.5,13:1,19:2,20:.4};
const epsilon = 9.999999439624929e-11;

interface Cue {
  slot:number;
  type:number;
  x:number;
  y:number;
  delay:number;
  duration:number;
  base:CameraState;
  instantKeys:readonly (keyof CameraState)[];
  target:CameraState;
  from?:CameraState;
  secondFrom?:CameraState;
  started:boolean;
  active:boolean;
  shake?:readonly (readonly [number,number])[];
}

/** Source-coordinate camera state. Time is supplied by the caller, in seconds. */
export class CameraTimeline {
  private current:CameraState;
  private elapsed = 0;
  private origin:CameraState;
  private duration = 0;
  private loop = false;
  private restart = false;
  private cues:Cue[] = [];
  private diagnostics = new Set<string>();

  constructor(initial?:CameraState) {
    this.current = this.validState(initial ?? identity());
    this.origin = {...this.current};
  }

  get state():CameraState {
    const result = {...this.current};
    for (const key of keys) if (result[key]===0) result[key]=0;
    return result;
  }

  reset(state?:CameraState):void {
    this.cues = [];
    this.elapsed = 0;
    this.duration = 0;
    this.loop = false;
    this.diagnostics.clear();
    this.current = this.validState(state ?? identity());
    this.origin = {...this.current};
  }

  enter(event:Record<string,unknown>):void {
    this.cues = [];
    this.elapsed = 0;
    this.duration = 0;
    this.loop = false;
    this.restart = false;
    this.origin = {...this.current};
    const types = Array.isArray(event.CameraType) ? event.CameraType : [];
    if (types.length > 5) this.report('CameraType超过5个原生镜头槽位，额外槽位未执行。');
    let planned = {...this.current};
    for (let slot=0;slot<Math.min(5,types.length);slot++) {
      const type = this.number(event,'CameraType',slot);
      if (type === 0) continue;
      if (!supported.has(type)) {
        this.report(`CameraType ${type} 的原生时间行为未核实，未执行（槽位${slot}）。`);
        continue;
      }
      const x = this.number(event,'CameraX',slot);
      const y = this.number(event,'CameraY',slot);
      const value = this.number(event,'CameraValue',slot);
      const time = this.number(event,'CameraTime',slot);
      const delay = Math.max(0,this.number(event,'CameraDelay',slot));
      const loopValues = Array.isArray(event.CameraLoop) ? event.CameraLoop : [];
      const loopValue = loopValues[slot];
      const loop = loopValue === true || loopValue === 1;
      const loopType = this.number(event,'CameraLoopType',slot);
      const duration = type===11 || type===12 || type===13 || type===20
        ? time>0 ? time : defaults[type]
        : time<0 ? 0 : time>0 ? time : defaults[type] ?? 1;
      let target = this.target(planned,type,x,y,value);
      if (!keys.every(key=>Number.isFinite(target[key]))) target=this.singular(planned,type);
      const cue:Cue = {slot,type,x,y,delay,duration,base:{...planned},
        instantKeys:changedGroups(planned,target),target,started:false,active:false};
      // Native SetLoops is called on the shared parent sequence. The last true
      // CameraLoop slot chooses its mode; false slots do not clear that setting.
      if (loop) { this.loop=true;this.restart=loopType===2; }
      if (type===12) {
        cue.shake = shakePoints(hash(`${event.EpisodeUid ?? ''}/${event.Uid ?? ''}/${slot}/${x}/${y}/${duration}`),
          x===0 ? 10 : 10*x,y===0 ? 10 : 10*y);
        this.report('Shake使用事件参数的确定seed；Unity随机seed与随机轨迹未恢复，不等同原版逐帧路径。');
      }
      this.cues.push(cue);
      this.duration = Math.max(this.duration,delay+duration);
      planned = target;
    }
    if (this.loop && this.duration===0) {
      this.loop=false;this.report('整组镜头无时长，忽略无时长循环。');
    }
    this.sampleForward(0);
  }

  tick(dt:number):void {
    if (!Number.isFinite(dt) || dt<0) {
      this.report('镜头tick需要非负有限秒数，已忽略无效dt。');
      return;
    }
    const end = this.elapsed + dt;
    if (!Number.isFinite(end)) {
      this.report('镜头累计时间溢出，已忽略本次dt。');
      return;
    }
    this.elapsed = end;
    let local = Math.min(end,this.duration);
    if (this.loop) {
      const cycle = Math.floor(end/this.duration),phase=end%this.duration;
      local = this.restart ? phase : cycle%2===0 ? phase : this.duration-phase;
      if (this.restart && end>0 && phase===0) local=this.duration;
    }
    this.sampleForward(local);
  }

  get timing(){return {seconds:this.duration,loops:this.loop};}
  get cueDurations(){return this.cues.map(({slot,duration})=>({index:slot,seconds:duration}));}
  /** Use the same planned origin as playback when editing the end of a single cue. */
  editPose(slot:number,x:number,y:number,value:number) {
    const cue=this.cues.find(item=>item.slot===slot);
    return cue && {base:{...cue.base},target:this.target(cue.base,cue.type,x,y,value)};
  }
  isRunning():boolean { return this.loop || this.elapsed<this.duration; }

  getDiagnostics():string[] { return [...this.diagnostics]; }

  /** Re-evaluate at most 15 boundaries, so seek/reverse/large ticks share a path. */
  private sampleForward(time:number):void {
    this.current = {...this.origin};
    for (const cue of this.cues) {
      cue.started=false;cue.active=false;cue.from=undefined;cue.secondFrom=undefined;
    }
    this.startDue(0);
    const boundaries = new Set<number>();
    for (const cue of this.cues) {
      boundaries.add(cue.delay);boundaries.add(cue.delay+cue.duration);
      if (cue.type===20) boundaries.add(cue.delay+cue.duration/2);
    }
    let sampled=0;
    for (const boundary of [...boundaries].filter(t=>t>0 && t<=time).sort((a,b)=>a-b)) {
      this.sample(boundary);
      sampled=boundary;
      for (const cue of this.cues) {
        if (cue.active && cue.type===20 && boundary===cue.delay+cue.duration/2)
          cue.secondFrom={...this.current};
        if (cue.active && boundary>=cue.delay+cue.duration) cue.active=false;
      }
      this.startDue(boundary);
    }
    if (sampled<time) this.sample(time);
  }

  private startDue(time:number):void {
    for (const cue of this.cues) {
      if (cue.started || cue.delay>time) continue;
      cue.started = true;
      cue.from = {...this.current};
      cue.active = cue.duration>0;
      if (!cue.active) for (const key of cue.instantKeys) this.current[key]=cue.target[key];
    }
  }

  private sample(time:number):void {
    // Source slot order is the deterministic last-writer order for overlapping
    // tweens. Finished cues stop writing, rather than freezing a later active cue.
    for (const cue of this.cues) {
      if (!cue.active || !cue.from) continue;
      const previous={...this.current};
      const progress = Math.min(1,Math.max(0,(time-cue.delay)/cue.duration));
      if (cue.type===11) {
        // Spin uses DOLocalRotate(z=360, FastBeyond360) with linear easing.
        // Store identity at the end so a second spin starts a fresh turn.
        this.current.rotation = progress===1 ? 0 : mix(shortestAngle(cue.from.rotation),2*Math.PI,progress);
      } else if (cue.type===13) {
        this.current.x = cue.from.x + horizontalShake(cue.x,progress);
      } else if (cue.type===12) {
        const offset = sampleShake(cue.shake!,progress);
        this.current.x = cue.from.x + offset[0];
        this.current.y = cue.from.y + offset[1];
      } else if (cue.type===20) {
        const focus = cue.x*cue.x+cue.y*cue.y<epsilon
          ? cue.base : {x:-382*cue.x,y:-121*cue.y};
        if (time<=cue.delay+cue.duration/2) {
          const p=inOutSine(progress*2);
          this.current.x=mix(cue.from.x,focus.x*.6,p);
          this.current.y=mix(cue.from.y,focus.y*.6,p);
          this.current.scaleX=mix(cue.from.scaleX,cue.from.scaleX+.6,p);
          this.current.scaleY=mix(cue.from.scaleY,cue.from.scaleY+.6,p);
        } else {
          const from=cue.secondFrom!,p=(progress*2-1)**2;
          this.current.x=mix(from.x,cue.base.x,p);
          this.current.y=mix(from.y,cue.base.y,p);
          this.current.scaleX=mix(from.scaleX,from.scaleX-.6,p);
          this.current.scaleY=mix(from.scaleY,from.scaleY-.6,p);
        }
      } else {
        const p = 1-(1-progress)**2;
        for (const key of keys) this.current[key] = mix(cue.from[key],cue.target[key],p);
        // DOLocalRotate uses RotateMode.Fast (0), i.e. the shortest angular path.
        if (progress>0 && progress<1)
          this.current.rotation=cue.from.rotation+shortestAngle(cue.target.rotation-cue.from.rotation)*p;
      }
      if (!keys.every(key=>Number.isFinite(this.current[key]))) {
        this.current=previous;
        this.report(`CameraType ${cue.type} 采样发生非有限数，保留上个有效状态。`);
      }
    }
  }

  private target(previous:CameraState,type:number,x:number,y:number,value:number):CameraState {
    if (type===10) type=6; // ZoomInHigh with a longer default time.
    if (type===11) return {...previous,rotation:0};
    if (type===12 || type===13 || type===20) return {...previous};
    if (type===15) return {...previous,rotation:previous.rotation+x*Math.PI/18};
    if (type>=5 && type<=9 || type===21) {
      const scale = type===21 ? value>0 ? value : 1.5 : [1.5,2,2.25,2.75,3][type-5];
      const tx=-382*x,ty=-121*y;
      // Low's equality test uses raw input units, unlike the other presets.
      const nearZero = (type===5 ? x*x+y*y : tx*tx+ty*ty)<epsilon;
      if (nearZero && previous.scaleX===0) return this.singular(previous,type);
      return {...previous,x:nearZero ? previous.x*scale/previous.scaleX : tx*scale,
        y:nearZero ? previous.y*scale/previous.scaleX : ty*scale,scaleX:scale,scaleY:scale};
    }
    if (type===19 && (previous.scaleX===0 || previous.scaleY===0)) return this.singular(previous,type);
    const result = cameraTarget(previous,type,x,y,value);
    if (!keys.every(key=>Number.isFinite(result[key]))) return this.singular(previous,type);
    return result;
  }

  private singular(previous:CameraState,type:number):CameraState {
    this.report(`CameraType ${type} 遇到零缩放或非有限目标，保留原镜头以避免除零。`);
    return {...previous};
  }

  private number(event:Record<string,unknown>,name:string,slot:number):number {
    const values = event[name];
    if (!Array.isArray(values) || values[slot]===undefined || values[slot]===null) return 0;
    const value = Number(values[slot]);
    if (Number.isFinite(value)) return value;
    this.report(`${name}[${slot}]不是有限数，使用0。`);
    return 0;
  }

  private validState(state:CameraState):CameraState {
    const result = {...identity()};
    for (const key of keys) {
      if (Number.isFinite(state[key])) result[key]=state[key];
      else this.report(`初始镜头${key}不是有限数，使用默认值。`);
    }
    return result;
  }

  private report(message:string):void { this.diagnostics.add(message); }
}

function changedGroups(from:CameraState,to:CameraState):readonly (keyof CameraState)[] {
  const result:(keyof CameraState)[]=[];
  if ((to.x-from.x)**2+(to.y-from.y)**2>=epsilon) result.push('x','y');
  if ((to.scaleX-from.scaleX)**2+(to.scaleY-from.scaleY)**2>=epsilon) result.push('scaleX','scaleY');
  if (((to.rotation-from.rotation)*180/Math.PI)**2>=epsilon) result.push('rotation');
  return result;
}
function shortestAngle(delta:number):number {
  let value=delta%(Math.PI*2);
  if(value>Math.PI)value-=Math.PI*2;
  if(value< -Math.PI)value+=Math.PI*2;
  return value;
}
function mix(a:number,b:number,t:number):number {
  if(t===1)return b;if(t===0)return a;
  const value=a+(b-a)*t;
  return Number.isFinite(value) ? value : a*(1-t)+b*t;
}
function inOutSine(t:number):number { return -(Math.cos(Math.PI*t)-1)/2; }
function hash(text:string):number {
  let value=2166136261;
  for (let i=0;i<text.length;i++) value=Math.imul(value^text.charCodeAt(i),16777619);
  return value>>>0;
}

/** Reproducible substitute, retaining native strength/vibrato/randomness parameters. */
function shakePoints(seed:number,x:number,y:number):readonly (readonly [number,number])[] {
  let state=seed||1;
  const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)/4294967296;};
  let angle=random()*Math.PI*2;
  const points:[number,number][]=[[0,0]];
  for(let i=1;i<12;i++) {
    angle+=Math.PI+(random()-.5)*Math.PI; // Alternation plus +/-90 degrees.
    points.push([Math.cos(angle)*x,Math.sin(angle)*y]);
  }
  points.push([0,0]);
  return points;
}

// ShakeLR is a relative sequence of 20 equal legs. The middle tween
// runs 18 times in Yoyo mode, including reversal of its OutQuad easing.
function horizontalShake(x:number,t:number):number {
  const half=10*(x||1), phase=t*20;
  const ease=(u:number)=>1-(1-u)**2;
  if (phase<1) return -half*ease(phase);
  if (phase>=19) return -half*(1-ease(phase-19));
  const leg=Math.floor(phase), u=phase-leg;
  return half*(2*ease(leg%2 ? u : 1-u)-1);
}

function sampleShake(points:readonly (readonly [number,number])[],t:number):readonly [number,number] {
  if(t<=0 || t>=1) return [0,0];
  const phase=t*12,index=Math.min(11,Math.floor(phase)),fraction=phase-index;
  return [Math.round(mix(points[index][0],points[index+1][0],fraction)),
    Math.round(mix(points[index][1],points[index+1][1],fraction))];
}
