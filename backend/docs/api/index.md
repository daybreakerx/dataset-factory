# 接口文档

> 本页由 scripts/gen_api_docs.py 从 openapi.json 自动生成，请勿手改。
>
> 重新生成：`cd workspace/backend && uv run python scripts/gen_api_docs.py`。

接口契约的单一事实源是 `openapi.json`；前端类型、Swagger 与本目录的文档都由它派生。

| 业务域 | 接口数 | 文档 |
| --- | --- | --- |
| 1. 服务运行 | 4 | [查看](service.md) |
| 2. 端点配置 | 5 | [查看](endpoints.md) |
| 3. 服务器目录 | 6 | [查看](filesystem.md) |
| 4. 工作目录 | 25 | [查看](workdirs.md) |
| 5. 批次（策略实例） | 12 | [查看](batches.md) |
| 6. 条目 | 2 | [查看](items.md) |
| 7. 跑批 | 9 | [查看](runs.md) |
| 8. 评测（打分批次） | 15 | [查看](eval.md) |
| 9. 导出 | 3 | [查看](export.md) |
| 10. 打标与会话 | 7 | [查看](labeling.md) |
| 11. 提示词库 | 6 | [查看](prompts.md) |
| 12. Skill 库 | 10 | [查看](skills.md) |
| 13. 策略库 | 8 | [查看](strategies.md) |
| 14. 任务 | 2 | [查看](tasks.md) |
