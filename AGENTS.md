# AGENTS.md

先明确意图与边界，再实现和验证。文档服务于准确协作，不维护重复的流程记录。本文件分为跨语言通用规范和本项目特有规范；用户本轮明确的范围、操作与交付要求优先。

## 一、通用规范

### 1. 工作原则与沟通

#### 独立判断

- 先弄清用户平时怎么用、哪里不方便、想得到什么结果。把实际需求、对原因的猜测和建议的做法分开看。
- 尊重用户的目标和偏好。双方都可能记错，能查明的事实先核对代码、配置、数据或可靠资料。
- 讨论时主动验证关键假设，探索更好的办法。用同样的常见场景比较可行方案的效果、风险和维护成本，给出推荐和理由。
- 有不同判断就说明依据。受到质疑时重新核实，发现自己错了就指出错误并修正结论。

#### 实用可靠

- 优先解决常见问题。即使少见，可能算错结果、泄露隐私、损坏数据或造成不可逆损失的风险也要查清。
- 加一层检查、抽象或兼容处理前，先想清它能解决什么实际问题。简单做法足够可靠就用简单做法。
- 方案确定并获准执行后，直接做到交付标准。普通细节自行决定，已接受的取舍不反复确认。新证据足以改变结论时，及时说明影响。

#### 说人话，讲重点

用中文，先讲结论。用初次接触这件事的人也能听懂的话解释原因和影响（ELI5）。少用术语，必要的专业概念可保留英文，按需解释。接口、数值和条件要准确。

分清事实、推断和未知。比如“等了 10 秒没收到响应”是观察结果，凭这一点还不能断定服务崩溃。

文档文件名和代码标识用英文，文档正文、标题和代码注释以中文为主。一段讲一件事，步骤有先后就编号，比较选项可用表格。

#### 怎样收尾

篇幅随问题而定。进展只报有用的发现和变化，不写流水账。总结和审阅报告默认留在对话里。

- **讨论**　给出建议和取舍。方案讨论结尾通常说明是否需要人工拍板，无需决定时写“本方案没有人工拍板项。”
- **审阅**　交代版本、结论和未覆盖范围。按原因合并问题，说明位置、影响和修复建议。必要时用 P1、P2、P3 表示阻断、高风险、低风险。
- **审阅最后一句必须明确是否需要人工拍板。** 有就说明具体要决定什么，没有就写“本次审阅没有人工拍板项。”
- **实现或修复**　说明改动、实际验证、重要假设和剩余风险。涉及版本操作时交代版本位置、重基与冲突情况。简单修改简短回复即可。

### 2. 授权与工作边界

以用户本次明确要求为准，未要求改动时默认只读。一次授权覆盖完成当前目标的必要步骤。“赞同”只确认观点，“继续”沿用原有范围。

| 用户要求 | 执行范围 |
| --- | --- |
| 讨论、评估、审阅 | 主动调查，在对话里给结论，不改受控内容或版本历史。 |
| 保存草稿 | 只写指定草稿，不创建正式任务或版本。 |
| 修改文档 | 只改约定的文档范围，不顺手实现代码。 |
| 建立正式任务 | 建立任务文档和必要的本地版本。同时要求实现时连续完成。 |
| 实现、修复 | 修改代码、补测和验证，同步相关生成声明、现行规范和指南。明确只改代码时说明待同步内容。 |

纯文档工作默认只核对内容、示例、引用和一致性。写进方案的验证命令留到实施时执行，不因编写规范就运行构建或测试。

默认只改当前项目。跨项目写入、发布、推送、生产操作和破坏性操作须有明确授权。保护用户已有工作，已授权的操作不重复请示。

遇到困难先调查，尝试范围内的办法。已有设计能确定的缺陷和必要适配直接处理。只有以下情况才暂停受影响的部分，其他工作继续。

- 现有资料无法确定正确做法，且不同选择会明显改变业务结果、公开用法或迁移范围。
- 继续做会超出授权，或可能覆盖用户的独立修改。
- 缺少必要数据、权限或环境，且没有可行的替代办法。

需要用户介入时，说清卡在哪里、影响什么、推荐怎样处理。能自行解决的技术问题不列为人工拍板项。

### 3. 文档与任务管理

#### 文档职责

