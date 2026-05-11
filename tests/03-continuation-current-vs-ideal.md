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

### 3.1 loop 的案发现场

(a) `src/Aevatar.AI.Core/Chat/ChatRuntime.cs:260`：

```diff
+ for (var round = 0; round < effectiveMaxToolRounds; round++)
```

这个 loop 位于一个 `Task.Run` producer 里，连续推进 sampling / tool / result / history（`ChatRuntime.cs:238-260`）。

(b) 单次循环里至少有这些跨边界 / 长耗时 / 外部副作用：

1. `StreamLlmRoundAsync(provider, roundRequest, channel.Writer, ...)`（`ChatRuntime.cs:298-310`）跨网络/流式读 LLM。
2. `channel.Writer.WriteAsync(new LLMStreamChunk ...)`（`ChatRuntime.cs:267-268`）向外部消费者推流。
3. `_hooks.RunPostSamplingAsync(postSamplingCtx, runToken)`（`ChatRuntime.cs:406-419`）跨 hook/middleware 边界。
4. `StreamingToolExecutor.GetRemainingResultsAsync(runToken)`（`ChatRuntime.cs:448-453`）等待工具结果，可能跨 HTTP/Actor/NyxID。
5. `textToolExecutor.AddTool(tc)` + `GetRemainingResultsAsync`（`ChatRuntime.cs:368-381`）把文本 fallback tool 执行塞回同一栈内。

(c) `async/await` 只释放线程；它仍在同一 run 调用栈里等 LLM/tool 完成，没有“发送请求 -> 结束当前 turn -> reply/timeout event 唤醒”，所以仍违反 CLAUDE.md §Actor 执行模型的“跨 actor 等待必须 continuation 化”。

### 3.2 `AgentRunGAgent` 对照

| 维度 | §1 理想形态怎么说 | AgentRunGAgent 当前怎么做 | 是否对齐 |
|-----|------------------|--------------------------|--------|
| LLM sampling 是 actor inbox 一拍吗 | `LLMSamplingRequested/Completed` 分拍 | `ProcessAsync` await `GenerateReplyAsync` | 否 |
| tool 调用是 actor inbox 一拍吗 | `ToolInvocationRequested/Completed` 分拍 | `ChatRuntime` 内 `ToolCallLoop` 执行 | 否 |
| approval / timeout 是事件还是循环内特殊分支 | approval/timeout 平等事件 | run 外层超时有 gate，tool 内仍分支 | 部分 |
| 当 actor turn 结束时，下一拍由谁触发 | self-message 或外部事件 | 内层由 `for` / `continue` 触发 | 部分 |

证据：`AgentRunGAgent.ProcessAsync` 在 `AgentRunGAgent.cs:249-253` 直接等待 `_replyGenerator.GenerateReplyAsync`；`ConversationReplyGenerator.cs:181-211` 建 `ChatRuntime` 并 `await foreach` `ChatStreamAsync`；真正多轮循环仍在 `ChatRuntime.cs:260-454`。

结论：当前 `AgentRunGAgent` 把多拍折叠成外层 run 一拍 + 内层 loop。

### 3.3 loning 的 “ChatRuntime 不该存在”

(a) loning 不接受 IO worker 折中，是因为 `ChatRuntime` 仍把 prompt、LLM、tool、history、下一轮压成一个 Runtime/Loop，保留了线性 loop 思维。

(b) #596 没完全照搬的两个理由：

1. Phase A 先换容器：hosted-service -> run-scoped actor，初期仍调 `ChatRuntime`。
2. 非目标明确不把每个 LLM round / tool call 都做成 ES 持久化事件。

补充证据：#596 目标架构把 `ChatRuntime` 标成 “transitional local loop”，职责边界又写“第一阶段保留为 transitional local loop”；Phase E 才拆掉 `ChatRuntime` 的 loop 职责。

(c) 只能改三个文件时，我会这样削弱一档：

1. `agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs`：新增 `RunStepObserved`/resume 点，让下一轮决定回到 run actor。
2. `agents/Aevatar.GAgents.NyxidChat/ConversationReplyGenerator.cs`：只包装单次 sampling，不再拥有多轮 reply 生成。
3. `src/Aevatar.AI.Core/Chat/ChatRuntime.cs`：新增/抽出 `RunOneStreamingRoundAsync` 私有 helper，先把单轮 sampling/tool-result 与“是否继续”的 decision 分开返回给 caller。
