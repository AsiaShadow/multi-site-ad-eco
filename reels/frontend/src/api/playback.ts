// HTMLMediaElement.played is the union of playback ranges. Seeking over a
// section does not include it, and replaying a section never counts it twice.
export function playedSeconds(el:HTMLVideoElement){
  const ranges=el.played
  let total=0
  for(let i=0;i<ranges.length;i++)total+=ranges.end(i)-ranges.start(i)
  return total
}
export async function copyWatchLink(id:number){
  const url=new URL(location.href)
  url.hash='/watch/'+id
  await navigator.clipboard.writeText(url.href)
}

// A foreground playback session can span multiple pauses and seeks.
// The wall clock qualifies a visit. Only actual media ranges affect rank.
export function watchClock(){
  let since:number|null=null
  let elapsed=0
  let previous=-1
  function stop(){
    if(since!==null)elapsed+=(performance.now()-since)/1000
    since=null
  }
  return {
    reset(){since=null;elapsed=0;previous=-1},
    start(event:Event){
      const el=event.currentTarget as HTMLVideoElement
      if(document.hidden){el.pause();return}
      if(!el.paused&&since===null)since=performance.now()
    },
    stop,
    due(el:HTMLVideoElement,force:boolean){
      const seconds=elapsed+(since===null?0:(performance.now()-since)/1000)
      const threshold=el.duration<3 ? el.duration*.8 : 3
      if(seconds<threshold||!el.played.length)return false
      if(!force&&previous>=0&&seconds-previous<10)return false
      previous=seconds
      return true
    }
  }
}

// Leave the transport controls and short-video description clear. Explicit
// positions from the publisher take priority over this default placement.
export function placeCaptions(event:Event, line:number){
  const cues=(event.currentTarget as HTMLTrackElement).track.cues
  if(!cues)return
  for(let i=0;i<cues.length;i++){
    const cue=cues[i]
    if(cue instanceof VTTCue && cue.line==='auto'){
      cue.snapToLines=false
      cue.lineAlign='end'
      cue.line=line
    }
  }
}
