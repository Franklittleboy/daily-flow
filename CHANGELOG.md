# Changelog

## 1.7.2 - 2026-12-30

- 多设备离线打卡按新增量合并，重复同步去重。重置、手动改量、跳过和未完成按操作时间生效，后续新增继续累加。
- 分开合并日志、心情和进度，修复连续点击和同步刷新期间可能漏记的问题。拒绝把零和负数作为新增量。
- 保留按设备、按月的存储方式。请同步升级各台设备，详见[版本说明](release-notes/1.7.2.md)。

## 1.7.1 - 2026-12-30

- 新专注和打卡直接按设备、按月保存，减少零碎文件。保留旧版记录，打卡补记和重置按习惯、日期合并，内容未变时避免重复刷新。
- 已删除待办的标记在后台分批归集。先保留同步时间，再回读校验月度文件和源标记。离线工具新增显式全量导出选项。
- 多设备用户请同步升级。1.7.0 无法显示新版写入的打卡，详见[版本说明](release-notes/1.7.1.md)。

## 1.7.0 - 2026-12-30

- 合并连续输入的正文保存，增加本机草稿恢复。若其他设备已经修改同一段正文，保留冲突副本。
- 编辑待办时复用未改动的历史记录，减少重复解析和索引重建。启动时按文件头内容复用本机缓存，打卡时只更新相关习惯的统计。
- 减少正文、排序和显示设置引起的外部日历同步检查，保留排期变更、定期同步和 Outlook 完成回传。
- 改善 Windows 专注小窗在后台切换休息时的闪烁，过滤重复置顶通知和延迟画面。
- 支持读取月度记录。升级后仍按原格式保存，默认不归集历史文件。详见[版本说明](release-notes/1.7.0.md)。

## 1.6.3 - 2026-12-27

- 待办、日历和习惯提醒统一使用 24 小时滚轮。小时和分钟可以分别循环滚动，电脑上也能直接输入时间。
- 习惯页在本机记住单日或最近七天模式，重启后按当天日期恢复。修正习惯列表和打卡月历中部分按钮显示为圆角方块的问题。详见[版本说明](release-notes/1.6.3.md)。

## 1.6.2 - 2026-12-24

- 修复 Windows 专注小窗意外失去置顶后，进入休息或下一轮专注仍可能被普通窗口遮挡的问题。切换阶段时将小窗移到前方，收到置顶取消通知时立即检查，并每 5 秒检查一次。保留小窗位置和手动关闭行为。详见[版本说明](release-notes/1.6.2.md)。

## 1.6.1 - 2026-12-22

- 在习惯详情和任务页的习惯详情右上角增加「开始专注」。习惯列表、打卡圆圈和周月日历的习惯菜单也能启动番茄或正计时。专注记录保留习惯名称，打卡由用户手动完成。
- 任务页新增可折叠的「今日习惯」分组和右侧详情。日历右键菜单支持按所选日期记录日志、跳过、标记未完成或重置打卡，重置保留日志。
- 手机端支持右滑打卡、分次进度、完成寄语和上滑查看统计、月历及日志。「打卡数据 → 更多」可按年查看热力图。
- 改进添加和编辑习惯的图标选择器，点击开始日期框任意位置即可打开月历。详见[使用与升级说明](release-notes/1.6.1.md)。

## 1.6.0 - 2026-12-21

- 新增「习惯」页，支持单次打卡、分次计量、自定义频率、分组排序、提醒和归档。点击已选日期可切换到七天记录，支持补卡、跳过和重置。
- 习惯详情提供打卡月历、完成率、当前和最长连续天数、每日完成量及心情日志。
- 支持在收集箱、今天、最近7天和周、月日历中打卡。任务列表和日历的显示可单独开关。
- 习惯和每日记录独立保存在 `DailyFlow/Habits/`，可随笔记库同步。已有待办、专注和账号授权沿用原有存储方式。详见[使用与升级说明](release-notes/1.6.0.md)。

## 1.5.0 - 2026-12-19

