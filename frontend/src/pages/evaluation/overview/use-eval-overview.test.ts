/**
 * 参评条目并集推导测试：全量人工题单的数据源（全量通道不落名单——暂存设计
 * 口径，题单＝「任一被测批次有产物」的条目并集，与 runner 参评规则对齐）。
 */
import { describe, expect, it } from "vitest";
import type { components } from "../../../api-types.gen";
import { unionDoneStems } from "./use-eval-overview";

type ItemRowView = components["schemas"]["ItemRowView"];
type ItemsView = Awaited<
  ReturnType<typeof import("../../../api").api.listItems>
>;

function view(rows: ItemRowView[]): ItemsView {
  return { batch: 1, groups: { all: rows }, query: "" };
}

function row(item: string, status: ItemRowView["status"]): ItemRowView {
  return {
    can_retry: false,
    in_retry: false,
    item,
    media: "image",
    name: `${item}.png`,
    status,
  };
}

describe("unionDoneStems", () => {
  it("并集只收 done：跨候选取并、失败候选忽略、无 done 得空集", () => {
    const s1 = view([
      row("cat", "done"),
      row("dog", "queued"),
      row("bird", "done"),
    ]);
    const s2 = view([
      row("cat", "failed"),
      row("dog", "done"),
      row("fish", "missing"),
    ]);
    expect(unionDoneStems([s1, s2])).toEqual(["bird", "cat", "dog"]);
    expect(unionDoneStems([null, s1])).toEqual(["bird", "cat"]);
    expect(unionDoneStems([null])).toEqual([]);
  });
});
