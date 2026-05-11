# 题 02 — 一次 Lark 群消息回复的模块依赖图

> 满分：10 分
> 必读：
> - `agents/Aevatar.GAgents.Channel.Runtime/Conversation/ConversationGAgent.cs`
> - `agents/Aevatar.GAgents.Channel.Runtime/Conversation/IChannelLlmReplyRunDispatcher.cs`
> - `agents/Aevatar.GAgents.NyxidChat/AgentRunDispatcher.cs`
> - `agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs`
> - `src/Aevatar.AI.Core/Chat/ChatRuntime.cs`
> - `src/Aevatar.AI.Core/Tools/ToolCallLoop.cs`
> - `agents/channels/Aevatar.GAgents.Channel.NyxIdRelay/`
> - [docs/adr/0009-channel-bot-callback-architecture.md](../docs/adr/0009-channel-bot-callback-architecture.md)
> - [docs/adr/0011-lark-nyx-relay-webhook.md](../docs/adr/0011-lark-nyx-relay-webhook.md)
> - [docs/adr/0014-interactive-reply-abstraction.md](../docs/adr/0014-interactive-reply-abstraction.md)
> - 提示：Issue #596 的 "目标架构" mermaid 是这条链路的**理想形态**抽象，但**当前代码已经走完了 Phase A**。请以仓库现状为准。

## 题面

一条用户消息从飞书侧发出，经 NyxID Relay 进入 aevatar，再产生一次 LLM 回复推回飞书。请回答下列问题。

### 2.1（4 分）画依赖链

按**调用 / 投递顺序**列出从 "NyxID Relay 调到 aevatar HTTP 端点" 起，到 "回执 chunk 走出 aevatar 进程" 为止，**消息穿过的每一个有名字的角色**。每一行写：

```
N. <项目相对路径>::<类型/接口名> — 它在这一拍干了什么（≤ 15 字）
```

要求：
- **不少于 7 行**，**不多于 12 行**。少写漏环节扣分，多写无关层也扣分。
- 至少出现一次 `EventEnvelope` 字眼或与之等价的投递载体说明。
- 如果一拍是**异步事件而非同步调用**，请在该行末尾用 `[event]` 标注。

### 2.2（3 分）边界

回答以下三个问题，每问 ≤ 30 字，必须**点到具体类型/方法名**：

- (a) `ConversationGAgent` **拒绝**承担哪一类执行职责？把那个职责现在落到哪个类承担？
- (b) `AgentRunGAgent` 用什么作为它的 `actorId`？这个 `actorId` 提供的是**寻址/幂等**还是**stale 守门**？stale 请求由**另一个**什么机制丢弃？请给出**两处源码 file::line**——一处指向 actorId 构造，一处指向 stale 实际判定。
- (c) 新进来的 `NeedsLlmReplyEvent` 从 `ConversationGAgent` 投到 `AgentRunGAgent` **有没有**经过 Projection Pipeline？为什么？

### 2.3（3 分）演进状态识别

下列**5 个名字**中：
1. `ChannelLlmReplyInboxRuntime`
2. `IChannelLlmReplyRunDispatcher`
3. `IChannelLlmReplyInbox`
4. `AgentRunGAgent`
5. `ToolCallLoop`

请回答：

- 先给出你实际跑过的 `grep` 或 `rg` 命令。
- 把 5 个名字分别归到下面 4 类之一，并各写一句证据：
  - `当前主链路`：一次 Lark 回复现在真的会经过它。
  - `保留的边界 / 适配点`：还在为当前链路服务，但不是执行主体（典型如 IO worker / 适配 port）。
  - `历史 / 已下线`：当前仓库不存在，或只剩文档、历史引用、测试迁移痕迹。
  - `待后续收敛`：当前仍在用，但 Issue #596 / Discussion #568 已把它标成历史包袱或后续拆解对象。
- 至少 2 个名字必须引用源码路径，至少 1 个名字必须引用 Issue #596 的原文或 `gh issue view` 输出。

> 说明：4 类中**允许有某一类为空**（只要 5 个名字全部分类完毕、证据成立即可）。如果你判定某类为空，请在答题区末尾写一句 *"X 类为空，因为 …"* 说明。把名字硬塞进不合适的类反而扣分。

## 答题区

我实际先跑了这些命令确认现状：

```bash
rg -n "ChannelLlmReplyInboxRuntime|IChannelLlmReplyRunDispatcher|IChannelLlmReplyInbox|AgentRunGAgent|ToolCallLoop" agents src docs test -S
git ls-tree -r --name-only HEAD | rg 'ChannelLlmReplyInboxRuntime|IChannelLlmReplyRunDispatcher|IChannelLlmReplyInbox|AgentRunGAgent|ToolCallLoop'
gh issue view 596 --repo aevatarAI/aevatar --json title,body | jq -r '.title, .body'
```

当前源码状态显示 Phase A 已落地，`AgentRunGAgent` 与 `IChannelLlmReplyRunDispatcher` 都在主链路源码中；以下判断以本仓库当前文件为准，不依赖本地分支名或基底分支。

### 2.1 依赖链

