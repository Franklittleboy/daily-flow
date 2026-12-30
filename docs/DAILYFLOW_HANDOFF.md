# DailyFlow 综合维护交接

DailyFlow 是 Obsidian 的待办、日历、专注和习惯插件。主体框架已稳定。后续由**一个会话**跟进跨页面修补、体验调整、性能优化、必要的新功能、综合验证和按需发布。沿用现有工作树分工，无需为每个页面另开会话。

项目根目录为 `/Users/frank/Library/CloudStorage/OneDrive-个人/coding/codex/obsidian`。从根目录进入时，请读 **`.worktrees/release-polish/docs/DAILYFLOW_HANDOFF.md`**。根目录旧 `main` 有历史未提交修改，包括同名文档和预览脚本，保留原样，不在这里开发、暂存、提交或重置。

## 1. 接手时先确认现状

1. 读根目录及相关工作树的 `AGENTS.md`、本文、发布工作树的 [README](../README.md)、[更新日志](../CHANGELOG.md) 和 [最近的版本说明](../release-notes/)。完整历史查 Git 和版本说明。
2. 在根目录只读核对下列信息。分别看正式版、测试版、集成分支和功能分支，比较未发布提交及未提交文件。若远端不可用，明确标出未核实项。不要为同步基线直接拉取覆盖本地文件。
3. 比较本机插件版本及三个安装文件与发布版、最近预览的差异。预览沿用正式版本号，仅看版本号无法确认装的是哪份代码。
4. 用中文简报当前基线、在途改动和风险。已给具体需求就继续处理。仅要求接手时等下一条需求，咨询或讨论方案时先不改代码。

```bash
git worktree list --porcelain
for dir in . .worktrees/*; do
  [ -e "$dir/.git" ] || continue
  git -C "$dir" status --short --branch
  git -C "$dir" log -1 --oneline
done
git tag --sort=-version:refname | head -15
git ls-remote --symref origin HEAD refs/heads/main refs/heads/feature/release-polish
gh release view --repo Franklittleboy/daily-flow --json tagName,publishedAt,url
gh release list --repo Franklittleboy/daily-flow --exclude-drafts --limit 100 --json tagName,isPrerelease,publishedAt --jq '[.[] | select(.isPrerelease)] | max_by(.publishedAt)'
```

### 上次核对的状态

