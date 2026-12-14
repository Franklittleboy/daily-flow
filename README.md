# DailyFlow

在 Obsidian 里记待办、排日程、做番茄专注。你可以从一条待办开始计时，结束后在日历里查看当天完成的番茄数，或在专注趋势图里回顾最近几周的时间分配。

待办和专注记录保存在当前笔记库中。**不连接任何日历账号，也能离线使用任务、日历和专注功能。**

[下载最新版](https://github.com/Franklittleboy/daily-flow/releases/latest) · [1.1.0 版本说明](https://github.com/Franklittleboy/daily-flow/releases/tag/1.1.0) · [更新日志](https://github.com/Franklittleboy/daily-flow/blob/1.1.0/CHANGELOG.md)

## 安装与升级

适用于 Obsidian 1.5.0 及以上版本，支持桌面端和移动端。

> [!WARNING]
> **从 0.9.x 或更早版本升级前，请先备份整个笔记库和插件目录。** 如果待办和专注记录仍保存在旧版 `data.json` 中，请继续使用旧版，单独完成数据转换后再升级。DailyFlow 从 0.10.0 起采用分文件存储，不会自动转换旧记录。详见[升级说明](https://github.com/Franklittleboy/daily-flow/releases/tag/0.10.0)。

1. 打开[最新发布页](https://github.com/Franklittleboy/daily-flow/releases/latest)，在 **Assets** 中下载 `main.js`、`manifest.json` 和 `styles.css`。
2. 在笔记库中创建 `.obsidian/plugins/daily-flow/` 目录，将三个文件直接放入其中。已使用分文件存储的用户，备份后只替换这三个同名文件，保留 `data.json` 和库内的 `DailyFlow/` 文件夹。
3. 重新打开 Obsidian，在「设置 → 第三方插件」中启用 DailyFlow。
4. 打开命令面板，搜索并运行 **Open DailyFlow**。桌面端也可以点击左侧工具栏的日历勾选图标。

## 从一条待办开始

比如，明天上午 10 点要整理会议纪要，预计用半小时。

1. **记下来**　在「收集箱」输入「整理会议纪要」，按回车创建。打开待办详情，写下 Markdown 正文，或把要核对的内容拆成检查事项。
2. **安排时间**　打开详情顶部的日期面板，点「明天」，选好开始时间 `10:00` 和结束时间 `10:30`。时间会自动保存。之后也可以直接点列表右侧的日期改期。
3. **开始专注**　在「专注」页选中这条待办，使用番茄倒计时或正计时。工作结束后，勾选待办即可完成。
4. **回顾一天**　在日历的周视图或月视图查看每天完成的番茄数，打开「专注记录」查看每次专注的起止时间和关联待办。

### 在不同设备上使用

| 设备 | 常用操作 |
| --- | --- |
| macOS | 从菜单栏查看计时、暂停或继续专注，也可以添加待办、勾选完成或查看月历。 |
| Windows | 在置顶小窗查看和控制计时。关闭小窗后，本轮计时期间可从命令面板运行「重新打开专注小窗」。 |
| 手机 | 默认打开「最近7天」。点左下角半透明按钮切换任务、日历和专注。在月历中点某一天查看当天全部待办和专注记录，在列表顶部下拉返回整月。 |

### 看懂专注统计

「专注概览」默认显示本月番茄统计，也可以切换到「专注记录」或「专注趋势」。

- **番茄数**只统计完整结束的番茄倒计时，按完成日期计算。
- **专注时长**计入已记录的番茄倒计时和正计时，包括提前结束的专注，扣除暂停时间，按开始日期计算。「近 7 天」包含今天和此前 6 天。
- **番茄统计**在桌面上可悬停日期查看当天明细。点击月份右侧的展开按钮，查看每天的专注任务、开始时间和时长。手机展开后按日期分组。
- **专注趋势**按日可看 7、14、30 天，按周可看 4、8、12 个完整周。左右滑动或拖动查看历史，用双指或加减按钮缩放。点「日／周」旁的展开按钮，可以在当前页面单独查看趋势图。

## 提醒与外部日历

**桌面提醒无需连接日历。** Windows 或 macOS 上运行 Obsidian 时，设有日期和开始时间的待办会提前 5 分钟弹出提醒。例如，上午 10 点的待办会在 9 点 55 分提醒。弹窗会持续显示，勾选即可完成待办，点标题打开详情，点右上角 × 只关闭提醒。

**手机端支持直接连接飞书。** 在「设置 → DailyFlow → 飞书主日历」点「登录飞书」，填写自建应用的 App ID 和 App Secret。点「前往飞书授权」，确认后手动切回 Obsidian。同步完成后，即使电脑关机，飞书也可以按日程提醒。请先在手机上允许飞书通知。

**手机端也支持 Outlook。** 在「设置 → DailyFlow → Outlook 主日历」连接，在微软网页输入设备代码并登录，再切回 Obsidian。使用自己的客户端 ID 时，请在 Entra 应用注册中启用「允许公共客户端流」，并配置 `Calendars.ReadWrite` 委托权限。

Windows 和 macOS 可在「设置 → DailyFlow」连接以下三个日历，支持同时启用或单独暂停。

| 主日历 | 首次连接需要准备什么 |
| --- | --- |
| Google | 启用 Google Calendar API，下载桌面应用的 OAuth 客户端 JSON。在插件里点「导入客户端」，再点「连接 Google 日历」。 |
| Outlook | 可用内置客户端 ID 直接连接。使用自有 Microsoft Entra 应用时，配置回调地址 `http://localhost/callback` 和 `Calendars.ReadWrite` 委托权限，再在插件里保存客户端 ID。 |
| 飞书 | 使用团队账号创建自建应用，配置用户权限和回调地址并发布。点「登录飞书」，首次填写 App ID 和 App Secret。详见[飞书权限与配置步骤](https://github.com/Franklittleboy/daily-flow/releases/tag/1.0.0)。 |

**同步方向为 DailyFlow → 外部主日历。** 带日期和开始时间的未完成待办会生成日程，并设置提前 5 分钟提醒。在 DailyFlow 改期会更新日程，完成或删除待办会移除对应日程。暂停同步后，已经写入的日程仍可能提醒。

<details>
<summary>如何在 iPhone 自带日历中查看飞书日程？</summary>

1. 给飞书自建应用增加用户身份权限 `calendar:settings.caldav:create`，发布新版本。
2. 在电脑上连接并启用飞书主日历，进入「设置 → DailyFlow → Apple 日历同步」，点「生成 CalDAV 配置」，使用同一个飞书团队账号授权。
3. 在 iPhone 上打开「设置 → App → 日历 → 日历账户 → 添加账户 → 其他 → 添加 CalDAV 账户」，填入弹窗中的服务器地址、用户名和密码。关闭弹窗后密码会清空。

通过 CalDAV 可在 Apple 日历中只读查看飞书主日历。要接收飞书锁屏提醒，请在 iPhone 上登录飞书并允许通知。实际提醒还取决于日程是否已同步和手机通知设置。

</details>

## 数据存储与多设备同步

要在另一台设备上继续编辑待办、查看专注记录，请同步笔记库。外部日历只接收日程，无法替代笔记库同步。

| 库内位置 | 保存内容 |
| --- | --- |
| `DailyFlow/Tasks/` | 每条待办一个 Markdown 文件，以创建日期和标题命名。修改标题后沿用原文件名。 |
| `DailyFlow/Focus/` | 每次专注一个 JSON 文件，按开始日期分目录存放。 |
| `DailyFlow/Attachments/` | 附件文件，以日期和原文件名命名。 |
| `DailyFlow/Calendar/Feishu/` | 加密的待办与飞书日程编号对应文件。手机和电脑请使用同一个自建应用和团队账号，分别授权。 |
| `DailyFlow/Conflicts/` | 插件检测到同时编辑时保留的修改副本，可与原文件对照处理。 |

使用 Remotely Save 等同步工具时，请让所有设备使用相同版本的 DailyFlow，并同步**整个 `DailyFlow/` 文件夹**，包括 `storage.json` 和其他 JSON 文件。切换设备时先等同步完成，再开始编辑。

在「设置 → DailyFlow」关闭「显示数据文件夹」，只会隐藏本机文件列表中的目录，不影响搜索和同步。需要导出待办、专注记录和设置时，可在「Export JSON」中点「Copy JSON」复制到剪贴板。备份附件时请一并保存原文件。

## 本地开发

准备好 Git、Node.js 和 pnpm 后，可用以下命令下载 1.1.0 源码、构建插件并运行测试。[查看源码](https://github.com/Franklittleboy/daily-flow/tree/1.1.0)

```bash
git clone --branch 1.1.0 --depth 1 https://github.com/Franklittleboy/daily-flow.git
cd daily-flow
pnpm install --frozen-lockfile
pnpm run build
pnpm run typecheck
pnpm test
```

日历授权测试会临时监听本机回调地址，无需登录真实账号。若测试提示「无法打开本机授权回调」，请检查运行环境是否允许监听本机端口。

构建产物 `main.js` 位于项目根目录。按上面的安装步骤将它与 `manifest.json`、`styles.css` 一起复制到测试库，再重新启用插件。
