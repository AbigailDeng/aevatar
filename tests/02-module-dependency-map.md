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

2.1 依赖链

agents/Aevatar.GAgents.NyxidChat/NyxIdChatEndpoints.Relay.cs::NyxIdChatEndpoints.HandleRelayWebhookAsync — 收 relay 回调
agents/Aevatar.GAgents.NyxidChat/NyxIdChatEndpoints.Relay.cs::EventEnvelope<NyxRelayInboundActivity> — 投会话 inbox [event]
agents/Aevatar.GAgents.Channel.Runtime/Conversation/ConversationGAgent.cs::ConversationGAgent.HandleNyxRelayInboundActivityAsync — 准入去重 [event]
agents/Aevatar.GAgents.NyxidChat/ChannelConversationTurnRunner.cs::ChannelConversationTurnRunner.RunInboundAsync — 生成 LLM 请求
agents/Aevatar.GAgents.Channel.Runtime/Conversation/IChannelLlmReplyRunDispatcher.cs::IChannelLlmReplyRunDispatcher — run 投递端口
agents/Aevatar.GAgents.NyxidChat/AgentRunDispatcher.cs::AgentRunDispatcher — 建 run envelope
agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs::AgentRunGAgent.HandleStartAsync — run actor 执行 [event]
agents/Aevatar.GAgents.NyxidChat/ConversationReplyGenerator.cs::NyxIdConversationReplyGenerator — 调流式生成
src/Aevatar.AI.Core/Chat/ChatRuntime.cs::ChatRuntime — LLM/tool 流
src/Aevatar.AI.Core/Tools/ToolCallLoop.cs::ToolCallLoop — 工具轮推进
agents/Aevatar.GAgents.Channel.Runtime/TurnStreamingReplySink.cs::TurnStreamingReplySink — 投 chunk 回会话 [event]
agents/channels/Aevatar.GAgents.Channel.NyxIdRelay/NyxIdRelayOutboundPort.cs::NyxIdRelayOutboundPort — reply/update 出站
补充定位：第 2 行 HTTP 入口构造的是 EventEnvelope，payload 是 NyxRelayInboundActivity；第 11 行 sink 构造 EventEnvelope<LlmReplyStreamChunkEvent> 或 EventEnvelope<LlmReplyCardStreamChunkEvent>，投回 conversation actor，再由 ConversationGAgent.HandleLlmReplyStreamChunkAsync / HandleLlmReplyCardStreamChunkAsync 经 ChannelConversationTurnRunner.RunStreamChunkAsync 调到 NyxIdRelayOutboundPort。

2.2 边界

(a) ConversationGAgent 拒绝承担长耗时 LLM/tool IO；现在由 AgentRunGAgent.ProcessAsync 承担，内部调用 IConversationReplyGenerator.GenerateReplyAsync。

(b) AgentRunGAgent 的 actorId 是 channel-agent-run:{correlationId}。它提供寻址/幂等，不做 stale 守门；stale 由 RequestedAtUnixMs + MaxRunRequestAgeMs gate 丢弃。
actorId 构造：agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs::75-79。
stale 判定：agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs::175-187。

(c) 没有经过 Projection Pipeline。NeedsLlmReplyEvent 作为会话状态事实会被 ConversationGAgent 持久化一份去 token 的 copy，但投到 AgentRunGAgent 的是 runtime EventEnvelope<AgentRunStartRequested>，由 AgentRunDispatcher.DispatchAsync 直接投递 run actor inbox，不是 committed state event projection。

2.3 演进状态识别

- 实际跑过的命令：
git fetch origin feature/lark-bot
git grep -n "ChannelLlmReplyInboxRuntime\|IChannelLlmReplyRunDispatcher\|IChannelLlmReplyInbox\|AgentRunGAgent\|ToolCallLoop" FETCH_HEAD -- .
gh issue view 596 --repo aevatarAI/aevatar --json number,title,body,url,comments

ChannelLlmReplyInboxRuntime：历史 / 已下线。
证据：当前代码没有实现类，只剩 tools/ci/test_polling_allowlist.txt::22 的历史测试路径；Issue #596 的 Phase A 明确要求下线 ChannelLlmReplyInboxRuntime，且验收标准写明它不再作为 hosted service 参与生产链路。

IChannelLlmReplyRunDispatcher：保留的边界 / 适配点。
证据：ConversationGAgent 只依赖端口：agents/Aevatar.GAgents.Channel.Runtime/Conversation/ConversationGAgent.cs::345-367；接口定义是无状态投递端口：agents/Aevatar.GAgents.Channel.Runtime/Conversation/IChannelLlmReplyRunDispatcher.cs::3-9；实现注册为 AgentRunDispatcher：agents/Aevatar.GAgents.NyxidChat/ServiceCollectionExtensions.cs::40。

IChannelLlmReplyInbox：历史 / 已下线。
证据：git grep 在当前 FETCH_HEAD 生产代码里没有找到该接口；Issue #596 Phase A 把 IChannelLlmReplyInbox 与旧 inbox runtime、旧 stream 一起列为下线对象。

AgentRunGAgent：当前主链路。
证据：AgentRunDispatcher 用 correlationId 创建/获取它并投递 start envelope：agents/Aevatar.GAgents.NyxidChat/AgentRunDispatcher.cs::37-58；AgentRunGAgent.HandleStartAsync 接收后进入 ProcessAsync：agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs::90-128。

ToolCallLoop：待后续收敛。
证据：当前仍被 NyxIdConversationReplyGenerator 创建并交给 ChatRuntime：agents/Aevatar.GAgents.NyxidChat/ConversationReplyGenerator.cs::181-188；Issue #596 同时指出 ChatRuntime / ToolCallLoop 的本地 loop 是后续拆解对象，Phase C/E 才逐步把 actor-backed tool continuation 化并弱化/删除 ToolCallLoop。