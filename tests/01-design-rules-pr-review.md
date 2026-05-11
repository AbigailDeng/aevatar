# 题 01 — 硬规则甄别（PR 评审模式）

> 满分：10 分（每小题 2 分）
> 必读：根目录 `CLAUDE.md` 全文，重点 `Actor 设计原则` / `Actor 执行模型` / `权威状态 / ReadModel / Projection` / `中间层状态约束` / `序列化` / `测试与质量门禁`。

## 题面

下面是 5 个**伪 PR diff 片段**，由不同新同事提交。每段 diff 都至少违反 **CLAUDE.md** 中的一条**强制约束**（标记为"强制"或"硬约束"的条目）。

请对每段 diff：

1. 指出**违反了哪条规则**（必须把 CLAUDE.md 中**对应小节标题**写出，例如"§Actor 执行模型 — 单线程事实源"），并**引一句**该小节里能直接证明"这就是违反"的原文（不少于 8 个汉字）。
2. **改写**该 diff（≤8 行伪代码）让它合规。
3. 如果该违规直接对应仓库里**已经存在**的某条 CI 门禁脚本（在 `tools/ci/` 下），写出脚本文件名；**不是每条规则都有专门的 CI 脚本**——如果你 `grep` 一圈没找到，直接写 *"无对应 CI 脚本，规则仅在 CLAUDE.md 文字层"* 即可，不扣分。

任一小步缺失或答错扣 0.5 分。

---

### A. 在 `Aevatar.CQRS.Projection.Core` 中新增

```csharp
public sealed class WorkflowRunIndex
{
    private readonly ConcurrentDictionary<string, WorkflowRunContext> _runs = new();

    public void Track(string runId, WorkflowRunContext ctx) =>
        _runs[runId] = ctx;

    public WorkflowRunContext? Find(string runId) =>
        _runs.TryGetValue(runId, out var ctx) ? ctx : null;
}
```

### B. 在 `RoleGAgent` 内的工具回调里

```csharp
private async Task OnHttpToolFinishedAsync(ToolResult result)
{
    var shouldComplete = false;
    lock (_pendingToolsLock)
    {
        _pendingToolCount--;
        if (_pendingToolCount == 0)
        {
            State.Stage = ChatTurnStage.Completed;
            shouldComplete = true;
        }
    }

    if (shouldComplete)
    {
        await PersistDomainEventAsync(new TurnCompletedEvent());
    }
}
```

### C. 在新写的集成测试里

```csharp
await client.PostAsync("/api/scopes/x/workflows/y/runs", body);
await Task.Delay(2000); // 等投影
var snap = await client.GetFromJsonAsync<RunSnapshot>("/api/.../runs/last");
snap.Status.Should().Be("Completed");
```

### D. 在 Application 层新增

```csharp
public sealed class WorkflowRunQueryService
{
    public async Task<RunDto> GetAsync(string runId, CancellationToken ct)
    {
        var events = await _eventStore.LoadAsync(runId, ct);
        var state = WorkflowRunState.ReplayFrom(events);
        return _mapper.ToDto(state);
    }
}
```

### E. 在新增的领域事件契约里

```csharp
public sealed record ChatTurnAppendedEvent
{
    public string RunId { get; init; } = "";
    public string PayloadJson { get; init; } = "";
    // 后续阶段把它解析成 typed payload
}
```

## 答题区

### A

违反多条强制规则：

- §顶级架构约束（最高优先级）。原文：`Projection 运行态（会话、订阅、关联）必须由 Actor 或分布式状态承载；禁止中间层进程内注册表/字典持有事实状态。`
- §架构哲学。原文：`跨请求/跨节点一致性事实必须有唯一权威来源（Actor 持久态或分布式状态），不依赖进程内偶然状态。`
- §中间层状态约束（强制）。原文：`禁止中间层维护 entity/actor/workflow-run/session 等 ID → 上下文/事实状态的进程内映射（Dictionary<>/ConcurrentDictionary<>/HashSet<>/Queue<>）。`
- §Actor 执行模型（强制）。原文：`禁止 lock/Monitor/ConcurrentDictionary 作为并发补丁维护事实状态。`

这里在 `Aevatar.CQRS.Projection.Core` 用 `ConcurrentDictionary<string, WorkflowRunContext>` 保存 `runId -> context`，本质是在 Projection Core 里维护 `workflow-run` 级进程内事实态；这既破坏了 Projection 运行态 Actor 化/分布式状态化，也让查询侧绕开 `Query -> ReadModel` 的主路径。