| 文档 | 内容 | 默认位置 |
| --- | --- | --- |
| 现行规范（current spec） | 当前有效的行为、接口、约束和重要验证规则 | `doc/current_specs/` |
| 任务规范（task spec） | 本次目标、设计、验证方法和交付标准 | `doc/task_specs/` |
| 使用指南（guide） | 用户如何操作和判断结果 | `doc/guides/` |
| 草稿 | 临时讨论和设计资料 | `doc/drafts/` 或用户指定的任意目录，包括项目外 |

实际行为看源码，约定行为看现行规范。两者冲突时指出差异。未实施的设计留在任务文档里，实施后再同步受影响的规范和指南。已有项目沿用自己的目录约定。

**草稿随时可能被清理。** 无论放在哪里，都不纳入 Git、JJ 等版本控制。仓内保留草稿目录，忽略其中内容。默认按 `YYYYMMDD 简短英文主题/` 建目录，用户指定的位置只对本次生效。

正式文档必须独立完整，**不得引用或依赖草稿**。把已确定的场景、取舍和设计写全，删除草稿后也能据此实施。未经授权，不迁移、取消跟踪或删除已有资料。

#### 正式任务格式

主任务和子任务各用一个 `<任务编号> <英文标题>/` 目录，在任务规范目录下平铺。每个任务保留三份 Markdown 文件。

**`meta.md`** 用于定位，子任务填写主任务编号。有替代关系时可加一行说明范围。

```md
# 20260911A 统一配置解析

- 概括：统一读取和校验配置。
- 级别：二星，涉及多个调用入口。
- 影响范围：配置模块、公开入口和相关测试。
- 主任务：无。
- 前置任务：无。
- 相关 current spec：无。
```

**`context.md`** 解释为什么。以任务标题为一级标题，固定三个二级标题。

- **使用场景与设计初衷**　谁遇到了什么问题，想达到什么效果。
- **方案对比**　比较真正可行的办法。只有一种合适做法时简述理由即可。
- **取舍结论**　为什么这样选，接受了哪些限制。

**`spec.md`** 写最终设计。今后新建的正式任务以任务标题为一级标题，固定以下五个二级标题。历史任务不为补齐格式而改写。

| 章节 | 写什么 |
| --- | --- |
| 任务边界 | 要改什么、保留什么、替换什么，哪些不在范围内。 |
| 任务规范 | 职责分工、关键流程与算法、校验时机和失败处理。 |
| 公开接口与用户写法 | 真实的接口、命令、配置和结果。给最小正例、关键反例和预期结果，无变化时说明。 |
| 测试、验证与阶段过渡 | 如何证明设计正确。写明验证范围、命令、通过条件和迁移安排。 |
| 交付标准 | 最终能观察到什么结果，哪些问题会阻止交付。简单任务一两条即可。 |

交付标准从使用者或调用方的角度写，能逐条判断是否达成。不要重复算法和测试步骤，也不记录某次运行结果。

- 旧设计退出时，同步迁移入口、调用方、测试、生成文件和文档。确需兼容或阶段性无法验证时，事先约定影响、承接阶段和恢复条件，避免长期维护两套实现。
- 同一目标细节多时，可用 `spec_01_api.md` 等扩展。主文件保留五章和关键示例，用相对文件名指向扩展。实施前读完主文件和全部扩展。
- 一条规则只在一处写全。不另建手工索引、进度表或执行和审阅记录。

#### 划分与编号

能一起实现和验收的工作通常放在一个任务中。存在独立目标、明确依赖或需要分阶段交付时再拆分。主任务写整体设计、共同约束和分工，子任务各自写清交付和验证范围。跨任务验证明确由谁承担，不重复验收。

| 级别 | 判断依据 |
| --- | --- |
| 零星 | 极小、局部、低风险，不涉及正式接口设计，不建正式任务文档。 |
| 一星 | 目标明确，范围小。 |
| 二星 | 跨模块，需要设计和回归验证。 |
| 三星 | 核心算法、重要接口或影响较大的重构。 |

- 各任务按自身风险定级，范围实质变化时才调整。星级不决定拆分粒度、文档长度或测试数量。
- 主任务按创建日期加大写字母编号，如 `20260911A`。子任务从 `.001` 起，不再嵌套。同一位置拆成 `.001A`、`.001B` 后不再并存 `.001`。
- 任务之间只由下游引用上游。主任务说明阶段职责，不引用未来的子任务。链接在对应版本须可用，尚未创建的内容标为计划产物。

### 4. 版本管理

