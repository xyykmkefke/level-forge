# level-forge

> **已封存（2026-12-18；2026-12-25 补做 F4 公开分发后再封存）**：本仓库不再接受功能改动；内容保留供查阅与复用。三份单文件 PWA 已公开发布：<https://xyykmkefke.github.io/level-forge/>。封存原因与复用提示见 [STATUS.md](STATUS.md)；解封须先在工作区 TODO.md 封存登记表登记原因。

**只出关卡资产与门禁结论，不做游戏。** 把谜题塞进同一条管线：生成 → 唯一解证明 → 无猜可解证明 → 极小化 → 难度标定 → 可版本化关卡包 → 集级门禁。

## 状态

F1（完成）：数织（发布面第一种）+ 数独（基线，不打包发布）各 100 关；推箱子求解器接入，pack-01 24 关实验基线，pack-02 扩量到 48 关（10×10 两箱 24 + 11×11 三箱 24，D2 20 / D3 28，gate 0 warn），pack-03 为 D4 专包 100 关（25–40 推，全 D4，gate 0 warn），pack-05 为第二个 D4 专包 100 关（25–35 推，gate 0 warn），pack-06 为第三个 D4 专包 100 关（25–38 推，gate 0 warn），pack-07 为第四个 D4 专包 100 关（25–40 推，gate 0 warn），pack-08 为第五个 D4 专包 100 关（25–37 推，gate 0 warn），pack-09 为第六个 D4 专包 100 关（25–39 推，gate 0 warn），pack-10 为第七个 D4 专包 100 关（25–35 推，gate 0 warn），pack-11 为第八个 D4 专包 100 关（25–39 推，gate 0 warn），pack-12 为第九个 D4 专包 100 关（25–35 推，gate 0 warn，首次用 4 个 staging 包并行产关后合并）；另有深区研究样包 `levels/sokoban/research/deep-34`（8 关，34–40 推，证明深区管线可用，不发布、不进 PWA）；三证（唯一解 / 无猜 / 极小化）按类型能力位落地，单测 41 项；数织单文件 PWA（三个关卡集各 20 关）已做多轮真实截图验收。B 口径（多解）另立类型 `nonogram-multi`：pack-01 14 关 10×10、pack-02 24 关 12×12、pack-03 24 关 15×15（只采 mosaic，23 D1 / 1 D2）、pack-04 24 关 15×15（10 关 glyph/hanzi + 14 关 mosaic，22 D1 / 2 D2）；解数上限已放宽到 12，pack-04 首次收进 9 / 12 解关卡，前三个包的现存关卡仍为 2–8，按线索校验；10×10 追加 30 万种子零增量，12×12 供给稳定，15×15 非马赛克十族 30 万种子只出 10 关，故 pack-03 保留为全马赛克对照、不重出。F3（完成）：资产包导出与包间 diff 已落地，并用 `pack-02` / `pack-03` 两次真实发布演练验证保留/退役/新增迁移（diff 0 违规）与回滚字节一致；多解三包按增量口径补做 diff（`--additive`，新增 24/24、违规 0），详见 `docs/发布演练-多解-2026-12-02.md`；`pack-03` 因新题题材重复（52 warn）列为演练包暂不发布。门禁已补跨尺寸相似度告警（0.9，只 warn 不 block），三个数织包分别命中 9 / 23 / 52 warn；多解难度体检证明现有指标与难度不相关，已生成 12 关人工计时校准页与 CSV 分析器（尚无真人数据，暂不改分档）。详见 `STATUS.md`、`docs/F0-执行记录.md`、`docs/F1-执行记录.md`、`docs/发布演练-2026-12-02.md`、`docs/发布演练-推箱子-D4-2026-12-03.md`、`docs/发布演练-推箱子-D4-pack-05-2026-12-03.md`、`docs/发布演练-推箱子-D4-pack-06-2026-12-03.md`、`docs/发布演练-推箱子-D4-pack-07-2026-12-03.md`、`docs/发布演练-推箱子-D4-pack-08-2026-12-04.md`、`docs/发布演练-推箱子-D4-pack-09-2026-12-04.md`、`docs/多解数织-2026-12-02.md`、`docs/推箱子-扩量-2026-12-03.md`、`docs/推箱子-难度标定-2026-12-04.md`、`docs/推箱子-难度代理-2026-12-06.md`、`docs/集级门禁-2026-12-04.md`、`docs/推箱子-全量复核-2026-12-04.md`、`docs/发布演练-推箱子-D4-pack-10-2026-12-04.md`、`docs/发布演练-推箱子-D4-pack-11-2026-12-04.md`、`docs/发布演练-推箱子-D4-pack-12-2026-12-05.md`、`docs/管线缺陷-2026-12-05.md`、`docs/推箱子-供给趋势-2026-12-05.md`、`docs/推箱子-深区供给-2026-12-05.md`、`docs/发布清单.md`、`docs/推箱子-D5-门禁口径-2026-12-04.md`。
；包去向 2026-12-06 起统一登记在 `levels/registry.json`（status: release / candidate / baseline / research），发布面 1 258 关（数织 200 + 推箱子 972 + 多解 86，多解四包 2026-12-06 转正并按解数密度分两组，见 docs/多解-转正与分组-2026-12-06.md）。产物新鲜度已机检：G19 查资产包、G20 查 PWA 内联关卡是否都是当前 manifest 那一版，G21 查 research 包复检台账 `levels/research-freshness.json`（求解器版本变更或距上次复检超 90 天即 warn）。