- Outlook 提醒事项正式上线。每台设备登录一次微软账号，自动创建或复用 DailyFlow 待办列表，无需发送测试提醒、检查回传或手动加入。定时待办提前 5 分钟提醒，支持双向同步完成状态。
- 支持在 iPhone「提醒事项」或苹果日历里勾选完成。电脑端自动更新已打开的任务列表、详情和日历，移除对应的桌面提醒，保留正在编辑的草稿。手机端维持原有查询频率。
- 桌面快速新增框可选择日期和时间，也可清除日期。创建成功后恢复「今天」。跨年待办在列表与详情中显示年份。
- 首次初始化订阅时默认开启中国节假日与调休日历，保留已有订阅及退订选择。详见[升级及使用说明](release-notes/1.5.0.md)。

## 1.4.1-beta.1 - 2026-12-18

- 加快从 iPhone 自带「提醒事项」或「日历」勾选后回传到电脑的速度。Mac 和 Windows 在 DailyFlow 页面可见、有已关联待办时，每 10 秒增量检查一次，切回窗口时也会检查。
- 仅在检测到关联待办完成后提前同步。编辑任务时暂缓处理，断网、限流或增量查询失败时保留原有每分钟同步。增量查询进度只保存在内存中。
- iPhone 和 Android 不增加定时查询，保留原有同步频率与回到前台时同步的行为。

## 1.4.0-beta.1 - 2026-12-18

- Outlook 新增可选的 iPhone 日历可勾选待办模式。只同步有日期和开始时间的待办，保留提前 5 分钟提醒，支持双向同步完成状态。
- 切换前可授权测试、找回测试项和检查勾选回传。确认新待办及提醒设置后才移除对应日程，升级时默认保留原模式。
- 其他设备可以独立授权并加入已有同步。通过共享标识和并发检查减少重复创建，支持网络异常后重试。切换前请升级所有参与 Outlook 同步的设备。

## 1.3.0 - 2026-12-17

- 桌面周视图支持左右连续滚动，按天对齐并保留时间轴位置。电脑和手机月视图可上下连续滚动，跨月、跨年查看日程。
- 新增中国节假日与调休订阅。周月日历、任务日期选择器和 Mac 菜单栏小月历显示「休」「班」角标，日历还可显示节日和节气。
- 可通过 HTTPS 或 webcal 地址订阅公开 ICS 日历。支持全天和定时日程、本机只读缓存、自动更新、手动刷新和退订。
- Windows 专注小窗的休息状态文字、倒计时和进度环统一使用绿色 `#0CCE9B`。详见[版本说明](release-notes/1.3.0.md)。

## 1.2.1 - 2026-12-15

- 收集箱按已过期、今天、明天、最近 7 天、更远和已完成分组。有未安排日期的待办时，在已完成前显示「无日期」。今天的定时待办显示开始时间。
- 支持在待办正文的光标位置粘贴图片，并通过图片菜单复制、切换大小、另存为或删除引用。每张图片的显示大小保存在本机。
- 桌面周、月视图支持右键编辑待办或在空白日期和时间格新建待办。排期当天完成的番茄数显示在任务条上，每日统计仍按实际专注日期计算。
- 收窄桌面右侧导航，调整手机端任务行和日历番茄标记。Mac 全屏时的待办提醒使用右上角小窗。
- 启动时在后台分批读取数据，减少插件启动阻塞。正文没有实际变化时跳过重复写入，减少额外的文件同步。详见[版本说明](release-notes/1.2.1.md)。

## 1.2.0 - 2026-12-14

- 手机周视图新增两列周览，可点小月历选周、左右滑动翻周，或切换到时间轴。本机会记住上次使用的布局。
- 手机和桌面端都移除了 Outlook「自定义 ID」入口。修复手机端误拦微软设备登录网址的问题。
- 去掉手机待办和月历日程标题的灰底，保留拖动卡片的外阴影。
- 移除独立桌面程序的试验代码，保留 Windows 专注小窗和 Mac 菜单栏。详见[版本说明](release-notes/1.2.0.md)。

## 1.1.0 - 2026-12-14

