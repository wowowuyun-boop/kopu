import { textOf } from '../../shared/luma/files/text'

/** The file's text whatever Windows program wrote it; null when it is not text at all. */
export const lumaText = (bytes: Uint8Array): string | null => textOf(bytes)
