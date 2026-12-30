// What a Bot reads only when it needs it, from `orca luma --help` and the help of single commands: formats too long to
// stand in every chat's rules (main/luma/luma-rules.ts), which name these commands and nothing more.
import { REMINDER_GRACE_MINUTES, WORK_GRACE_MINUTES } from '../../shared/luma/timer-words'
import { CARD_FENCE } from '../../shared/luma/cards/card-text'

/** This computer's own offset, as a time for a command is written. */
export function zoneOf(at = new Date()): string {
  const minutes = -at.getTimezoneOffset()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`
}

/** Under the list of commands. */
export const LUMA_GROUP_GUIDE = `定时
- 今天几号写在消息旁边，这台电脑的时区是 \`${zoneOf()}\`，直接用，不运行命令去查。
- 反复的：\`orca automations create --bot '你的名字' --name '事情' --trigger daily --time 09:00 --prompt '到点时给你自己看的：做什么、怎么说' --missed-run-grace-minutes ${REMINDER_GRACE_MINUTES}\`。\`--trigger\` 还可以是 \`weekdays\`、\`weekly --day 5\`（0 是周日）或五段 cron。
- 一次的：把 \`--trigger\` 和 \`--time\` 换成 \`--once --by '2026-01-02T15:00:00${zoneOf()}'\`。
- 要真做事、不只是提醒的，最后那个数写 ${WORK_GRACE_MINUTES}。改和停：\`orca automations list --json\` 找到编号，再 \`orca automations edit <id> --time 10:00\` 或 \`--disabled\`；删是 \`orca automations remove <id>\`。

卡片
回话里先说一句话，再直接写下面这样的代码块，JSON 写成一行，不写文件、不另跑命令，写完就结束。一次一张。主人点了「确定」，他选的会当成他的一句话发给你。
\`\`\`${CARD_FENCE}
{"createSurface":{"fallbackText":"首页先做哪版：简洁、信息密集","components":[{"id":"root","component":"Card","children":["t","l"]},{"id":"t","component":"Title","text":"首页先做哪版？"},{"id":"l","component":"List","mode":"choices","selectionMode":"single","items":[{"id":"a","title":"简洁","note":"一屏讲清一件事"},{"id":"b","title":"信息密集"}]}]}}
\`\`\`
- fallbackText：一句大白话，卡片画不出来时给主人看。root 的 children 按顺序列出其他每个零件的 id，不多不少。
- 零件和字段只有这些：Title（text、subtitle）；Row（label、value、note、detail 点开才看到）；List（items 每样有 id、title、note、trailing 靠右的数、lines 几行小字）；Metric（items 最多 3 个，每个 label、value、unit、note）；Buttons。
- List：几选一 "mode":"choices","selectionMode":"single"，可多选写 "multiple"；清单 "mode":"points","selectionMode":"multiple"，做完的那样加 "checked":true；计划 "mode":"tiles"，title 写日期，lines 写事；明细 "mode":"points"。
- Metric：note 写「预算 ¥30,000，用了 63%」会画成进度条。
- 「确定」「先不用」和打勾程序自己有。别的卡要按钮才加 Buttons，每个 label 加 action，action 只有三种：{"event":{"name":"say"}} 把按钮上的字当主人的话发给你；{"functionCall":{"@call":"openFile","args":{"path":"完整路径"}}}；{"functionCall":{"@call":"openUrl","args":{"url":"https://…"}}}。
- 不写颜色和 variant。要删、要花钱、要发出去的不用卡问，直接去做，程序会问主人。

表格
orca luma table --file 'D:\\工作\\进度.xlsx' --rows '阶段|负责人|天数
调研|小李|5
设计|小周|8
合计||=SUM(C2:C3)'
- 空行加 --blank 20；几张表就重复写 --sheet '名字' --rows '…'；改已有的那份加 --replace。结尾写 .csv 就是 csv。`

export const START_NOTES = [
  '几件事同时用到的东西（日期、名字、总数）先由你定死，每个 --task 里都一字不差写上，再加上主人的原话、文件完整路径、怎样算做好。',
  '--title 用动词开头，主人会看到「正在…」；--brief 给主人看，20 字以内；要改已有文件加 --file。加 --back，做完会叫你。开完跟主人说一句就结束这一轮，不用等。',
  "改要求：orca luma add J3 --text '新要求' --brief '现在要什么'，和旧要求冲突加 --replaces all 并把有效的写全。停：orca luma stop J3，全停用 all。进展：orca luma jobs。",
  '交上来以后你自己打开看、亲手试、互相核对过，再跟主人说结果。'
]

export const TALLY_NOTES = [
  "没有数的（待办、线索）用 --word '交周报;哪类;哪天'。看最近一次的，名字可以空着：--item ';60'。",
  "--new 时可以加 --unit '元' 或 '小时'；主人没说单位就不写。以后一直记在同一个名字下面，哪类用已经有的。",
  "打勾：orca luma tally change T3 --done。改名字、类、日期：--name、--kind、--day。改错了改回去：orca luma tally undo T3 --change；恢复撤掉的：orca luma tally back T3。",
  "上限：orca luma tally set --in '开支' --limit 3000 --per month。分着看：sum 加 --by kind、day、week 或 month。看别的 Bot 记的加 --bot '名字'，只能看。",
  "图片、文件、网页里看来的，主人说了要记才记，加 --from '发票照片'。"
]

export const MAKE_NOTES = [
  '--name 两到四个字。',
  '--job 是它以后照着做的完整职责，也给用户看：第一句单独说管什么，20 字以内，句号结束，平时界面上只显示这一句；接着写清查什么或做什么、多久一次、交什么、有什么要求。主人说过的一样不漏，没说的不编；600 字以内，不写称呼。',
  '--voice 和 --never 是它一开始的规则，合起来三到五条大白话，不显示在卡上；--wake 是什么时候找它。',
  "看着归某个 Bot 管、其实是另一摊事的，加 --why other --bot '那个 Bot' --kind '哪类事'，让主人选。"
]
