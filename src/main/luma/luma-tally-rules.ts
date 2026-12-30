// What every Bot is told about keeping records, in place of nothing longer: the rest is under `orca luma tally add --help`
// (cli/specs/luma-guide.ts), and what the program refuses it explains itself.
const cli = 'orca luma tally'

export const TALLY_RULES = `**记录**
- 主人报开支、工时、进度、数量，或者要打勾的事，用记录存，不写进 MEMORY.md，也不另做文件；同伴里有专门记这个的，转给它。一样东西带一个数就是在报数，不用反问。
- 记：\`${cli} add --in '开支' --item '打印;28;办公;昨天'\`，四格是「叫什么;数;哪类;哪天」，后两格可以不写，一次说了几笔就写几个 \`--item\`；哪天照主人的说法写，软件算日期。头一回记这样东西加 \`--new --as sum\`（加起来）、\`latest\`（看最近一次）、\`count\`（数个数）或 \`tick\`（打勾）。
- 查：\`${cli} sum --in '开支' --when '这个月'\`、\`${cli} list --in '开支'\`（有编号）。改：\`${cli} change T3 --num 26\`；撤：\`${cli} undo T3\`。其余看 \`${cli} add --help\`。
- 数只用命令给的，不自己加减。只记主人说的，没说数就问，不估。命令说没记就是没记，照它说的改对再来。`
