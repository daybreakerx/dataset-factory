/**
 * 产物集提取测试：池成员产物集（status=done＝该批次有 caption）是 judge 总量
 * 与人工题单的原子输入——与 runner 参评规则对齐（按「素材×批次」逐对计数）。
 */
import { describe, expect, it } from "vitest";
import type { components } from "../../../api-types.gen";
import { doneStemsOf } from "./use-eval-overview";

type ItemRowView = components["schemas"]["ItemRowView"];
type ItemsView = Awaited<ReturnType<typeof import("../../../api").api.listItems>>;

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

describe("doneStemsOf", () => {
  it("只收 done（有产物）；视图缺失得空集", () => {
    const s1 = view([
      row("cat", "done"),
      row("dog", "queued"),
      row("bird", "done"),
      row("fish", "failed"),
    ]);
    expect([...doneStemsOf(s1)].sort()).toEqual(["bird", "cat"]);
    expect(doneStemsOf(null)).toEqual(new Set());
  });
});