- 支持拖动待办和检查事项排序，以及在周视图、月视图跨日期拖动。手机长按后整行轻微放大并随手指移动。检查事项支持换行。
- 周、月视图按待办状态使用蓝色或浅蓝色，显示关联待办的专注记录和每日番茄数。自由专注每天合并为一条计数。
- 番茄统计支持悬停预览当天明细和展开月历。手机展开后按日期显示专注记录。
- Outlook 配置内置客户端 ID，新增手机设备代码授权和主日历同步。
- Windows 专注小窗在专注、休息和继续计时时保留已移动的位置。详见[版本说明](release-notes/1.1.0.md)。

## 1.0.2 - 2026-12-13

- 手机端任务和日历页固定右下角「＋」。任务页默认今天，日历页默认明天，展开某天的日程后默认所选日期。
- 手机端新增待办使用键盘上方的底部面板，可直接调整日期和时间，或展开正文及检查事项。
- 修复飞书日程已删除后同步报错 193003 的情况。仍需同步的待办会重新创建日程，手机和电脑可识别更新后的日程。详见[版本说明](release-notes/1.0.2.md)。

## 1.0.1 - 2026-12-13

- 手机端新增飞书主日历登录、同步开关和「立即同步」。在飞书授权后切回 Obsidian，带开始时间的待办可直接写入飞书，提前 5 分钟提醒。
- 手机端在本机加密保存应用凭证和刷新令牌，重新打开插件或返回前台时会尝试同步。
- 手机和电脑通过库内的加密文件识别同一条飞书日程，减少跨设备改期、完成待办时的重复日程。详见[配置与升级说明](release-notes/1.0.1.md)。

## 1.0.0 - 2026-12-13

- Windows 和 macOS 支持在 DailyFlow 设置中登录飞书，独立启用飞书、Google 和 Outlook 主日历同步。
- 带时间的待办会写入飞书主日历，提前 5 分钟提醒。改期时更新日程，完成、删除或清除时间后移除对应日程。
- 兼容飞书登录时的 PKCE 校验，修复授权错误 20049。
- 在「Apple 日历同步」中生成 iPhone 所需的 CalDAV 配置，分别复制服务器地址、用户名和密码。详见[配置与升级说明](release-notes/1.0.0.md)。

## 0.10.1 - 2026-12-12

- 专注概览新增「专注趋势」，按日或按完整周显示专注时长及平均值。
- 柱状图支持左右拖动、双指缩放和加减按钮。日趋势可以查看 7、14、30 天，周趋势可以查看 4、8、12 周。
- 支持在 DailyFlow 内展开趋势图，保留页面导航，收起后继续查看同一日期范围。

## 0.10.0 - 2026-12-12

- **升级前请备份。** 本版使用库内的 `DailyFlow/` 文件夹，插件不会自动转换旧版 `data.json` 中的待办和专注记录。详见[升级说明](release-notes/0.10.0.md)。
- 待办、专注记录和附件分文件保存，按本地日期、时间和标题或原名命名。设置中可以切换数据文件夹的显示状态。
- 周视图和月视图显示每日完成的番茄数，适配移动端。专注概览默认显示番茄统计月历，可切回专注记录。下排两张卡片显示近 7 天的番茄数和专注时长。
- 检测到同一文件被并发修改时保留冲突副本。待办文件尚未同步到本机时，保留对应的 Google 和 Outlook 日程。

## 0.9.6 - 2026-12-12

- 待办日期面板的开始和结束时间使用与面板一致的字体。选定有效时间后自动保存，已设日期的待办可在同一面板继续编辑另一项时间。
- 点击任务列表右侧的「今天」「过期 N 天」或具体日期，可直接打开日期时间面板。

## 0.9.5 - 2026-12-12

- Obsidian 在 Windows 或 macOS 上运行时，带开始时间的待办会在开始前 5 分钟于屏幕右上角弹出提醒。
- 提醒持续显示。勾选复选框会在 DailyFlow 中完成待办并移除对应提醒。点击标题可打开待办，点击右上角 × 可关闭提醒并保留待办状态。
- Google 日历同步使用可写的日期字段。只填写开始时间时同步为 1 分钟的日程。若收到 400，设置页显示 Google 返回的具体原因。

