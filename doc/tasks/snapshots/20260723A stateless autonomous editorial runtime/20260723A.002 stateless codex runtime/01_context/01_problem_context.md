# 问题背景与方案取舍

## 使用场景

同一个账号可能由长期 production loop、人工 no-post preview 和外层 Codex 调 prompt 交替运行。运营者需要确信 production 只受当前 prompt 和当前资料影响，不能因为之前某次 debug 讨论、旧新闻或错误指令留在 thread 中而改变行为。

## 当前痛点

当前 generator 会按账号从 `data/codex-sessions` 读取 thread id，默认永久复用，并让 once、loop 和 debug preview 共用同一个会话。session 文件本身虽然不保存 prompt plaintext，却会指向 Codex 内部完整对话。模型真实输入因此不只来自本次 request，prompt hash 也不能完整解释输出。

session age reset、手动 reset 和目录配置又把一个不应存在的隐藏状态扩展成多套运维参数。它增加了容器 volume、权限、过期和并发问题，却不能保证文风稳定；稳定性应由显式 prompt 和示例提供。

## 候选方案

### 保留 session，但让 debug 使用另一个目录

该方案只能减少 debug 污染，production 仍依赖不可见历史，并继续维护 session lifecycle。

### 每轮新 thread，但仍保存最后 thread id

保存却不消费的 metadata 没有产品价值，还会暗示未来可以恢复，形成遗留和并行 contract。

### 每轮 `--ephemeral`，完全删除 session

该方案让 invocation 输入显式、可测试、可复现，也直接删除 session 运维面。文风一致性由 prompt corpus 负责。

## 取舍结论

采用每轮 `--ephemeral`。production、loop 和 debug 都构造同一种无状态 invocation，不存在“production session”“debug session”或“下次是否 resume”的分叉。旧 session 文件只是版本升级前的本地孤立数据，新程序不迁移、不读取、不清理，源码和文档不保留任何 session lifecycle 能力。
