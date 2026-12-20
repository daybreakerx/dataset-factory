"""strategies 数据域：用户级策略库 + 目录内批次生命周期（二期新增）。

公开面：LibraryStrategy 与库 CRUD / copy / rebind / 引用健康度（store）、
内置默认策略播种（builtin）、旧版数据自动迁移（migration）、
StrategySnapshot 与快照装配（snapshot）、批次生命周期与排除名单（batches）、
类型化异常（errors）。依赖方向：strategies → workdir（门面落盘）+ llm（读端点
配置）+ skills（读全文）。
"""

from .batches import (
    BatchEntry,
    StrategyReference,
    add_exclusions,
    apply_library_strategy,
    create_batch,
    delete_batch,
    find_strategy_references,
    get_batch,
    list_batches,
    parse_seq,
    product_count,
    read_snapshot,
    remove_exclusions,
    set_batch_active,
    set_batch_benchmark,
    update_batch,
)
from .builtin import (
    BUILTIN_STRATEGIES,
    BUILTIN_STRATEGY_VERSION,
    DEFAULT_PROMPT_BODY,
    BuiltinStrategySpec,
    seed_builtin_strategies,
)
from .errors import (
    BatchNotFoundError,
    StrategyError,
    StrategyNameError,
    StrategyNotFoundError,
    StrategyRefsError,
)
from .migration import MigrationReport, migrate_legacy_prompts_and_strategies
from .snapshot import StrategySnapshot, build_snapshot
from .store import (
    LibraryStrategy,
    clear_current_strategy,
    copy_strategy,
    create_strategy,
    current_strategy_id,
    delete_strategy,
    get_strategy,
    list_strategies,
    missing_refs,
    rebind_strategy,
    require_refs_exist,
    set_current_strategy,
    strategy_content_hash,
    update_strategy,
)

__all__ = [
    "BUILTIN_STRATEGIES",
    "BUILTIN_STRATEGY_VERSION",
    "DEFAULT_PROMPT_BODY",
    "BatchEntry",
    "BatchNotFoundError",
    "BuiltinStrategySpec",
    "LibraryStrategy",
    "MigrationReport",
    "StrategyError",
    "StrategyNameError",
    "StrategyNotFoundError",
    "StrategyReference",
    "StrategyRefsError",
    "StrategySnapshot",
    "add_exclusions",
    "apply_library_strategy",
    "build_snapshot",
    "clear_current_strategy",
    "copy_strategy",
    "create_batch",
    "create_strategy",
    "current_strategy_id",
    "delete_batch",
    "delete_strategy",
    "find_strategy_references",
    "get_batch",
    "get_strategy",
    "list_batches",
    "list_strategies",
    "migrate_legacy_prompts_and_strategies",
    "missing_refs",
    "parse_seq",
    "product_count",
    "read_snapshot",
    "rebind_strategy",
    "remove_exclusions",
    "require_refs_exist",
    "seed_builtin_strategies",
    "set_batch_active",
    "set_batch_benchmark",
    "set_current_strategy",
    "strategy_content_hash",
    "update_batch",
    "update_strategy",
]