## 0.9.4 - 2026-12-12

- Windows 和 macOS 新增 Outlook 主日历同步。带开始时间的待办会写入所连接的 Outlook 账号主日历，并在开始前 5 分钟提醒。
- 在 DailyFlow 设置中保存 Microsoft Entra 应用程序（客户端）ID 后，可点击「连接 Outlook 日历」并在系统浏览器授权。
- Google 和 Outlook 可以同时启用，各自提供同步开关。暂停同步期间，已经写入的日程仍按原设置提醒。

## 0.9.3 - 2026-12-12

- 待办日期选择器支持开始时间和可选的结束时间。
- Windows 和 macOS 版可通过浏览器授权，将带时间的待办写入所选 Google 账号的现有主日历，并在开始前 5 分钟提醒。改期时更新日程，完成或删除时移除对应日程。
- 首次连接需要在插件设置中导入启用了 Google Calendar API 的桌面 OAuth 客户端配置。

## 0.9.2 - 2026-12-11

- 日期选择器新增今天、明天、7 天后和下个月同一天四个快捷项。下个月没有同一天时选月末。
- 手机端的任务、日历和专注入口收进底部半透明按钮，避开 Obsidian 工具栏。切换页面后菜单自动收起。
- 手机月历点日期后，在所在周下方展开可滚动的当天日程，显示待办和专注记录。列表顶部下拉或点箭头可回到整月。

## 0.9.1 - 2026-12-11

- 手机端打开 DailyFlow 默认进入「最近7天」，按组显示逾期、今天和近期任务。底部可切换任务、日历和专注。
- 手机月历在一屏内显示七列日期，支持查看任务和切换月份。专注页保留圆环计时、任务选择和专注记录入口。
- 任务列表中按回车新增待办时，标题输入行与上方任务文字对齐，聚焦时保持无边框。

## 0.9.0 - 2026-12-11

- macOS 菜单栏新增待办和月历。可快捷创建和勾选待办、按日期浏览专注记录，也可以打开 DailyFlow 主窗口或设置。
- 从任务列表点击专注按钮会直接启动番茄计时。已有计时时，可在当前一轮切换到该任务。
- 删除最后一条检查事项的文字后，再按一次 Backspace 可移除该行并回到正文。
- 调整 macOS 月视图和周视图的日期栏。任务菜单靠近窗口边缘时会自动调整位置，内容过长时可滚动。
- 任务详情、新建待办和右键菜单共用中文日期选择器。

## 0.8.1 - 2026-12-10

- 任务页的左侧栏默认折叠，可从列表标题旁展开。
- 行内编辑任务标题时保持原字号，输入即保存。按回车会在当前任务下方打开一行新待办。
- 从任务页、日历或专注页新建待办时，点击标题下方即可编辑正文，支持用 `/` 快速插入。标题右侧可展开检查事项，回车添加下一项。
- 任务详情面板和日历详情弹窗沿用相同的正文与检查事项编辑方式，保留已填写的内容和勾选状态。

## 0.8.0 - 2026-12-10

- 任务、日历和专注入口统一放在右侧。任务导航和分组提示使用中文，收集箱支持回车快速新建。
- 日历新建与编辑卡片靠近所选日期打开。窄窗下可从任务详情返回列表，专注页重新布局计时器、概览与专注记录。
- 修复 macOS 部分按钮的灰色底纹。菜单栏番茄打开独立小面板，主窗口处于全屏时仍可使用。
- Windows 番茄完成后显示累计等待时间，可启动 10 分钟休息。跳过休息或倒计时结束后，可选任务并手动开始下一轮。右上角 × 收起小窗，Obsidian 命令面板可重新打开本轮小窗。
- 普通功能预览默认从最新版本标签构建，并应用当前功能分支。

## 0.7.2 - 2026-12-08