三类谜题共用一条管线，但 oracle 按类型能力位走：数织/数独跑「传播证明唯一解 + 无猜 + 极小化」，推箱子这类搜索型只跑「最短推法计数」，无猜与极小化显式记 `applicable: false`。

## 公开分发（2026-12-25）

- 线上地址：<https://xyykmkefke.github.io/level-forge/>（GitHub Pages，Source = `master` 的 `/docs`）。
- 三个可玩入口，均为单文件、零外链、离线可玩：
  - `nonogram.html` — 数织 200 关（pack-01 / pack-02，内联题面与答案）；
  - `nonogram-multi.html` — 多解数织 86 关（四包，按线索判定、不内联答案）；
  - `sokoban.html` — 推箱子 972 关（十一包，含九个 100 关 D4 专包，内联题面与最优推法）。
- `docs/` 下的公开页面由 `node tools/build-site.mjs`（`npm run build:site`）从 `app/` 原样复制并生成首页，CI 第 4 步 `npm run check:site` 防产物过期；`node tools/build-site.mjs --check` 可本地复核。
- **未做**：真机触摸（需真机）；难度阈值真人计时校准（缺真人数据）；立项 §7.1「20 族」目标按止损条款记未达标。

## 依赖与运行环境

- Node.js ≥ 22（实测 v22.23.2），**零第三方依赖**，纯 ESM。
- Windows / Linux 均可；命令在项目根目录执行。

## 运行方式

