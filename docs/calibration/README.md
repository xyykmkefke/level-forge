# 计时 CSV 回收

把 `app/calibrate-sokoban.html` 导出的 `sokoban-calibration-<代号>.csv` 直接放进本目录，命名保持参与者代号即可。

汇总：

```
node tools/analyze-calibration-sokoban.mjs docs/calibration
```

会打印 JSON 摘要并写 `reports/calibration-sokoban-<日期>.md`。样本 <5 人时只出方向性结论，不改 `tierFor`。

注意：CSV 含参与者代号与解题时长，属于内部实验数据；对外发布前先脱敏或只发聚合报告。