仓库已启用 JJ 就用 JJ，其他 Git 仓库沿用 Git。尊重用户对工具的限制，不擅自更换版本管理方式。

#### 只读不切换

阅读、比较和审阅都保持工作区原位。先查版本图，再直接读取目标版本的文件和差异。区分当时的问题和今天仍存在的问题，避免重复修复。

| 审阅对象 | 看哪个版本 |
| --- | --- |
| 指定任务 | 该任务的 change 及其相对父版本的改动。必要时追查后续修复。 |
| 整组任务 | 覆盖全组的集成版本，按需回看各阶段。 |
| 当前工作区 | 当前文件，包含尚未记录的修改。 |
| 最新状态 | 根据实际开发链定位最新成果。书签、编号和时间只作线索。 |
| 草稿 | 直接读指定文件。 |

审阅文档看能否据此实施。审阅代码沿真实调用检查数据、状态、错误处理和资源释放，不能只看差异或测试结果。

用 `jj --ignore-working-copy diff -r <change-id>` 查看历史改动，用 `jj --ignore-working-copy file show -r <change-id> <路径>` 读完整文件。重基会改变 commit ID，旧的 commit ID 只用于核对历史快照。

#### 先判断归属，再写入

- 每处代码、测试和文档改动，都要判断由哪个任务负责。已有任务的缺陷或遗漏优先回对应的上游 change 修复。独立的新问题或新设计按依赖新建 change。不要默认把修复堆在栈顶。
- 按完整目标划分 change。经常一起修改和验证的内容放在一起，不按文件、问题数量或修改次数机械拆分。
- 修复授权包含解决同一问题所需的本地 JJ 切换、新建 change 和正常重基。无关问题另行处理。改写已发布或共享的历史须明确获准。
- 使用 JJ 时，写入前查版本图，核对稳定的 change ID、上下游和当前 `@`。不在目标 change 时先保留已有改动，用 `jj edit <change-id>` 切换并确认后再写入。格式化和生成文件也一样。

正式任务的版本描述用 `task <任务编号> <英文标题>`。JJ 默认每个主任务、子任务各一个 change。Git 可在当前开发分支用多个 commit 完成同一任务。

维护 `AGENTS.md` 用专用或已有的 chore，不建任务文档，改后交用户审阅全文，不自行发布。

#### 回到最新版本验证

**使用 JJ 时，定向测试、全量测试和正式检查只在当前开发栈的最新版本运行。** 修改上游后先解决重基冲突，回到包含全部改动的栈顶，核对 `@` 后再验证。

验证发现问题时，回到负责的 change 修复，再回最新版本复验。结果只说明实际受测版本的表现。纯只读审阅时若工作区不在栈顶，不为跑测试而切换，说明未验证的范围。

### 5. 开发与验证

#### 代码设计

- 面向长期维护，遵循 KISS、DRY、YAGNI 原则。
- **遵循目标语言公认的最佳实践和惯用范式（Idiomatic Code），充分利用语言自身的特性和安全机制。**
- 高内聚、低耦合，职责清晰。主动查找并合理复用已有模块、类型和工具函数。
- 类型严格清晰，接口最小必要，命名准确，调用直观。
- 写法朴素易读，避免炫技、晦涩语法和不必要的复杂抽象。

#### 测试设计

- **优先黑盒测试和集成测试。** 从真实入口检查可观察的行为，关键流程做端到端验证。减少只复述内部实现的细碎测试。
- **预期结果要有独立依据。** 有可靠参照时优先做差分测试，让双方用相同输入独立计算。不要照抄被测算法生成答案。出现差异时先核对定义、参数和口径。
- 单元测试重点覆盖复杂算法、边界、不变量和难以集成复现的故障。外部服务可用替身，被测逻辑实际执行。反例要核对失败原因和阶段。
- 用有代表性的小样本，兼顾耗时、峰值内存和维护成本。合并低价值重复测试，保留关键覆盖。不得靠放宽容差、削弱断言或跳过失败换取通过。

#### Just 命令

**统一用 Just。** 把复杂工具链和多步操作写进配方，不另造入口。缺少依赖时，命令应明确报错，说明缺什么、由宿主机还是开发容器提供、如何补齐。

