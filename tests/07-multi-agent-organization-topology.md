# 题 07 — Multi-Agent 组织拓扑现状

> 满分：10 分
> 必读：
> - Discussion #568 §5 "Multi-Agent"（**重写后版本**，含 loning 的"按公司组织架构设计"reply 串）
> - [docs/adr/0006-multi-agent-evolution.md](../docs/adr/0006-multi-agent-evolution.md)
> - `src/Aevatar.Foundation.Core/MultiAgent/TaskBoardGAgent.cs`
> - `src/Aevatar.Foundation.Core/MultiAgent/TeamManagerGAgent.cs`
> - `test/Aevatar.Foundation.Core.Tests/MultiAgent/*`

## 题面

Discussion #568 §5（重写版）的核心结论：

1. Aevatar 平台层只需要 **3 个 primitive**：GAgent、parent/child link、消息。
2. `TeamManagerGAgent` / `TaskBoardGAgent` **不再是平台 primitive**，应"退回 application-level example pattern"——具体到代码上 §5 写过一行明确建议：*"`TaskBoardGAgent` → 同上，作为'分发部门'的具体实现示例 ... 移到 `examples/` 或 `samples/`，命名改为业务名"*。

但如果你 `find . -name "TaskBoardGAgent.cs"`，会发现它**当前还住在** `src/Aevatar.Foundation.Core/MultiAgent/` ——这是平台基础层，不是 examples。

### 7.1（4 分）现状盘点

- (a) 用 1 行 `find` 或 `rg` 命令证明 `TaskBoardGAgent` 当前的位置。把命令和**输出第一行**贴在答题区。
- (b) `Aevatar.Foundation.Core` 这个项目在 CLAUDE.md / `docs/canon/architecture-vocabulary.md` 的语境里属于哪一层？请引一句原文。
- (c) 把 `TaskBoardGAgent` 留在 `Foundation.Core` 而不挪到 `examples/`，与 §5 重写后的结论之间存在**几条矛盾**？逐条列出（不少于 2 条），每条 ≤ 25 字。

### 7.2（3 分）平台 primitive 三件套是否当前已足够

§5 主张：**"GAgent + parent/child link + 消息"** 已经够用，多 worker / reviewer / 任务分发都是这三件套的运行时编排。

- (a) 在仓库里**至少给出 1 个**（最好 2 个）当前已经实现的、能证明 "parent/child link" 是平台一等概念的 API 入口（写出 `路径::方法名`）。如果给出 2 个，请说明它们是**抽象 + 实现**（interface ↔ impl）的一对，还是**两个独立入口**。
- (b) loning 的反问：*"我通过 workflow 已经明确定义了我处理什么消息, 我如何处理. 那我等着消息来就可以了. 然后有 StreamProxy 把外部的事件传进传出系统. 我为什么还要关心去哪里拿任务?"* — 用一句话翻译这条反问对应到 CLAUDE.md 中**哪条强制约束**（§"Actor 设计原则" 或 §"Actor 执行模型" 里的某条）。
- (c) **反方向**：列出**一个**仅靠 "GAgent + parent/child + 消息" **不容易表达**的需求，并简述需要补什么（典型例子可在 §5 "主要缺口" 段找到）。

### 7.3（3 分）StreamProxy 的命名歧义

Issue #560 提示了一个命名警告：

> Auric 提到的 `StreamProxyGAgent` **不等于**现存的 `agents/Aevatar.GAgents.StreamingProxy/StreamingProxyGAgent.cs`（那是群聊房间 broker，做 `Messages[] / Participants[]` 状态机）。

请回答：

- (a) 当前 `StreamingProxyGAgent` 的**真实职责**是什么？用一句 ≤ 30 字 的话概括（先打开它的 State 类型看字段）。
- (b) Issue #560 RFC 里讨论的 `SessionStreamGAgent` 真正想抽象的是什么？用一句 ≤ 30 字 的话概括。
- (c) §5 的 loning reply 中提到："*StreamProxyGAgent 未来支持多模态的话, 那么 RoleGAgent 现在不能处理多模态. 整个体系感觉是要用策略模式之类的.*" — 把这条话转写成：**当前 `RoleGAgent` 的输入 / 输出契约面向多模态需要补什么**？给一个具体改造点（一句话即可，可以是新 proto field、新 message、新 sub-state）。

## 答题区

### 7.1 现状盘点

(a) 命令与输出第一行：

```bash
$ find . -name 'TaskBoardGAgent.cs' -o -name 'TeamManagerGAgent.cs' | sort
./src/Aevatar.Foundation.Core/MultiAgent/TaskBoardGAgent.cs
```

(b) `Aevatar.Foundation.Core` 属于 Foundation 核心层。`docs/canon/architecture.md` 写：`Aevatar.Foundation.Core # 核心层：GAgent 基类、Pipeline、上下文与守卫`（`docs/canon/architecture.md:15-17`），并说 `Foundation 只保留稳定原语`（`docs/canon/architecture.md:45-49`）。

(c) 至少两条矛盾：

1. #568 §5 说平台 primitive 只有 GAgent、parent/child link、消息。
2. `TaskBoardGAgent` 仍在 Foundation 核心层，像平台 SDK primitive。
3. #568 §5 建议移到 examples/samples 并改业务名，当前未迁移。
4. `TaskBoardGAgent` 自带 claim/blocked-by/auto-assign 业务语义，超过最小 primitive。

### 7.2 三件套是否足够

(a) parent/child link 证据：

1. 抽象：`src/Aevatar.Foundation.Abstractions/IActorRuntime.cs::LinkAsync/UnlinkAsync`（`IActorRuntime.cs:32-36`）。
2. 实现：`src/Aevatar.Foundation.Runtime.Implementations.Orleans/Actors/OrleansActorRuntime.cs::LinkAsync`，写 `parent.AddChildAsync`、`child.SetParentAsync`、`UpsertRelayAsync`（`OrleansActorRuntime.cs:96-111`）。

这是一对 interface ↔ impl。

(b) loning 的反问对应 CLAUDE.md §Actor 执行模型 — query 与 command 边界分清 / 跨 actor 等待 continuation 化：worker 不应轮询“去哪拿任务”，而应接收消息并在 actor turn 内处理，跨 actor 协作靠 command/event + continuation。

(c) 不容易表达的需求：多人并行修改同一 artifact 后合并/评审。需要强类型 artifact lease、conflict detection、merge result、review decision readmodel；#568 §5 也把 artifact/work lease/merge/review 列为缺口。

### 7.3 `StreamProxy` 命名歧义

(a) 当前 `StreamingProxyGAgent` 是群聊房间 broker：持有 `room_name/messages/participants/terminal_sessions`，广播群聊消息，不直接调 LLM（`StreamingProxyGAgent.cs:12-17`；proto 字段见 `streaming_proxy_messages.proto:25-30`）。

(b) #560 讨论的 `SessionStreamGAgent` / `StreamSessionGAgent` 抽象的是外部长连接 session：lifecycle、seq、ack、heartbeat、reconnect、bounded replay，不拥有业务事实。

(c) `RoleGAgent` 需要把输入/输出从纯 text 扩成 typed multimodal message，例如在 `ChatRequestEvent`/reply event 增加 `repeated ContentPart input_parts` 与 `repeated OutputFrame output_frames`，并用策略接口处理 text/audio/image/video 的 streaming/replay。
