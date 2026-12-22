# DailyFlow Handoff

## Latest Preview Rule Override

This section overrides any older preview wording later in this file.

- Default combined previews use `scripts/refresh-preview.mjs --copy` from the project root, using the latest local release-polish commit and all five feature branches. Explicit single-branch previews use the latest published version tag plus the requested branch. Run `scripts/refresh-preview.mjs --branch=<current feature branch> --copy` for a quick Obsidian preview. Add `--full` when full tests are requested.
- Release polish: if Frank says `复制到 Obsidian 看整体效果`, `发布前预览`, or asks to publish, use `scripts/refresh-preview.mjs --release --copy` and keep the full validation flow.
- If any included worktree has uncommitted changes during an integration or release preview, stop and ask Frank whether to commit, stash, or leave those changes out.
- Release previews also require every included feature branch to contain the latest release tag and preserve its owned acceptance tests. Missing contracts or an unsynchronized base stop the preview before copying.

## Current Baseline

- Project: DailyFlow Obsidian plugin.
- 最新正式版和功能分支基线为 `1.6.1`。在发布工作树中使用 `scripts/sync-feature-base.mjs --all --verify` 同步五个功能分支。
- Do not push to GitHub or create a GitHub Release until Frank explicitly says the feature batch is finished.
- Local Obsidian plugin directory:
  `/Users/frank/Library/CloudStorage/OneDrive-个人/5 others/ob/.obsidian/plugins/daily-flow/`

## 1.6.1 正式版 · 2026-12-22

- 从 1.6.0（`d3929d3`）快进合入五分支发布预览 `73234a2`。保留上轮综合预览 `ce67510` 的改动，加上习惯菜单修复 `6a896ad`。发布预览通过 72 项分支验收检查、219 项自动化测试、语法检查和构建。
- 习惯 `0af63c3`、`6a896ad` 和专注 `c07a8fb` 共同接入番茄及正计时。桌面习惯详情、列表、打卡圆圈及任务和日历菜单经 `src/habit-page.js` 调用 `habitUI().startFocus`。专注使用 `habit:<id>` 标识，沿用 allocations 保存习惯名，不创建任务或自动打卡。
- 任务 `4b76616` 在「今日习惯」和右侧详情间联动。日历 `e549eb2` 将右键操作绑定至习惯条对应日期。移动端 `46093b9` 在 `src/habit-mobile.js` 处理滑动打卡、完成页、连续滚动和年度统计。
- 习惯定义可选字段 `motto` 保存自定义完成寄语，缺省显示「自律给我自由」。无需迁移现有习惯、任务、授权或配置。开始日期和图标选择器见 `src/habit-dialogs.js`。
- 隔离浏览器模拟验证桌面与手机菜单、专注保护、右滑及上滑、年度统计、日志保留和小屏布局。真实手机手势与多设备同步待实机复核。详见[版本说明](../release-notes/1.6.1.md)。
- 若根目录的旧预览脚本只包含四个功能分支，继续使用发布分支已提交的五分支脚本从根目录预览，不覆盖 main 的历史修改。

## 1.6.0 正式版 · 2026-12-21

- 从 `1.5.0`（`da253db`）合入五分支发布预览 `17b2c2e`。预览文件树与上次试用的 `1081685` 一致，保留 67 项分支验收检查，213 项自动化测试、语法检查和构建通过。
- 习惯分支 `c69ef1f`、`a08b887` 新增第四个页面、七天打卡、计量、心情日志、统计与本地提醒。界面入口见 `src/habit-page.js`、`src/habit-dialogs.js` 和 `src/habit-icons.js`，统计及提醒见 `src/habits.js`。任务列表与日历开关分别保存在本机。
- `src/habit-store.js` 在 `DailyFlow/Habits/<id>.json` 保存习惯，在 `DailyFlow/Habits/<id>/YYYY-MM-DD.json` 保存每日记录。同日写入前检查旧值，发现冲突时拒绝覆盖并重新读取。已有任务、专注、附件和授权文件无需迁移。
- 日历分支 `3bdc241` 在周视图全天区、月视图、展开列表和手机周览接入习惯条与打卡卡片。习惯不参与定时任务布局或外部日程同步。与习惯分支共同修改 `src/obsidian-plugin.js`、`styles.css`、`main.js`。
- 桌面及手机尺寸浏览器模拟覆盖日期选择、日志、两个显示开关、周月打卡、手动加量与编辑选区保护。手机后台提醒和真实多设备文件同步仍需实测。详见[版本说明](../release-notes/1.6.0.md)。
- 预览和同步脚本现已纳入 `feature/habits`。若旧 main 工作树中的脚本只列出四个功能分支，综合预览时须在根目录使用包含习惯分支的已提交脚本，保留 main 的未提交文件。