- 2026-12-27 发布基线为 [1.6.3](../release-notes/1.6.3.md)。从上一正式版 `1.6.2`（`2ffcde9`）合入习惯显示模式记忆和圆形修正 `161c085`、待办和日历选时 `381794f`、习惯提醒选时 `d007ee4`。五分支发布预览 `ca1c314` 通过 226 项自动化测试和 72 项验收检查。发布提交用 `git rev-parse '1.6.3^{commit}'` 查询，五个功能分支的同步状态按接手检查核实。
- 选时控件在 `src/time-picker.js`，由 `src/obsidian-plugin.js` 的日期选择器和 `src/habit-dialogs.js` 的习惯提醒共用，仍按 `HH:mm` 保存。浏览器模拟已验证跨中午、跨午夜、键盘取消和手机触摸。习惯模式在 `src/habit-page.js` 通过本机键 `daily-flow-habit-list-mode` 记忆，单日模式重开时回到今天。待实机复核桌面重启恢复和 iPhone、Android 滚动选时。
- 最近测试版 `1.4.1-beta.1` 早于正式版。[仓库首页](https://github.com/Franklittleboy/daily-flow) 位于远端 `main`，应用集成基线在 `feature/release-polish`。接手时核对[最新正式版](https://github.com/Franklittleboy/daily-flow/releases/latest)。
- Windows 小窗逻辑在 `src/desktop-focus-display.js`。切换阶段时前移，收到取消置顶事件时检查并恢复，复用计时刷新每 5 秒检查一次。自动化使用模拟窗口，仍需 Windows 实机边输入边切换浏览器和 Word，检查休息开始、结束和下一轮时的小窗位置、置顶与键盘焦点。
- 待实机复核的场景有手机右滑打卡与上滑统计、锁屏提醒、跨设备习惯记录冲突，以及新版微软登录和多台设备同时同步。早前 iPhone 提前提醒和勾选回传已实测。不要把浏览器或模拟服务验证写成真机通过。

## 2. 一个会话怎样处理一批需求

- 把用户提出的问题逐条列出，记录所在页面、预期行为和验收方式。后续补充并入同一清单，保留尚未解决的前项。修改前简述理解、工作树、实现和验证方法。明确的小改动直接完成，影响数据或交互且无法确认的细节集中询问。
- 默认参考滴答清单，优先遵循用户已确认的差异。截图注意 Retina 缩放，必要时取色和量尺寸。可只读查看滴答清单，不操作真实条目。沿用现有导航、组件和样式，不借修补重构框架或引入大型依赖。
- 新功能先找现有模块可以复用的入口、数据和交互。需要改变存储结构、授权方式或整体框架时，先说明影响并确认。跨页问题在各自工作树处理，明确共享逻辑由哪一处分支修改，统一在综合预览里验证。

例如，用户反馈「从任务页点习惯开始专注后名称不对」，先沿任务页入口、习惯菜单、计时记录查出名称丢失的位置。只在负责该逻辑的工作树修复，再从任务、习惯和日历三个入口验证，确认专注记录名称正确、打卡量不变。

下表中的目录相对 `.worktrees/`，源码和测试文件相对各工作树的 `src/`。

| 工作树与分支 | 主要职责和入口 | 保留的验收测试 |
| --- | --- | --- |
| `task-detail-popover` · `feature/task-detail-popover` | 清单、快速新增、详情、正文图片、子任务、拖动，见 `obsidian-plugin.js`、`task-drag.js` | `task-detail-popover.test.js` |
| `calendar-views` · `feature/calendar-views` | 周月视图、节假日、订阅和外部同步，见 `calendar-layout.js`、`holiday-labels.js`、`ical-subscriptions.js`、`google-calendar.js`、`outlook-reminders.js`、`feishu-calendar.js` | `calendar-views.test.js` |
| `focus-page` · `feature/focus-page` | 计时、统计、桌面小窗和提醒，见 `focus-timer-controller.js`、`focus-trend.js`、`desktop-focus-display.js`、`desktop-task-reminders.js` | `focus-page.test.js` |
| `habits` · `feature/habits` | 习惯、打卡、日志、统计和提醒，见 `habit-page.js`、`habit-dialogs.js`、`habit-icons.js`、`habits.js`、`habit-store.js` | `habits.test.js` |
| `mobile-layout` · `feature/mobile-layout` | iPhone 和 Android 布局、触摸、导航和手机习惯页，见 `obsidian-plugin.js`、`habit-mobile.js` 及工作树根目录的 `styles.css` | `mobile-layout.test.js` |
| `release-polish` · `feature/release-polish` | 集成、发布、文档、脚本和跨页验证 | `release-integration.test.js` |
| `preview-local` · `preview/local-obsidian` | 脚本生成，随预览重建。禁止在此长期开发或直接推送 | 验证全部分支 |

`src/obsidian-plugin.js`、`src/core.js`、`src/vault-store.js` 和 `styles.css` 涉及多个模块，只改相关部分。不要在功能分支之间互相合并或整文件覆盖。`main.js` 是受 Git 跟踪的构建产物，由 `scripts/build.mjs` 生成。遇到冲突先核对源文件，再重新构建并复验。

## 3. 按改动范围检查回归

| 改动区域 | 重点检查 |
| --- | --- |
| 任务 | 保留收集箱分组及按需显示的无日期组。今天只显示开始时间，非今天不显示时间，跨年显示年份。快速新增可清空日期，成功后恢复今天。保留拖动、自动保存、正文光标处粘图和本机图片尺寸记忆，移除引用要保护原附件。 |
| 日历 | 周视图横向、月视图纵向连续滚动，右键条目与空白格分开处理。手机保留两列周览、时间轴、小月历选周和滑动翻周。任务条合并同一任务排期当天的番茄，顶部按实际完成日汇总。保留农历、节气、休班标记和只读 ICS 缓存。仅首次初始化默认订阅中国节假日，尊重退订。 |
| 专注与提醒 | 番茄按完整倒计时结束日统计，时长按开始日计算并扣除暂停。保留自由、任务和习惯专注。Mac 菜单栏和 Windows 置顶小窗依赖 Obsidian。Windows 休息色为 `#0CCE9B`。定时待办提前 5 分钟提醒，Mac 全屏时提醒保持右上角小窗。 |
| 习惯 | 日期再次点击恢复七天。任务页与周月日历的显示开关独立。重置打卡保留日志，日历菜单按所点日期操作。各入口启动专注沿用 `habit:<id>` 和习惯名，不创建任务、不自动打卡。手机支持右滑分次打卡、可编辑完成寄语、上滑连续统计和年度热力图。 |
| 外部同步 | 保留 Google、Outlook、飞书和手机端独立授权。微软每台设备一次登录，自动创建或复用专用列表，只同步有日期与开始时间的待办。保护已有授权、日程、关联标识、去重和离线重试。桌面有相关关联待办且页面可见或提醒打开时，每 10 秒增量检查，手机不增加轮询。完成回传应刷新列表、详情和日历，关闭对应提醒且保留草稿、光标和选区。 |

## 4. 数据与验证

- 笔记库内 `DailyFlow/` 通过 Remotely Save 等工具同步。保护 `Tasks/`、`Focus/`、`Attachments/`、`Calendar/`、`Habits/` 和 `storage.json`。习惯定义在 `Habits/<id>.json`，每日记录在 `Habits/<id>/YYYY-MM-DD.json`。发现并发冲突时重新读取，避免覆盖。保留后台分批加载和无内容变化不重复写入。
- 未经明确授权，不迁移、改名、删除、重建或重置真实数据，不清除授权，不改真实第三方日程和提醒。使用临时库、样例数据和模拟服务。凭证不得进入日志、截图、普通同步文件、Git 或发布包，构建前检查私有客户端配置。
- 尽量先复现，再修复并补回归测试。每个受影响工作树分别执行以下命令。保留已有验收测试及名称。界面调整对比截图，触摸交互检查滚动、长按、键盘和安全区域。同步改动模拟多端并发、断网重试、重复创建和状态冲突。

```bash
NODE=/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node
"$NODE" --test src/*.test.js &&
"$NODE" --check src/obsidian-plugin.js &&
"$NODE" scripts/build.mjs &&
git diff --check
```

## 5. 本地试用和发布的边界

**日常修改**完成验证后汇报。用户要求本地提交时只提交本轮相关文件。未要求复制或推送时，不改真实安装、不推送、不打标签、不创建 Release。

**「复制到 Obsidian」「复制到本地」「让我看看效果」「综合预览」**允许将本轮已确认且验证通过的修改按工作树本地提交，随后做五分支完整预览。只有明确指定单分支时才单独预览。预览不改版本号。

1. 检查发布、五个功能和预览工作树。预览脚本会重置预览工作树，先确认没有需保留的修改。发现不属于本轮的未提交内容，先问用户如何处理。不得跳过检查、擅自暂存或丢弃。核对五分支均包含最新正式标签，保留各自未发布的工作。
2. 安装目录为 `/Users/frank/Library/CloudStorage/OneDrive-个人/5 others/ob/.obsidian/plugins/daily-flow/`。每次复制前后，核对笔记库 `DailyFlow/` 和插件配置（含 `data.json`）的文件清单、哈希、大小和修改时间。只更新 `main.js`、`manifest.json`、`styles.css`，逐一与构建产物比对。遇到异常先查原因，不回写真实数据。
3. **执行前先检查脚本。** 当前根目录脚本只含四个分支，会漏掉习惯。先对照发布分支的 `scripts/refresh-preview.mjs` 和 `scripts/preview-guard.mjs`。若仍过时，从**项目根目录**运行下方命令。它将已提交脚本放在根目录的临时子目录，保持脚本按父目录定位项目的行为。不要覆盖旧文件，也不要直接从发布工作树启动预览去创建嵌套工作树。
4. 仅当根目录脚本已与发布分支一致时，才从根目录直接用 `"$NODE" scripts/refresh-preview.mjs --copy --full`。发布前参数换成 `--release --copy`，只验证不复制用 `--release`。明确要求单分支时用 `--branch=feature/分支名 --copy --full`，默认基线为最新正式标签。
5. 综合预览核对输出的基线为本地 `feature/release-polish` 最新提交、五个分支全部在列，核对共享文件、验收测试、语法和构建。记录预览提交与复制后的比对结果。

```bash
# 在项目根目录执行。仅在用户已要求复制且完成复制前检查后运行。
(
  set -e
  NODE=/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node
  runner=$(mktemp -d .dailyflow-preview.XXXXXX)
  trap 'rm -f "$runner/refresh-preview.mjs" "$runner/preview-guard.mjs" && rmdir "$runner"' EXIT
  for file in refresh-preview.mjs preview-guard.mjs; do
    git show "feature/release-polish:scripts/$file" > "$runner/$file"
  done
  # 发布前把最后一行参数替换为 --release --copy
  "$NODE" "$runner/refresh-preview.mjs" --copy --full
)
```

**明确要求发布版本**时，执行完整流程。

1. 以上一正式版为起点，核对所有功能提交、期间测试版和未发布改动。按上节完成发布前预览，记录通过验证的预览提交，与最后确认的试用版本对比。若有额外功能差异，先查明原因。
2. 在发布工作树将验证过的 `preview/local-obsidian` 快进合入 `feature/release-polish`。更新 `manifest.json`、`package.json`、`versions.json`、`CHANGELOG.md`、中文 README、本文状态和 `release-notes/<版本>.md`。重新全测、语法检查和构建，确认应用代码与预览一致，按相同保护流程复制并核对最终安装。
3. 提交发布分支，推送分支和对应版本标签，创建 GitHub Release，上传上述三个附件。正式版设为最新，测试版标记 Pre-release 并保留当前正式版。核对远程提交、标签、说明和附件，实际下载附件并与构建及安装文件逐一比对。
4. 在发布工作树运行 `"$NODE" scripts/sync-feature-base.mjs --all --verify`，确认五分支分别验证通过。测试版追加 `--base=<实际测试版标签>`，避免脚本默认选中旧正式版。

**只更新 GitHub 首页**时，确认远端默认分支，基于其最新提交用独立临时工作树同步指定文档和图片，同时保持发布分支的文档一致。不推送旧本地 `main`。首页下载入口使用 `releases/latest`，保留 BRAT 和手动安装两种方案，不固定版本号。文档更新不触发插件发版。

## 6. 下一次交接

完成后按用户问题逐项说明改动、试用入口、自动化与模拟结果、实机已测及待测项。列出本地提交、是否复制、是否推送或发布。只更新上方状态和仍需跟进的事项，历史版本留在更新日志。跨会话未完成的工作按下表记录，完成后移除。

| 需求与复现步骤 | 工作树、提交或未提交文件 | 已验证结果 | 剩余问题和下一步 |
| --- | --- | --- | --- |
| 1.6.3 后台优化与 Windows 休息小窗频闪 | `release-polish` 共享存储、`task-detail-popover` 正文合并保存、`calendar-views` 同步触发、`habits` 增量统计、`focus-page` 防重复前移与重绘。当前未提交 | 临时综合构建 242 项测试，模拟窗口、浏览器缓存、跨设备冲突和 1 万至 5 万条内存压测通过 | 待 Windows 实机在 Obsidian 后台切换休息和下一轮，检查闪烁、置顶及键盘焦点。待手机实测切后台保存、真实 Remotely Save 多端同步 |
| 月度归集已开发，用户明确暂缓真实库启用 | `src/monthly-records.js`、`src/habit-store.js`、`scripts/compact-history.mjs` | 3,006 个模拟文件的独立副本归集为 533 个，重新加载后数据与统计一致 | 不随安装或发布开启。旧版不能读取月度文件，需全部设备更新并经用户另行确认 |

归集脚本只针对静止的离线备份。参数为备份内的 DailyFlow 目录，默认仅统计，附加 `--output` 和全新目录才生成副本。保留当月及上月的分文件记录，旧打卡补记以单日文件优先，删除标记继续参与外部日历核对。原始库与副本不能直接叠加同步。设备本机键 `daily-flow-monthly-focus` 默认关闭，新专注仍保持单文件。归集后的本机写入标识 `daily-flow-focus-writer` 不应跨设备复制。
