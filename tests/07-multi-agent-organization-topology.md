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

### 7.1

**(a)** 命令：

```bash
find . -name "TaskBoardGAgent.cs"
```

输出第一行：

```text
./src/Aevatar.Foundation.Core/MultiAgent/TaskBoardGAgent.cs
```

**(b)** `Aevatar.Foundation.Core` 在 `CLAUDE.md` / `docs/canon/architecture-vocabulary.md` 的语境里属于 **Foundation 层的 Core 项目 / 核心模块**，不是 application-level example，也不是 `examples/` / `samples/`。

可引用 `docs/canon/architecture-vocabulary.md` 原文：

> `Module | Actor / GAgent / 项目（Aevatar.<Layer>.<Feature>） | 任何"接口 + 实现"的单元，尺度无关；在 aevatar 主线上最常落到 Actor / GAgent / 一个 .csproj。`

按 `Aevatar.<Layer>.<Feature>` 解析，`Aevatar.Foundation.Core` 的 `<Layer>` 是 `Foundation`，所以它属于 Foundation 层的 Core 项目。`CLAUDE.md` 也把 `Aevatar.Foundation.*` 列为 `src/` 生产代码范围。

**(c)** 存在 4 条矛盾：

- 仍在 Foundation 核心层
- 仍像平台 primitive 暴露
- 未退回 examples/samples

### 7.2

**(a)** 至少两个入口：

- `src/Aevatar.Foundation.Abstractions/IActorRuntime.cs::LinkAsync` / `UnlinkAsync`
- `src/Aevatar.Foundation.Runtime.Implementations.Orleans/Actors/OrleansActorRuntime.cs::LinkAsync` / `UnlinkAsync`

这两个是 **抽象 + 实现** 的一对。抽象接口里 `LinkAsync` 注释为 `Creates a parent-child link by attaching childId under parentId`；Orleans 实现里会调用 `parent.AddChildAsync(childId)`、`child.SetParentAsync(parentId)`，并通过 `StreamForwardingRules.CreateHierarchyBinding(parentId, childId)` 建立层级转发绑定。

另一个独立读侧入口是：

- `src/Aevatar.Foundation.Abstractions/IActor.cs::GetParentIdAsync` / `GetChildrenIdsAsync`

**(b)** loning 的反问对应 `CLAUDE.md` 的 **业务推进内聚** 约束：workflow / agent 已经定义自己处理什么消息、如何处理，actor 等 inbox 消息即可，任务推进应在 Actor 事件处理流程内完成，而不是再通过外部 `TaskBoard` 去“拿任务”。

可引用原文：

> `业务推进（成功/失败/分支/重试）在 Actor 事件处理流程内完成，保证顺序性与可重放性。`

**(c)** 仅靠三件套不容易表达 “某个 GAgent 的可交互协议面”：它能接收/发出哪些事件、超时/重试如何定义、能否跨 scope 寻址、哪些事件需要 approval；需要补 Agent-to-agent protocol descriptor 这类 schema-level 元数据，而不是新增 TeamManager/TaskBoard 平台 primitive。

### 7.3

**(a)** 当前 `StreamingProxyGAgent` 的真实职责是：**群聊房间 broker，维护参与者与消息。**

证据是 `agents/Aevatar.GAgents.StreamingProxy/streaming_proxy_messages.proto` 里的 `StreamingProxyGAgentState` 字段：`room_name`、`participants`、`messages`、`next_sequence`、`terminal_sessions`。

**(b)** `SessionStreamGAgent` 真正想抽象的是：**session=actor 的外部长连接流会话。**

它关注的是 SSE / WebSocket / WebRTC / provider stream 等长连接会话的 frame 序号、顺序保证、重连接续、能力协商、心跳状态和生命周期状态，而不是群聊房间业务状态。

**(c)** 给 `RoleGAgent` 新增强类型 `RoleStreamFrameEvent` proto（`oneof text/audio/image/video/tool/control`，带 `session_id`、`sequence`、`direction`），并在 `RoleChatSessionState` 增加 frame sequence 子状态，让多模态输入/输出都走同一流帧契约，而不是只靠 `prompt/content` 文本字段加零散 `MediaContentEvent`。