合规改写：

```csharp
public sealed class WorkflowRunProjectionSessionGAgent : GAgentBase<WorkflowRunProjectionSessionState>
{
    // 持有 run/session-scoped projection runtime state
}
public interface IWorkflowRunQueryPort
{
    Task<WorkflowRunReadModel?> GetAsync(string runId, CancellationToken ct);
}
// committed event -> Projection Pipeline -> ReadModel；
// 运行态由 run/session actor 或分布式状态承载，查询只读 readmodel。
```

CI：`tools/ci/architecture_guards.sh`（扫描中间层 `Dictionary<|ConcurrentDictionary<|HashSet<|Queue<` 与 actor/entity/run/session ID 映射）。

### B

违反多条强制规则：

- §Actor 执行模型（强制）— 单线程事实源。原文：`运行态只在事件处理主线程修改；禁止 lock/Monitor/ConcurrentDictionary 作为并发补丁维护事实状态。`
- §Actor 执行模型（强制）— 回调只发信号。原文：`Task.Run/Timer/线程池回调不直接读写运行态或推进业务；只发布内部触发事件（如 timeout/retry fired）。`
- §Actor 执行模型（强制）— 业务推进内聚。原文：`工作流推进（成功/失败/分支/重试）在 Actor 事件处理流程内完成，保证顺序性与可重放性。`

这段代码的问题不只是 `lock`。`OnHttpToolFinishedAsync(...)` 作为工具完成回调，在回调线程里直接：

- 修改 `State.Stage`
- 递减 `_pendingToolCount`
- 决定 turn 是否完成
- 调用 `PersistDomainEventAsync(new TurnCompletedEvent())`

其中 `_pendingToolCount` 已经参与 `ChatTurn` 是否完成的业务判定，所以它不是普通临时变量，而是 turn 的权威业务状态之一。现在这段实现等于在 callback 线程里用 `lock + 字段` 维护权威状态，并直接拼装完成流程；这把 actor 的状态推进和完成事件持久化都挪到了 Actor 事件处理流程之外。`lock` 只是并发补丁，不能让它重新变得 actor-correct。

合规改写：

```csharp
private Task OnHttpToolFinishedAsync(ToolResult result) =>
    SendToAsync(Id, new HttpToolFinishedEvent
    {
        ToolCallId = result.ToolCallId,
        Succeeded = result.Succeeded,
    });
// [EventHandler] 中在 RoleGAgent 的单一执行上下文里更新 pending tool 状态；
// 根据 actor state 判断是否全部完成；
// 全部完成后再由 actor 内 PersistDomainEventAsync(new TurnCompletedEvent())；
// 如需恢复/跨节点一致，pending tool 状态进入 Actor state 或 committed event。
```

CI：无对应 CI 脚本，规则仅在 CLAUDE.md 文字层（现有 guard 更偏回调/中间层静态形态，不能完整证明 actor state 是否在回调里被改）。

### C

违反多条规则：

- §测试与质量门禁。原文：`轮询等待门禁（test_stability_guards.sh）强制：禁止随意 Task.Delay(...)/WaitUntilAsync(...)。`
- §顶级架构约束（最高优先级）。原文：`读写分离：Command -> Event，Query -> ReadModel；异步完成通过事件通知，不在会话内拼装流程。`
- §Command / Envelope / Dispatch 抽象（强制）。原文：`追踪标识与目标身份必须分离：commandId/correlationId 用于追踪一次请求，actorId 用于标识处理实体；禁止把追踪 ID 与目标身份混成同一语义。`

这里至少有两个问题：

- 用固定 `Task.Delay(2000)` 等 Projection，只是依赖 runtime 偶然时序；机器负载、队列延迟、CI 抖动一变就会 flaky。
- 查询 `/runs/last` 语义不稳定；并发测试或多 run 情况下，`last` 不保证就是本次 POST 创建的那个 run。CQRS 下应读取 Command 返回的稳定 `runId/actorId/correlationId`，再查询对应 readmodel，不能用“最后一个 run”冒充本次请求目标。

合规改写：

```csharp
var response = await client.PostAsync("/api/scopes/x/workflows/y/runs", body);
response.EnsureSuccessStatusCode();
var receipt = await response.Content.ReadFromJsonAsync<WorkflowChatRunAcceptedReceipt>();
receipt.Should().NotBeNull();

var completion = await durableCompletionProbe.WaitUntilCompletedAsync(receipt!.ActorId, ct);
completion.Should().Be(WorkflowProjectionCompletionStatus.Completed);
```

