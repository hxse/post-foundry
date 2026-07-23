# 问题背景与方案取舍

## 使用场景

运营者希望所有长期编辑经验都能在账号 prompt 中直接看到、修改和回滚。如果表现数据说明某种写法需要调整，应由用户或外层 Codex 在 no-post preview 后显式修改 prompt，而不是让生产进程自动从 ledger 生成一句模糊 hint，并在下轮悄悄改变模型行为。

## 当前痛点

当前 account memory 会遍历同账号 AI runs、decisions、actions、evidence 和 events，生成 outcome counts、topic memory、trace summaries、next-run hints 和 performance snapshot，再注入 draft request。reflection 又能把 memory 写回新的 AI run 和 runtime evidence。

这套链条没有真正的效果归因：发帖后的即时指标、是否进入 human review、是否被 gate 拦截都会被压缩成模板化 lessons。它既可能重复 prompt 已有规则，也可能因为样本少或即时 readback 把噪声当经验。更重要的是，它形成了 prompt 之外的第二编辑状态。

## 候选方案

### 保留 memory，但默认不注入

代码、类型、测试和 event 仍然存在，未来容易重新接回；禁用开关也会成为新的配置面。

### 把 memory 导出为 prompt patch 建议

它仍让生产系统自动解释历史表现，只是把隐式注入改成半自动写 prompt。效果归因和审批 workflow 会继续扩大范围。

### 删除内容 memory，仅保留运行事实

近期已发布文本继续用于安全去重；其他历史事实只用于审计和人工分析，不进入模型。长期规则全部由 prompt 显式表达。

## 取舍结论

采用彻底删除。PostFoundry 不再拥有“学习”“反思”或“自动沉淀”模块。客观 ledger 与编辑 prompt 是两条单向边界：production 可以写运行事实，draft 可以读取明确的近期发布记录用于去重，但不得把历史表现转换成新的内容规则。prompt 调优只发生在显式人工/debug 工作流中。
