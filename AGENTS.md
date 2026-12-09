# AGENTS.md

开发约定。本文件与维护者当轮的明确指令冲突时，以当轮指令为准。

- 本文件：真源与产物、门禁、数据与解析、文案与命名、注释、测试、提交与推送、发版边界
- `README_Dev.md`：架构、数据流、各来源实现细节
- `test/README.md`：测试结构、夹具与用例约定
- `docs/pr-review.md`：审阅 PR 的范围界定、合并态门禁、核对清单与输出结构
- 维护者另有一份本地工作笔记（`NOTES.md`，不入库）。外部 clone 看不到它，本文件不依赖它。

## 1. 真源与产物

- `src/` 是唯一真源。`lib/` 与 `packages/core/` 是构建产物，随源码一起提交。
- 只改 `src/`，然后 `node build.mjs`。`node build.mjs --check` 逐字节校验产物与源码一致。
- 一个仓库产出两个 npm 包：
  - `dsh-gacha-calendar`：DSH 侧边栏插件（面板、设置页、提醒）
  - `gacha-calendar-core`：平台中立的抓取核心，`createEngine({ transport, storage, now })`，零依赖、零宿主依赖
- 兄弟仓库 `gacha-calendar-extension`（浏览器扩展）直接依赖 core，走独立版本线。改 core 或它的接口契约时，要评估对扩展的影响。

## 2. 环境

- Node ≥ 20（`package.json` 的 `engines`；CI 用 20）。
- 不需要安装依赖：`build.mjs` 与 `test/` 都是纯 Node 脚本，检出即可跑门禁。
- 本地把插件装进 DSH 调试的方式见 `README_Dev.md`。
- 提交钩子用 `npm run setup:hooks` 安装（等价于 `git config core.hooksPath .githooks`），每个 clone 装一次。钩子做两件事：拦带 UTF-8 BOM 的文本文件；暂存区涉及 `src/`、`lib/`、`packages/`、`build.mjs` 时跑一次 `node build.mjs --check`。
- CI（`.github/workflows/verify.yml`）在 ubuntu / windows / macos 各跑一次门禁 ①②③。

## 3. 门禁

| 门禁 | 命令 |
|---|---|
| ① 产物一致性、语法、类型声明 | `node build.mjs --check` |
| ② 测试套件 | `cd test && node all.mjs`，默认时区跑一次，`TZ=UTC` 再跑一次 |
| ③ 来源域名与代理白名单 | `node tools/check-host-allow.mjs` |

- 只看输出末尾的「结果：N 通过 / M 失败」，M 必须为 0。
- 红了不许提交，也不许靠放宽或删除断言变绿。
- CI 只跑默认时区，`TZ=UTC` 那次要在本地跑。

## 4. 数据与解析

- 抓取器只产出条目事实（`title` / `roles` / `startTs` / `endTs` / `raw` / `source`）。谁排第一、外显哪一条是显示层的事，不下沉到数据层。
- 数据源不自动兜底、不静默降级：默认源失败就如实报，由用户手动切备选源。
- 时间：源站墙钟换算成绝对时刻；面板外显按用户本机时区。凡是产出源站墙钟原文的地方（`*Raw`、悬停、解析器的 `bannerDates` / `eventDates`）必须传源站的 `tz`，不传会按本机时区渲染。`test/cases-rule-lint.mjs` 静态守卫这一点。
- 条目覆盖当前时刻才算当期；起点未知不算已开始。
- 新增来源要四件齐全：`registerSource({...})` 登记、`GACHA_FETCHERS` / `EVENT_FETCHERS` 注册抓取器、`src/index.js` 的 `PROXY_ALLOW_HOSTS` 登记域名、真夹具与用例。缺域名登记会让门禁 ③ 红。
- 抓取保持克制：串行或低并发，带真实 UA 与 Referer，遵守站点条款与 robots；不为抓数据绕过登录或签名校验。

## 5. 文案与命名