## 1.5.0 正式版 · 2026-12-19

- 在 `1.4.1-beta.1`（`b31da8f`）上合入四分支预览 `7814efa`，与试用版本 `64f3c71` 的文件树一致。包括自正式版 `1.3.0` 以来的微软待办同步、完成回传和桌面增量检查。
- 日历分支 `3324472`、`4729deb`、`9460c60` 将微软日历与任务授权合并为一次登录。入口为 `OutlookCalendar.connect()`，由 `OutlookReminders.enable()` 核对账号与专用列表，再启动同步。下方测试版的手动测试、找回、切换与加入步骤已取消。已有授权继续保存在本机。
- 桌面收到勾选时由 `renderAfterSync()` 局部刷新并保留草稿，桌面提醒只移除已完成项。专注分支 `ef50cb9` 补充弹窗回归测试。节假日默认订阅只在本机尚无订阅配置时生效。
- 任务分支 `27b51be`、`d8f562f` 增加跨年日期、桌面快速新增的日期与时间选择。成功创建后恢复今天，清单间分别保存草稿。
- 综合预览通过 52 项跨分支检查、198 项自动化测试、语法检查与构建。浏览器模拟覆盖桌面和手机尺寸，微软服务使用模拟响应。真实账号首次登录、三端并发和端到端延迟仍需实机复核。详见[版本说明](../release-notes/1.5.0.md)。

## 1.4.1-beta.1 测试版 · 2026-12-18

- 基于 `1.4.0-beta.1`（`7d6204a`），日历分支 `feature/calendar-views` 的 `c770248` 已通过四分支综合预览并快进到发布分支。共享入口为 `src/obsidian-plugin.js`，增量查询在 `src/outlook-reminders.js`，同步更新构建产物 `main.js`。
- Mac 和 Windows 仅在 DailyFlow 可见时检查微软待办增量，命中关联完成项后由原同步流程核实。查询进度只存内存，原有每分钟同步保留。移动端不注册 10 秒定时器。
- 回归测试见 `src/calendar-views.test.js` 和 `src/outlook-reminders.test.js`。综合预览 189 项通过。模拟中，微软在第 1 秒返回完成状态时，桌面等待从 59 秒缩短到 9 秒，手机新增增量请求为 0。实际端到端耗时和续航尚未实测。

## 1.4.0-beta.1 测试版 · 2026-12-18

- 正式版保留 `1.3.0`（`c43fe8a`），综合预览 `07af288` 已合入 `feature/release-polish`。
- 日历分支 `d1e39c9`、`e2f7f0e`、`ef45593` 增加 Outlook 任务授权测试、找回测试、勾选回传与多设备协同，移动端 `6737058` 增加按需任务授权。回归测试见 `src/outlook-reminders.test.js`。
- 升级不自动切换。先更新各设备或暂停旧版同步。仅首台设备确认提醒与回传后切换，其他设备用同一微软账号加入。不要代用户转换日程。真实 iPhone 测试项已验证提前提醒与勾选回传，三端同时使用仍待实测。
- 发布前在 Mac 独立 Obsidian 库加载测试版，使用模拟微软服务、内存凭据和模拟测试项时间，验证设置按钮、取消与确认切换、第二设备加入、防重复、完成回写及重新读取。另有 185 项自动化测试和三端并发模拟。未转换真实日程。

