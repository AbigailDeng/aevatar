# 题 06 — 读写分离 + Memory 模块去留

> 满分：10 分
> 必读：
> - 根目录 `CLAUDE.md` §"权威状态 / ReadModel / Projection（强制）"
> - [docs/canon/cqrs-projection.md](../docs/canon/cqrs-projection.md)
> - Discussion #568 §3 "Memory 作废"全文（含 loning 的两条 reply）
> - `agents/Aevatar.GAgents.UserMemory/UserMemoryGAgent.cs`
> - `src/Aevatar.Studio.Infrastructure/ActorBacked/ActorBackedUserMemoryStore.cs`

## 题面

### 6.1（5 分）读写分离的应用题

新同事 A 在 review 中收到这样的需求："前端要展示**当前会话的最近 10 条消息**，给我一个接口。" 他写出下面三个候选：

**候选 1**

```csharp
public interface IConversationGAgent : IGAgent
{
    Task<IReadOnlyList<ConversationMessage>> GetRecentMessagesAsync(int limit);
}
```

**候选 2**

```csharp
public interface IConversationQueryService
{
    Task<RecentMessagesDto> GetRecentAsync(string conversationId, int limit, CancellationToken ct);
}
// 实现里：先 IEventStore.LoadAsync(conversationId) 拿到所有事件，
//        ConversationState.ReplayFrom(events)，
//        再裁剪后映射成 DTO 返回。
```

**候选 3**

```csharp
public interface IConversationQueryPort
{
    Task<RecentMessagesDto> GetRecentAsync(string conversationId, int limit, CancellationToken ct);
}
// 实现里：调用 IProjectionDocumentReader 读 conversation_messages readmodel，
//        附带返回 readmodel 的 stateVersion。
```

请回答：

- (a) **三个候选各自合规 / 不合规**，每一个写一句 ≤ 30 字 的判断。
- (b) 对**最不合规**的那一个，引 CLAUDE.md 中**两条以上不同**的强制规则证明它"不止违反一条"。
- (c) 假设产品再加一条："要返回\"当前 LLM 是否还在思考\"这个布尔值。" 请**分两种语义**回答（两段加起来 ≤ 80 字）：
  - **情形 1**：把它当作**最近消息列表 DTO（候选 3 的返回值）上的字段**。它该不该挂在这里？依据什么规则？
  - **情形 2**：把它作为**独立的 run 当前态查询字段**（例如 `run_current_state` readmodel 上的 `is_sampling` 布尔）。这样合规吗？如果合规，对前端"瞬时流式态"的需求是不是合适？
  - 两种语义可能结论不同。请明确每种情形依据 cqrs-projection.md / CLAUDE.md 哪条规则（"权威源版本 / 刷新戳 / 弱读"等）。

### 6.2（5 分）UserMemoryGAgent 是不是 #568 §3 反对的"Memory 模块"？

打开 `agents/Aevatar.GAgents.UserMemory/UserMemoryGAgent.cs`。Discussion #568 §3 的最终结论是 **"Memory 作为独立 Harness 模块作废"**，理由摘录：

> "Memory" 作为独立 Harness 模块是 trivial 抽象——它只是给已有结构（GAgent state + committed event log + projection / readmodel）起了个新名字...

但是仓库里**真实存在** `UserMemoryGAgent`、`UserMemoryState`、`MemoryEntryAddedEvent` 等命名包含 "Memory" 的对象。这是不是与 §3 矛盾？

请按下列结构作答（每段 ≤ 60 字）：

