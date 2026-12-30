// 给别人用的 Kopu：这三个程序不直接扫默认安装目录。用户自己装的，按程序核对过版本才会给出可执行路径（main/luma/luma-user-programs.ts）。
export const onlyOnPath = (command: string): boolean =>
  process.env.LUMA_MODE === 'public' && ['codex', 'agy', 'dsh'].includes(command)