## 1.3.0 发布 · 2026-12-17

- 以 `1.2.1` 的 `155f140` 为基线，综合预览 `84098ea` 已合入 `feature/release-polish`。各分支共同修改 `src/obsidian-plugin.js` 和构建产物 `main.js`，日历、任务与移动端另共同修改 `styles.css`。
- `feature/calendar-views` 的 `3e3196a`、`7f64745` 增加本机只读 ICS 订阅、调休标记及周月连续滚动。回归测试见 `src/ical-subscriptions.test.js`、`src/calendar-views.test.js`。后续更新节气日期表时检查 `src/holiday-labels.js`，当前覆盖 2025 至 2027 年。
- `feature/mobile-layout` 的 `53cf4d6`、`25e054e` 适配手机订阅日程、角标、触摸滚动和底部导航。手机周览继续按周翻页。`feature/task-detail-popover` 的 `caefe1f` 在日期选择器显示调休。相关测试见 `src/mobile-layout.test.js` 和 `src/task-detail-popover.test.js`。
- `feature/focus-page` 的 `b0ffc6d` 更新 Mac 菜单栏小月历和 Windows 休息状态配色。相关测试见 `src/focus-page.test.js` 和 `src/desktop-focus-display.test.js`。
- 综合预览通过 163 项自动化测试、语法检查和构建。浏览器模拟覆盖跨年往返和手机触摸滚动，真实设备仍需检查触控板与触屏惯性。详见[版本说明](../release-notes/1.3.0.md)。

## 1.2.1 发布 · 2026-12-15

- 综合预览 `b1611bf` 合入 `feature/release-polish`。包含任务 `f916317` 和 `4ffb6be`、日历 `bb41378`、移动端 `e36a98a`、Mac 待办提醒 `140cf1d`，以及集成分支的后台加载和导航调整 `d10b1a8`。
- 跨分支共享文件为 `src/core.js`、`src/obsidian-plugin.js`、`styles.css` 和 `main.js`。主要回归测试见 `src/task-detail-popover.test.js`、`src/calendar-views.test.js`、`src/mobile-layout.test.js`、`src/desktop-task-reminders.test.js`、`src/release-integration.test.js` 和 `src/vault-store.test.js`。
- 图片大小按图片保存在本机，删除仅移除任务内的图片引用。日历任务条只汇总排期当日的番茄，每日统计保留当天实际完成的番茄。
- 综合预览通过 155 项自动化测试、语法检查和构建。更新时只替换 `main.js`、`manifest.json` 和 `styles.css`。详见[版本说明](../release-notes/1.2.1.md)。

## 1.2.0 发布 · 2026-12-14

- 综合预览 `d71a3d8` 合入 `feature/release-polish`。本次纳入日历 `8b48b71`、移动端 `8bf10e9`、专注 `4d5f8b3`，任务分支为 `8a0b0c9`。共享文件为 `src/obsidian-plugin.js`、`main.js` 和 `styles.css`。
- Outlook 连接区沿用移动端分支的共用设置代码，桌面和手机均只显示直接连接按钮。测试覆盖首次连接和已有配置。相关测试见 `src/mobile-layout.test.js`、`src/calendar-views.test.js` 和 `src/focus-page.test.js`。详见[版本说明](../release-notes/1.2.0.md)。

## 1.1.0 后的本地预览 · 2026-12-14

- `feature/focus-page` 本次提交移除独立 Tauri 桌面程序、通信模块、旧设置和专属依赖。Windows 专注小窗和 Mac 菜单栏继续由 Obsidian 插件管理。共享文件涉及 `src/core.js`、`src/obsidian-plugin.js`、`main.js` 和包配置。验证使用 `src/focus-page.test.js`、`src/desktop-focus-display.test.js` 和 `src/store.test.js`。全套测试使用 `node --test src/*.test.js`。
- `feature/mobile-layout` 的 `425c24f` 更新 `src/feishu-mobile.js` 和 `main.js`。微软设备授权接口返回的 `https://login.microsoft.com/device` 已加入精确匹配列表。测试见 `src/mobile-layout.test.js`。真实账号授权和 iPhone 日历写入待实机验证。

