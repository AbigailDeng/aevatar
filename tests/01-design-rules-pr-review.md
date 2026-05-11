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

### A. `WorkflowRunIndex`

1. 违反：`CLAUDE.md` §中间层状态约束（强制）。原文：`禁止中间层维护 entity/actor/workflow-run/session 等 ID → 上下文/事实状态的进程内映射（Dictionary<>/ConcurrentDictionary<>/HashSet<>/Queue<>）`。也踩 §顶级架构要求：`Projection 运行态（会话、订阅、关联）必须由 Actor 或分布式状态承载；禁止中间层进程内注册表/字典持有事实状态`。
2. 合规改写：
```csharp
public sealed class WorkflowRunIndexPort
{
    public Task<ProjectionSessionLease> OpenAsync(ProjectionSessionSpec spec, CancellationToken ct) =>
        _projectionSessionActor.OpenAsync(spec.ToProto(), ct);
    public Task CloseAsync(ProjectionSessionLease lease, CancellationToken ct) =>
        _projectionSessionActor.CloseAsync(lease.SessionId, lease.Version, ct);
}
```
3. CI：`tools/ci/architecture_guards.sh`，其中 full-scan 明确禁止中间层 ID 映射 Dic 事实态字段；脚本命中模式在 `tools/ci/architecture_guards.sh` 中扫描 `Dictionary<|ConcurrentDictionary<`。

### B. `RoleGAgent` 工具回调 `lock`

1. 违反：`CLAUDE.md` §Actor 执行模型（强制）— 单线程事实源。原文：`运行态只在事件处理主线程修改；禁止 lock/Monitor/ConcurrentDictionary 作为并发补丁维护事实状态`。同时回调直接写 `State.Stage`，踩 §回调只发信号：`Task.Run/Timer/线程池回调不直接读写运行态或推进业务`。
2. 合规改写：
```csharp
private Task OnHttpToolFinishedAsync(ToolResult result) =>
    PublishAsync(new ToolFinishedSignal {
        RunId = result.RunId, ToolCallId = result.CallId
    }, TopologyAudience.Self);

[EventHandler]
public async Task HandleToolFinished(ToolFinishedSignal evt) {
    if (!State.PendingTools.Remove(evt.ToolCallId)) return;
    if (State.PendingTools.Count == 0)
        await PersistDomainEventAsync(new TurnCompletedEvent());
}
```
3. CI：无对应单独 CI 脚本，规则主要在 CLAUDE.md 文字层；`tools/ci/architecture_guards.sh` 有若干并发/回调守卫，但这段 `lock` 不一定被专项脚本精确捕获。

### C. 测试里 `Task.Delay`

1. 违反：`CLAUDE.md` §测试与质量门禁。原文：`轮询等待门禁（test_stability_guards.sh）强制：禁止随意 Task.Delay(...)/WaitUntilAsync(...)`。
2. 合规改写：
```csharp
var observed = new TaskCompletionSource<RunSnapshot>();
await using var sub = await SubscribeRunCompletedAsync(runId, observed);
await client.PostAsync("/api/scopes/x/workflows/y/runs", body);
var snap = await observed.Task.WaitAsync(TimeSpan.FromSeconds(10));
snap.Status.Should().Be("Completed");
```
3. CI：`tools/ci/test_stability_guards.sh`，脚本直接扫描 `Task.Delay(` / `WaitUntilAsync(`。

### D. QueryService 读 ES replay

1. 违反：`CLAUDE.md` §权威状态 / ReadModel / Projection（强制）— 读写边界。原文 1：`查询始终走 readmodel：对外查询只读 readmodel；不暴露 actor 内部状态、state mirror payload 或 event replay 为查询主路径`。原文 2：`QueryPort/QueryService/ApplicationService 不得在请求路径读 IEventStore、重放 events、临时重建 state mirror`。
2. 合规改写：
```csharp
public sealed class WorkflowRunQueryService
{
    public async Task<RunDto?> GetAsync(string runId, CancellationToken ct)
    {
        var doc = await _readModelReader.GetAsync(runId, ct);
        return doc is null ? null : _mapper.ToDto(doc);
    }
}
```
3. CI：`tools/ci/query_projection_priming_guard.sh`（query/read 路径不得触发 projection/lifecycle）和 `tools/ci/cqrs_eventsourcing_boundary_guard.sh`（脚本提示 `Read/query paths must not read or replay committed facts from IEventStore`）。

### E. 领域事件里 `PayloadJson`

1. 违反：`CLAUDE.md` §序列化（强制）。原文：`统一 Protobuf：State、领域事件、命令、回调载荷、快照、缓存载荷、跨 Actor/跨节点内部传输对象全部使用 Protobuf`，以及 `新增状态/事件/持久化载荷：先定义 .proto 并生成类型，再接入实现`。还踩 §顶级架构要求的强类型语义：`核心语义强类型 ... 必须建模为 proto field / typed option / typed sub-message`。
2. 合规改写：
```protobuf
message ChatTurnAppendedEvent {
  string run_id = 1;
  ChatTurnPayload payload = 2;
}
message ChatTurnPayload {
  repeated ChatMessage messages = 1;
  string session_id = 2;
}
```
3. CI：无对应 CI 脚本，规则主要在 CLAUDE.md 文字层；现有 architecture guards 更偏同步等待、路由、ID 映射、projection 边界。
