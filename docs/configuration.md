# `dsh-sanctions` 配置与参考手册

本文档汇总 `dsh-sanctions` 的 `sanctions_screen` 工具参数、名称归一化规则（`name-screen-1`）、匹配优先级、9 类误报复核提示（`hints`）与规模上限。

## 1. 插件配置

本插件为纯 JS ESM host-only 插件，无 Schemastery 配置键、无环境变量、无磁盘持久化。在 `cordis.patch.yml` 中仅需插入一行：

```yaml
- insert:
    - id: dsh-sanctions
      name: dsh-sanctions
```

## 2. 工具参数（`sanctions_screen`）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `list` | `object` | 是 | 用户提供的清单快照：`{ name?, version, source?, entries[] }`；`entries` 非空，每项 `{ id?, name, aliases?, country?, program? }` |
| `queries` | `array` | 是 | 待预检名称列表（非空），每项 `{ id?, name, country?, entityType? }` |
| `options` | `object` | 否 | `{ fuzzy?: false, minScore?: 0.85, generatedAt?: ISO8601 }` |
| `format` | `'markdown' \| 'json'` | 否 | 默认 `markdown`；设为 `json` 时仅返回结构化对象 |

## 3. 归一化与匹配优先级（`name-screen-1`）

- **归一化流水线**：Unicode NFKC → 小写 → NFD 去重音与特殊拉丁字母映射（`ß→ss`、`ø→o` 等）→ 点号/斜杠缩写合并（`S.A.→sa`、`A/S→as`）→ 去撇号 → 标点转空格并压缩 → 循环剥离末尾英/中文公司后缀（全后缀时保留原 token）。
- **匹配优先级**：`exact`（score `1`）> `normalized`（`1`）> `alias`（`1`）> `token`（查询去重 token ⊆ 条目去重 token，score `|Q|/|E|`）> `fuzzy`（仅 `options.fuzzy === true`，Levenshtein 相似度 `≥ minScore`）。

## 4. 误报复核提示（`hints`）

| 代码 | 触发条件 |
|---|---|
| `single-char` | 查询归一化后仅 1 个字符 |
| `common-word` | 查询整体或全部 token 属于内置常见通用词/公司后缀 |
| `country-mismatch` | 查询与命中条目均提供 `country` 但不一致 |
| `entry-country-missing` | 查询提供 `country`，但命中条目缺失 `country` |
| `country-unchecked` | 查询未提供 `country`，无法排除同名异国 |
| `same-name-different-country` | 清单中存在归一化同名或共享别名但不同国家的其他条目 |
| `same-name-different-program` | 清单中存在归一化同名或共享别名但不同 `program` 的其他条目 |
| `multiple-candidates` | 同一查询命中多个清单条目（列出前 5 个候选） |
| `near-threshold` | `fuzzy` 命中且 `score - minScore ≤ 0.05` |

## 5. 输入规模上限

- `list.entries` ≤ `20000` 条；`queries` ≤ `2000` 条；每条 `aliases` ≤ `50` 个。
- 名称/别名/查询名 ≤ `300` 字符；`country`/`program`/`entityType`/`id`/`version`/`list.name` ≤ `200` 字符；`source` ≤ `2000` 字符。
- 校验失败统一返回 `{ ok: false, error }`，不向宿主抛异常。