## 1.1.0 发布 · 2026-12-14

发布版合入四个功能分支，包含任务拖动、周月日历和番茄统计、手机 Outlook，以及 Windows 专注小窗位置修复。相关测试与共享文件见下面两节。详见[版本说明](../release-notes/1.1.0.md)。

## 手机周览与任务标题 · 2026-12-14

- 基于 `feature/release-polish` 的 `8a0b0c9`。日历与移动端共同改动 `src/obsidian-plugin.js`、`styles.css` 和构建产物 `main.js`。
- `feature/calendar-views` 本次提交新增两列周览和时间轴切换。布局保存在本机，点小月历的一行选周，横滑一次移动七天，长按后仍可拖动。测试见 `src/calendar-views.test.js`。
- `feature/mobile-layout` 的 `068722a` 隐藏手机 Outlook 自定义 ID，移除待办和月历日程的标题灰底，保留拖动卡片外阴影。测试见 `src/mobile-layout.test.js`。
- 触摸模拟覆盖选周、切换、横滑、拖动、跨月和周日起始。iOS 和 Android 仍需实机检查系统手势和主题样式。

## 长按拖动和番茄明细 · 2026-12-14

- 以 `feature/release-polish` 的 `73b1576` 为基线。任务、日历、专注共同改动 `src/obsidian-plugin.js` 和构建产物 `main.js`，四个分支均改动 `styles.css`。
- `feature/task-detail-popover` 的 `2c60eff` 与 `feature/calendar-views` 本次提交共用同一份 `src/task-drag.js`。触摸长按 380 ms 后复制整行并跟随触点，提前滑动则取消。测试见 `src/task-detail-popover.test.js`。
- `feature/calendar-views` 在本次提交的 `src/calendar-layout.js` 按开始日合并自由专注，按关联待办状态配色。周视图把次数放在全天区，点击次数可查看明细。测试见 `src/calendar-views.test.js`。
- `feature/focus-page` 的 `ed49ade` 在 `src/core.js` 按本地开始日整理专注明细，小月历悬停与展开视图共用。完整番茄仍按结束日统计。测试见 `src/focus-page.test.js`。
- `feature/mobile-layout` 的 `07cbf39` 负责拖动卡片边距、窄格次数与放大统计的导航留白。测试见 `src/mobile-layout.test.js`。iOS、Android 仍需实测长按与滚动。

## 1.0.2 后的本地综合预览 · 2026-12-14

- 基线为 `73b1576`。任务和日历共用 `src/task-drag.js`，两个分支都带有相同的鼠标和长按处理。任务、日历和移动端共同修改 `src/obsidian-plugin.js`、`styles.css`，四个分支均构建 `main.js`。综合预览使用四个分支。
- `feature/task-detail-popover` 在 `src/core.js` 保存手动顺序。最近七天按日期分组。跨到具体日期保留时间，组内拖动只排序。检查事项支持换行和排序。测试见 `src/task-detail-popover.test.js` 和 `src/vault-store.test.js`。
- `feature/calendar-views` 在 `src/calendar-layout.js` 计算重叠时间块和 15 分钟落点。月视图保留时间，周视图全天区清除时间。周月加入专注记录并保留番茄数。`src/google-calendar.js` 提供 Outlook 默认客户端。测试见 `src/calendar-views.test.js`、`src/layout-and-add.test.js`、`src/outlook-calendar.test.js`。
- `feature/mobile-layout` 的 `src/feishu-mobile.js` 复用设备授权和本机加密，手机 Outlook 用微软设备码登录。应用注册需要允许公共客户端流和日历读写委托权限。测试见 `src/mobile-layout.test.js`。微软登录、真实日程与通知及 iOS 和 Android 手势待实机确认。
- `feature/focus-page` 在 `src/desktop-focus-display.js` 复用已打开的 Windows 专注小窗。测试见 `src/desktop-focus-display.test.js`，Windows 多显示器移动待实测。

## 1.0.2 手机端新增和飞书同步修复 · 2026-12-13

