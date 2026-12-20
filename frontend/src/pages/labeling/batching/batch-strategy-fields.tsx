import type { EndpointConfigSummary, PromptInfo, SkillInfo } from "../../../api";
import type { components } from "../../../api-types.gen";
import {
  CfgPopFieldRow,
  CfgPopMultiSelect,
  CfgPopSelect,
} from "../../../components/cfg-pop";
import { Input } from "../../../components/ui/input";

type StrategyView = components["schemas"]["StrategyView"];

/**
 * 新建批次·策略段（稿 #15b 八格；2026-10-11 重设计轮后「发车段」只剩这里的三行策略内容
 * 与卡尾动线——主钮归「表单头与素材来源」件头行，锁定态撤〔笔⑨〕）。
 *
 * 三行**恒渲染**（2026-10-09 归一补笔）：选了库策略时它们是只读展示（disabled 灰档、
 * 值取来源策略的引用），不再整段消失——切来源前后看得见同一份信息。
 */
export function BatchStrategyFields({
  id,
  library,
  name,
  endpoint,
  prompt,
  selectedSkills,
  strategies,
  endpoints,
  prompts,
  skills,
  busy,
  /** 四张库表「正在读取／读取失败」那一行的文案（父层给的同一句，空串＝已就绪）；
   *  不给就是把「拉不到」说成「库里没有」——设置页左列同款口径（取数三态轮换）。 */
  stateText = "",
  onLibraryChange,
  onNameChange,
  onEndpointChange,
  onPromptChange,
  onSelectedSkillsChange,
  onNavigateToSettings,
  onOpenWorkbench,
  onRepointStrategy,
}: {
  id: string;
  library: string;
  name: string;
  endpoint: string;
  prompt: string;
  /** Skill 选择按 id 存（提交体 skill_ids 吃的就是 id；与新增策略弹窗同一身份键）。 */
  selectedSkills: string[];
  strategies: StrategyView[];
  endpoints: EndpointConfigSummary[];
  prompts: PromptInfo[];
  skills: SkillInfo[];
  busy: boolean;
  stateText?: string;
  onLibraryChange: (value: string) => void;
  onNameChange: (value: string) => void;
  onEndpointChange: (value: string) => void;
  onPromptChange: (value: string) => void;
  onSelectedSkillsChange: (updater: (previous: string[]) => string[]) => void;
  /** 端点／Skill 的去处＝设置页对应分区（笔⑥的三处齿轮文案各按去处说）。 */
  onNavigateToSettings?: () => void;
  /** 提示词的去处＝策略页（在那里新建，保存后自动同步回本表单）。 */
  onOpenWorkbench?: () => void;
  /** 引用缺失行的修复出口（2026-10-13 E4）：点坏行唤起「重新指定」弹窗。 */
  onRepointStrategy?: (strategy: StrategyView) => void;
}) {
  const scratch = library === "scratch";
  const source = strategies.find((entry) => entry.id === library);
  const skillName = (value: string): string =>
    skills.find((entry) => entry.id === value)?.name ?? value;
  // 库应用态的只读取值：id 查得到名字就用名字，查不到退回引用原值（不假装空白）。
  const shownEndpoint = scratch
    ? undefined
    : { value: source?.endpoint_id ?? "", name: source?.endpoint_name ?? "" };
  const shownPrompt = scratch
    ? undefined
    : {
        value: source?.prompt_body ?? "",
        name: source ? `${source.body_chars} 字` : "",
      };
  const shownSkillIds = scratch ? selectedSkills : (source?.skill_ids ?? []);
  const readOnly = !scratch;
  return (
    <>
      <label
        htmlFor={`${id}-library`}
        className="mb-1 block text-t-md font-medium text-text-1"
      >
        策略来源
      </label>
      <CfgPopSelect
        ariaLabel="策略来源"
        head={null}
        value={library}
        inert={busy}
        onSelect={onLibraryChange}
        options={[
          {
            value: "scratch",
            name: "从零配置",
            desc: "端点、提示词与 Skill 在下面自己选",
          },
          ...strategies.map((entry) => ({
            value: entry.id,
            name: entry.name,
            // 两行式第二行＝「端点 ｜ 提示词 ｜ Skill 数」摘要（笔③样图第三段写法）；
            // 坏行＝族里坏行档：名行红缀短式「引用缺失」＋描述位去处句，点行唤起
            // 「重新指定」弹窗（2026-10-13 E4 补建——原「本窗不给出口」口径随弹窗
            // 立起作废，出口就在本窗、不再让用户跑去策略页）。
            desc: entry.available
              ? [
                  entry.endpoint_name,
                  `${entry.body_chars} 字`,
                  `Skill ${entry.skill_ids.length}`,
                ].join(" ｜ ")
              : "不可应用 · 点击重新指定",
            badge: entry.available ? undefined : "引用缺失",
            bad: !entry.available,
            disabled: !entry.available,
            repair: entry.available ? undefined : () => onRepointStrategy?.(entry),
          })),
        ]}
        emptyText={stateText || "还没有可用的策略"}
      />
      <label
        htmlFor={`${id}-name`}
        className="mb-1 mt-4 block text-t-md font-medium text-text-1"
      >
        策略名
      </label>
      {/* 策略名随来源回填且仍可改（归一补笔：回填由父层 onLibraryChange 做）。 */}
      <Input
        id={`${id}-name`}
        value={name}
        // 飞行期只失效不换装（与新增策略弹窗同规，2026-10-04 通则）：不挂原生 disabled。
        readOnly={busy}
        aria-disabled={busy || undefined}
        className={busy ? "pointer-events-none" : undefined}
        onChange={(event) => onNameChange(event.currentTarget.value)}
      />
      <div className="mb-1 mt-4 text-t-md font-medium text-text-1">策略内容</div>
      {/* 组卡（§22 .nb-strat-group）＝描边 --r-md＋内距 12/16、无底（2026-10-09 用户裁 C）。 */}
      <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-border px-4 py-3">
        <CfgPopFieldRow label="端点配置">
          <CfgPopSelect
            ariaLabel="端点配置"
            head={{
              label: "端点",
              manageLabel: "前往设置 · 端点配置",
              onManage: onNavigateToSettings,
            }}
            value={scratch ? endpoint : (shownEndpoint?.value ?? "")}
            disabled={readOnly}
            inert={busy}
            options={
              scratch
                ? endpoints.map((entry) => ({
                    value: entry.id,
                    // 单行式（笔③）：名字与模型名同一行文字。
                    name: `${entry.name} · ${entry.model}`,
                  }))
                : [
                    {
                      value: shownEndpoint?.value ?? "",
                      name: shownEndpoint?.name ?? "",
                    },
                  ]
            }
            emptyText={stateText || "还没有可用的端点配置"}
            onSelect={onEndpointChange}
          />
        </CfgPopFieldRow>
        <CfgPopFieldRow label="基础提示词">
          <CfgPopSelect
            ariaLabel="基础提示词"
            head={{
              label: "提示词",
              manageLabel: "前往策略页新建提示词，保存后自动同步到此处",
              onManage: onOpenWorkbench,
            }}
            value={scratch ? prompt : (shownPrompt?.value ?? "")}
            disabled={readOnly}
            inert={busy}
            options={
              scratch
                ? prompts.map((entry) => ({ value: entry.id, name: entry.name }))
                : [{ value: shownPrompt?.value ?? "", name: shownPrompt?.name ?? "" }]
            }
            emptyText={stateText || "还没有可用的基础提示词"}
            onSelect={onPromptChange}
          />
        </CfgPopFieldRow>
        <CfgPopFieldRow label="Skill">
          <CfgPopMultiSelect
            ariaLabel="Skill"
            head={{
              label: "Skill 库",
              manageLabel: "前往设置 · 技能",
              onManage: onNavigateToSettings,
            }}
            // 停用候选不列出（笔④「过滤不列」——原「（已停用）」缀与禁用行一起撤）。
            options={skills
              .filter((entry) => entry.enabled)
              .map((entry) => ({
                value: entry.id,
                name: entry.name,
                desc: entry.description,
              }))}
            selected={shownSkillIds}
            text={shownSkillIds.map(skillName).join("、") || "未选"}
            emptyText={stateText || "还没有可用的 Skill"}
            disabled={readOnly}
            inert={busy}
            onToggle={(value) =>
              onSelectedSkillsChange((previous) =>
                previous.includes(value)
                  ? previous.filter((entry) => entry !== value)
                  : [...previous, value],
              )
            }
          />
        </CfgPopFieldRow>
      </div>
    </>
  );
}
