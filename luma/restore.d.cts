export type RestoreResult = { id: string; aside: string } | null
declare const script: { restore(root: string): RestoreResult }
export default script
