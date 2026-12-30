// Bloub native silhouettes + Lumako white-belly frog; preserve persisted face slots. Native circle is temporarily hidden; its former slot resolves to cloud.
import type { LumaFace } from '../../../../shared/luma/faces'
export const CUB_ORDER=['frog','triangle','diamond','squircle','capsule','hexagon','pebble','cloud','droplet','ghost','spark','pentagon','octopus','flower'] as const
export type CubId=(typeof CUB_ORDER)[number]
export const EYE_INK='#17181A'
const info:Record<CubId,readonly [string,string]>={
 frog:['青蛙','#5fc21c'],triangle:['三角','#fe6a10'],diamond:['钻石','#13c16f'],squircle:['方圆','#905afa'],capsule:['胶囊','#f93498'],hexagon:['六边','#15b8a3'],pebble:['卵石','#a16c39'],cloud:['云朵','#1e86fc'],droplet:['水滴','#15b8a3'],ghost:['幽灵','#905afa'],spark:['星芒','#fb2c3f'],pentagon:['五边','#f93498'],octopus:['章鱼','#fe6a10'],flower:['花朵','#f69312']
}
export const CUBS=Object.fromEntries(CUB_ORDER.map(id=>[id,{id,name:info[id][0],body:info[id][1],extra:info[id][1]}])) as Record<CubId,{id:CubId;name:string;body:string;extra:string}>
export const CUB_FACES:Record<CubId,LumaFace>={
 frog:{who:'frog',color:0},triangle:{who:'frog',color:1},diamond:{who:'axolotl',color:1},squircle:{who:'deer',color:2},capsule:{who:'shark',color:1},hexagon:{who:'shark',color:4},pebble:{who:'deer',color:8},cloud:{who:'axolotl',color:0},droplet:{who:'axolotl',color:7},ghost:{who:'oneeye',color:0},spark:{who:'deer',color:0},pentagon:{who:'deer',color:1},octopus:{who:'oneeye',color:1},flower:{who:'deer',color:5}
}
const exact=new Map(CUB_ORDER.map(id=>[CUB_FACES[id].who+':'+CUB_FACES[id].color,id]))
export function cubOf({who,color}:LumaFace):CubId{return exact.get(who+':'+color)??(['cloud','spark','squircle','cloud','droplet','flower','ghost','droplet','pebble'] as const)[color]??'cloud'}
export function faceColors(face:LumaFace):{body:string;extra:string}{const {body,extra}=CUBS[cubOf(face)];return {body,extra}}