```bash
npm test                                                             # 39 项单测
node tools/build-corpus.mjs nonogram --count 100 --pack 01 --sizes 15,15,15,10
node tools/build-corpus.mjs sudoku --count 100 --pack 01
node tools/build-corpus.mjs sokoban --count 24 --pack 01 --sizes 10,11
node tools/forge.mjs check levels/nonogram/pack-01                   # 集级门禁
node tools/forge.mjs check levels/nonogram/pack-01 --write           # 重算并写回 report.json
node tools/forge.mjs verify levels/nonogram/pack-01                  # 用当前求解器复算（预算默认 2000 ms）
node tools/forge.mjs verify levels/sokoban/pack-01 --max-ms 4000     # 复算并把预算抬到 4 s
node tools/bench.mjs                                                 # 逐关耗时与一致率
node tools/probe-sokoban-hard.mjs                                    # 推箱子性能墙探针（12×12 四箱）
node tools/probe-rate.mjs 11 3 8 15                                  # 产出率与拒收分布统计
node tools/experiment-refute.mjs                                     # 数织有界反证实验（不改默认口径）
node tools/sample-families.mjs                                       # 22 图案族产出率采样
node tools/sweep-family-sizes.mjs                                    # 22 族 × 10/12/15 尺寸可解率扫描
node tools/build-pwa.mjs --full                                      # 生成数织 PWA（app/nonogram.html，全量 200 关；不带 --full 走 20 关抽样）
node tools/build-pwa.mjs --multi                                     # 生成多解样板（app/nonogram-multi.html，按线索校验）
node tools/build-sokoban-pwa.mjs                                     # 生成单文件推箱子 PWA（app/sokoban.html，两包可选）
node tools/build-corpus.mjs sokoban --count 48 --pack 02 --sizes 10,11 --seed-base 300000  # 推箱子扩量包
node tools/build-corpus.mjs sokoban --count 24 --pack 03 --sizes 11 --min-pushes 25 --seed-base 400000  # D4 样本包（唯一最短解供给稀疏）
node tools/build-sokoban-d4.mjs --pack 03 --target 24 --min 25 --budget 2400 --seed-offset 20001  # 高推力可续跑：每接受一关落盘，续跑换种子段
node tools/build-sokoban-d4.mjs --pack 04 --target 24 --min 41 --gen-min 34 --seed-prefix d4-11-34 --seed-offset 0  # D5：低门槛生成、只收 ≥41 推
node tools/build-sokoban-d4.mjs --pack 90 --target 8 --min 25 --budget 2300 --seed-offset 63001 --ref 12  # 并行产关：临时包 + 参照包去重
node tools/merge-sokoban-staging.mjs --target 12 --from 90,91,92,93 --limit 100 --apply  # 合并 staging：重判、去重、重编号、截断
node tools/probe-unsat-blowup.mjs --count 48                       # 「证明不可解」打爆率：按尺寸配置分别量
node tools/rebuild-curves.mjs                          # 用 manifest 重写推箱子 curve.csv（--check 复算）
node tools/probe-sokoban-d4.mjs --min 34 --judge --seed-offset 1000  # 深区供给探测（同参数重采必须换 seed-offset）
node tools/build-sokoban-d4.mjs --pack 94 --target 6 --min 34 --max 40 --seed-offset 70001  # 深区产关：min/max 双卡，防混 D5
node tools/build-calibrate-sokoban.mjs                               # 推箱子计时校准页（12 关固定抽样）+ 样本清单
node tools/analyze-calibration-sokoban.mjs docs/calibration/*.csv    # 汇总真人计时，判断 D4 边界是否站得住
node tools/synth-calibration-sokoban.mjs --model rise --out reports/synth-rise  # 无真人时先干跑判据（--model flat 造塌陷对照）
node tools/probe-sokoban-d4.mjs --count 40 --min 25 --budget 300                       # 高推力供给探测
node tools/probe-sokoban-d4.mjs --count 30 --min 38 --budget 600 --judge               # 加唯一最短解复核
node tools/export-pack.mjs levels/nonogram/pack-01                   # 导出资产包（dist/<pack_id>/bundle.json + SHA256SUMS）
node tools/export-pack.mjs levels/nonogram/pack-02                   # 第二个版本包（100 活跃关 + 30 退役）
node tools/export-pack.mjs levels/nonogram/pack-03                   # 第三次演练包（20 新增 / 20 退役，质量待定）
node tools/build-multi-pack.mjs --count 24 --pack 01 --sizes 10      # B 口径多解数织包（解数 2..12）
node tools/build-multi-pack.mjs --pack 02 --count 24 --sizes 12 --seed-base 800000  # 12×12 第二包
node tools/build-multi-pack.mjs --pack 03 --count 24 --sizes 15 --families mosaic --seed-base 1300000  # 15×15 第三包（全马赛克对照）
node tools/build-multi-pack.mjs --pack 04 --count 24 --sizes 15 --families heart,house,arrow,glyph,ring,star5,hanzi-wang,hanzi-shan,hanzi-ri,hanzi-kou --seed-base 1600000  # 15×15 混合族底包
node tools/build-multi-pack.mjs --pack 04 --count 24 --sizes 15 --families mosaic --seed-base 1700000 --append  # 补满 24
node tools/build-multi-pack.mjs --append --count 24 --seed-base 900000              # 保留已有 id 续编（10×10 实测零增量）
node tools/verify-multi-pack.mjs                                     # 多解包逐关重数解数并验答案
node tools/audit-cross-size.mjs                                      # 跨尺寸相似度审计（重采样 12×12，只诊断不改门禁）
node tools/probe-multi-difficulty.mjs                                # 多解难度体检（解数 vs 轮数/提示/未知格，只读）
node tools/build-calibration.mjs                                      # 生成 12 关人工计时校准页（app/calibrate-multi.html）
node tools/analyze-calibration.mjs docs/calibration-a.csv             # 合并计时 CSV，算候选维度与耗时的 Spearman
node tools/rebuild-hashes.mjs --check                                 # 校验 index/solution-hashes.json 与全部 manifest 一致
node tools/rebuild-hashes.mjs                                         # 从 manifest 原子重建解哈希索引
node tools/diff-pack.mjs dist/nonogram-pack-01 dist/nonogram-pack-02  # 真实发布 diff（--json / --selftest / --additive）
node tools/drill-release.mjs                                         # 从 pack-01 + drill/pool-nonogram 装出 pack-02 并重算门禁
node tools/verify-collection.mjs                                     # 全量复核：每个推箱子包跑 verify（--only 可挑包）
node tools/shoot-pwa.mjs http://127.0.0.1:8123/app/sokoban.html out.png 1280 960 9  # 真实渲染截图（第 5 个参数是包下标）
node tools/build-release-index.mjs                                   # 发布清单 dist/release.json + docs/发布清单.md（--check 复算）
node tools/acceptance.mjs                                             # 收尾验收：单测 + 哈希/曲线/发布清单复算 + 多解门槛 + 集级门禁，一条命令 1.6 s（npm run acceptance）
node tools/gate-collection.mjs                                       # 集级门禁 G1–G21：包去向登记 + status 产物一致性 + 产物新鲜度（block 即非零退出）
node tools/analyze-nonogram-multi.mjs                                # 多解 86 关难度体检：解数分布 + 与难度代理的相关性（可 --check）
node tools/renumber-level-ids.mjs --pack-dir levels/nonogram/pack-02 --prefix nonogram-p02  # 修正包内编号前缀（避开已占号）
node tools/check-multi-promotion.mjs                                 # 多解转正门槛自检（M1–M5 逐包判，--strict 当 CI 用）
node tools/replace-multi-level.mjs --pack 02 --level nonogram-multi-p02-018 --min-sols 3  # 按编号换单关并重算哈希/曲线/索引
node tools/summarize-sokoban-difficulty.mjs                          # 难度代理报告（读 manifest 的 nodes，可 --check 复算）
node tools/summarize-sokoban-supply.mjs                              # 供给趋势：各 D4 包推数分桶（判断还要不要加包）
node tools/drill-release.mjs --from 02 --to 03 --retire 20 --add 20   # 第三包演练
```