- `feature/mobile-layout` 的 `c4049be` 在 `src/obsidian-plugin.js`、`styles.css` 和构建产物 `main.js` 中调整手机端新增入口。任务页默认今天，日历默认明天。展开某天的日程后使用所选日期，收起或翻月后恢复默认。
- 测试见 `src/mobile-layout.test.js`。在 Chromium 模拟手机上验证了滚动、日期选择、保存、正文和检查事项。iPhone 和 Android 仍需实机检查软键盘与 Obsidian 底栏避让。
- `feature/calendar-views` 的 `ce3bbd6` 在 `src/feishu-calendar.js`、`src/feishu-links.js` 和构建产物 `main.js` 中修复飞书日程被删除后的同步及跨设备更新。测试见 `src/feishu-calendar.test.js` 和 `src/feishu-mobile.test.js`。真实飞书账号仍需复测。

## 1.0.1 手机端飞书同步

- `feature/calendar-views` 的 `6131783` 增加手机设备授权和加密日程对应文件。测试见 `src/feishu-mobile.test.js`、`src/feishu-calendar.test.js`、`src/calendar-views.test.js`。共享改动涉及 `src/obsidian-plugin.js`、`src/google-calendar.js` 及构建产物 `main.js`。
- `feature/mobile-layout` 的 `c0b5489` 调整 `styles.css` 的窄屏设置和授权按钮，测试见 `src/mobile-layout.test.js`。综合预览为 `4edffb9`。
- 使用同一飞书自建应用和团队账号，分别在各设备授权。凭证只在设备端保存。同步整个 `DailyFlow/`，包括 `Calendar/Feishu/`。先在原电脑加载新版并同步，再连接手机。
- 设备授权、令牌续期和跨设备日程更新使用模拟响应验证。仍需确认真实团队账号授权、手机回到前台、跨设备同步和锁屏通知。详见[发布说明](../release-notes/1.0.1.md)。

## 1.0.0 Changes

- `feature/calendar-views` adds Feishu primary calendar sync on Windows and macOS. In Feishu, grant user scopes `calendar:calendar:read`, `calendar:calendar.event:create`, `calendar:calendar.event:update`, `calendar:calendar.event:delete` and `offline_access`. Register `http://127.0.0.1:47653/callback` and publish the app version. Enter App ID and App Secret in DailyFlow settings on each desktop, then sign in through the browser.
- Feishu S256 login uses the v2 JSON code exchange to address error 20049. Refresh uses v3, which accepts both v2 and v3 refresh tokens.
- Optional iPhone setup under Apple 日历同步 requests `calendar:settings.caldav:create` on first use. Publish the additional user scope in Feishu before generating credentials. The plugin verifies the same primary calendar during consent and only displays the CalDAV password in the current dialog.
- See the [1.0.0 release notes](../release-notes/1.0.0.md) for setup. Timed tasks use a five-minute reminder. Event IDs are local to each primary calendar. Feishu team sign-in was confirmed on macOS. Tests use a loopback callback and simulated API responses. Windows sign-in, live CalDAV generation and iPhone notifications still need device verification.

## 0.10.1 Changes

See the [0.10.1 release notes](../release-notes/0.10.1.md) for the daily and weekly focus chart, history navigation, zoom, and expanded view. macOS Obsidian verified dragging, zoom buttons, and expanding and collapsing with the selected range preserved. Touch gestures were tested in Chromium. iPhone and Windows device testing remains pending.

## 0.10.0 Changes

See the [0.10.0 release notes](../release-notes/0.10.0.md) for vault storage, readable filenames, calendar counts, and the seven-day focus overview. Existing single-file data requires separate conversion. macOS Obsidian verified the renamed records, the default monthly overview, and switching to history. Windows, iPhone, and multi-device sync still need verification.

## 0.9.6 Changes

See [the 0.9.6 release notes](../release-notes/0.9.6.md) for task time autosave and the list date entry point. Verified in macOS Obsidian that the picker keeps focus during time edits, updates the task detail, preserves the calendar event key, and opens from both today's and overdue date labels. Native time controls on Windows and iPhone still need device verification.

