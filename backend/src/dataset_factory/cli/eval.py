"""评测命令入口：工作目录直挂 .dsf/eval/ 的 7 个子命令。

命令清单：
- ``config``：查看或写入评测配置（``--json``）。
- ``run``：前台运行 AI 裁判评测（进度打 stderr、最终状态打 stdout，支持 Ctrl-C 协作停止与 ``--force``）。
- ``status``：查看当前评测运行状态。
- ``summary``：实时计算评测汇总（默认紧凑表格，``--json`` 输出完整结构化 JSON）。
- ``score``：录入或覆盖一条人工打分（维度打分或两两对比）。
- ``review``：记录或更新单条素材的复查状态、采用版本与备注。
- ``reset``：清空评测打分结果（``--source ai|human|all``，危险操作需确认或 ``--yes``）。
"""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path
from typing import Annotated, cast

import typer

from ..eval import (
    RUN_STATUS_INTERRUPTED,
    EvalConfig,
    EvalError,
    EvalRunner,
    EvalRunStatus,
    ScoreValue,
    clear_eval_results,
    read_eval_config,
    read_eval_run_status,
    record_item_review,
    record_manual_score,
    save_eval_config,
    summarize_eval,
)
from .errors import handle_domain_errors
from .operations import (
    cancellation,
    confirm_or_abort,
    print_result,
    registered_root,
)
from .workdir import registered_id

app = typer.Typer(
    help="工作目录评测（配置、运行、实时汇总与人工质检）", no_args_is_help=True
)


def _resolve_root(path: Path) -> Path:
    """把路径解析为已登记的工作目录根路径。"""
    return registered_root(registered_id(path))


def _config_from_json(raw: str) -> EvalConfig:
    """解析 --json 传入的评测配置；语法或形状不合法统一转成用法错误。"""
    try:
        data: object = json.loads(raw)
        return EvalConfig.from_json(data)
    except (ValueError, EvalError) as exc:
        raise typer.BadParameter(f"评测配置 JSON 不合法：{exc}") from exc


def _scores_from_json(raw: str) -> dict[str, ScoreValue]:
    """解析 --scores 传入的维度分值 JSON（严格区分 bool 与 int）。"""
    try:
        data: object = json.loads(raw)
    except ValueError as exc:
        raise typer.BadParameter(f"维度分值 JSON 不合法：{exc}") from exc
    if not isinstance(data, dict):
        raise typer.BadParameter("维度分值必须是 JSON 对象（维度名 -> 分值）。")
    parsed: dict[str, ScoreValue] = {}
    for key, val in cast(dict[object, object], data).items():
        if not isinstance(key, str):
            raise typer.BadParameter("维度名必须是字符串。")
        if isinstance(val, (bool, int)):
            parsed[key] = val
        else:
            raise typer.BadParameter(f"维度「{key}」的分值必须是整数或布尔值。")
    return parsed


@app.command("config")
@handle_domain_errors
def config_cmd(
    path: Path,
    config_json: Annotated[
        str | None,
        typer.Option("--json", help="覆盖保存的评测配置 JSON；省略则查看当前配置"),
    ] = None,
) -> None:
    """查看或覆盖保存当前工作目录的评测配置。"""
    root = _resolve_root(path)
    if config_json is None:
        cfg = read_eval_config(root)
    else:
        cfg = save_eval_config(root, _config_from_json(config_json))
    print_result(cfg.to_json())


@app.command("run")
@handle_domain_errors
def run_cmd(
    path: Path,
    force: Annotated[
        bool,
        typer.Option("--force", help="强制重跑已有 AI 记录（默认增量跳过已评条目）"),
    ] = False,
) -> None:
    """前台运行 AI 裁判评测（支持 Ctrl-C 协作停止）。"""
    root = _resolve_root(path)

    def _on_progress(status: EvalRunStatus) -> None:
        typer.echo(
            f"进度 {status.done}/{status.total}（失败 {status.failed}）",
            err=True,
        )

    with cancellation() as stop_event:
        runner = EvalRunner(root, stop_event=stop_event, on_progress=_on_progress)
        final_status = runner.run(force=force)

    print_result(asdict(final_status))
    if final_status.status == RUN_STATUS_INTERRUPTED:
        raise typer.Exit(130)


@app.command("status")
@handle_domain_errors
def status_cmd(path: Path) -> None:
    """查看当前工作目录的评测运行状态。"""
    root = _resolve_root(path)
    print_result(asdict(read_eval_run_status(root)))


