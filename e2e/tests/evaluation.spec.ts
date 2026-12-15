/**
 * 评测工作台 E2E 回归用例：真实前后端链路验证「评测配置 → 汇总概览 → 逐条质检（媒体预览、
 * 人工维度打分、保存并下一条、两两对比）→ 实时汇总更新 → 二次确认清空人工结果」。
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { isolatedBaseURL } from "./fixtures/isolated-servers";

test.use({ baseURL: isolatedBaseURL("evaluation.spec.ts") });

// 两张内容不同的 1x1 PNG，避免工作目录登记时按内容哈希去重
const PNG_ALPHA = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);
const PNG_BETA = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("评测工作台主流程：配置方案、汇总概览、逐条质检与二次确认清空", async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(60_000);

  // 1. 准备含 2 张图片的临时工作目录并登记
  const workdirPath = testInfo.outputPath("eval-workdir");
  await mkdir(workdirPath, { recursive: true });
  await writeFile(path.join(workdirPath, "alpha.png"), PNG_ALPHA);
  await writeFile(path.join(workdirPath, "beta.png"), PNG_BETA);

  const regRes = await request.post("/api/workdirs", {
    data: { path: workdirPath, title: "评测演练目录" },
  });
  expect(regRes.status()).toBe(202);
  const regBody = await regRes.json();
  const wid: string = regBody.workdir.id;

  await expect
    .poll(
      async () =>
        (await (await request.get(`/api/tasks/${regBody.task_id}`)).json()).status,
    )
    .toBe("succeeded");

  // 2. 创建 2 个打标批次并用同源假端点跑出真实产物
  const endpoints = await (await request.get("/api/endpoints")).json();
  const defaultEndpoint = endpoints.find(
    (entry: { name: string }) => entry.name === "default",
  );
  expect(defaultEndpoint).toBeTruthy();

  const prompts = await (await request.get("/api/prompts")).json();
  expect(prompts.length).toBeGreaterThan(0);

  for (const name of ["候选方案甲", "候选方案乙"]) {
    const createRes = await request.post(`/api/workdirs/${wid}/batches`, {
      data: {
        type: "scratch",
        name,
        endpoint_id: defaultEndpoint.id,
        prompt_id: prompts[0].id,
        skill_ids: [],
      },
    });
    expect(createRes.ok()).toBeTruthy();
    const created = await createRes.json();

    const runRes = await request.post(
      `/api/workdirs/${wid}/batches/${created.id}/runs`,
      { data: { mode: "full" } },
    );
    expect(runRes.ok()).toBeTruthy();

    await expect
      .poll(
        async () =>
          (
            await (
              await request.get(
                `/api/workdirs/${wid}/batches/${created.id}/runs/latest`,
              )
            ).json()
          ).record?.status,
      )
      .toBe("completed");
  }

  // 3. 进入评测页，验证空态引导并打开「评测配置」弹窗保存方案
  await page.goto("/");
  await page.getByRole("button", { name: "评测", exact: true }).click();

  const evalPage = page.getByTestId("page-evaluation");
  await expect(evalPage.getByText("评测演练目录")).toBeVisible();
  await expect(evalPage.getByText("配置评测方案以开始质检与对比")).toBeVisible();

  await evalPage.getByRole("button", { name: "配置评测方案" }).click();
  const configDialog = page.getByRole("dialog", { name: "评测配置" });
  await expect(configDialog).toBeVisible();

  await configDialog.getByText("候选方案甲").click();
  await configDialog.getByText("候选方案乙").click();
  await configDialog.getByText("维度 + 对比").click();
  await configDialog.getByRole("button", { name: "描述准确 (1-5)" }).click();
  await configDialog.getByRole("button", { name: "无幻觉 (是/否)" }).click();

  await configDialog.getByRole("button", { name: "保存配置" }).click();
  await expect(configDialog).not.toBeVisible();

  // 4. 校验汇总概览：配置摘要胶囊、候选排行表、维度对比条与素材明细
  await expect(
    evalPage.getByText("2 个候选批次 · 维度+对比 · 仅人工质检"),
  ).toBeVisible();
  await expect(evalPage.getByText("候选方案甲", { exact: true })).toBeVisible();
  await expect(evalPage.getByText("候选方案乙", { exact: true })).toBeVisible();
  await expect(evalPage.getByText("各维度得分横向对比")).toBeVisible();
  await expect(evalPage.getByRole("button", { name: /alpha\.png/ })).toBeVisible();

  // 5. 点击素材行跳转「逐条质检」，验证媒体预览、维度打分（保存并下一条）与两两对比
  await evalPage.getByRole("button", { name: /alpha\.png/ }).click();
  await expect(
    evalPage.getByRole("button", { name: "查看大图 alpha.png" }),
  ).toBeVisible();
  await expect(evalPage.getByText("E2E 假模型的打标结果")).toBeVisible();

  await evalPage.getByRole("button", { name: "描述准确 5 分" }).click();
  await evalPage.getByRole("button", { name: "保存并下一条" }).click();

  // 自动跳到 beta.png
  await expect(
    evalPage.getByRole("button", { name: "查看大图 beta.png" }),
  ).toBeVisible();

  // 切换到两两对比并提交人工对比判定
  await evalPage.getByRole("tab", { name: "两两对比" }).click();
  await evalPage.getByRole("button", { name: "B 更好" }).click();
  await evalPage.getByRole("button", { name: "保存", exact: true }).click();

  // 6. 返回「汇总概览」，校验人工质检覆盖度更新并执行二次确认清空人工结果
  await evalPage.getByRole("tab", { name: "汇总概览" }).click();
  await expect(evalPage.getByText("2/2")).toBeVisible();
  await expect(evalPage.getByText("领先")).toBeVisible();

  await evalPage.getByRole("button", { name: "清空结果" }).click();
  await page.getByRole("menuitem", { name: "清空人工" }).click();

  const confirmDialog = page.getByRole("dialog", { name: "清空人工质检结果？" });
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole("button", { name: "确认清空人工" }).click();
  await expect(confirmDialog).not.toBeVisible();

  await expect(evalPage.getByText("0/2")).toHaveCount(2);
  await expect(evalPage.getByText("2/2")).toHaveCount(0);
});