这里的 `durableCompletionProbe` 只能观察 readmodel / durable completion 契约，例如仓库里现有的 `IWorkflowExecutionCurrentStateQueryPort` / `ICommandDurableCompletionResolver<WorkflowChatRunAcceptedReceipt, WorkflowProjectionCompletionStatus>` 这类读侧抽象；不能直接读 Actor 内部状态，也不能读进程内 `ConcurrentDictionary`。

如果测试是纯 HTTP 黑盒、暂时拿不到确定性的 completion probe，才退而求其次：从 POST 响应读取稳定 `actorId/runId/correlationId`，轮询对应的 readmodel 查询接口（如 `/runs/{id}`），绝不能查 `/runs/last`；同时该测试文件必须显式加入 `tools/ci/test_polling_allowlist.txt` 并说明原因，不能直接写裸 `Task.Delay/WaitUntil`。

CI：`tools/ci/test_stability_guards.sh`。

### D

违反多条强制规则：

- §顶级架构约束（最高优先级）。原文：`Command -> Event，Query -> ReadModel。`
- §顶级架构约束（最高优先级）。原文：`CQRS 与 AGUI 走同一套 Projection Pipeline，统一入口、一对多分发，避免双轨实现。`
- §权威状态 / ReadModel / Projection（强制）。原文：`对外查询默认只能读取 readmodel；不得把 actor 内部状态、state mirror payload 或 event replay 暴露成查询主路径。`
- §复盘抽象（强制）。原文：`QueryPort / QueryService / ApplicationService / Infrastructure read adapter 不得在请求路径中直接读取 IEventStore、重放 committed events、临时重建 state mirror/document 后立刻返回。`

`WorkflowRunQueryService` 在 Query 路径里直接 `_eventStore.LoadAsync(runId, ct)`，然后 `WorkflowRunState.ReplayFrom(events)` 现场重建状态再映射 DTO，这本质上就是 query-time replay。它既绕开了 `Query -> ReadModel`，也绕开了统一 Projection Pipeline 已经物化好的结果，把“读侧查询”退化成了“请求时临时重放写侧事实”。

合规改写：

```csharp
public sealed class WorkflowRunQueryService
{
    public async Task<RunDto?> GetAsync(string runId, CancellationToken ct)
    {
        var readModel = await _workflowRunReadModelQuery.GetAsync(runId, ct);
        return readModel is null ? null : _mapper.ToDto(readModel);
    }
}
```

如果按仓库现有抽象落地，等价做法就是依赖 `IWorkflowExecutionCurrentStateQueryPort` / `IProjectionDocumentReader<...>` 读取已经由 Projection Pipeline 生成的 current-state readmodel，而不是在 Application QueryService 里读 EventStore。

CI：`tools/ci/cqrs_eventsourcing_boundary_guard.sh`（直接扫描 read/query 路径上的 `IEventStore` 读取与 inline 物化）；相邻边界还会被 `tools/ci/query_projection_priming_guard.sh` 覆盖。

### E

违反两条强制规则：

- §顶级架构约束（最高优先级）— 核心语义强类型。原文：`影响业务语义、控制流、稳定读取且仓库内可控的数据，必须建模为 proto field / typed option / typed sub-message，禁止塞入通用 bag。`
- §序列化（强制）。原文：`新增状态对象、事件对象、持久化载荷时，先定义 .proto 契约并生成类型，再接入实现；禁止先写临时序列化结构、后补 Protobuf。`

`ChatTurnAppendedEvent` 是领域事件，`PayloadJson` 承载 chat turn 的核心业务 payload，会影响投影、查询、重放和稳定读取；“后续阶段解析”说明临时 JSON 已经进入事实链路，不能作为过渡方案落地。

合规改写：

```proto
message ChatTurnAppendedEvent {
  string run_id = 1;
  ChatTurnPayload payload = 2;
}
message ChatTurnPayload {
  string turn_id = 1;
  repeated ChatMessage messages = 2;
  int64 appended_at_unix_ms = 3;
}
```

CI：无完全对应 CI 脚本，规则主要在 CLAUDE.md 文字层；`tools/ci/proto_lint_guard.sh`只能检查已存在 proto 的质量，不能拦截新增 C# 领域事件里出现 `PayloadJson` 这种语义降级。