## 0.9.5 Changes

See [the 0.9.5 release notes](../release-notes/0.9.5.md) for persistent desktop task reminders and Google Calendar request fixes. macOS Obsidian verified showing a reminder, opening the task, completing it from the checkbox, saving its status, and dismissing a reminder without completing the task. Windows desktop reminder behavior and live Google Calendar writes still need verification.

## 0.9.4 Changes

See [the 0.9.4 release notes](../release-notes/0.9.4.md) for Outlook primary calendar sync and independent provider switches. Automated tests cover the localhost authorization callback and simulated calendar writes. Live Microsoft authorization, Windows sync, and iPhone lock-screen notifications still need verification.

## 0.9.3 Changes

See [the 0.9.3 release notes](../release-notes/0.9.3.md) for task times and Google primary calendar sync. The authorization callback and event writes were verified with simulated responses. Live Google authorization on Windows and iPhone lock-screen notifications remain to be verified.

Personal preview builds can use `DAILYFLOW_GOOGLE_CLIENT_JSON=<absolute path to Google desktop client JSON>` when running `scripts/refresh-preview.mjs --full --copy`. This bundles the client configuration for direct desktop sign-in. Keep the source JSON and the personalized `main.js` out of Git, and rebuild the preview worktree without that variable after copying.

## 0.9.2 Changes

See [the 0.9.2 release notes](../release-notes/0.9.2.md) for date shortcuts, collapsible mobile navigation, and the mobile day agenda.

## 0.9.1 Changes

See [the 0.9.1 release notes](../release-notes/0.9.1.md) for the mobile pages and the borderless inline task editor.

## 0.9.0 Changes

See [the 0.9.0 release notes](../release-notes/0.9.0.md) for the macOS menu bar, in-place task focus, checklist deletion, and calendar and popup fixes.

- `feature/focus-page` added the macOS menu bar pages in `ff56238`. Its acceptance tests are in `src/focus-page.test.js`.
- `feature/task-detail-popover` fixed the five task and calendar interactions in `32155f9`. Its acceptance tests are in `src/task-detail-popover.test.js`.
- The two branches shared `src/obsidian-plugin.js` and the generated `main.js`. The integrated plugin uses both changes.

## 0.8.1 Changes

See [the 0.8.1 release notes](../release-notes/0.8.1.md) for task sidebar, inline autosave, and shared description and checklist editing.

The included task branch is `feature/task-detail-popover` at `543d73a`. It updates `src/obsidian-plugin.js`, `src/core.js`, and `styles.css`. Its acceptance tests are in `src/task-detail-popover.test.js`.

## 0.8.0 Changes

See [the 0.8.0 release notes](../release-notes/0.8.0.md) for the desktop UI changes and Windows break flow.

## Historical Draft State

The `0.5.0` release candidate included:

- Navigation uses the narrow right icon rail from the latest task-detail polish.
- Focus page was redesigned toward the TickTick pomodoro page:
  - title `番茄专注`
  - tabs `番茄计时` and `正计时`
  - large central circular timer
  - blue start button
  - right-side overview cards
  - focus history section
- Calendar task bars use status color:
  - incomplete tasks: deeper blue
  - completed tasks: lighter blue-gray
- Calendar views branch update:
  - incomplete month/week task bars now use an explicit TickTick-like blue todo state
  - month/week task rows are more compact for dense daily schedules
  - month cells show up to 6 tasks before the `+N` overflow marker
  - calendar top spacing and right sidebar width are reduced to leave more room for month/week grids
  - month day cells show a faint Chinese lunar date next to the solar day number when supported by the runtime
  - month weekday headers use a fixed thin grid row, and calendar task buttons override Obsidian's default button height for denser TickTick-like rows
  - calendar task text is left-aligned, and the month grid stretches to fill available vertical space to reduce bottom whitespace
  - week view now follows the TickTick-like structure: week-number/day header, all-day task area, draggable horizontal divider, and an 8 AM based time grid
  - week view keeps the all-day task area fixed while only the time grid scrolls; the time grid covers 0-24 and defaults to 8 AM