- 在 Obsidian 专注页、macOS 菜单栏面板和 Windows 置顶小窗中，运行或暂停时都可以切换任务。
- 从自由专注切入任务时，可以选择把刚才这段时间计入新任务，或保留为自由专注。任务之间直接切换，一轮专注保留一条记录，按任务汇总用时。
- macOS 开始专注后，点击菜单栏的浅色番茄即可选任务、暂停或继续。本轮结束后可从菜单栏开始下一轮，也可在面板中退出顶部显示。
- Windows 小窗用蓝色圆环显示进度。番茄完成后显示累计等待时间，可开始 10 分钟休息或跳过休息立即开始下一轮。休息结束后，点击「开始下一轮」继续。

## 0.7.1 - 2026-12-07

- macOS 在系统菜单栏显示专注倒计时和正计时。
- Windows 在可拖动的置顶小窗中显示计时。关闭小窗后，本场专注继续。
- 桌面计时由 DailyFlow 插件提供，安装插件后即可使用。

## 0.7.0 - 2026-12-07

日历浏览与后台专注计时更新。

- 周视图支持横向滑动，月视图支持按周纵向滚动。
- 月视图根据可用空间显示待办，超出的任务可通过日期格里的入口展开查看。
- 番茄计时和正计时不再依赖专注页面，切换到日历或任务页也会继续计时。
- 保留任务详情和移动端布局；计时刷新不再打断日历滚动或任务编辑。

## 0.6.0 - 2026-06-19

任务列表层级、分组与行内编辑更新。

- 任务分组现在可折叠，并会保留每个分组的展开状态。
- Markdown 子任务支持缩进、层级引导线和后代折叠摘要，复杂任务结构更容易阅读。
- 选中任务使用统一的 TickTick 风格表面，标题可直接行内编辑，子内容任务使用独立标记。
- 任务详情重绘后保留列表滚动位置，任务栏的导航、标题和底部操作保持稳定。
- 整合并验证专注、日历、任务详情和移动端功能合同，发布前流程现在会检查分支基线和共享生产文件。

## 0.5.0 - 2026-06-17

任务详情 Markdown 编辑器与任务侧栏更新。

- 合并 `feature/task-detail-popover` 的最新任务详情体验，新增任务侧栏、任务列表右键菜单和可用的日期快捷操作。
- 任务详情正文改为 Markdown 风格编辑，支持普通文本、无序列表、`- [ ]` 待办、分割线和删除线。
- 使用 CodeMirror 构建任务详情正文编辑器，改善中文输入法编辑稳定性。
- 添加 DailyFlow 自有 slash 菜单，支持插入待办、列表、分割线和删除线，并允许在设置里配置命令。
- 优化标题、日期、正文、任务行和图片预览交互，继续向 TickTick 视觉和操作靠近。

## 0.4.0 - 2026-06-16

任务详情侧栏与图片预览更新。

- 合并任务详情最新改进，任务列表页支持右侧详情面板，日历页继续使用匹配的浮层详情卡片。
- 任务列表和详情面板之间新增可拖动分隔条，并持久保存任务列表宽度。
- 图片附件现在可在任务详情中直接预览，并可打开插件内缩放查看器。
- 优化详情面板的标题、备注、子任务、附件、底部工具和逾期日期样式，减少多余边框和输入框痕迹。
- 发布整理以 `feature/task-detail-popover` 最新视图为准，保留窄图标导航栏和任务详情侧栏布局。

## 0.3.0 - 2026-06-15

任务详情与本地预览工作流更新。

- 优化 TickTick 风格的新任务卡片和日历任务详情卡片，支持标题、备注、日期、完成状态和子任务编辑。
- 添加本地附件记录、三点操作菜单、开始专注绑定，以及转换为笔记式详情视图的入口。
- 新建任务流程改用 DailyFlow 自己的日历浮层卡片，不再使用 Obsidian 默认弹窗。
- 将新任务卡片和已有任务详情卡片控制在更紧凑的日历预览尺寸，减少遮挡。
- 新增 combined local preview 工作流，用于把多个功能分支合成后测试、打包并复制到 Obsidian 预览。