- 只计算 `just <命令名>` 之后的参数，按命令定义的总数判断，包含可选参数和开关。
- 命令只定义一个参数，且需要传值、含义明确时，可以用位置参数。例如，若 `report` 只接收一个文件，可写 `just report result.json`。
- 命令定义了两个或更多参数时，即使只传一个也用长选项。带值参数写成 `--name=value`，布尔开关一律写成 `--flag`。多词名称用 `kebab-case`，如 `--dry-run`。
- 用 Just 原生的 `[arg("name", long)]` 等语法声明参数并写明用途，避免在脚本里重复解析。
- 直接转发已有 CLI 时，沿用它的参数约定。内部脚本可按需使用位置参数。

用 `just --list` 查看可用命令，用 `just --usage test` 查看 `test` 的参数。以下是常见写法，按需选用，以各项目的实际定义为准。

| 命令示例 | 用途 |
| --- | --- |
| `just setup` | 准备开发环境和依赖 |
| `just check` | 静态检查，不改写源码 |
| `just test` | 默认只运行全量离线测试 |
| `just test --scope=full` | 显式选择全量离线测试 |
| `just fmt` | 格式化源码，会改写文件 |
| `just build` | 构建程序，不自动部署 |
| `just deploy --target=local --build --restart` | 构建成功后重启本地实例 |

在线测试通过独立的 Just 命令显式运行，不由 `just test` 触发。新增在线测试须明确授权。

#### 执行与资源

- 遵守项目的资源限制和部署约定。保护凭据、用户数据和运行中的服务。清理或替换资源前确认归属和影响。
- 按任务约定的范围和命令验证。没有正式任务的小改动只做必要验证。验证期间保持被测内容不变，修复后重跑受影响的检查。只读检查可以产生缓存，不能自动改写受控文件。
- 在线请求设置超时并限制重试次数，明显异常时停止相关操作并报告。临时诊断独立存放，显式运行，用完清理。
- 全量离线和在线测试分别计时，纯测试各不超过 10 分钟，目标 5 分钟，项目有更严要求时从严。编译、链接和首次准备依赖另计，不能因编译慢或暂时无输出就重启或终止。
- 检查失败、警告、弃用提示和异常跳过，先查原因再处理。不能事后改写验收标准。未验证的范围和未解决的问题如实说明。

## 二、本项目特有规范

### Project Vision

PostFoundry 的最终目标是让 Codex 中的 AI 成为少量自有 X 账号的无人值守技术新闻运营助手：持续发现热点、查找和核验资料、形成选题、生成草稿、按安全边界发布，并读取表现数据形成可审计事实。

这个项目不是水军系统、刷量系统或批量账号操控系统。它不做自动点赞、关注、骚扰式回复、互赞互转、趋势操纵、网页登录自动化或反检测浏览器。账号内容应像可靠编辑发出的自然新闻推送：事实优先、信息密集、判断克制，同时系统必须保持可审计、可配置、可回放，并且不伪造互动、不绕过平台规则。

后续任务如果在“工程基础设施”和“运营闭环”之间取舍，应优先服务这个闭环：

* 发现公开热点和高质量资料，包括 X 公开数据、Hacker News、项目官网、论文/文档、公司博客、主流科技媒体和市场公开信息。
* 按账号定位筛选、排序和去重。
* 生成符合账号定位、证据边界和参考例库的新闻推送草稿。
* 在安全边界内排程和发帖。
* 用第三方公开数据 API 读取表现和评论。
* 把表现和评论保存为客观审计事实，由运营者或外层 Codex 显式调整账号 prompt。

### X Access Boundary

严禁使用浏览器自动化、MCP 浏览器、Playwright、网页登录态、cookie、密码、反检测浏览器或模拟真人轨迹访问 `x.com` 做读取、验证、发帖或账号操作。

PostFoundry 的 X 边界固定为：

* X 官方 API 只用于发帖、OAuth token 校验、OAuth token 交换 / 刷新等官方允许的账号动作。
* 第三方公开数据 API 只用于读取公开 X 数据；当前第一版 adapter 是 TwitterAPI.io。
* 真实发帖后的读回验证必须使用第三方公开数据 API，例如 TwitterAPI.io `GET /twitter/tweets` 按 tweet id 查询，不得打开 `x.com` 页面人工观察或用 MCP 截图确认。
* 真实发帖测试禁止发布带有 `test`、`smoke test`、`PostFoundry`、task 编号、调试痕迹或明显机器人语气的文案。即使是测试，也只能发布来自当轮已核验资料、自然克制且具有真实新闻价值的正文；没有合格材料时必须 skip，不得为了测试编造文案。
* 任何默认测试、debug、验收、排障和报告都不得要求 agent 打开 `x.com`。
* OAuth 首次授权如果需要浏览器登录，只能由用户在自己的浏览器中手动完成；agent 只允许生成 / 打印授权 URL 和监听本地 callback，不得代开、代登、截图或读取页面。

