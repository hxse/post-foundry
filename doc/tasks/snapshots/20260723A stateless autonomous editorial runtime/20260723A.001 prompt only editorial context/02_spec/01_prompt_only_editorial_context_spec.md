# Prompt-Only Editorial Context Spec

## 任务边界

本任务交付固定章节 Markdown prompt contract、确定性搜索种子 parser 和 once-only prompt 的彻底退出。实现完成后，不存在任何 CLI 参数、executor 字段、helper、ledger metadata、测试 fixture 或文档能在运行时向账号 prompt 拼接第二段自然语言。

Codex session 和 account memory 在本 task 后仍可能存在于旧主链，但它们不得被扩展或包装成新的 prompt 能力，并分别由 `20260723A.002` 与 `20260723A.003` 删除。最终新闻示例正文由 `20260723A.006` 填充；本任务只冻结 corpus contract 和示例占位不得进入真实生产的校验规则。

## 任务规范

### Editorial prompt 文件

每个账号必须通过 `secrets/accounts.local.json` 的 `initial_prompt_path` 引用 `secrets/**/*.md`。内联 `initial_prompt` 退出正式 contract，避免长 prompt、示例 corpus 和版本维护出现两种载体。路径必须继续防止绝对路径、目录穿越和 symlink 逃逸。

Markdown 必须包含且只识别以下一级或二级章节语义：

1. `账号定位`
2. `公开 X 搜索种子`
3. `来源与事实规则`
4. `选题规则`
5. `写作规则`
6. `合格参考示例`
7. `不合格示例与改写`

章节标题允许前缀 `#` 或 `##`，但标题文字必须精确匹配。章节顺序固定，内容均不能为空。

### 搜索种子

`公开 X 搜索种子` 章节只接受 Markdown bullet，每行一个查询：

```md
## 公开 X 搜索种子

- OpenAI API
- open source AI agent
- NVIDIA inference
```

去掉 bullet 和首尾空白后，查询必须为 2–80 个字符；大小写不敏感去重；至少 1 条，最多 30 条。parser 只读取该章节，不再扫描“账号方向”“内容方向”等自由文本。占位符、`replace_with`、`{topic}`、debug/test/PostFoundry 标记必须使 preflight 失败。

### Prompt artifact

加载结果包含：

```ts
type EditorialPrompt = {
  accountKey: string;
  source: "file";
  prompt: string;
  promptSha256: string;
  promptPath: string;
  publicXSearchSeeds: string[];
};
```

`promptSha256` 对 trim 后的完整 Markdown 计算；任何规则或示例变化都会改变 hash。plaintext 可以传给当次 Codex，但不得写入 runtime ledger、session metadata、API audit 或 CLI progress。

### 删除 once-only prompt

以下公开面全部删除：

* `--one-time-prompt`
* justfile `one_time_prompt`
* runner args 的 `oneTimePrompt`
* executor 的 `oneTimePrompt`
* prompt composition helper 和长度上限
* `one_time_prompt_sha256`
* README、测试和 task/current docs 中的推荐写法

旧参数必须由参数 parser 以 unknown argument 失败，不得被忽略。

### 示例 corpus contract

`合格参考示例` 至少包含 12 个 `### 示例 N`，编号标题不得重复。每个示例必须同时给出 `类别：`、`输入事实：` 和 `合格输出：`，其中 `类别` 必须覆盖产品发布、开源项目、论文、公司动态、市场数据和不确定消息。自动发布正例不得包含 URL。

`不合格示例与改写` 至少包含 6 个 `### 反例 N`。每组必须给出 `问题类型：`、`输入事实：`、`不合格输出：`、`问题：` 和 `合格改写：`，其中 `问题类型` 必须覆盖感慨式空话、强行反转、营销号、报告腔、事实不足和模板重复。数量与结构由离线测试验证，真实示例内容在 `20260723A.006` 落地。

`合格参考示例` 还必须至少包含 2 个 `### 人工发帖候选 N`。每组必须给出 `输入事实：`、`候选输出：`、`链接核验：` 和 `下游结果：`；候选输出只能保留一个已核验的 `http(s)` 来源链接，链接核验字段必须含“已核验”，下游结果必须同时含 `skip` 与 `manual_publish_candidate`。它们不计入 12 个自动发布正例，防止模型把“带链接”误学成自动发布资格或内容失败。

## 示例

### 最小有效 prompt

```md
# 账号定位

面向中文技术从业者推送可核验的 AI、开发工具和基础设施动态。

## 公开 X 搜索种子

- AI inference

## 来源与事实规则

关键事实必须能在给定 evidence 或非 X 官方来源中核验。

## 选题规则

优先具体发布、性能变化、价格变化和会影响开发者的兼容性变化。

## 写作规则

事实在前，判断在后；不用标题、列表和强行情绪。默认不带链接；只有原始链接本身具有发布价值且 URL 来自本轮 evidence 时才保留一个链接，交由下游通知人工自行发布。

## 合格参考示例

### 示例 1
类别：产品发布
输入事实：项目发布 v2，移除旧 API。
合格输出：项目刚发布 v2，旧 API 同时被移除。已经接入旧版本的团队需要先处理兼容性，升级不只是换个版本号。

### 人工发帖候选 1
输入事实：项目发布 v2，官网原始公告链接已经核验。
候选输出：项目发布了 v2，完整兼容性说明值得直接看原始公告：https://example.com/release-v2
链接核验：已核验，且来自输入事实。
下游结果：skip + manual_publish_candidate

## 不合格示例与改写

### 反例 1
问题类型：强行反转
输入事实：项目发布 v2，移除旧 API。
不合格输出：真正值得关注的从来不是版本号。
问题：没有事实主体，强行制造转折。
合格改写：项目刚发布 v2，并移除了旧 API。现有集成升级前需要先检查兼容性。
```

该示例只说明结构；最终 example prompt 因 corpus 数量不足不能通过 production preflight。

### 必须失败

```bash
just prod-online-run-once --account zh-tech --one-time-prompt "临时方向"
```

失败原因必须是 unknown argument，且在打开 DB、调用 Codex或访问 provider 前结束。

## 测试

离线测试必须覆盖：

* 正确加载固定章节 prompt、搜索种子和稳定 hash。
* 缺章节、乱序章节、空章节、重复/过多/非法/占位搜索种子失败。
* 内联 prompt、绝对路径、目录穿越和 symlink 逃逸失败。
* prompt plaintext 不进入 ledger、progress 或错误输出。
* once、loop 和 debug 只从同一 `EditorialPrompt` 获得搜索种子与完整文本。
* corpus 明确区分无 URL 自动发布正例与已核验单链接人工候选，后者不会被模型或 parser 标记为自动发布。
* 旧 `--one-time-prompt`、just 参数、executor 字段和 metadata key 均不存在。
* 默认 `just check`、`just test` 通过且无 warning/error。

本 task 不执行真实 Codex、TwitterAPI.io、X API 或其他在线验证。
