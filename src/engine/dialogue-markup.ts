/** Dialogue uses literal angle brackets for gestures, names and reply headings.
 * Only enter markup at a supported TMP tag, including inside a literal "<…>". */
const TAG=/<br\s*\/?\s*>|<(#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8}))>|<(\/?)(color|size|b|i|u|s|alpha|align|indent)(?=[\s=>])([^<>]*)>/gi;
interface TextTag {tag:string;value:string;close:boolean}

/** Share token boundaries between the glyph renderer and the typewriter. */
export function* dialogueParts(raw:string):Generator<string|TextTag>{
  const text=raw.replace(/\\r\\n|\\n/g,'\n').replace(/\\t/g,'\t');
  let cursor=0;
  for(const match of text.matchAll(TAG)){
    const [token,hex,slash,name,attributes]=match;
    const args=attributes?.trim();
    if(args&&!/^(?:\w+\s*)?=/.test(args))continue;
    if(match.index>cursor)yield text.slice(cursor,match.index);
    if(hex)yield {tag:'color',value:hex,close:false};
    else if(name){
      const value=/^=\s*["']?([^"']+)/.exec(args)?.[1].trim()??'';
      yield {tag:name.toLowerCase(),value,close:!!slash};
    }else yield '\n';
    cursor=match.index+token.length;
  }
  if(cursor<text.length)yield text.slice(cursor);
}
