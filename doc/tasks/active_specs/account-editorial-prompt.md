# Account Editorial Prompt

## 文件与持久性

每个账号通过 `secrets/accounts.local.json` 的 `initial_prompt_path` 指向一个位于
`secrets/` 下的 Markdown 文件。真实 prompt 被 gitignore；仓库提交
`secrets/prompts/zh-tech.example.md` 作为结构和文风基线。runtime 只把 prompt
SHA-256 写入 ledger，不保存明文。

## 必需结构

以下章节必须按顺序出现且非空：

1. `账号定位`
2. `公开 X 搜索种子`
3. `来源与事实规则`
4. `选题规则`
5. `写作规则`
6. `合格参考示例`
7. `不合格示例与改写`

搜索种子必须是 1–30 个唯一 Markdown bullet，每项 2–80 个字符。它们是公开 X
provider 的确定性查询输入，不应包含调试词或占位符。

## 新闻推送文风

正文像可靠编辑给技术从业者推送一项值得知道的变化：

* 先写清主体和变化，优先给版本、数字、价格、时间、兼容性或范围；
* 再说明影响对象、门槛、限制或 evidence 能直接支持的克制判断；
* 默认 2–4 个自然句子，只处理一个核心事件；
* 不使用标题、Markdown、列表、hashtag、emoji、营销词或固定反转；
* 不补写来源中不存在的因果、动机、市场结论和预测；
* 核心事实不足、只有传闻或与近期正文重复时输出 skip。

自动发布正文默认没有 URL。一个来自本轮 evidence 的已核验非短链只有在原始公告
确实承载不可压缩信息时才可保留；这类正文进入 `manual_publish_candidate`，不会
自动发布。

## Reference Corpus

合格例库必须恰当覆盖六类新闻，并至少包含 12 个自动发布正例，每类至少 2 个：

* 产品发布
* 开源项目
* 论文
* 公司动态
* 市场数据
* 不确定消息

另需至少 2 个链接人工候选。每个候选包含输入事实、已核验 URL、合格输出、
`skip / manual_publish_candidate` 下游结果和编辑说明。

反例至少 6 组，覆盖感慨式空话、强行反转、营销号、报告腔、事实不足和模板重复；
每组包含输入事实、不合格输出、问题和合格改写。示例事实必须声明为教学材料，
不得被当成本轮 evidence。

## 修改权限

production 和 preview 都不会写 prompt。用户可以直接编辑，或明确委托外层 Codex
在读取 preview report 后编辑。每次修改都应先通过离线 parser/corpus tests；
真实 preview 仍需用户当轮授权。
