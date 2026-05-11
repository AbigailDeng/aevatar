# 题 03 — Continuation 当前实现 vs Discussion #568 §1 理想形态

> 满分：10 分
> 必读：
> - Discussion #568 §1 "Agent Continuation"（含 loning 的两轮 reply）
> - `src/Aevatar.AI.Core/Chat/ChatRuntime.cs`
> - `src/Aevatar.AI.Core/Tools/ToolCallLoop.cs`
> - `src/Aevatar.AI.Core/RoleGAgent.cs`
> - `agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs`
> - 根目录 `CLAUDE.md` §"Actor 执行模型（强制）"

## 题面

Discussion #568 §1 给出一个核心判断："**Agent 在 Aevatar 里的推进，不是 loop，是 actor 内的 event choreography。**" 同时承认当前代码里 `ChatRuntime` / `ToolCallLoop` 仍然是 in-stack loop，是历史包袱。loning 在 §1 reply 中进一步主张 *"我的理解, 不应该有 loop. 即便看起来是 loop, 也是基于事件驱动的"*，并质疑 `ChatRuntime` 这个抽象应当消失。

### 3.1（3 分）找到 loop 的"案发现场"

到 `src/Aevatar.AI.Core/Chat/ChatRuntime.cs` 中：

- (a) 给出一条 `for` 或 `while` 循环的**起始行号**和 1 行 diff-style 引用，证明这就是 §1 描述的 in-stack loop。
- (b) 指出这个 loop 单次循环体内**至少 3 件**带"跨边界 / 长耗时 / 外部副作用"性质的事情（包括但不限于：跨网络调用、跨 actor 投递、HTTP/SSE 流处理、tool 中间件 / hook 调用、channel writer 推送给外部消费者等）。用变量名或方法名引用，不要泛泛说"调 LLM"。
- (c) 用一句话解释：为什么这个 loop 即使包了一层 `async/await`，仍然违反 CLAUDE.md §"Actor 执行模型 — 跨 actor 等待 continuation 化"？

### 3.2（4 分）对照 AgentRunGAgent 是不是 §1 的最小闭环

`AgentRunGAgent`（`agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs`）已经是 Issue #596 Phase A 的产物。但它**不等于** Discussion #568 §1 描述的最终形态。

请用以下表格作答（每行 ≤ 25 字）：

| 维度 | §1 理想形态怎么说 | AgentRunGAgent 当前怎么做 | 是否对齐 |
|-----|------------------|--------------------------|--------|
| LLM sampling 是 actor inbox 一拍吗 | | | |
| tool 调用是 actor inbox 一拍吗 | | | |
| approval / timeout 是事件还是循环内特殊分支 | | | |
| 当 actor turn 结束时，下一拍由谁触发 | | | |

最后一行加一句结论（≤ 30 字）：**当前 `AgentRunGAgent` 把多拍折叠成几拍？**

### 3.3（3 分）loning 的 "ChatRuntime 不该存在"

loning 在 §1 第二轮回复中说：*"ChatRuntime 感觉也不该存在. 实际上, 软件工程就是最好的 Harness ..."* 对这个观点：

- (a) 用一句话解释 loning 为什么不接受"短期保留 ChatRuntime 作为 IO worker"这个折中。
- (b) Issue #596 在落地路线上**并没有**完全照搬 loning 的极端方案，给出**两条具体理由**（每条 ≤ 30 字），从 Issue #596 的"Phase A / Phase E / 非目标"段落中找。
- (c) 给出一个判断：**如果今天让你只能改三个文件**把 `ChatRuntime` 的 loop 性质再削弱一档，你会改哪三个文件？每个写一行该改什么。

## 答题区

### 3.1

**(a)** `ChatRuntime` 里的案发现场在 `src/Aevatar.AI.Core/Chat/ChatRuntime.cs:260`：

```diff
+                    for (var round = 0; round < effectiveMaxToolRounds; round++)
```

这就是 §1 说的 in-stack loop：一次 `ChatStreamAsync` 调用栈里反复推进 `LLM -> tool -> LLM -> ...`，直到 `finalContent` 或轮数耗尽。

**(b)** 这个 loop 单次循环体内至少有这些跨边界 / 长耗时 / 外部副作用：

