# 题 04 — Trivial 抽象判定

> 满分：10 分（每小题 2.5 分 × 4）
> 必读：
> - Discussion #568 §3（"Memory 模块作废"那段，特别是"trivial 抽象的代价"四点）
> - Discussion #568 §4（"AgentGovernanceProfile 不在四层中"那段）
> - Discussion #568 §5（"TeamManagerGAgent / TaskBoardGAgent 退回 example"那段）
> - 根目录 `CLAUDE.md` §"删除优先" / §"架构哲学 — 单一主干，插件扩展"

## 题面

Discussion #568 反复用一个判断方式：**"如果一个抽象只是给已有结构起新名字，没产生新约束 / 新能力，它就是 trivial（平凡）抽象，不值得引入。"** loning 把它和数学里的"平凡解"做了类比。

下面是 4 个**新同事提案**。每个提案请回答：

- (a) **是 / 不是 / 视情况** trivial 抽象？
- (b) 如果是，它**重命名/包装**了仓库里**现有的哪几个**结构？请给出**具体类型名 / 接口名**（至少 2 个）。
- (c) 如果你判 "不是 trivial"，必须说明它**产生了什么新约束或新能力**（一句即可），并指出它会落地到 CLAUDE.md 中**哪个分层**。
- (d) 给出一个最终建议：**接受 / 拒绝 / 改写为...**。

判断错（a 给反）直接 0 分。其他每小问 0.5～1 分。

---

### 提案 1：`AgentGovernanceProfile`

新同事提议在 Application 层引入：

```csharp
public sealed record AgentGovernanceProfile(
    string AgentId,
    PermissionMode Mode,
    IReadOnlyList<ToolRule> ToolRules,
    IReadOnlyList<ConnectorRule> ConnectorRules,
    BudgetRules Budget,
    ApprovalPolicy Approval);

public interface IAgentPolicyEvaluator
{
    Task<PolicyDecision> EvaluateAsync(AgentInvocation invocation, CancellationToken ct);
}
```

理由："这样我们就能集中治理。"

### 提案 2：`ICapabilityRegistry`

新同事提议把所有 `IAgentToolSource` 的工具枚举包装成一个统一的 `ICapabilityRegistry`：

```csharp
public interface ICapabilityRegistry
{
    Task<IReadOnlyList<CapabilityDescriptor>> ListAsync(AgentScope scope, CancellationToken ct);
    Task<CapabilityHandle> ResolveAsync(string capabilityId, CancellationToken ct);
}
```

`CapabilityDescriptor` 内部字段就是 `IAgentTool` 已有的 name / args schema / `IsReadOnly` / `RequiresApproval`，加上一个 `source` 字段标记是 NyxID-backed 还是 Aevatar-native。

理由："前端要画一个统一的'能力中心'页面。"

> 判定提示：请分两种用法分别回答 trivial 与否——
> - 情形 1：`source` 字段**只**用于前端展示，运行时仍然按原 `IAgentToolSource` 路径调用工具。
> - 情形 2：`source` 字段**被运行时消费**，用来做路由 / 治理 / approval 分流（例如 NyxID-backed 工具强制走 NyxID approval，Aevatar-native 工具不走）。
>
> 两种情形可能给出不同结论。两者都要答。

### 提案 3：`ITurnContextStore`

新同事在 `Aevatar.AI.Core` 加：

```csharp
public interface ITurnContextStore
{
    Task SaveAsync(string turnId, TurnContext ctx, CancellationToken ct);
    Task<TurnContext?> LoadAsync(string turnId, CancellationToken ct);
}
```

实现是 `InMemoryTurnContextStore : ConcurrentDictionary<string, TurnContext>`。

理由："工具回调里需要恢复 turn 上下文。"

### 提案 4：`AgentProtocolDescriptor`

新同事提议：每个 GAgent 用 `[AgentProtocol(...)]` attribute 声明自己接受的入站事件类型、超时、是否要求 approval、能否被跨 scope 寻址；编译时生成一份 manifest，运行时由 dispatch 层在投递前校验。

```csharp
[AgentProtocol(
    Inbox: [typeof(NeedsLlmReplyEvent), typeof(ApprovalDecidedEvent)],
    CrossScope: false,
    DefaultTimeout: "00:05:00")]
public sealed class AgentRunGAgent : GAgentBase<...> { ... }
```

理由："让 schema-level 治理对每个 GAgent 都成立。"

## 答题区

### 提案 1：`AgentGovernanceProfile`

(a) **是 trivial 抽象。**

它把治理集中成一个新的 `Profile` / `Evaluator` 名字，但没有让违规在 schema、boundary、actor 或 topology 任一层"无法构造 / 无法发出 / 无法到达 / 无法越权"。

(b) 它重命名 / 包装了仓库里已有的结构：

