# dsh-sanctions

DeepSeek Harness 的**制裁/受限清单名称预检**插件（最小核 MVP `0.1.2`，host-only、纯 JS ESM、无构建、**零运行时依赖**）。

> **声明 / Disclaimer**
> - 本项目是 PerryLink 社区插件，**与 DeepSeek 官方无关联（not affiliated with DeepSeek）**。DeepSeek、DeepSeek Harness 等名称归其各自权利人所有。许可证：Apache-2.0。
> - **本插件只做名称筛查预检，不构成法律、制裁、出口管制或任何合规结论**，不替代主管机关、律师或合规人员的判断，也不代表任何主体被列入或未被列入任何官方清单。
> - **清单数据必须由用户提供**：本插件**不联网**抓取清单、**不内置**任何官方清单。清单的名称、版本、来源、条目与别名完整性均由用户负责，请自行核对官方发布的最新有效版本。
> - 输出中的 `matched: true` 仅表示“名称层面存在候选匹配”，**不是**“命中即制裁”的结论；请结合 `hints` 与官方清单原文人工复核。
>
> **当前验证状态（2026-12-19）**：`npm test` **27/27 通过**；**不提供 CLI**（无 `bin/`、无独立命令，仅工具 `sanctions_screen`）；临时 profile 安装/卸载 smoke 通过，**未在运行中的 DSH profile 中激活/调用验证**；无 icon/locale 显示元数据。
>
> **npm 发布状态（2026-12-19）**：已发布 [`dsh-sanctions@0.1.2`](https://www.npmjs.com/package/dsh-sanctions)（首次发布，手工 token，**无 npm provenance / OIDC 证明**）；GitHub tag/Release 为 `v0.1.2`。英文说明见 [README-en.md](README-en.md)。

最近一次核验：DeepSeek Harness `dsh-v0.3.0-rc.4`（2026-12-18）。

## 定位与边界（MVP）

`dsh-sanctions` 只解决一件事：用**用户提供**的清单快照，对一批查询名称做**离线、确定性**的归一化名称匹配，返回候选匹配、误报复核提示和清单审计信息。

**做：**

- 名称归一化（NFKC、小写、去重音、去标点/空格、去常见公司后缀）。
- 归一化 exact、别名匹配、全 token 包含（query 是 entry 的子集）、可选简单 Levenshtein（默认关闭）。
- 每个查询一条 finding；未匹配也返回；附误报复核提示。
- 清单审计字段（名称/版本/来源/条目数/查询数/生成时间/算法版本/选项）。
- Markdown 报告（默认）或 JSON 输出。

**不做：**

- 不联网、不抓取、不内置、不校验证书或官方清单的时效/真伪。
- 不下载/更新清单，不做官方来源核验；`list.source` 仅回显。
- 不做实体解析（所有权/控制关系）、不查地址/出生日期/证件号/IMO 等标识符。
- 不评估物项、最终用途、交易、许可证或“是否违反制裁”。
- 不给出“命中即制裁 / 未命中即合规”的结论。
- 不落盘、不写日志、不写 `DSH_HOME`（当前完全无持久化；更不写 `DSH_HOME` 以外的位置）。

## 安装与启用（临时 profile smoke 通过；真实 DSH GUI 未验证）

```sh
# npm 渠道（0.1.2）
dsh plugin --profile web add dsh-sanctions

# 或本地 tarball 渠道
npm pack
dsh plugin --profile web add ./dsh-sanctions-0.1.1.tgz
```

2026-12-19：在临时 `DSH_HOME` 的临时 profile 中执行 `dsh plugin --profile smoke add ./dsh-sanctions-0.1.1.tgz` 安装成功（pnpm 输出 `+ dsh-sanctions 0.1.2`），并已卸载；`dsh --profile smoke --dump-config` 在 DSH `0.3.0-rc.4` 下成功把本包组合进 profile（`- id: dsh-sanctions`）。**真实 GUI 会话中的激活与工具调用仍未验证。**

本包是标准 DSH bundle：

- `package.json` 声明 `dsh.bundle.patch: ./cordis.patch.yml`；`cordis.patch.yml` 插入 id/name 为 `dsh-sanctions` 的 Host 行，无配置项。
- 通过 DSH 的插件安装入口（Plugin Manager / `install_bundle`）安装本目录或打包产物；具体 profile 激活流程以宿主版本为准。**本核未在运行中的 DSH profile 中执行安装/激活验证**。
- 无 Client/UI 入口、无 icon / `locale/*.json` 显示元数据：插件列表会回退到包名/描述/默认图标，显示效果**未验证**。
- 无 `Config` schema；`apply(ctx)` 注册工具 `sanctions_screen`，不提供额外服务。

### 运行时开销与权限速览

| 维度 | 声明与边界 |
|---|---|
| **挂载组件** | 1 个宿主工具（`sanctions_screen`）；纯 JS ESM host-only，无 UI、无 CLI、零运行时依赖 |
| **权限与隔离** | 纯内存计算，不落盘、不写日志、不写 `$DSH_HOME`；清单数据完全由用户显式传入 |
| **外联与网络** | 零外联；不抓取也不内置任何官方制裁清单，`list.source` 仅原样回显用于审计 |
| **模型与上下文开销** | 0 模型调用；离线确定性归一化/别名/token 匹配（可选 Levenshtein 默认关闭），仅作名称筛查预检，不构成合规结论 |

## 工具：`sanctions_screen`

参数：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `list` | object | 是 | 用户提供的清单：`{name?, version, source?, entries}`；`entries` 必须非空 |
| `queries` | array | 是 | 查询列表，非空；每项 `{id?, name, country?, entityType?}` |
| `options` | object | 否 | `{fuzzy?: false, minScore?: 0.85, generatedAt?: ISO8601}` |
| `format` | `markdown` \| `json` | 否 | 默认 `markdown`；`json` 时输出结构化 JSON（不含 `markdown` 字段） |

输入 schema：

```json
{
  "list": {
    "name": "可选，如 OFAC SDN / EU Consolidated / 用户自建",
    "version": "必需，如 2026-12-01",
    "source": "可选 URL/文件说明（仅回显审计，不抓取）",
    "entries": [
      { "id": "可选", "name": "必需", "aliases": ["可选"], "country": "可选", "program": "可选" }
    ]
  },
  "queries": [
    { "id": "可选", "name": "必需", "country": "可选", "entityType": "可选" }
  ],
  "options": { "fuzzy": false, "minScore": 0.85, "generatedAt": "可选，测试/复现用" }
}
```

输出（成功）：

```json
{
  "ok": true,
  "findings": [
    {
      "queryId": "q1",
      "queryName": "ACME TRADING CO., LTD.",
      "matched": true,
      "matchType": "normalized",
      "score": 1,
      "matchedEntryId": "e1",
      "matchedName": "Acme Trading Ltd",
      "matchedAlias": "仅当通过别名匹配时出现",
      "country": "Iran",
      "program": "SDN",
      "queryCountry": "Iran",
      "queryEntityType": "company",
      "hints": []
    },
    {
      "queryId": "q2",
      "queryName": "Zephyr Quantum Widgets",
      "matched": false,
      "matchType": "none",
      "score": 0,
      "hints": []
    }
  ],
  "summary": { "queries": 2, "matched": 1, "noMatch": 1 },
  "list": { "name": "用户自建清单", "version": "2026-12-01", "entryCount": 1 },
  "audit": {
    "name": "用户自建清单",
    "version": "2026-12-01",
    "source": "https://example.invalid/list.json",
    "entryCount": 1,
    "queryCount": 2,
    "generatedAt": "2026-12-14T00:00:00.000Z",
    "algorithmVersion": "name-screen-1",
    "options": { "fuzzy": false, "minScore": 0.85 }
  },
  "format": "markdown",
  "markdown": "...（format=markdown 时的 Markdown 报告）"
}
```

- `matched` / `summary.matched` 仅统计“有名称候选匹配”的查询数，不是制裁命中数；`summary.noMatch` 为无候选匹配数。
- 未匹配 finding 不含 `matchedEntryId` / `matchedName` / `matchedAlias` / `country` / `program`。
- 输入校验失败返回 `{ "ok": false, "error": "..." }`，不向宿主抛异常；`format` 非法也返回同样错误封装。
- 未提供 `id` 时：条目默认 `e1, e2…`，查询默认 `q1, q2…`；显式 id 必须唯一，否则报错。
- 可选字段传 `null` 视为未提供；传非字符串/空字符串报错；`name` 归一化后必须至少含一个字母或数字（如 `"!!!"` 报错）。

## 归一化规则（`name-screen-1`）

对清单主名称、别名、查询名称统一执行（确定性、无随机、与区域设置无关）：

1. **Unicode NFKC**（兼容归一化，如全角字母/数字转半角）。
2. **转小写**。
3. **去重音**：NFD 分解后去掉组合符（`é→e`、`ü→u`、`ñ→n` 等），并做少量特殊拉丁字母映射：`ß→ss`、`æ→ae`、`œ→oe`、`ø→o`、`ł→l`、`đ→d`、`ð→d`、`þ→th`、`ı→i`、`ħ→h`、`ŋ→n`、`ŧ→t`、`ĸ→k`。
4. **点号/斜杠缩写合并**：`S.A.→sa`、`L.L.C.→llc`、`S.p.A.→spa`、`A/S→as`、`S/A→sa`。
5. **撇号去除**：`O'Brien→obrien`、`L'Oréal→loreal`。
6. **标点/符号转空格并压缩**：除 Unicode 字母、数字外的字符都作为分隔符，连续空白压成一个空格。
7. **去尾部公司后缀**（循环剥离，直到不再变化）：
   - 英文 token 后缀（只从末尾剥离，至少保留一个 token）：
     `ltd`、`limited`、`llc`、`llp`、`lp`、`lllp`、`inc`、`incorporated`、`corp`、`corporation`、`co`、`company`、`plc`、`gmbh`、`ag`、`sa`、`sas`、`sarl`、`bv`、`nv`、`pty`、`pte`、`jsc`、`ojsc`、`cjsc`、`pjsc`、`ooo`、`oao`、`zao`、`pao`、`spa`、`srl`、`kk`、`kg`、`ab`、`as`、`asa`、`oy`、`aps`、`sro`、`doo`、`kft`、`zrt`、`sdn`、`bhd`、`tbk`、`group`、`holdings`、`holding`。
   - 中文后缀（从最后一个 token 末尾循环剥离，最长优先；单独成词的 `公司` 会被丢弃）：
     `股份有限公司`、`有限责任公司`、`集团有限公司`、`控股有限公司`、`有限公司`、`集团公司`、`控股集团`、`集团`、`公司`、`股份`、`控股`。
   - 若整个名称只由后缀组成（如 `Ltd`、`有限公司`），保留原 token，避免归一化为空。
8. **不做**：跨文字音译/转写（`Газпром` ≠ `Gazprom`，`华为` ≠ `Huawei`）、缩写展开（`IBM` ≠ `International Business Machines`）、`&`→`and`（`AT&T→at t`，与 `ATT` 不归一化）、词干/单复数（`Trading` ≠ `Trade`、`Technologies` ≠ `Technology`）、`The` 前缀剥离。

示例（仅演示字符串归一化，不代表任何清单收录或合规判断）：

| 原始名称 | 归一化结果 |
|---|---|
| `ＡＣＭＥ ＴＲＡＤＩＮＧ Ｃｏ．， Ｌｔｄ．` | `acme trading` |
| `Société Générale S.A.` | `societe generale` |
| `Ørsted A/S` | `orsted` |
| `华为技术有限公司` | `华为技术` |
| `中国石油天然气股份有限公司` | `中国石油天然气` |
| `Acme Group Holdings` | `acme` |
| `华为（中国）有限公司` | `华为 中国` |

## 匹配算法与优先级

对每个查询，与清单每个条目的主名称和全部别名逐项比较；先取条目内最佳，再取全局最佳，**每个查询只返回一条 finding**（多个条目命中时由 `multiple-candidates` 提示）。优先级固定为：

`exact` > `normalized` > `alias` > `token` > `fuzzy`

| matchType | 条件 | score |
|---|---|---|
| `exact` | 查询原始名称（去首尾空白）与条目**主名称**原始字符串完全相等（区分大小写） | `1` |
| `normalized` | 归一化后与条目主名称相等 | `1` |
| `alias` | 原始字符串或归一化后与某条别名相等（`matchedAlias` 为该别名） | `1` |
| `token` | 查询的去重 token 是条目主名称或别名的去重 token 的**子集**（query ⊆ entry）；token 顺序不影响是否命中，等长重排 score 为 `1` | `|Q| / |E|`（去重 token 数，四舍五入 4 位） |
| `fuzzy` | 仅 `options.fuzzy === true`：归一化后 Levenshtein 相似度 `1 - 距离 / max(码点长度)` ≥ `minScore`（默认 `0.85`）；可命中主名称或别名 | 相似度（四舍五入 4 位） |

- **`minScore` 只作用于 `fuzzy`**：exact/normalized/alias/token 是确定性规则，不用 `minScore` 过滤，因此 token 的 score（如 `0.5`）可能低于 `minScore`，属预期行为。
- `token` 是**单向包含**：`Acme` ⊆ `Acme Trading` 命中；`Acme Trading International` ⊄ `Acme Trading` 不命中。
- `fuzzy` 采用无依赖的简单 Levenshtein（Unicode 码点）；不做 Jaro-Winkler、双 metaphone、音译或同音匹配。
- 排序细则：`matchType` 优先级 → `score` 高者 → 清单输入顺序靠前者 → 主名称先于别名 → 别名出现顺序。
- `fuzzy` 候选的 `score` 与阈值之差 ≤ `0.05` 时追加 `near-threshold` 提示（`NEAR_THRESHOLD_MARGIN = 0.05`）。

## 误报复核提示（`hints`）

`hints` 是结构化 `{code, message}` 数组，固定顺序输出；**只提示风险，不阻断、不改变匹配结果，也不构成合规判断**。无匹配时只可能出现 `single-char` / `common-word`。

| code | 触发条件 |
|---|---|
| `single-char` | 查询归一化后仅 1 个字符（单字名称极易误报） |
| `common-word` | 查询归一化后整体是常见普通词/通用词，或其全部 token 都是普通词/公司后缀（如 `Ltd`、`Co Ltd`、`Group Holdings`、`有限公司`）；普通词表内置在 `lib/sanctions.mjs` 的 `COMMON_WORDS`（如 `global`、`trading`、`group`、`bank`、`energy`、`international`、`贸易`、`实业`、`科技`、`国际`、`集团`、`银行` 等） |
| `country-mismatch` | 查询提供 `country`，且与命中条目的 `country` 不一致（简单标签归一化比较，不做国家别名/代码映射，如 `UAE` ≠ `United Arab Emirates`） |
| `entry-country-missing` | 查询提供 `country`，但命中条目未提供 `country` |
| `country-unchecked` | 查询未提供 `country`，无法排除同名异国 |
| `same-name-different-country` | 清单中另有与命中条目**归一化同名或共享别名**的条目，且 `country` 不同（按简单标签归一化比较） |
| `same-name-different-program` | 同上，但 `program` 不同（清单条目无 `program` 时跳过；查询没有 `program` 字段，故只做清单内同名条目对比） |
| `multiple-candidates` | 同一查询命中多个清单条目；提示列出前 5 个名称、id 及已知 `country/program`，并说明已按优先级取最佳候选 |
| `near-threshold` | `fuzzy` 命中且 `score - minScore ≤ 0.05` |

## 清单审计与数据最小化

- `audit` 字段：`name`、`version`、`source`（提供时）、`entryCount`、`queryCount`、`generatedAt`、`algorithmVersion`（`name-screen-1`）、`options: {fuzzy, minScore}`。
- `generatedAt` 为 UTC ISO 8601：默认取当前时间；测试/复现可通过 `options.generatedAt`（字符串）或库调用 `screenSanctions(input, { now })` 注入。**调用方提供的 `generatedAt` 不应被视为可信时间证据。**
- `list` 输出 `{name, version, entryCount}`；`name` 缺省为 `unnamed`。
- **不落盘、不写日志、不联网**：本工具不写 `DSH_HOME`，更不写 `DSH_HOME` 以外的任何位置；如调用方需要留痕，请自行在 `DSH_HOME` 下或经 `dsh-audit-log` 等审计设施处理。
- 输出仅回显：查询 `id/name/country/entityType`（查询名称是必要输入）、命中条目的名称/别名/国家/program、清单元数据。**未命中条目的名称与别名不回显**。
- 不做敏感信息脱敏或访问控制：查询名称本身可能含个人信息或商业敏感信息，仅应在受控环境使用；是否保存输出由调用方负责。
- 审计信息只是本次运行的元数据记录，**不验证清单版本真实性、来源或时效**，也不作为监管证据。

## 输入校验与限制

- 校验失败统一返回 `{ok:false, error}`，不抛到宿主。常见错误：
  - `list is required and must be an object`、`list.version is required`、`list.version must be a non-empty string`
  - `list.entries is required and must be a non-empty array`、`list.entries[0].name must be a string`、`... must contain at least one letter or digit`
  - `queries is required and must be a non-empty array`、`queries[0].name must be a string`
  - `options.fuzzy must be a boolean`、`options.minScore must be a number between 0 and 1`、`options.generatedAt must be a valid ISO 8601 date string`
  - `queries[1].id "q" duplicates another query id`、`list.entries[1].id "x" duplicates another entry id`
- 规模上限（防误用；超出返回错误）：条目 ≤ `20000`、查询 ≤ `2000`、每条别名 ≤ `50`；名称/别名/查询名 ≤ `300` 字符；`country`/`program`/`entityType` ≤ `200`；`id`/`version`/`list.name` ≤ `200`；`source` ≤ `2000`；`generatedAt` ≤ `100`。
- 输入对象不会被修改；相同输入 + 相同注入时间得到逐字节一致的输出（finding 顺序 = 查询输入顺序）。
- 别名列表允许重复项，匹配结果按确定性规则取最佳；`entityType` 仅回显，不参与匹配。

## 限制与已知风险（务必阅读）

- **会漏报**：
  - 跨文字音译/转写（西里尔/阿拉伯/中文 ↔ 拉丁、`Газпром` vs `Gazprom`、`华为` vs `Huawei`）。
  - 别名/曾用名/缩写不全；清单本身缺别名。
  - 拼写变体、OCR 错误、同音/近音替换超出 `minScore` 或不在简单 Levenshtein 能力内。
  - 名称变更、合并、拆分；人名顺序与中间名差异；首字母缩写。
  - 表述/业务描述词差异（如 `Trading` vs `Trade`、`Technology` vs `Technologies` 不合并）。
  - 未使用标识符（地址、出生日期、证件号、船舶 IMO、LEI 等）辅助匹配。
- **会误报**：
  - 同名异国、同名不同 program、同名不同实体；清单内重复名称。
  - 常见普通词、单字、行业通用词。
  - 去后缀/去重音/去标点/缩写合并导致不同实体归一化后相同（如 `Acme Group` 与 `Acme`）。
  - `token` 子集匹配对短查询（如单个常见词）非常宽松。
  - `fuzzy` 邻近阈值（`near-threshold`）拼写近似。
- **清单质量由用户负责**：本插件不内置、不联网、不校验官方来源与版本时效；清单中 `country`/`program` 的准确性与口径由用户提供的数据决定。
- **非合规判定**：不评估所有权/控制、物项、最终用途、交易、许可证、地域或行业限制；不输出“命中/未命中 = 制裁/合规”的结论。
- **性能**：纯同步、无缓存、无基准；`fuzzy=true` 时为大清单 × 多查询的二次复杂度（简单 Levenshtein），大规模数据请先在外部过滤或分批。
- **运行验证**：2026-12-18 在 Node `v24.22.3` 下 `node --test` **27/27 通过**；`^22.19.0` 未实跑。`engines.dsh`（`>=0.2.1-0 <0.4.0-0 || >=0.3.0-0 <0.4.0-0`）经 semver 实测接受 `0.3.0-rc.4`、拒绝 `0.4.0-0`。2026-12-19 首次发布 npm `0.1.2`（手工 token，无 provenance）；临时 profile 安装/卸载 smoke 与 `dsh --profile smoke --dump-config`（DSH `0.3.0-rc.4`）通过。未在运行中的 DSH profile 激活/调用；无 icon/locale 显示元数据。

## 安全、权限与遥测

- **能力面**：host-only 插件，仅注册一个模型可见工具 `sanctions_screen`；无 Client/UI 入口、无 CLI、无后台/子进程、无配置项、无持久化、无 `ctx.provide` 服务。
- **文件 / 网络 / 模型**：不导入任何 Node 内建模块，不读写文件、不联网、不调用模型；只在内存中处理用户提供的清单与查询。`generatedAt` 默认取当前时间（可通过 `options.generatedAt` 注入）。
- **遥测**：无遥测、无崩溃上报、无使用统计，不向 PerryLink 或任何第三方发送数据。
- **权限**：不申请/调用宿主权限服务或文件/网络能力；工具是否可被调用由宿主的工具策略/审批层决定；本插件没有自己的访问控制或脱敏层。
- **数据与隐私**：工具参数与结果（含清单名称、条目与查询名称）会进入 DSH 会话记录并由宿主持久化；请尽量使用脱敏或合成名称。本插件不做脱敏或加密。
- **非官方与认证**：社区插件，**不是 DeepSeek 官方插件**，未经官方审核、认证或安全审计；不声称已进入官方市场或获得官方背书；不构成法律、制裁、出口管制或合规结论。
- **依赖与构建**：Apache-2.0、零运行时依赖、无构建步骤、无安装脚本；`0.1.2` 首包为手工 token 发布，**无 provenance**。

## 开发与测试

```bash
cd plugins/dsh-sanctions
node --test tests/*.test.mjs   # 或 npm test
```

测试覆盖（`node --test`，无第三方依赖）：

- 归一化（NFKC、大小写、重音、点号/斜杠缩写、撇号、标点、英文/中文公司后缀、纯后缀回退）。
- `exact`、`normalized`、`alias`（原始/归一化）、`token`（主名称/别名、方向性、token 顺序）、`fuzzy`（默认关闭、阈值、别名、`minScore`、`near-threshold`、优先级）。
- 未匹配返回、country 误报提示（`country-mismatch`、`entry-country-missing`、`country-unchecked`）、同名异国/异 program、多候选、普通词/单字。
- 输入校验（缺失 version、空 entries、空 queries、非字符串、重复 id、非法 options、畸形输入）与规模上限；不抛异常。
- 确定性时间（`now` / `options.generatedAt`）、输入不被修改、重复运行一致、数据最小化（未命中条目不回显）。
- 输出 schema 与 DSH 工具 schema 子集一致性、Markdown/JSON 渲染、Cordis 注册/清理、manifest/patch/README 一致性。

2026-12-19：首次发布 npm `0.1.2`（手工 token，无 provenance）；临时 profile 安装/卸载 smoke 与 `dsh --profile smoke --dump-config`（DSH `0.3.0-rc.4`）通过。

## 许可证

Apache-2.0，见 [LICENSE](LICENSE)。