@app.command("summary")
@handle_domain_errors
def summary_cmd(
    path: Path,
    as_json: Annotated[
        bool,
        typer.Option("--json", help="输出完整结构化 JSON（默认输出紧凑可读摘要）"),
    ] = False,
) -> None:
    """实时计算并查看当前工作目录的评测汇总（零快照）。"""
    root = _resolve_root(path)
    summary = summarize_eval(root)
    if as_json:
        print_result(asdict(summary))
        return

    typer.echo(
        f"评测状态：{summary.run.status}（进度 {summary.run.done}/{summary.run.total}，失败 {summary.run.failed}）"
    )
    if not summary.candidate_summaries:
        typer.echo("尚未配置候选批次。")
        return
    for row in summary.candidate_summaries:
        ai_avg = "-" if row.ai_overall_avg is None else f"{row.ai_overall_avg:.2f}"
        human_avg = (
            "-" if row.human_overall_avg is None else f"{row.human_overall_avg:.2f}"
        )
        ai_wr = "-" if row.ai_win_rate is None else f"{row.ai_win_rate:.0%}"
        human_wr = "-" if row.human_win_rate is None else f"{row.human_win_rate:.0%}"
        typer.echo(
            f"s{row.batch_seq} {row.batch_name} | "
            f"AI均分={ai_avg} 胜率={ai_wr} ({row.ai_scored_items}/{row.total_items}) | "
            f"人工均分={human_avg} 胜率={human_wr} ({row.human_scored_items}/{row.total_items})"
        )


@app.command("score")
@handle_domain_errors
def score_cmd(
    path: Path,
    item: Annotated[str, typer.Option("--item", help="素材主干名")],
    batch: Annotated[
        int | None,
        typer.Option("--batch", help="维度打分：被测批次序号（与 --scores 同用）"),
    ] = None,
    scores: Annotated[
        str | None,
        typer.Option("--scores", help="维度打分：JSON 对象（如 '{\"准确性\": 5}'）"),
    ] = None,
    pair_a: Annotated[
        int | None,
        typer.Option("--pair-a", help="两两对比：A 侧批次序号"),
    ] = None,
    pair_b: Annotated[
        int | None,
        typer.Option("--pair-b", help="两两对比：B 侧批次序号"),
    ] = None,
    winner: Annotated[
        str | None,
        typer.Option("--winner", help="两两对比：胜者（a / b / tie）"),
    ] = None,
    reason: Annotated[str, typer.Option("--reason", help="打分理由（选填）")] = "",
) -> None:
    """录入或覆盖单条人工打分（维度打分或两两对比二选一）。"""
    root = _resolve_root(path)
    is_dim = batch is not None or scores is not None
    is_pair = pair_a is not None or pair_b is not None or winner is not None

    if is_dim and is_pair:
        raise typer.BadParameter("维度打分参数与两两对比参数不能混用。")
    if not is_dim and not is_pair:
        raise typer.BadParameter(
            "请提供维度打分（--batch 与 --scores）或两两对比（--pair-a、--pair-b 与 --winner）。"
        )

    if is_dim:
        if batch is None or scores is None:
            raise typer.BadParameter("维度打分必须同时提供 --batch 与 --scores。")
        saved = record_manual_score(
            root,
            kind="dimension",
            item=item,
            batch_seq=batch,
            scores=_scores_from_json(scores),
            reason=reason,
        )
    else:
        if pair_a is None or pair_b is None or winner not in ("a", "b", "tie"):
            raise typer.BadParameter(
                "两两对比必须同时提供 --pair-a、--pair-b 与合法的 --winner（a / b / tie）。"
            )
        saved = record_manual_score(
            root,
            kind="pairwise",
            item=item,
            pair_a=pair_a,
            pair_b=pair_b,
            winner=winner,
            reason=reason,
        )
    print_result(saved.to_json())


@app.command("review")
@handle_domain_errors
def review_cmd(
    path: Path,
    item: Annotated[str, typer.Option("--item", help="素材主干名")],
    reviewed: Annotated[
        bool,
        typer.Option("--reviewed/--unreviewed", help="是否标记为已复查"),
    ] = True,
    adopt: Annotated[
        int | None,
        typer.Option("--adopt", help="采用哪个批次的 caption（批次序号）"),
    ] = None,
    note: Annotated[str, typer.Option("--note", help="复查备注（选填）")] = "",
) -> None:
    """记录或更新单条素材的复查状态、采用版本与备注。"""
    root = _resolve_root(path)
    saved = record_item_review(
        root,
        item=item,
        reviewed=reviewed,
        adopted_seq=adopt,
        note=note,
    )
    print_result(saved.to_json())


@app.command("reset")
@handle_domain_errors
def reset_cmd(
    path: Path,
    source: Annotated[
        str,
        typer.Option("--source", help="清空范围：ai / human / all"),
    ] = "all",
    yes: Annotated[
        bool,
        typer.Option("--yes", help="跳过交互确认（非交互环境必填）"),
    ] = False,
) -> None:
    """清空评测打分记录（按来源 ai / human / all）。"""
    if source not in ("ai", "human", "all"):
        raise typer.BadParameter("--source 仅支持 ai / human / all。")
    root = _resolve_root(path)
    confirm_or_abort(f"确认清空工作目录的评测结果（范围：{source}）？", yes)
    removed = clear_eval_results(root, source)
    print_result({"source": source, "removed": removed})
