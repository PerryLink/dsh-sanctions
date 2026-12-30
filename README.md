# dsh-sanctions

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE) [![DSH plugin](https://img.shields.io/badge/dsh--plugin-✅-green)](https://github.com/topics/dsh-plugin)

[English](README-en.md)

<!-- automd:compat -->
DeepSeek Harness `>=0.4.0-rc.1 <0.5.0-0`（已适配 `0.4.1-alpha.1` PTC 默认模式） · Node `^24.22.3 || >=26.13.1` · 纯内存离线计算、零运行时依赖、无网络请求、无落盘
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm 累计下载量：**556**（2026-12-19 至 2026-12-21，[官方 API 核验](https://api.npmjs.org/downloads/point/2026-12-19:2026-12-21/dsh-sanctions)；npm 官方口径，含 CI/镜像/爬虫）
<!-- /automd:npm-downloads -->


### 装完后第一句试试

> 用 `sanctions_screen` 对照本地清单快照预检交易对手方名单，输出 Markdown 报告与 9 类误报复核提示。

## 简介

`dsh-sanctions` 是面向 DeepSeek Harness 的离线制裁与受限清单名称预检插件（纯 JS ESM、无构建步骤、零运行时依赖）。它接收用户提供的清单快照与待查询名称列表，执行确定性归一化、别名匹配、全 token 包含与可选 Levenshtein 模糊匹配，并输出带 9 类误报复核提示与清单审计元数据的 Markdown 或 JSON 报告。

## 快速上手

1. 安装插件：

```sh
dsh plugin --profile web add dsh-sanctions
```

2. 最小配置（`cordis.patch.yml`，无需任何配置键）：

```yaml
- insert:
    - id: dsh-sanctions
      name: dsh-sanctions
```

3. 本地测试验证，或在对话中直接试一句：`用 sanctions_screen 对照这份本地清单快照预检交易对手方名单，输出 Markdown 报告与误报复核提示`：

```sh
node --test tests/*.test.mjs
```

卸载命令：`dsh plugin --profile web remove dsh-sanctions`。


### 从 DSH Desktop 市场安装

所有 PerryLink 插件均可在 DSH Desktop 内置市场中浏览：**市场 → 来源 → 添加来源 → 粘贴** `https://perrylink-dsh-catalog.perrylink.workers.dev/catalog-source.json` **→ 选中**。安装仍需通过市场的 npm 身份校验与你的确认。

## 核心能力

- **确定性名称归一化（`name-screen-1`）**：统一执行 Unicode NFKC、小写、去重音与特殊拉丁字母映射、点号/斜杠缩写合并、撇号去除、标点压缩及末尾中英文公司后缀剥离。
- **5 级匹配优先级**：按 `exact` > `normalized` > `alias` > `token`（查询去重 token ⊆ 条目去重 token）> `fuzzy`（默认关闭，需显式开启 `options.fuzzy: true`）为每个查询返回最佳候选。
- **9 类误报复核提示（`hints`）**：自动识别 `single-char`、`common-word`、`country-mismatch`、`entry-country-missing`、`country-unchecked`、`same-name-different-country`、`same-name-different-program`、`multiple-candidates` 与 `near-threshold`，辅助人工复核。
- **数据最小化与审计元数据**：输出包含清单元数据、算法版本与查询计数，未命中条目的名称与别名不回显；全程纯内存处理，不写磁盘、不联网、不调用模型。

## 工作原理

调用 `sanctions_screen` 时，插件先校验清单与查询结构及规模上限（非法输入统一返回 `{ ok: false, error }`，不向宿主抛异常）；随后在内存中对清单主名称、别名与查询名执行 `name-screen-1` 归一化并按 5 级优先级逐项评分，最后附加误报复核 `hints` 与 `audit` 区块并按 `markdown`（默认）或 `json` 渲染返回。

## 命令、工具与界面

本插件为纯 Host 工具插件，不注册斜杠命令、CLI、Web 路由或客户端 UI 面板，仅注册 1 个只读工具：

| 工具 | 风险级别 | 说明 |
|---|---|---|
| `sanctions_screen` | R0 只读 | 在用户提供的清单快照上对查询名称执行离线归一化预检，返回候选匹配、`hints` 与 `audit` |

完整输入 Schema、归一化规则、9 类 `hints` 与规模上限见 [docs/configuration.md](docs/configuration.md)。

## 配置

本插件无 Schemastery 配置键、无环境变量、无持久化目录；所有选项（`fuzzy`、`minScore`、`generatedAt`、`format`）均在 `sanctions_screen` 调用参数中传入。详细说明见 [docs/configuration.md](docs/configuration.md)。

## 安全边界、权限与已知限制

- **清单由用户提供且零外联**：不联网抓取、不内置任何官方制裁清单，也不校验清单来源与时效；不读写磁盘或 `$DSH_HOME`，不调用模型。工具参数与结果会进入 DSH 会话记录，请按数据分级使用脱敏名称。
- **仅作名称层预检**：`matched: true` 仅代表名称候选匹配，不构成法律、制裁、出口管制或合规结论；不做股权穿透、实体解析或证件/地址/IMO 标识符比对。
- **已知漏报与误报边界**：不做跨文字音译（如 `华为` ≠ `Huawei`、`Газпром` ≠ `Gazprom`）与缩写展开；单字、通用词或 `token` 子集匹配易产生误报，请结合 `hints` 与官方原文人工复核。

## 兼容性

| 维度 | 要求 |
|---|---|
| DeepSeek Harness | `>=0.4.0-rc.1 <0.5.0-0`（已适配 `0.4.1-alpha.1` PTC 默认模式） |
| Node.js | `^24.22.3 \|\| >=26.13.1` |
| 运行时依赖 | 无（零运行时依赖、纯 JS ESM、无需构建） |
| 平台 | 所有支持 DSH 的桌面与服务器环境 |

## 扩展与进阶

- **开启模糊拼写预检**：传入 `options: { fuzzy: true, minScore: 0.85 }` 可启用 Levenshtein 相似度匹配；距阈值 `≤ 0.05` 的候选会自动附加 `near-threshold` 提示。
- **审计留痕组合**：本插件自身不落盘，如需留存筛查审计记录，可将 `format: "json"` 输出交由 [dsh-audit-log](https://github.com/PerryLink/dsh-audit-log) 统一归档。

## FAQ

**本插件内置了 OFAC / EU 等官方制裁清单吗？**  
没有。所有清单条目必须由用户显式通过 `list.entries` 传入，确保离线可控且由用户自行把握官方版本时效。

**为什么 `token` 匹配的 `score` 低于 `minScore` 仍会命中？**  
`minScore` 仅作用于 `fuzzy` 模糊匹配；`exact` / `normalized` / `alias` / `token` 为确定性规则，不受 `minScore` 过滤。

**大清单开启 `fuzzy: true` 时性能如何？**  
Levenshtein 计算复杂度与清单条目数 × 查询数成正比，建议大规模清单先在外部按国家/首字母分批后再开启模糊匹配。

## 生态与互操作

- 仅注册 `sanctions_screen` 单一工具，无 `ctx.provide` 服务或全局副作用；可与 [dsh-audit-log](https://github.com/PerryLink/dsh-audit-log)、[dsh-legal-intake](https://github.com/PerryLink/dsh-legal-intake) 及 [dsh-export-ctl-check](https://github.com/PerryLink/dsh-export-ctl-check) 协同使用。
- 完整 99 个 PerryLink DSH 插件目录见 [docs/family.md](docs/family.md)。

## 开发与许可证

```sh
node --test tests/*.test.mjs
```

本项目采用 [Apache License 2.0](LICENSE) 开源，社区维护，与 DeepSeek 官方无关。

<!-- automd:footer -->
<!-- /automd:footer -->
