import { BoneData, EventData, Skeleton, SkeletonData, SkeletonJson, MixBlend, MixDirection, type Event } from '@esotericsoftware/spine-core';
import assert from 'node:assert/strict';
import test from 'node:test';
import { compileStoryClip, withStoryClips } from '../src/actors/story-clip.ts';

function rig() {
  const data = new SkeletonData();
  data.bones.push(new BoneData(0, 'root', null));
  data.events.push(new EventData('cue'));
  new SkeletonJson({} as never).readAnimation({
    bones:{root:{rotate:[{time:0,value:15},{time:1,value:35}],translate:[{time:0,x:10},{time:1,x:50}]}},
    events:[{name:'cue',time:.5}]
  },'Source',data);
  return data;
}

test('an authored animation replaces only its keyed channels, keeps source events and never mutates the rig',()=>{
  const data=rig();
  const clip={name:'StoryClip_test',base:'Source',duration:1,tracks:[{
    bone:'root',kind:'rotate' as const,keys:[{time:0,x:0},{time:1,x:80}]
  }]};
  const edited=withStoryClips(data,[clip]);
  const animation=edited.findAnimation(clip.name)!;
  const pose=new Skeleton(edited), events:Event[]=[];
  animation.apply(pose,0,.5,false,events,1,MixBlend.setup,MixDirection.mixIn);
  assert.equal(pose.bones[0].rotation,40);
  assert.equal(pose.bones[0].x,30);
  assert.equal(events.length,1);
  assert.equal(data.findAnimation(clip.name),null);
  assert.equal(edited.findAnimation('Source'),data.findAnimation('Source'));
});

test('Bezier keyframe handles interpolate both axes of a transform',()=>{
  const data=rig();
  const curve:[number,number,number,number]=[.33,0,.67,0];
  const clip={name:'StoryClip_curve',duration:1,tracks:[{
    bone:'root',kind:'translate' as const,keys:[{time:0,x:0,y:10,curve},{time:1,x:80,y:90}]
  }]};
  const animation=compileStoryClip(data,clip);
  const pose=new Skeleton(data);
  animation.apply(pose,0,.5,false,[],1,MixBlend.setup,MixDirection.mixIn);
  assert.ok(Math.abs(pose.bones[0].x-10)<.4);
  assert.ok(Math.abs(pose.bones[0].y-20)<.4);
  assert.throws(()=>compileStoryClip(data,{...clip,tracks:[{...clip.tracks[0],keys:[
    {time:0,x:0,y:10,curve:[.8,0,.2,1]},{time:1,x:80,y:90}
  ]}]}),/Bezier/);
});

test('a blank clip supports setup-relative translation and rejects invalid channel targets',()=>{
  const data=rig();
  const clip={name:'StoryClip_blank',duration:1,tracks:[{
    bone:'root',kind:'translate' as const,keys:[{time:0,x:20,y:5},{time:1,x:40,y:15}]
  }]};
  const animation=compileStoryClip(data,clip);
  const pose=new Skeleton(data);
  animation.apply(pose,0,.5,false,[],1,MixBlend.setup,MixDirection.mixIn);
  assert.equal(pose.bones[0].x,30);assert.equal(pose.bones[0].y,10);
  assert.throws(()=>compileStoryClip(data,{...clip,tracks:[{...clip.tracks[0],bone:'missing'}]}),/missing/);
});

test('deleting the last key in a derived track suppresses only that source channel',()=>{
  const data=rig();
  const edited=compileStoryClip(data,{name:'StoryClip_deleted',base:'Source',duration:1,tracks:[
    {bone:'root',kind:'rotate',keys:[]}
  ]});
  const pose=new Skeleton(data);
  edited.apply(pose,0,.5,false,[],1,MixBlend.setup,MixDirection.mixIn);
  assert.equal(pose.bones[0].rotation,0);
  assert.equal(pose.bones[0].x,30);
});

