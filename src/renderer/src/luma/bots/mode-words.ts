// 新 Bot 可选的两挡，和 Orca 自己的两种一样；中间那挡「工作区内免确认」给单个 Bot 选（place/level-words.ts）。
export const MODE_WORDS = {
  ask: ['逐项确认', '修改文件、运行程序前，逐项在对话中确认。'],
  'full-access': ['完全权限', '由模型自行判断并直接执行。仅在使用付费工具和连接应用前确认，在网页中付款等操作不会提示。']
} as const