- Month/week task detail popover exists with completion toggle and date picker.
- Task detail popover branch update:
  - the latest `feature/task-detail-popover` task sidebar and detail editor are merged into `feature/release-polish`
  - new task and existing-task cards use compact DailyFlow floating cards instead of Obsidian's default modal
  - title, note, date, completion state, subtasks, local attachment records, and task actions are available from the card
  - start-focus binding and conversion to a note-style detail view are exposed from the task action flow
  - task-list pages can open an existing task in a right-side detail panel while calendar pages keep the floating detail card
  - the task list/detail split is draggable and persisted in settings
  - the task body uses a CodeMirror Markdown editor with a DailyFlow slash menu for todos, lists, dividers, and strikethrough
  - image attachments can render preview images and open in an in-plugin zoomable preview
- Combined local preview workflow exists for merging feature branches into `.worktrees/preview-local`, testing, building, and optionally copying to Obsidian.

## Parallel Worktrees

Use these isolated worktrees for new sessions:

| Area | Branch | Path |
| --- | --- | --- |
| Focus page | `feature/focus-page` | `.worktrees/focus-page` |
| Calendar views | `feature/calendar-views` | `.worktrees/calendar-views` |
| Task detail popover | `feature/task-detail-popover` | `.worktrees/task-detail-popover` |
| Mobile layout | `feature/mobile-layout` | `.worktrees/mobile-layout` |
| Habits | `feature/habits` | `.worktrees/habits` |
| Release polish | `feature/release-polish` | `.worktrees/release-polish` |

Each feature session should work only in its assigned worktree.

## Multi-Session Integration Contracts

Each normal feature branch owns one acceptance test file:

| Branch | Acceptance test |
| --- | --- |
| `feature/focus-page` | `src/focus-page.test.js` |
| `feature/calendar-views` | `src/calendar-views.test.js` |
| `feature/task-detail-popover` | `src/task-detail-popover.test.js` |
| `feature/mobile-layout` | `src/mobile-layout.test.js` |
| `feature/habits` | `src/habits.test.js` |

`feature/release-polish` owns `src/release-integration.test.js` for behavior that must survive the final combination.

Normal feature sessions do not merge sibling feature branches and do not resolve cross-feature overlap by choosing a whole file. When handing a feature to release-polish, record:

```text
Branch: feature/focus-page
Commit: <latest commit>
Acceptance test: src/focus-page.test.js
Shared production files: src/obsidian-plugin.js, styles.css
```

After publishing a version and before starting the next feature cycle, synchronize all normal feature branches:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/sync-feature-base.mjs --all --verify
```

The release preview prints exact branch commits, verifies the acceptance-test union, and reports production files changed by multiple feature branches. A missing contract, old feature base, dirty included worktree, failed test, syntax error, or failed build stops the run before Obsidian is overwritten.

If the tested integrated result must be pushed to GitHub, first incorporate `preview/local-obsidian` into `feature/release-polish`, verify that branch again, and push `feature/release-polish`. Do not push the disposable preview branch.

## Combined Local Preview

When Frank wants to copy the plugin into Obsidian and see the latest work from multiple feature sessions together, do not copy from a single feature worktree.

Use the generated preview worktree instead:

- Preview branch: `preview/local-obsidian`
- Preview path: `.worktrees/preview-local`
- Included feature branches by default:
  - `feature/focus-page`
  - `feature/calendar-views`
  - `feature/task-detail-popover`
  - `feature/mobile-layout`
  - `feature/habits`

Before refreshing the combined preview, each included feature worktree must have its changes committed locally. The preview script intentionally refuses to include dirty worktrees, because uncommitted edits are easy to lose, conflict, or accidentally mix into another feature.

Refresh, test, build, and copy the combined preview into Obsidian:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/refresh-preview.mjs --copy
```

Refresh, test, and build without copying to Obsidian:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/refresh-preview.mjs
```

To preview only selected branches:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/refresh-preview.mjs --branches=feature/focus-page,feature/calendar-views --copy
```