如果第三方公开数据 API 暂时未索引新内容，应记录为 provider 延迟或未覆盖风险；不得退回浏览器访问 `x.com`。

非 X 网页资料可以作为研究和核验来源，例如 Hacker News、项目官网、论文/文档、公司博客、主流科技媒体和市场公开信息。这个例外不改变 X 边界：任何 X 数据读取仍然必须走 X 官方 API 或第三方公开数据 API，不得打开 `x.com`。

### Codex Runtime Boundary

PostFoundry production drafting uses the Codex CLI runtime available in the current environment, not an OpenAI API-key draft service. In Podman or other containers, the only supported auth setup is logging in inside that container with `just local-codex-login`, which runs `codex login --device-auth`. Do not document or implement copying host `~/.codex/auth.json`, bind-mounting the host `.codex` directory, or using OpenAI API-key auth as the supported path for this project.

Use `just local-codex-version` and `just local-codex-status` for local checks. `just debug-online-codex-smoke` performs a real Codex model call and is manual-only. Production draft generation also calls `codex exec`; default tests and Close Gate must use fake/offline runners rather than real Codex calls.

Production and debug drafting must use a fresh `codex exec --ephemeral` invocation every time. PostFoundry must not resume Codex threads, persist thread ids, read or write session metadata, or expose session directory, age, and reset controls. Stable editorial behavior comes from the complete account prompt and current-run inputs, not hidden conversation history.

The account prompt is the only persistent editorial state. Production must not derive or inject editorial guidance from the ledger. It may pass minimal same-account recently published posts only for topic and wording duplicate avoidance.

The committed example prompt defines the minimum corpus contract: at least 12 automatic examples covering six news categories, two verified-link manual candidates, and six rejected-output rewrites. Production and preview must never edit an account prompt. A user or outer Codex may edit it only through an explicit file-edit request.

### Autonomous Publishing Boundary

Production content decisions are only `publish` or `skip`; provider, parse, ledger, and X write errors are runner failures. Production must never create an approval task, wait for a Telegram reply, or track whether an operator later posts a candidate.

Automatic X posting is allowed only for eligible no-link plain text within the short-post limit and account frequency guards. A body containing exactly one non-short URL from current-run verified source metadata must be skipped; it may produce a deduplicated, daily-limited Telegram candidate notification. Telegram is optional and best-effort, so missing credentials or notifier failure must not change the content decision, runner outcome, or exit code. Ordinary skips and one-off transient errors must not notify.

Selective Telegram notifications are limited to verified-link manual candidates, provider authentication failures, and repeated same-provider/stage incidents that reach the configured threshold. The program only sends the notification; it never waits for, polls, or records the operator's later handling.

### Isolated Research Preview Boundary

`just debug-online-research-preview --account ...` is the only supported no-post online research entrypoint. It may accept only account, secrets-file, source request budget, and per-query limit arguments. It must use in-memory storage and the shared research/draft/content-gate core, and must not construct a production lock, production database, X writer, Telegram sender, or final-action executor.

The preview prints one `research_preview_v1` JSON report to stdout and progress/errors to stderr. It does not edit the prompt or continue into production. A user may explicitly ask an outer Codex to run one preview, analyze the report, and edit a named prompt file; that authorization does not include another preview, production, X API, OAuth, Telegram, or any other online action.

### Online And Cost-Bearing Runs

在线测试、真实外部服务调用和可能计费的命令不得自动化运行。`debug-online-*`、`prod-online-*`、`debug-online-codex-smoke`、`codex exec` 真实模型调用、X OAuth token endpoint 调用、真实发帖、第三方 API 读回验证和任何 TwitterAPI.io / X official 在线请求，都只能在用户当前明确要求时手动执行。

这些命令不得进入默认 `just test`、CI、定时回归、"run all"、agent 自主 Close Gate 或自动补验流程。默认验证只允许使用离线入口，例如 `just check`、`just test` 和 `test-offline-*`。如果在线验证没有执行，报告应写清未执行原因和残余风险，而不是自动调用付费或真实 API 补齐。
