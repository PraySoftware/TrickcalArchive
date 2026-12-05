/** Optional startup location, separated from strict StoryPlayer navigation. */
export function startupEvent(params:URLSearchParams,events:Readonly<Record<string,unknown>>):number|undefined{
  const raw=params.get('event');
  if(raw===null||raw.trim()==='')return undefined;
  const uid=Number(raw);
  return Number.isSafeInteger(uid)&&uid>0&&Object.hasOwn(events,String(uid))?uid:undefined;
}

export function episodeLocation(current:URL,episodeUid:number,eventUid?:number):URL{
  const url=new URL(current.href);
  url.searchParams.set('episode',String(episodeUid));
  url.searchParams.delete('event');
  if(eventUid!==undefined)url.searchParams.set('event',String(eventUid));
  return url;
}
