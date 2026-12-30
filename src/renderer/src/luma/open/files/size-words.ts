export const sizeWords = (bytes: number): string =>
  bytes < 1024 * 1024
    ? bytes === 0 ? '0 KB' : `${Math.max(1, Math.round(bytes / 1024))} KB`
    : bytes < 1024 * 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
      : `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
