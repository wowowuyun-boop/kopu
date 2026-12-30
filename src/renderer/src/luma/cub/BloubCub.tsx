import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { BloubBot, SHAPES, COLORS, EXPRESSIONS, defineColor, type AvatarHandle, type MaterialId, type ExpressionId, type ColorValue } from '@meowsora/bloub-react'
import type { LumaFace } from '../../../../shared/luma/faces'
import { CUBS, cubOf, type CubId } from './cub-shapes'
import type { CubMood } from './LumaCub'
import { frogAvatar, frogExpression, frogLaugh } from './frog-belly.js'
import { calm, isLumaDark, useLumaLook } from '../state/look'

export type CubMaterial=MaterialId
export const cubMaterials:readonly [CubMaterial,string][]=[['flat','扁平'],['plush','毛绒'],['sticker','贴纸'],['matrix','点阵']]
const newKey='luma.bloub.v2.'
const listeners = new Set<()=>void>()
const materialFor = (id: CubId): CubMaterial => {
  const value = (localStorage.getItem(newKey+id) ?? (id==='frog'?localStorage.getItem('luma.bloub.frog'):null))
  return cubMaterials.some(([key])=>key===value) ? value as CubMaterial : id === 'frog' ? 'plush' : 'flat'
}
const subscribe = (fn:()=>void): (()=>void) => { listeners.add(fn); return ()=>{ listeners.delete(fn) } }
export function useCubMaterial(id: CubId): CubMaterial {
  return useSyncExternalStore(subscribe, ()=>materialFor(id))
}
export function setCubMaterial(id:CubId, value:CubMaterial): void {
  localStorage.setItem(newKey+id,value)
  listeners.forEach(fn=>fn())
}
export const cubExpressions: readonly [ExpressionId,string][] = [['natural','自然'],['focus','专注'],['curious','好奇'],['unsure','疑惑'],['smile','微笑'],['surprise','惊讶'],['concern','担心'],['firm','坚定'],['drowsy','困倦']]
const getColor = (id:CubId):string => {
  const value=(localStorage.getItem(newKey+'color.'+id) ?? (id==='frog'?localStorage.getItem('luma.bloub.color.frog'):null))
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : id === 'frog' ? '#5fc21c' : CUBS[id].body
}
const getExpression = (id:CubId):ExpressionId => {
  const value=(localStorage.getItem(newKey+'expression.'+id) ?? (id==='frog'?localStorage.getItem('luma.bloub.expression.frog'):null))
  return cubExpressions.some(([key])=>key===value) ? value as ExpressionId : 'natural'
}
export const useCubColor = (id:CubId):string => useSyncExternalStore(subscribe,()=>getColor(id))
export function usePicColor(pic:import('./use-faces').LumaPic):string {
 const id=pic?.kind==='face'?cubOf(pic.face):'cloud';const value=useCubColor(id);useLumaLook()
 return value
}
export const useCubExpression = (id:CubId):ExpressionId => useSyncExternalStore(subscribe,()=>getExpression(id))
export function setCubColor(id:CubId,value:string):void {
  localStorage.setItem(newKey+'color.'+id,value)
  listeners.forEach(fn=>fn())
}
export function setCubExpression(id:CubId,value:ExpressionId):void {
  localStorage.setItem(newKey+'expression.'+id,value)
  listeners.forEach(fn=>fn())
}
const frogPreset = frogAvatar({finish:'flat'})
const frogOutline = typeof frogPreset.shape === 'object'
  ? frogPreset.shape.radii.map((r,i,all)=>{
      const a=i/all.length*Math.PI*2
      return (i===0?'M':'L')+(r*Math.cos(a)).toFixed(4)+' '+(r*Math.sin(a)).toFixed(4)
    }).join(' ')+' Z'
  : ''
