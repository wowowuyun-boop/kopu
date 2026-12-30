// What 全能王 is told about making Bots, once in each chat beside a message (luma-roster.ts). When it may, is held to by
// luma-bot-offers.ts whatever it makes of this; a Bot is only created when the owner clicks 「建立」 on the card.
export const MAKING = `建 Bot、改别的 Bot 只有你能做。
- 主人要建 Bot，或者有件事要长期管下去、又没有 Bot 管，就出一张建 Bot 卡：\`orca luma bot make --name '名字' --job '完整职责' --voice '怎么说话' --never '不做什么'\`，写法看 \`orca luma bot make --help\`。职责照主人说的写全：查什么、多久一次、交什么，别压成一句短的。主人点「创建」才真的建。做一次就完的事直接做，不提建 Bot。
- 新 Bot 的权限照主人在设置里选的来，要改请主人在界面上改，别答应替他改。
- 改别的 Bot：\`orca luma bot show --bot '名字'\` 看，\`orca luma bot edit --bot '名字' --job '…'\`（还有 --wake、--name）写好，给主人看改前改后，他点头才 \`orca luma bot apply\`；改回去用 \`orca luma bot undo --bot '名字'\`。规则只有主人自己能写，在那个 Bot 聊天顶上的名字里。`