产物：

```
levels/<type>/pack-XX/puzzles.json    题面（不含答案）
levels/<type>/pack-XX/manifest.json   两级字段 + 每关 metrics
levels/<type>/pack-XX/curve.csv       关卡序号 → 档位 → 三指标
levels/<type>/pack-XX/report.json     门禁报告（block / warn / info）
answers/<type>/pack-XX.json           答案，仅本地校验用，不进发布包
index/solution-hashes.json            跨包解哈希索引（查重用）
levels/calibration/                   难度标定样本清单（12 关 11×11 三箱，20→37 推七档）
app/nonogram.html                     数织单文件 PWA（200 关，内联题面与答案；已公开发布至 /docs）
app/nonogram-multi.html               多解数织样板（四个包 86 关，按行/列线索判定，无答案内联）
app/calibrate-multi.html              12 关人工计时校准页（计时/检查/放弃/CSV 导出，无答案内联）
app/calibrate-sokoban.html            推箱子 12 关计时校准页（11×11 三箱，20→37 推七档，完成前隐藏最优）
app/sokoban.html                      推箱子单文件 PWA（十一包 972 关，含九个 100 关 D4 专包，内联题面与最优推法）
docs/screenshots/                     PWA 与校准页真实截图验收证据（数织 + 多解 + 推箱子 + 计时）
dist/<pack_id>/                       资产包：bundle.json（题面 + metrics，不含答案）+ SHA256SUMS + README.txt
```

## 目录

```
src/core/        hash / rng / difficulty / contract / oracle / gate / manifest / similarity
src/types/       nonogram（含参数化图案库）/ sudoku（基线）/ sokoban（搜索型：推箱 BFS + 反向拉箱生成 + 五种底板模板）
tools/           build-corpus / forge（check·verify·build）/ bench / probe-* / sweep-sokoban / build-calibrate-sokoban / analyze-calibration*
```

## 参考来源

- 立项方案：`../参考/立项方案.md`（四步判定、性能预算、难度模型、集级门禁、F0–F4 里程碑与止损条款）
- 参考素材里的纯逻辑数织验证管线与唯一解计数思路，来自立项方案 §1.6 所记来源（未引入任何第三方代码或位图）

## 日期

创建 2026-12-02，最后更新 2026-12-25（F4 公开分发）。

## 开源协议

本项目以 [MIT License](LICENSE) 开源。


















