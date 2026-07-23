# 问题背景与方案取舍

## 使用场景

运营者修改长 prompt 后，需要先看一轮真实资料会被怎样检索、选题和写作，再决定是否交给无人值守 production。外层 Codex 也可以在用户当轮明确要求在线调试时运行同一命令，读取结构化报告，修改 ignored prompt，再按需重复预览。

## 当前痛点

现有 `debug-online-post-preview` 通过 production operation executor 的 `mode=preview` 工作。它共享账号 lock、Codex session 和默认 production DB，完整执行 policy 后才把 final action 替换为 preview noop。虽然不会发帖，但会写 production ledger，并且 publisher/notification dependency 仍存在于 executor construction。

这使“不会发帖”依赖运行时 mode 分支，而不是依赖结构上的能力缺失。debug 结果也混入 production history，可能影响 cooldown、近期去重、memory 或后续分析。用户真正需要的是调研和文案观察，不是模拟一条 production action。

## 候选方案

### 保留 production preview mode，改用独立 session/DB

仍需构造带 final action 能力的 production executor，安全保证依赖 mode 判断，也继续维护两种 executor 行为。

### 完全复制一套 debug pipeline

隔离最强，但 source、topic、draft 和 gate 会与 production 漂移，预览结果不能代表真实生产。

### 抽取共享 research core，debug 在 action boundary 前停止

production 与 debug 共用内容主链；production 再接 operational policy 和 publisher，debug 只构造报告。debug 类型和依赖图中根本没有发帖能力。

## 取舍结论

采用共享 research core。debug 使用临时 in-memory repository 满足现有内部 ledger contract，并在进程结束时丢弃；最终报告通过 stdout 暴露必要 evidence 和 provider usage。production DB、lock、X credential 和 publisher 均不进入 debug 依赖图，从结构、测试和运行输出三层证明 no-post。