- 用户看得到的文字（面板、设置页、来源选项名、通知标题、报错提示、`README.md` 正文）改动前先经维护者确认，提交前维护者会再检查一次。
- 名字是名字：来源名按源站或维护者给定的写法用，不加后缀、不加括注、不加评价。
- 不加句号；不写解释性括注和补充说明；不加悬停小提示；不拿 emoji 当图标；不啰嗦。
- 命名（代码标识符与界面名词同一标准）：中性、一眼看懂；不用行话，不直译英文，不缩写（`category` 不写 `cat`）；量词准确（卡池用「个」）。
- 不发明新说法：界面用词先看现有措辞；同一需求不叠第二套机制。
- 对外发布文字（Release 说明、商店文案、npm 包描述）另按这套口径写：
  - 游戏名、系列名一律用《》括起（例：《碧蓝幻想》、《偶像大师》系列）。
  - 只写使用者能感知的结果；内部编号、条数、机制名、实现位置不写进括注。
  - 概述段落只写结论；分条里最多留一两个关键参数。
  - 同一功能的多条提交用统一前缀聚合（例：`侧栏按钮自定义：…`）。
  - 用口语短句，不写「钉住」「并给」这类词。
  - 前文已点名的对象，后文不再重复限定（写「内容中台」，不写「星布谷地官方内容中台」）。
  - 标题里指代接口时写「<功能名>接口」，条目前缀与文档正文仍写功能名本身（例：标题「排期数据共享接口」，条目「排期数据共享：…」）。

## 6. 注释

- 注释只写现在成立的约束：这段代码为什么必须这样、哪个口径不能改、调用方要遵守什么。
- 不写历史经过，不写「以后要恢复成什么」，不写已经过期的一次性说明。
- 注释与代码不一致时，改注释或改代码，不让错注释留着。
- 一次性的迁移或兼容代码要写明移除期限；到期由维护者下令移除，不自行删。

## 7. 测试与 golden

- `test/fixtures/*-golden.json` 是改造前采集并冻结的字面量，用来钉住上一版行为，不是可随手刷新的快照。禁止改完再采集；采集只补缺不覆盖。
- 行为确实按新口径变更时，走已批准差异登记，一次给齐三件：
  1. 逐字证明：只有登记的字段变了，其余（条数、顺序、key、`title`、`raw`、时间戳）逐字相同；
  2. 反向守卫：登记项确实变了；
  3. 反向证明：回退这次改动，对应断言必须变红。

## 8. 提交与推送

- 提交信息：`<type>(<scope>): <中文摘要>`，`type` 取 `feat` / `fix` / `style` / `refactor` / `docs` / `test` / `chore` / `build` / `release`。
- 一次提交只做被点名的一件事，不顺手扩大范围。
- 声称修好了要附真实输出（构建结果、测试输出、面板截图），不拿旧数据顶。
- 提交并推送：`src/` 改完、门禁全绿（②在两个时区各跑一次）后等维护者一句指令；指令里说「提交」就包含推送到 `main`。推送前确认暂存区里没有本机绝对路径、私人内容或临时文件：仓库公开，推上去不可撤回。
- 外部贡献走 fork → 分支 → PR；PR 描述写清动机、影响面与门禁输出。
- 引用 PR / issue 写 `pull/123`，不写 `#123`（会被 GitHub 自动关联，且无法撤回）。
- 仓库是公开的：不提交私人内容、本机绝对路径、个人备份文件；文档里用 `%USERPROFILE%`、`<DSH 安装目录>` 这类占位符。

## 9. 发版与发布（维护者专属）

以下动作只由维护者执行，且需要维护者的明确指令；外部贡献者不需要也不应执行：

- 升版本号（`package.json` 与 `packages/core/package.json` 同号）
- 打 tag、创建 GitHub Release
- npm 发布（`gacha-calendar-core` 与 `dsh-gacha-calendar`，顺序 core → plugin）
- 应用商店上传、送审、上架等任何对外分发

规则：

- 版本号由维护者定；代码改动才升号，纯文档不升号，不跳号；改号后重新 `node build.mjs`。
- 公开发布的文字先经维护者审定。
- npm 凭证与自动化流程不在本文件记录。
- `tools/require-publish-consent.mjs` 是发布脚本的授权闸：没有 `DSH_ALLOW_PUBLISH=1` 时 `npm run publish:*` 直接退出。
- 发布后核对：两个包的 `dist-tags`、`git describe --tags --exact-match`、`origin/main` 与本地一致、`npm pack --dry-run` 的 shasum 与 registry 的 `dist.shasum` 一致。

## 10. 会让门禁变红的常见错法

- 只改 `src/` 不跑 `node build.mjs` ⇒ 门禁 ① 红。
- 新增来源没登记 `PROXY_ALLOW_HOSTS` ⇒ 门禁 ③ 红。
- 新增或改动夹具没同步 `test/map.json` 与用例 ⇒ 门禁 ② 红。
- 改了时间或时区相关逻辑只跑默认时区 ⇒ `TZ=UTC` 那次红。
- 文本文件带 UTF-8 BOM ⇒ 装了钩子时提交被拦；没装钩子时用 `npm run check:bom` 自查。
