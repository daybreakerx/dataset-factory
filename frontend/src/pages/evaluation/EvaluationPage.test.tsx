/**
 * 评测页挂载测试：导航可达、页内视图骨架渲染（概览默认态）。
 * 各视图的功能测试随对应阶段落在子组件的 colocated 测试里。
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EvaluationPage } from "./EvaluationPage";

describe("EvaluationPage", () => {
  it("默认渲染概览视图骨架", () => {
    render(<EvaluationPage />);
    expect(screen.getByTestId("eval-overview")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "评测概览" })).toBeInTheDocument();
  });
});
