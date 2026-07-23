# Task Index

本目录记录正式 task 的历史检索入口。每个 task block 只记录摘要和单向演进关系，不承载当前实现真值。

查“现在是什么”时，优先看当前源码和已经冻结的 `doc/tasks/active_specs/**`；查“为什么这样改”时，再通过本目录定位相关 `doc/tasks/snapshots/**`。正在审阅但尚未落地的 task 只代表候选设计，不覆盖当前源码真值。

新 task 默认追加到当前活跃分片。单个分片接近 300 行时封存，并以 `NNN_<first_task_id>_<last_task_id>.md` 命名；新的活跃分片使用 `NNN_<first_task_id>.md`。每个 task block 固定只包含 `Summary` 和 `Relations`，关系由当前 task 单向指向旧 task。
