// The owner's DeepSeek key, in the file the DeepSeek program itself reads and watches. It can be put in or
// replaced here; it never reaches the window, and no error or log line may quote it.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseDocument } from 'yaml'
import type { LumaKey } from '../../shared/luma/luma-contract'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { writeOwnerOnlyFileDurable } from '../filesystem/owner-only-durable-file-write'
import { syncManagedServices } from './luma-model-services'
import { LumaError } from './luma-store'

const NAME = 'DEEPSEEK_API_KEY'
const fileIn = (home: string): string => join(home, '.dsh', '.credentials.yaml')

async function open(home: string): Promise<ReturnType<typeof parseDocument>> {
  let text = ''
  try {
    text = await readFile(fileIn(home), 'utf8')
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw new LumaError('key_file', '无法打开密钥文件，密钥未更改。请检查文件权限。')
    }
  }
  const document = parseDocument(text, { prettyErrors: false })
  if (document.errors.length > 0) {
    throw new LumaError('key_file', '密钥文件损坏，密钥未更改。请恢复文件。')
  }
  return document
}

/** For asking DeepSeek about the account; it goes nowhere else. */
export async function readSavedKey(home: string): Promise<string | null> {
  const value = (await open(home)).getIn(['refs', NAME])
  return typeof value === 'string' && value.length > 0 ? value : null
}

export const savedKeys = async (home: string): Promise<LumaKey[]> => [
  { provider: 'deepseek', saved: (await readSavedKey(home)) !== null }
]

/** `check` (luma-key-check.ts) refuses a key by throwing; everything is then left as it was. */
export async function replaceKey(home: string, given: string, check?: (key: string) => Promise<void>): Promise<LumaKey[]> {
  const key = given.trim()
  if (!/^sk-[A-Za-z0-9_-]{16,}$/.test(key)) {
    throw new LumaError('key_shape', '密钥格式错误，请粘贴以 sk- 开头的完整 DeepSeek 密钥。')
  }
  await check?.(key)
  const document = await open(home)
  if (document.get('version') === undefined) {
    document.set('version', 1)
  }
  document.setIn(['refs', NAME], key)
  await writeOwnerOnlyFileDurable(fileIn(home), document.toString())
  // The key itself is saved by now, whatever is wrong with the other file.
  await syncManagedServices(home).catch(() => console.warn('[luma] the default model could not be updated'))
  return savedKeys(home)
}
