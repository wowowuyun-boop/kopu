/** `今天 8:00`, `今晚 19:04`, `明天 8:00`, `12 月 3 日 8:00`. */
export function clock(at: number, now = Date.now()): string {
  const time = new Date(at)
  const hours = `${time.getHours()}:${String(time.getMinutes()).padStart(2, '0')}`
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000)
  const day =
    days === 0
      ? time.getHours() >= 18
        ? '今晚'
        : '今天'
      : days === 1
        ? '明天'
        : days === -1
          ? '昨天'
          : `${time.getMonth() + 1} 月 ${time.getDate()} 日`
  return `${day} ${hours}`
}

/** The hour alone while the day goes without saying. */
export const hour = (at: number, now = Date.now()): string => clock(at, now).replace(/^(今天|今晚) /, '')

/** Under a chat whose account ran out: when it goes on, or that nobody knows and when it tries. */
export const goesOnWords = ({ at, guessed }: { at: number; guessed?: boolean }, now = Date.now()): string =>
  guessed ? `恢复时间未知，${hour(at, now)} 重试` : `${hour(at, now)} 恢复后继续`
