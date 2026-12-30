import { expect,it } from 'vitest'
import { FACE_COLORS,FACE_WHO } from '../../../../shared/luma/faces'
import { CUB_FACES,CUB_ORDER,CUBS,cubOf } from './cub-shapes'
it('maps all 14 new avatars to distinct valid persistent slots',()=>{
 expect(CUB_ORDER).toHaveLength(14)
 const keys=new Set<string>()
 for(const id of CUB_ORDER){
  const face=CUB_FACES[id]
  expect(FACE_WHO).toContain(face.who)
  expect(face.color).toBeGreaterThanOrEqual(0)
  expect(face.color).toBeLessThan(FACE_COLORS)
  expect(cubOf(face)).toBe(id)
  keys.add(face.who+':'+face.color)
  expect(CUBS[id].body).toMatch(/^#[0-9a-f]{6}$/i)
 }
 expect(keys.size).toBe(14)
})
it('preserves the frog and maps every older slot to a new avatar',()=>{
 expect(cubOf({who:'shark',color:0})).toBe('cloud')
 expect(cubOf({who:'frog',color:0})).toBe('frog')
 expect(cubOf({who:'oneeye',color:0})).toBe('ghost')
 expect(cubOf({who:'deer',color:0})).toBe('spark')
 expect(cubOf({who:'axolotl',color:0})).toBe('cloud')
 for(const who of FACE_WHO)for(let color=0;color<FACE_COLORS;color++)expect(CUB_ORDER).toContain(cubOf({who,color}))
})