The script resets only `.worktrees/preview-local`, then merges the selected feature branches into that generated preview worktree. Do not do feature development inside `.worktrees/preview-local`.

## Verification Commands

Run these from the active worktree:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/*.test.js
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --check src/obsidian-plugin.js
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/build.mjs
```

To copy a tested single-worktree build into Obsidian for manual review:

```bash
cp manifest.json main.js styles.css '/Users/frank/Library/CloudStorage/OneDrive-个人/5 others/ob/.obsidian/plugins/daily-flow/'
```

Prefer the combined local preview workflow above when Frank wants to see multiple feature branches together. Copying to the Obsidian directory may require elevated filesystem permission in Codex.

## New Session Prompt Template

Use this as the first message in a new Codex session:

```text
请先阅读 /Users/frank/Library/CloudStorage/OneDrive-个人/coding/codex/obsidian/docs/DAILYFLOW_HANDOFF.md。
本次只处理 [替换成功能名称]，工作目录使用 [替换成对应 worktree 路径]。
不要提交 GitHub，不要创建 Release，不要打 tag，除非我明确授权。
普通功能分支复制到 Obsidian 默认走最轻量预览；release-polish 复制、发布前预览或准备发布时，使用 scripts/refresh-preview.mjs --release --copy 并完整验证。
```

## Feature Scope Guide

- Focus page:
  Status 2026-06-13: ready for local review in `.worktrees/focus-page`. Focus task binding is now visible/selectable from the pomodoro page, and paused time is excluded from saved focus-session duration.
  Improve the TickTick-like pomodoro page, timer controls, focus history, overview cards, and focus task binding.
- Calendar views:
  Improve month/week layout, colors, spacing, direct creation, and task display density.
- Task detail popover:
  Status: implemented in `feature/task-detail-popover`.
  Improved the TickTick-like new task card and task detail views with title/note editing, date picker, completion state, subtasks, local attachment records, image attachment previews, a three-dot action menu, start-focus binding, and conversion to a note-style detail view. Existing tasks now open in a right-side detail panel on task-list pages and in a matching floating detail card on calendar pages, with overdue dates, description text, checklist rows, attachments, and footer tools aligned to the TickTick-style reference. Latest polish stores uploaded image attachments with previewable data, removes excess input boxes/dividers from the detail panel, keeps the list selector at the bottom, widens the task list so rows are complete by default, adds a persisted draggable task/detail split, removes remaining detail panel borders, and opens image attachments in an in-plugin zoomable preview. Remaining follow-up: design and implement the special option that creates a real `.md` note file from a task.
- Mobile layout:
  Make DailyFlow usable on Obsidian mobile, including navigation, task lists, calendar, and focus page.
- Release polish:
  Status 2026-12-07: `0.7.0` packages the integrated calendar, focus, task detail, and mobile code from `92dd555`. Release assets are the three Obsidian plugin files only; the desktop companion installer is not included.
  Status 2026-06-18: the verified integrated tree was fast-forwarded into `feature/release-polish` at `9dcbc6e` and pushed to GitHub. The guarded release preview recorded exact branch tips, verified all four feature contracts, reported shared production files, passed 47 tests plus syntax/build checks, and copied matching artifacts to Obsidian. No tag was moved and no new GitHub Release was created.
  Status 2026-06-17: published `0.5.0` from `.worktrees/release-polish` to GitHub after the full release preview passed and copied to Obsidian. The release includes the latest `feature/task-detail-popover` task sidebar and Markdown detail editor, preserves the release preview workflow, and updates `CHANGELOG.md`, `release-notes/0.5.0.md`, `manifest.json`, `package.json`, and `versions.json`.
  GitHub Release: `0.5.0`.

## Rules For Feature Sessions

- Keep changes scoped to the assigned feature.
- Do not edit unrelated behavior.
- Do not push to GitHub.
- Do not create tags.
- If the local Obsidian plugin directory is updated, mention that in the final response.
- If a feature branch is ready, leave it committed locally on its branch and report the commit hash.