## 0.2.0 - 2026-06-14

TickTick-like workspace polish.

- Removed the middle icon rail so navigation only appears in the right sidebar.
- Reworked the focus page toward TickTick's pomodoro layout with mode tabs, a large central timer, overview cards, and focus history.
- Added visible focus task binding from the pomodoro page and excluded paused time from saved focus-session duration.
- Added stopwatch mode while preserving the existing pomodoro countdown flow.
- Refined month and week calendar density, spacing, and task bar alignment for denser daily schedules.
- Added faint Chinese lunar dates in month cells when supported by the runtime.
- Reworked week view with a week/day header, all-day task area, draggable divider, and a scrollable 0-24 time grid that defaults to 8 AM.

## 0.1.9 - 2026-06-12

Adjusted calendar task colors by completion state.

- Month and week task bars now show incomplete tasks in a deeper blue.
- Completed calendar tasks remain visible and use a lighter blue-gray color.
- Added a regression test so calendar task colors stay tied to task status.

## 0.1.8 - 2026-06-12

Added a TickTick-like calendar task detail popover.

- Month and week task clicks now open an in-calendar detail card instead of the generic edit modal.
- Added a completion checkbox in the detail card to switch tasks between todo and done.
- Added a clickable date chip with a lightweight date picker for changing the task date.
- Kept extra task options out of the first version so the interaction stays focused.

## 0.1.7 - 2026-06-12

Removed remaining Obsidian button chrome from the DailyFlow workspace.

- Reset default button shadows and native appearance inside DailyFlow.
- Kept task rows, right navigation, date pills, and add controls visually flat.

## 0.1.6 - 2026-06-12

Refined the visual style to be closer to TickTick.

- Replaced heavier Obsidian-style borders with lighter DailyFlow divider tokens.
- Flattened the right-side navigation and task list chrome for a cleaner TickTick-like surface.
- Softened calendar and week view grid lines while keeping date cells easy to scan.
- Unified blue task bars, selected states, hover states, and focus overview panels.

## 0.1.5 - 2026-06-12

Improved task list readability.

- Reworked Today, Next 7 Days, and Inbox task rows into a TickTick-like single-line layout.
- Moved due date/status to a right-aligned date pill.
- Stopped rendering note/date metadata as a forced second line so task titles have more room.
- Preserved notes as hover text for quick reference.

## 0.1.4 - 2026-06-12

Improved month view readability.

- Reworked month date cells into a clearer TickTick-like structure with a date header and full-width task bars.
- Made month-view task bars clickable for editing existing tasks.
- Kept direct date-cell task creation while preventing duplicate click handling.
- Increased task bar contrast, height, and font weight for better scanning.

## 0.1.3 - 2026-06-12

Improved the first-use layout and task creation affordances.

- Moved DailyFlow navigation back to the right side while keeping the main task/calendar content visible in the primary workspace.
- Added direct add-task affordances in task lists, month calendar cells, and week view columns.

## 0.1.2 - 2026-06-12

Fixed DailyFlow opening in Obsidian's right sidebar by default.

- The ribbon icon and command now open DailyFlow in the main workspace as a full tab.
- Added a regression test to keep the plugin from opening in the right sidebar again.

## 0.1.1 - 2026-06-12

Fixed the plugin bundle so Obsidian can load DailyFlow successfully.

- Removed a bundled variable shadowing issue that caused `Cannot access 'core' before initialization`.
- Added a smoke test that verifies the built `main.js` loads with an Obsidian API stub.
- Added both CommonJS and `default` exports for better compatibility with Obsidian's plugin loader.

## 0.1.0 - 2026-06-12

Initial DailyFlow MVP.

- Added Today, Next 7 Days, and Inbox task views.
- Added month and week calendar views.
- Added task creation, editing, completion, and deletion.
- Added focus timer with optional task binding.
- Added focus history and simple stats.
- Added settings for focus duration, week start day, completed task visibility, and JSON export.
- Added local Obsidian plugin release files: `manifest.json`, `main.js`, `styles.css`, and `versions.json`.
