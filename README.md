# Kopu

Windows 桌面软件：像聊天软件一样跟自己的几个 Bot 说话、派活。给不写代码的普通人用。

> English: Kopu is a Windows desktop app where you talk to your own AI bots as in a chat app. It is a modified version of [Orca](https://github.com/stablyai/orca) (MIT) and is not affiliated with or endorsed by its authors. The interface and most comments of ours are in Chinese. **The project is no longer actively developed.** Forks are welcome.

**这个项目已经停止主要开发，现在把完整源码公开。** 不保证回复问题或修复，欢迎自行修改和使用。

![对话和 Bot 资料](luma/docs/images/chat.png)

![在对话里新建 Bot](luma/docs/images/new-bot.png)

## 下载

[Kopu 0.1.2-test.23 安装程序](https://download.wuyun.app/lumako/Kopu-0.1.2-test.23-Setup.exe)（Windows 10/11 64 位，197 MB）。使用说明见 [给测试的人看的.txt](luma/docs/给测试的人看的.txt)。

SHA-256：`612be360591450c7c8ffa66d1a8cbe5610907085451acacdd8d5bdda4c9e637f`

## 能做什么

- 建几个分工不同的 Bot，各有职责、形象、记忆、规则和定时任务。在对话里说一声就能新建。
- 连接 ChatGPT、Antigravity、Claude Code、DeepSeek，或任意兼容的模型服务。对话中途可以换模型。
- 连接 Gmail、Notion、GitHub、腾讯文档等应用。
- 做出来的文件、表格和页面在软件里直接看。
- 数据都在自己电脑上，密钥由主进程保管。

## 与 Orca 的关系

Kopu 从 Orca 提交 `ba606e006741786f2423caa1f3f7cf9860e8a527`（2026-12-23）修改而来，Bot、记忆、定时、派活和模型接入的底子都来自 Orca。本仓库第一次提交是 Orca 原样的源码（只去掉了 `.github`），第二次提交是 Kopu 的改动，对比这两次提交就能看到全部差别。之后去掉了 Kopu 用不到的手机版、示例和 Orca 官网文件。Kopu 不是 Orca 官方产品，使用中的问题请不要反馈给 Orca。

| 部分 | 位置 |
| --- | --- |
| 界面 | `src/renderer/src/luma` |
| Bot、记忆、规则、定时、模型登录 | `src/main/luma`、`src/shared/luma`、`src/main/bots` |
| 操作前的确认 | `luma/guard` |
| 启动器、安装程序、打包 | `luma/distribution` |

代码里的 Luma、Lumako 是 Kopu 以前的名字。注释里的「主人」指使用软件的人。

## 编译

需要 Windows 10/11 64 位、Git、Node.js 24，以及约 10 GB 空间和 16 GB 内存。打包会用到仓库**旁边**的 `.build` 文件夹，所以请先建一个空文件夹再克隆进去：

```powershell
mkdir kopu-work; cd kopu-work
git clone -c core.longpaths=true https://github.com/wowowuyun-boop/kopu.git
cd kopu
npx pnpm@12.18.0 install --frozen-lockfile --ignore-scripts
node node_modules/electron/install.js
node config/scripts/workspace-package-build/build-workspace-packages.mjs
powershell -ExecutionPolicy Bypass -File luma/distribution/prepare.ps1
node luma/distribution/pack.cjs
```

不需要 Visual Studio：`--ignore-scripts` 跳过了 Orca 自带的原生编译，打包时改用 Zig。`prepare.ps1` 会下载 Node、Zig 和 DeepSeek Harness 并核对校验值。不想被打进包里的词（例如自己的邮箱）可以写进 `../.build/pack/owner-words.txt`，一行一个，包里出现就会停下。

安装程序和解压即用的 zip 在 `../.build/pack/dist/<提交>`。加 `--smoke` 会打成名字不同的「Kopu QA」。加 `--update-url=https://你的地址/` 才会带上自动更新，更新清单和安装程序由你自己放到那个地址。

如果要发布自己的版本，请换掉名字和图标，并把 `src/shared/luma/github.ts` 里的 `GITHUB_CLIENT_ID` 换成你自己的 GitHub OAuth 应用。

## 已知问题

- 安装程序没有代码签名，Windows 会提示未知发布者。
- 新建的 Bot 默认是「完全权限」：由模型自行判断并直接执行，只在使用付费工具和连接应用前确认。请先用不重要的文件试。
- 没有实测：Windows 10 真机，Claude、GitHub、腾讯文档、滴答清单、Canva 的真实账号登录，在 ChatGPT、Antigravity、Claude 真实账号之间中途切换，更新中途断电。
- 部分测试在改动前就不通过，主要在 `src/main/acp`、`src/main/mcp-servers` 和 `bot-tool-relay-fronts.test.ts`。
- 手机版源码（`mobile`）没有放进来，`tests` 里少数与手机配对的端到端测试因此跑不了。
- 主进程没有做过完整的类型检查（内存占用约 18 GB）。

## 许可证

MIT，见 [LICENSE](LICENSE)。Orca 版权归 Lovecast Inc. 所有。头像动画用到 [Bloub](luma/LICENSE-Bloub.txt)（MIT），开场动画用到 [Zan-cat](src/renderer/src/luma/opening/LICENSE-zan-cat.txt)（MIT），字体是 [Noto Sans SC](src/renderer/src/luma/assets/fonts/LICENSE-NotoSansSC.txt)（OFL）。各服务的名称和图标归各自所有者，只用来标明可以连接的服务。