1. `agents/Aevatar.GAgents.NyxidChat/NyxIdChatEndpoints.Relay.cs::HandleRelayWebhookAsync` — 验证 relay。
2. `agents/channels/Aevatar.GAgents.Channel.NyxIdRelay/NyxIdRelayTransport.cs::Parse` — 转 `ChatActivity`。
3. `agents/Aevatar.GAgents.NyxidChat/NyxIdChatEndpoints.Relay.cs::EventEnvelope` — 包入站事件。
4. `agents/Aevatar.GAgents.Channel.Runtime/Conversation/ConversationGAgent.cs::HandleNyxRelayInboundActivityAsync` — 入会话 actor `[event]`。
5. `agents/Aevatar.GAgents.NyxidChat/ChannelConversationTurnRunner.cs::RunInboundAsync` — admit 分流。
6. `agents/Aevatar.GAgents.Channel.Runtime/Conversation/ConversationGAgent.cs::NeedsLlmReplyEvent` — 持久 pending `[event]`。
7. `agents/Aevatar.GAgents.Channel.Runtime/Conversation/IChannelLlmReplyRunDispatcher.cs::DispatchAsync` — 交 run 端口。
8. `agents/Aevatar.GAgents.NyxidChat/AgentRunDispatcher.cs::DispatchAsync` — 投 `AgentRunGAgent` `[event]`。
9. `agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs::HandleStartAsync` — 拥有 run。
10. `agents/Aevatar.GAgents.NyxidChat/ConversationReplyGenerator.cs::GenerateWithMetadataAsync` / `ChatRuntime.cs::ChatStreamAsync` — 驱动 LLM/tool。
11. `agents/Aevatar.GAgents.Channel.Runtime/TurnStreamingReplySink.cs::DispatchOneAsync` — 投 chunk envelope `[event]`。
12. `agents/Aevatar.GAgents.NyxidChat/ChannelConversationTurnRunner.cs::RunStreamChunkAsync` / `NyxIdRelayOutboundPort.cs::SendAsync/UpdateAsync` — chunk 出进程。

证据：Relay endpoint 在 `NyxIdChatEndpoints.Relay.cs:117-138` 构造 `NyxRelayInboundActivity` 并用 `EventEnvelope` direct 投递；`ConversationGAgent.cs:123-134` 持久化去 token 的 pending copy 后投递 run copy；`AgentRunDispatcher.cs:37-58` 以 correlationId 建 run actor 并 `ProduceAsync(envelope)`；`TurnStreamingReplySink.cs:388-420` 把 chunk 包成 `EventEnvelope` 后经 `IActorDispatchPort` 发回 conversation actor；`ChannelConversationTurnRunner.cs:897-914` 调 `NyxIdRelayOutboundPort.SendAsync/UpdateAsync`，而 outbound port 在 `NyxIdRelayOutboundPort.cs:39-90` / `:103-120` 调 Nyx relay。

### 2.2 边界

(a) 短答：拒绝长耗时 LLM/tool IO；`AgentRunGAgent.ProcessAsync` 承担。

(b) 短答：`correlationId` 造 actorId；只管寻址/幂等；stale 看请求年龄。

证据：`AgentRunGAgent.cs:75-79` / `AgentRunDispatcher.cs:37-40` 构造 actorId；`AgentRunGAgent.cs:175-187` 用 `RequestedAtUnixMs` 判 stale。

(c) 短答：没有；这是 actor 业务投递，不是投影输入。

证据：`AgentRunDispatcher.cs:46-58` 直接构造 `EventEnvelope` 投 run actor inbox；Projection 只消费 committed facts/readmodel 输入。

### 2.3 五个名字分类

实际 grep：

```bash
rg -n "ChannelLlmReplyInboxRuntime|IChannelLlmReplyRunDispatcher|IChannelLlmReplyInbox|AgentRunGAgent|ToolCallLoop" agents src docs test -S
git ls-tree -r --name-only HEAD | rg 'ChannelLlmReplyInboxRuntime|IChannelLlmReplyRunDispatcher|IChannelLlmReplyInbox|AgentRunGAgent|ToolCallLoop'
gh issue view 596 --repo aevatarAI/aevatar --json title,body | jq -r '.title, .body'
```

| 名字 | 分类 | 证据 |
|---|---|---|
| `ChannelLlmReplyInboxRuntime` | 历史 / 已下线 | `git ls-tree` 无源码文件；Issue #596 Phase A 明确要求“杀掉 hosted-service，落 run-scoped actor”，并下线 `ChannelLlmReplyInboxRuntime` / inbox stream。 |
| `IChannelLlmReplyRunDispatcher` | 保留的边界 / 适配点 | `IChannelLlmReplyRunDispatcher.cs:3-9` 写明它是 stateless port；`ServiceCollectionExtensions.cs:39-40` 注册为 `AgentRunDispatcher`。 |
| `IChannelLlmReplyInbox` | 历史 / 已下线 | `git ls-tree` 无该接口；Issue #596 Phase A 第 6 步要求“移除或废弃 `IChannelLlmReplyInbox`”。 |
| `AgentRunGAgent` | 当前主链路 | `AgentRunGAgent.cs:17-20` 定义为 one deferred channel LLM reply 的 run-scoped continuation owner；`AgentRunDispatcher.cs:37-40` 每次 reply 都创建/获取它。 |
| `ToolCallLoop` | 待后续收敛 | `ConversationReplyGenerator.cs:181-188` 仍 new `ToolCallLoop`，说明当前链路会经过它；但 Issue #596 Phase E 要把 `ToolCallLoop` / `StreamingToolExecutor` 退化为 helper 或删除。 |

当前没有空类。`ToolCallLoop` 选择归入“待后续收敛”，因为题面要求单归类；它虽然现在真实执行，但目标架构已把它标为历史 loop 包袱。
