/** Orca's turn to a bot it just created; the chat shows a notice row in its place. */
export const BOT_CREATED_KICKOFF = 'Orca: you were just created. Start your first-run setup.'

/** Kopu's first turn to a new bot: Orca's own first-run greeting rule (bot-preamble.ts), and nothing else. */
export const KOPU_GREETING_KICKOFF =
  '软件提示：你刚被主人新建。不运行命令，不读文件。只回一句短话：打个招呼，以第一个问题结尾，用自己的话，问法贴合你的职责，例如「嗨，先从哪件事开始？」。不说自己的名字、职责和是谁建的，聊天页上已经写着。别的都不写：不列能做什么，不给建议，不给选项。'

/** What status shows as the kickoff turn's prompt, since the owner never typed it. */
export const BOT_CREATED_STATUS_LABEL = 'Getting set up'

/** A hook reports the kickoff as the agent's prompt, so status producers relabel it. An import's
 *  kickoff starts with it too. */
export function isBotCreatedKickoff(prompt: string): boolean {
  const said = prompt.trim()
  return said.startsWith(BOT_CREATED_KICKOFF) || said.startsWith(KOPU_GREETING_KICKOFF)
}
