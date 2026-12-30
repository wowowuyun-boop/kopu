export const RUNNABLE: RegExp
export function hashFile(path: string): string | null
export function fetches(text: string): boolean
export function fromTheWeb(path: string): boolean
export function partsOf(path: string): string[] | null
export function madeBook(
  folder: string,
  sessionId: string | null
): {
  isMine(path: string): boolean
  wrote(path: string, whole: boolean, wasMine: boolean, from: number): void
  ran(script: string, cwd: string, from: number): void
}
