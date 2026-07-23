# Prompt Tuning and Research Preview

## 适用场景

当搜索方向、选题、证据取舍或正文文风不稳定时，修改账号 prompt 并运行一次隔离
preview。稳定性来自自包含规则与多样化输入→输出示例，不依赖上一次运行。

## 调优循环

1. 先运行离线 prompt/corpus tests。
2. 用户明确授权一次真实 preview。
3. 保存 stdout JSON，stderr 保留进度：

   ```bash
   just debug-online-research-preview --account zh-tech > /tmp/research-preview.json
   ```

4. 按下列顺序检查 report。
5. 显式编辑 `secrets/prompts/zh-tech.md`。
6. 再跑离线 tests；只有仍需观察时，用户再授权一次 preview。

preview 不会自动继续 production，也不会编辑 prompt。

## 如何读 report

* `source.queries`：搜索种子是否过宽、过窄或偏离账号。
* `source.materials`：核心事实是否来自足够可靠、足够新的资料。
* `topics.candidates`：评分是否把账号真正关心的变化排在前面。
* `topics.selected` / `selectionReason`：选题理由是否能回到 evidence。
* `draft.evidenceIds`：每个核心主张是否有本轮证据。
* `draft.postText`：第一处有效信息是否包含主体和变化。
* `contentGate`：empty/blocked 的原因应优先通过资料或规则修复，而不是降低安全 gate。
* `usage`：判断一次调试的 provider 成本，不以更多循环代替明确编辑。

## 修改哪一部分

* 搜索错：调整 `公开 X 搜索种子`，使用项目名、产品名和稳定主题词。
* 资料噪声大：收紧 `来源与事实规则`，明确首选来源和交叉核验条件。
* 选题偏：调整 `选题规则`，写清优先变化、影响对象和 skip 条件。
* 文风空泛：在 `写作规则` 强化事实锚点，并增加对应类型的合格示例和反例改写。
* 句式僵硬：增加不同句数、开头、判断力度和限制表达的合格示例，不增加固定模板。
* 经常补事实：补充“只能使用本轮 evidence”的边界，不在例库中放真实账号秘密。

不要为了让某一次候选通过而删除 evidence、URL、长度、重复或频率 guardrail。

## 外层 Codex

用户可以明确委托外层 Codex：

```text
运行一次 debug-online-research-preview，只分析 JSON report；
根据 evidence-first 新闻推送标准修改 secrets/prompts/zh-tech.md；
不要运行 production、X API、OAuth 或打开 x.com。
```

这份委托只授权一次可能计费的 preview 和指定 prompt 文件编辑。再次 preview、真实发帖
或其他 online 调用需要新的明确授权。外层 Codex 应报告修改了哪些规则/示例，以及
仍未通过真实模型验证的风险。

## 带链接候选

自动发布示例不含 URL。只有原始公告、迁移表或安全说明本身不可替代，且 URL 来自
本轮 evidence 时，正文才保留一个非短链 URL。report 中出现这种合格正文时，production
会 skip 并按预算尝试 Telegram 通知；prompt 不应指示模型绕开这条下游规则。
