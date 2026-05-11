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

(a) `src/Aevatar.AI.Core/Chat/ChatRuntime.cs:260`

```diff
+                    for (var round = 0; round < effectiveMaxToolRounds; round++)
```

这就是 #568 §1 说的 in-stack loop：一次调用栈里反复 `LLM -> tool -> append history -> next round`。

(b) 单轮内至少有这些跨边界/长耗时/副作用：

- `StreamLlmRoundAsync(provider, roundRequest, channel.Writer, ...)`（`ChatRuntime.cs:298-304`）跨 provider 调 LLM，并把 delta 写到 channel。
- `await _hooks.RunPostSamplingAsync(...)`（`ChatRuntime.cs:345`、`418`）调用 hook/middleware，可能阻断或改写 tool 调度。
- `streamingExecutor.AddTool(toolCall)` / `GetRemainingResultsAsync`（`ChatRuntime.cs:304-310`、`448-453`）触发工具执行并收集外部结果。
- `channel.Writer.WriteAsync(...)`（`ChatRuntime.cs:267-268`、`460-461`）向外部消费者推送流式 chunk。
- `TextToolCallParser.Parse(...)` + `StreamingToolExecutor` fallback（`ChatRuntime.cs:328-374`）在同一栈内解析/执行文本工具调用。

(c) 它虽然是 `async/await`，但 actor turn 仍在等待 LLM/tool/hook 的完成后继续推进下一轮；这违反 CLAUDE.md §Actor 执行模型“跨 actor 等待必须 continuation 化”，理想形态应是发事件、结束 turn、由 reply/timeout/self-message 唤醒。

### 3.2 AgentRunGAgent 对照

| 维度 | §1 理想形态怎么说 | AgentRunGAgent 当前怎么做 | 是否对齐 |
|-----|------------------|--------------------------|--------|
| LLM sampling 是 actor inbox 一拍吗 | `LLMSamplingRequested/Completed` 各一拍 | `ProcessAsync` 内 await `GenerateReplyAsync` | 否 |
| tool 调用是 actor inbox 一拍吗 | `ToolInvocationRequested/Completed` 各一拍 | 藏在 `ChatRuntime/ToolCallLoop` | 否 |
| approval / timeout 是事件还是循环内特殊分支 | 平等事件，actor state 对账 | approval 已部分事件化；LLM timeout 仍 `CancellationTokenSource` | 部分 |
| 当 actor turn 结束时，下一拍由谁触发 | self-message/reply/timeout event | run 结束后 `SendToAsync` 回 conversation；内部多轮未拆 | 部分 |

结论：多拍折成 1 个 run turn。

### 3.3 loning 的 “ChatRuntime 不该存在”

(a) loning 不接受“短期保留 IO worker”，因为 `ChatRuntime` 把 prompt、LLM streaming、tool dispatch、history append、下一轮决策都压成一个 Runtime 函数，仍是“线性 loop 思维”，不是 actor event choreography。

(b) Issue #596 没完全照搬的理由：

- Phase A 先“杀掉 hosted-service，落 virtual actor”，不是立刻重写所有 executor。
- Phase A 明确 `ChatRuntime` 初期仍保留在 actor turn 内；Phase E 才继续削弱 local loop。
- 非目标/压一压部分说不要 ES 到每轮 LLM round/tool call，避免事件爆炸。

(c) 只能改三个文件时：

- `agents/Aevatar.GAgents.NyxidChat/AgentRunGAgent.cs`：把 LLM timeout、reply generation started/completed/failure 变成 typed self/reply events，先让 run state 可观察。
- `agents/Aevatar.GAgents.NyxidChat/ConversationReplyGenerator.cs`：把 `ChatRuntime` 降级成单次 sampling facade，停止在这里拥有 run/turn 决策。
- `src/Aevatar.AI.Core/Chat/ChatRuntime.cs`：抽出 `StreamOneRoundAsync`，让多轮 `for` 决策可由外部 actor 驱动，保留 provider streaming/parser IO。