- `IAgentTool`：已有 `Name`、`ParametersSchema`、`ApprovalMode`、`IsReadOnly`、`IsDestructive`、`RequiresApproval(...)`。
- `IToolApprovalHandler` / `ToolApprovalRequest` / `ToolApprovalResult`：已有工具审批请求与决策结构。
- `IConnector` / `IConnectorRegistry` / `ConnectorRequest`：已有 connector 边界与注册 / 解析能力。

其中 `ToolRules` 对应 `IAgentTool` 的工具声明与风险字段，`Approval` 对应 `IToolApprovalHandler` 相关审批结构，`ConnectorRules` 对应 connector 边界。`BudgetRules`、`PermissionMode`、`AgentInvocation`、`PolicyDecision` 在当前仓库中没有可直接对应的现有具体类型；不能把它们强行归到 actor dispatch 或 topology 结构上。

(c) 不适用，因为这里判定为 **trivial**。

(d) **拒绝。** 

### 提案 2：`ICapabilityRegistry`

#### 情形 1：`source` 只用于前端展示

(a) **是 trivial 抽象。**

它只是把 `IAgentToolSource` 枚举出来的工具换成 `CapabilityDescriptor` 名字，运行时调用路径仍然不变。

(b) 它重命名 / 包装了仓库里已有的结构：

- `IAgentToolSource`：已有 `DiscoverToolsAsync(...)` 用来发现工具。
- `IAgentTool`：已有 `Name`、`ParametersSchema`、`IsReadOnly`、`RequiresApproval(...)` 等字段。
- `ToolApprovalMode` / `IToolApprovalHandler`：已有 approval mode 与审批执行入口。

(c) 不适用，因为这个情形判定为 **trivial**。

(d) **改写为前端 readmodel / query DTO。** 如果只是给"能力中心"页面展示，应做 `CapabilityCatalogReadModel` 或 `CapabilityCatalogQueryPort`，不要做 runtime `ICapabilityRegistry.ResolveAsync(...)`。

#### 情形 2：`source` 被运行时消费

(a) **不是 trivial 抽象。**

(b) 不适用，因为这个情形判定为 **不是 trivial**。

(c) 它产生的新约束是：capability provenance 会成为运行时路由、治理和 approval 分流的 hard gate，例如 `NyxID-backed` 工具必须走 NyxID approval，`Aevatar-native` 工具走本仓库自己的工具 / actor 入口。它落到 CLAUDE.md 的 **Boundary** 分层；如果 `source` 被建模成强类型字段，也同时触及 **Schema** 分层。

(d) **改写后接受。** 不要用字符串 `source` 和万能 registry；应改成强类型 provenance / risk contract，并让 dispatch / approval boundary 消费它。展示列表可以是 readmodel，实际调用仍应委托给明确的 source-specific port。

### 提案 3：`ITurnContextStore`

(a) **是 trivial 抽象。**

它只是把已有的 turn context 用 `SaveAsync(turnId, ctx)` / `LoadAsync(turnId)` 包装成一个 `Store` 接口；没有产生新的协议约束、新的 actor 状态模型、新的消息契约，也没有提供新的治理能力。

(b) 它重命名 / 包装了仓库里已有的结构：

- `ITurnContext`：已有 turn-scoped 上下文接口，表示一次 inbound activity 期间的上下文与受限 outbound 操作。
- `ConversationPipelineTurnContext`：已有 `ITurnContext` 实现，由 channel pipeline 针对 inbound activity 构造 turn context。
- `ChatActivity`：`ITurnContext.Activity` 已经承载触发当前 turn 的 normalized inbound activity。

(c) 不适用，因为这里判定为 **trivial**。

(d) **拒绝。** InMemoryTurnContextStore : ConcurrentDictionary<string, TurnContext> 违反 CLAUDE.md 的中间层状态约束和 actor 执行模型：不能用服务级 ConcurrentDictionary 存 turnId -> context 这种会影响恢复/回调推进的事实状态；内部状态也不能用非 Protobuf 的对象图当持久化载荷

### 提案 4：`AgentProtocolDescriptor`

(a) **不是 trivial 抽象。**

(b) 不适用，因为这里判定为 **不是 trivial**。

(c) 它产生的新约束是：每个 GAgent 的入站事件类型、默认超时、approval 要求、cross-scope 可达性可以被 schema / manifest 显式声明，并由 dispatch 层在投递前校验，违规消息无法到达目标 inbox。它主要落到 CLAUDE.md 的 **Schema** 分层；`CrossScope` 同时连接 **Topology** 分层，approval / timeout 也会进入 **Actor** 层的 admission / continuation 语义。

(d) **接受，但要收窄实现。** 应使用强类型 attribute / proto option / generated manifest，dispatch 校验接在 `IActorDispatchPort` 或 runtime envelope delivery 前；不要把它做成新的中心化 policy service，也不要替代 actor 自己的业务 admission。