function FrogPoster({color}:{color:string}): React.JSX.Element {
  const clip = useId()
  return <svg viewBox="-1.525 -1.525 3.05 3.05" width="100%" height="100%" aria-hidden>
    <defs><clipPath id={clip}><path d={frogOutline}/></clipPath></defs>
    <path d={frogOutline} fill={color}/>
    <g clipPath={'url(#'+clip+')'}>
      <ellipse cx="0" cy=".66" rx=".78" ry=".55" fill="#fff6d4"/>
      <ellipse cx="-.74" cy=".06" rx=".17" ry=".115" fill="#ff8c99"/>
      <ellipse cx=".74" cy=".06" rx=".17" ry=".115" fill="#ff8c99"/>
      <ellipse cx="-.51" cy="-.30" rx=".135" ry=".21" fill="#15151a"/>
      <ellipse cx=".51" cy="-.30" rx=".135" ry=".21" fill="#15151a"/>
    </g>
  </svg>
}
const outlineCache=new Map<string,string>()
function NativePoster({id,color,dark,expression}:{id:Exclude<CubId,'frog'>;color:string;dark:boolean;expression:ExpressionId}):React.JSX.Element{
 const preset=SHAPES.find(s=>s.id===id)!
 const swatch=COLORS.find(c=>c.id===preset.color)!
 const native=color===swatch.light
 const body=native?(dark?swatch.dark:swatch.light):color
 const eye=native?(body==='#ffffff'?'#000000':'#ffffff'):(Number.parseInt(body.slice(1,3),16)*.299+Number.parseInt(body.slice(3,5),16)*.587+Number.parseInt(body.slice(5,7),16)*.114>150?'#15151a':'#fff')
 let d=outlineCache.get(id)
 if(!d){d=preset.radii.map((rad,i,arr)=>{const a=i/arr.length*Math.PI*2;return (i?'L':'M')+(rad*Math.cos(a)).toFixed(4)+' '+(rad*Math.sin(a)).toFixed(4)}).join(' ')+' Z';outlineCache.set(id,d)}
 const face=EXPRESSIONS.find(x=>x.id===expression)??EXPRESSIONS[0]!
 return <svg viewBox="-1.525 -1.525 3.05 3.05" width="100%" height="100%" aria-hidden><path d={d} fill={body}/>{face.eyes.map((e,i)=><rect key={i} x={(i?1:-1)*face.gap/2-e.width/2} y={preset.faceY+(e.dy??0)-e.height/2} rx={Math.min(e.width,e.height)/2} width={e.width} height={e.height} fill={eye}/>)}</svg>
}
let slots=0
const MAX_LIVE=12
export function BloubCub({face,size,mood='idle',still=false,follow=false,flat=false}:{face:LumaFace;size:number;mood?:CubMood;still?:boolean;follow?:boolean;flat?:boolean}):React.JSX.Element {
 const id=cubOf(face)
 const savedMaterial=useCubMaterial(id),color=useCubColor(id),expression=useCubExpression(id)
 const material=flat?'flat':savedMaterial
 useLumaLook();const dark=isLumaDark()
 const ref=useRef<HTMLSpanElement>(null),player=useRef<AvatarHandle>(null)
 const frogColor=useMemo(()=>defineColor({name:'Lumako belly frog',body:color as Parameters<typeof defineColor>[0]['body'],eyes:'#15151a'}),[color])
 const [active,setActive]=useState(false),[failed,setFailed]=useState(false)
 const eligible=!still&&(size>=32||(size>=24&&mood!=='idle'))&&!calm()
 useEffect(()=>{
  const el=ref.current;if(!el||!eligible||typeof IntersectionObserver==='undefined')return
  let held=false
  const release=()=>{if(held){held=false;slots--;setActive(false)}}
  const observer=new IntersectionObserver(([entry])=>{if(entry?.isIntersecting&&!held&&slots<MAX_LIVE){held=true;slots++;setActive(true)}else if(!entry?.isIntersecting)release()})
  observer.observe(el);return()=>{observer.disconnect();release()}
 },[eligible])
 useEffect(()=>setFailed(false),[material,id])
 const frogOptions=id==='frog'?frogAvatar({finish:size<40?'flat':material,state:mood}):null
 const preset=id==='frog'?null:SHAPES.find(s=>s.id===id)!
 const nativeColor=(preset&&color===CUBS[id].body?preset.color:color) as ColorValue
 return <span ref={ref} onClick={()=>{if(size>=64)player.current?.play(id==='frog'?frogLaugh:'hop')}} data-cub={id} data-mood={mood} className="lm-bloub" style={{position:'absolute',inset:0,display:'grid',placeItems:'center'}} aria-hidden>
  {eligible&&active&&!failed?<BloubBot ref={player} size={size} shape={frogOptions?.shape??preset!.id} color={frogOptions?frogColor:nativeColor}
   expression={frogOptions?(expression==='natural'?frogOptions.expression:frogExpression(expression)):expression}
   material={frogOptions?.material??(size<40?'flat':material==='plush'&&size>=90?{type:'plush',brush:true}:material)}
   state={frogOptions?.state??mood} theme={dark?'dark':'light'} follow={follow}
   onRenderStatus={status=>{if(status==='unavailable'||status==='error'||status==='lost')setFailed(true)}} onMaterialError={()=>setFailed(true)}/>
   :id==='frog'?<FrogPoster color={color}/>:<NativePoster id={id} color={color} dark={dark} expression={expression}/>}
 </span>
}
