# 执行计划

## 阶段 1：落地最终 example prompt

* 按 `.001` Markdown contract 重写 `secrets/prompts/zh-tech.example.md`。
* 先建立 12 个自动发布正例、2 个带链接人工候选与 6 组反例的类别矩阵，再写具体文本，避免示例集中在同一结构。
* 增加 corpus parser/structure/category/placeholder/禁用指令测试。
* 人工通读全部示例，检查事实均为教学材料、句式足够多样、反例不会被误当指令。

## 阶段 2：Current Docs Gate

* 建立或重写 stateless editorial runtime、account prompt、autonomous publishing 和 research preview active specs。
* 编写 production runbook 与 prompt tuning/no-post preview guide。
* 重写 README 最短入口和 Podman/Codex 登录说明。
* 对 AGENTS 做完整人工审阅，删除“账号记忆/session/Telegram 人审”旧要求，写入 prompt-only、ephemeral、publish/skip、低频非阻塞通知和在线 debug 新边界。
* current docs 不写迁移历史；演进关系只在 task index。

## 阶段 3：全仓 Legacy Kill

先以 root 与六个子任务的 Legacy Kill List 建立逐项扫描表，再覆盖：

```text
src/
tests/
package.json
justfile
secrets/*.example.*
README.md
AGENTS.md
doc/tasks/active_specs/
doc/guides/
doc/tasks/index/
```

发现旧 alias、fallback、disabled module、旧 type、旧 fixture、旧 schema field、旧 error 或旧推荐写法时直接删除。不得为通过旧测试恢复兼容 helper；应重写测试 oracle 对齐最终 contract。

### Legacy Kill List

本 task 继承 `20260723A/03_execution/01_execution_plan.md` 及 `.001`–`.005` 的全部清单，重点最终确认：

* one-time prompt 全链为零
* PostFoundry Codex session lifecycle 为零
* account memory/reflection 为零
* human review/Telegram 审批与旧 manual workflow 为零
* Telegram 只剩 selective notification、通用 provider、optional secrets 和 connectivity debug
* old policy/profile 为零
* production preview mode 为零
* 旧感慨式 prompt/current docs 为零
* compatibility/alias/fallback/dual-write 为零

只有历史 snapshots 中的旧术语可以保留。当前 task spec 和 review 中为说明删除目标出现的旧词不计为 runtime/current-doc 遗留。

## 阶段 4：验证与审阅

1. 顺序运行 prompt focused tests。
2. 顺序运行所有受影响模块 focused tests。
3. 运行 `just check`。
4. 运行 `just test`。
5. 运行最终 legacy scan 和 current docs link/path 检查。
6. 完成文档到代码映射、AI post-review、Breaking Close Gate 和 milestone active spec drift review。

任何 warning、error、旧入口仍可运行、旧字段被静默接受、prompt corpus 缺类或 current docs 漂移都阻断交付。

## 在线验证

本 task 不自主执行真实 preview 或 production。只有用户当轮明确要求时，才可以手动运行一次 `debug-online-research-preview` 检查真实文案；即使运行，也不得自动接 production。未运行在线 preview 时，在 review 中记录“离线 contract 已验证，真实模型文案仍需用户手动观察”的残余风险。

## 完成定义

本 task 完成即整个 `20260723A` milestone 完成。不存在“先保留旧模块以后再删”的后续任务；如果 Legacy Kill List 任一项未清零，必须在本 task 内修完，不能把它降级为兼容或残余风险。