1. 跨网络 / SSE 流式 LLM：循环内调用 `StreamLlmRoundAsync(...)`（`ChatRuntime.cs:298`），内部再 `await foreach` 消费 `provider.ChatStreamAsync(...)`（`ChatRuntime.cs:653`）。
2. 推送给外部消费者：`StreamLlmRoundCoreAsync` 把 chunk 写入 `writer.WriteAsync(...)`（`ChatRuntime.cs:659`）；循环体也直接写 `channel.Writer.WriteAsync(...)`（`ChatRuntime.cs:267`）。
3. hook / middleware 边界调用：循环内跑 `_hooks.RunPostSamplingAsync(...)`（`ChatRuntime.cs:345`、`ChatRuntime.cs:418`），LLM 调用还包在 `MiddlewarePipeline.RunLLMCallAsync(...)` 里（`ChatRuntime.cs:641`）。
4. tool 执行副作用：循环内通过 `streamingExecutor.AddTool(...)`（`ChatRuntime.cs:309`、`ChatRuntime.cs:432`）和 `GetRemainingResultsAsync(...)`（`ChatRuntime.cs:448`）推进工具；实际落到 `_tools.ExecuteToolCallAsync(...)`（`StreamingToolExecutor.cs:359`），tool 可能是外部 IO、跨 actor、远端 skill 或其他副作用。

**(c)** 因为 `async/await` 只是释放线程，不会把推进语义变成 actor inbox 事件；它仍在当前逻辑调用栈里等待 LLM/tool/reply，而不是按 `CLAUDE.md:110` 要求的“发送请求 → 结束当前 turn → reply/timeout event 唤醒继续”。

### 3.2

| 维度 | §1 理想形态怎么说 | AgentRunGAgent 当前怎么做 | 是否对齐 |
|-----|------------------|--------------------------|--------|
| LLM sampling 是 actor inbox 一拍吗 | 每次 sampling 入 inbox | `GenerateReplyAsync` 内 await | 否 |
| tool 调用是 actor inbox 一拍吗 | actor tool 回执续拍 | `ChatRuntime` 栈内执行 | 否 |
| approval / timeout 是事件还是循环内特殊分支 | 事件/timeout 唤醒 | approval 无；timeout 是 CTS | 否 |
| 当 actor turn 结束时，下一拍由谁触发 | self/reply/timeout event | `ChatRuntime` for 触发 | 否 |

证据是 `HandleStartAsync` 直接 `await ProcessAsync(...)`（`AgentRunGAgent.cs:127`），`ProcessAsync` 在同一拍里做 metadata enrichment（`AgentRunGAgent.cs:217`）、完整 reply 生成（`AgentRunGAgent.cs:249`）、timeout catch（`AgentRunGAgent.cs:276`）、ready event 回送和终态持久化（`AgentRunGAgent.cs:316`）。

结论：核心 LLM/tool 折成 1 拍。

### 3.3

**(a)** loning 不接受“短期保留 ChatRuntime 作为 IO worker”，是因为它仍把 agent 推进藏在一个通用 harness / loop 抽象里，而不是让软件工程里的 actor、事件、typed contract 自己成为 harness。

**(b)** Issue #596 没完全照搬 loning 极端方案的两条理由：

1. Phase A 先换 run actor 容器，降风险。
2. Phase E 才拆 loop，IO 不回会话 actor。

更具体地说，Issue #596 的路线是先把错误的 `ChannelLlmReplyInboxRuntime` hosted-service 容器换成 `AgentRunGAgent`，初期仍允许内部调用 `IConversationReplyGenerator` / `ChatRuntime`；同时“非目标”明确不把 LLM/tool 长耗时 IO 塞回 `ConversationGAgent`。

**(c)** 如果今天只能改三个文件，我会这样削弱 `ChatRuntime` 的 loop 性质：

1. `src/Aevatar.AI.Core/Chat/ChatRuntime.cs`：抽出 `RunSingleStreamingRoundAsync`，让它只做一次 sampling + stream normalize + round decision，不再拥有外层 `for` 推进。
2. `agents/Aevatar.GAgents.NyxidChat/ConversationReplyGenerator.cs`：停止用 `runtime.ChatStreamAsync(..., MaxToolRounds, ...)` 一口气跑完整多轮，改成调用单轮 API 并把 round decision 返回给 run actor。
3. `agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs`：把 `ProcessAsync` 的完整生成改成 `Start -> SampleRound -> ToolResults -> Continue/Ready` 的 self-message choreography，由 actor inbox 决定下一拍。
