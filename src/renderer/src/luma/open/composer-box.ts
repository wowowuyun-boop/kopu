// 从打开区把图片放回正在聊的输入框。输入框挂上时登记自己，关掉时撤掉。
import { toast } from 'sonner'
import { fileThere } from './open-actions'

type Box = {
  /** Files on this computer, by path: as pictures, or as named files for a model that takes no pictures. */
  attach: (paths: readonly string[]) => void
  focus: () => void
}
const boxes = new Map<string, Box>()

export function registerBox(home: string, box: Box): () => void {
  boxes.set(home, box)
  return () => {
    if (boxes.get(home) === box) {
      boxes.delete(home)
    }
  }
}

export async function putInBox(home: string, paths: readonly string[]): Promise<boolean> {
  const there = await Promise.all(
    paths.map(async (path) => !/^(?:https?|data|blob):/i.test(path) && (await fileThere(path)))
  )
  const found = paths.filter((_, at) => there[at])
  const box = boxes.get(home)
  if (!box) {
    toast.error('请先回答上方问题，再添加图片。')
    return false
  }
  if (found.length > 0) {
    box.attach(found)
    box.focus()
  }
  if (found.length < paths.length) {
    toast.error(found.length === 0 ? '未找到图片，添加失败。' : `有 ${paths.length - found.length} 张图片未找到，添加失败。`)
  }
  return found.length > 0
}