- (a) **类比论证**：§3 给出过一张"看起来像 memory 的需求 vs Aevatar 已有结构"的映射表，请把 `UserMemoryGAgent` **放入这张表**对应的某一行；说明它对应的是哪一行的"需求"和哪一行的"已有结构"。
- (b) **结构性判断**：`UserMemoryGAgent` 的状态类型（`UserMemoryState`）是 protobuf message，事件通过 `PersistDomainEventAsync` 走 ES。从这两点判断它是不是 §3 反对的"旁挂式 sidecar memory（vector DB / chat history / sidecar）"。
- (c) **命名 vs 抽象**：§3 把 trivial 抽象的代价之一描述为 *"新词覆盖已有结构，认知负担 +1"*。`UserMemoryGAgent` 这个**命名**有没有犯这个错？如果有，建议改成什么名字、或者改成什么继承关系来淡化"Memory 是独立模块"的暗示？
- (d) **结论**：在 1 分（"完全是 §3 反对的对象"）到 5 分（"完全合规、命名也无可指摘"）之间，给 `UserMemoryGAgent` 一个**整数评分**并说明理由。

> 提示：这是开放题。结论本身不计分（1～5 都可能被接受），评分点是 (a)(b)(c) 是否言之有据。

## 答题区

### 6.1

#### (a)

- 候选 1：不合规；actor 暴露查询。
- 候选 2：不合规；query-time replay。
- 候选 3：合规；QueryPort 读 readmodel。

#### (b)

最不合规的是候选 2。它在 `IConversationQueryService` 请求路径里 `IEventStore.LoadAsync`、`ReplayFrom(events)`，不是只犯“没走 readmodel”这一条：

- 违反 `CLAUDE.md` 顶层读写分离：`Command -> Event`，`Query -> ReadModel`。
- 违反 `CLAUDE.md` “查询始终走 readmodel”：对外查询只读 readmodel，不把 event replay 暴露成查询主路径。
- 违反 `CLAUDE.md` “禁止侧读冒充 query”：不得直读 event store 或用事实重建器拼查询结果。
- 违反 `CLAUDE.md` “禁止 query-time replay/priming”：`QueryService` 不得在请求路径读 `IEventStore`、重放 events。
- 也偏离 `docs/canon/cqrs-projection.md` 的主链路：写侧进 Actor/Event，读侧是 `Projection -> ReadModel -> Query`。

#### (c)

情形 1：不该挂。最近消息 DTO 只能诚实表达“这些消息在某个 `StateVersion` 已物化可见”；`is_sampling` 属于 run 执行态，混入消息 DTO 会混用消息查询一致性和 run 执行态一致性。依据是 `CLAUDE.md` “业务一致性与查询一致性分层”，以及“查询诚实：readmodel 可最终一致，但必须暴露权威源版本或刷新戳；禁止在弱读结果上暗示强一致”。

情形 2：合规但不适合瞬时流式态。如果 `is_sampling` 是 run actor 已提交当前态的一部分，放在 `run_current_state` readmodel，并随结果返回 `StateVersion` / `updatedAt` / 刷新戳，符合 `CLAUDE.md` “readmodel 版本必须来自权威 actor 的 committed version 或等价水位”和“查询诚实”。但它仍是最终一致弱读；前端严格瞬时态应走实时观察链路。读侧基线仍是 `docs/canon/cqrs-projection.md` 的 `Projection -> ReadModel -> Query`，实时输出通过 actor envelope stream + projection 观察。

### 6.2

#### (a)

对应 `User preference -> User GAgent 的 state`；它表达用户级偏好/指令/上下文事实，而不是新增 Memory 平台层。

#### (b)

不是 sidecar memory。`UserMemoryState` 是 proto，事件经 `PersistDomainEventAsync`；读侧由 projection 物化，不是 vector DB/chat history 旁路。

#### (c)

命名有轻微问题：`Memory` 会暗示独立模块。按 `UserMemoryState.entries` 的 `id/category/content/source/created_at/updated_at` 语义，建议改 `UserPersonalizationEntriesGAgent`：`Personalization` 覆盖 preference / instruction / context 三类用户定制条目，`Entries` 符合集合语义用复数。

#### (d)

评分：4 分。结构上走 actor-owned state、committed event、projection/readmodel，符合 #568 §3 “不要旁挂 memory”的结论；扣 1 分给命名，它仍有“新词覆盖已有结构”的认知负担。
