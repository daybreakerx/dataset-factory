import { expect, test } from "@playwright/test";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { hostname } from "node:os";
import { isolatedBaseURL } from "./fixtures/isolated-servers";

// 本文件打真后端，用自己那份服务与数据根：重建导入读的是自己数据根里的事件流。
test.use({ baseURL: isolatedBaseURL("rebuild-imports.spec.ts") });

/** 新建批次表单的两段流程：扫描来源目录 → 导入／登记 →
 *  头行「创建批次」；创建成功即回主页面，跑批由主页面的「开始打标」启动。 */
async function createBatchThroughForm(
  page: import("@playwright/test").Page,
  source: string,
  destination: string,
  strategyName: string,
): Promise<void> {
  await page.getByRole("button", { name: "新建批次", exact: true }).click();
  const form = page.getByRole("region", { name: "新建批次" });
  await page.getByRole("textbox", { name: "来源目录", exact: true }).fill(source);
  await page.getByRole("textbox", { name: "工作目录", exact: true }).fill(destination);
  await page.getByRole("textbox", { name: "策略名", exact: true }).fill(strategyName);
  await form.getByRole("button", { name: "扫描", exact: true }).click();
  await expect(page.getByTestId("source-info")).toContainText("扫描到");
  await form.getByRole("button", { name: "导入", exact: true }).click();
  await expect(page.getByTestId("source-info")).toContainText("已导入");
  await page.getByRole("button", { name: "创建批次", exact: true }).click();
  await expect(form).toHaveCount(0);
}

test("首次复制导入的跳过项不再弹导入结果窗，来源与同名旧文件都不被覆盖", async ({ page, request }, testInfo) => {
  const source = testInfo.outputPath("source");
  const destination = testInfo.outputPath("workdir");
  await mkdir(source, { recursive: true });
  await mkdir(destination, { recursive: true });
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
  const original = Buffer.concat([image, Buffer.from("original")]);
  const changed = Buffer.concat([image, Buffer.from("changed")]);
  await writeFile(path.join(destination, "same.png"), image);
  await writeFile(path.join(destination, "changed.png"), original);
  await writeFile(path.join(source, "same.png"), image);
  await writeFile(path.join(source, "changed.png"), changed);
  await writeFile(path.join(source, "copy.png"), image);
  const registration = await request.post("/api/workdirs", { data: { path: destination, title: "首导入报告" } });
  expect(registration.status()).toBe(202);
  const accepted = await registration.json();
  await expect.poll(async () => (await (await request.get(`/api/tasks/${accepted.task_id}`)).json()).status).toBe("succeeded");
  const starts: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (req) => {
    if (req.method() === "POST" && /\/batches\/s\d+\/runs$/.test(req.url())) starts.push(req.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "打标", exact: true }).click();
  await createBatchThroughForm(page, source, destination, "重复报告验证");

  // 表单不再代为发车（笔⑥：启动归主页面「开始打标」现役件）——此刻一份都没跑。
  expect(starts).toHaveLength(0);
  expect(page.getByRole("dialog", { name: "导入素材", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "开始打标", exact: true }).click();
  // 等「本次运行」真正收尾（出现「耗时」且成功计数到位），不能只等「成功」表头字样——
  // 运行刚起步时 record 已非空、succeeded 仍为 0，表头「成功」就会先于落盘出现（竞态 ENOENT）。
  const overview = page.getByRole("region", { name: "本次运行" });
  await expect(overview).toContainText("耗时", { timeout: 20_000 });
  await expect(overview.getByText("成功", { exact: true }).locator("..")).toContainText("2");
  expect(starts).toHaveLength(1);
  expect(await readFile(path.join(destination, "changed.png"))).toEqual(original);
  expect(await readFile(path.join(destination, "s1__same.txt"), "utf8")).toBe("E2E 假模型的打标结果");
  expect(await readFile(path.join(source, "changed.png"))).toEqual(changed);
  expect(errors).toEqual([]);
});

test("新建批次在启动前列出来源中未复制的文件", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const source = testInfo.outputPath("source");
  const destination = testInfo.outputPath("workdir");
  await mkdir(source, { recursive: true });
  await mkdir(destination, { recursive: true });
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
  await writeFile(path.join(source, "sample.png"), image);
  await writeFile(path.join(source, "design.psd"), "Unsupported source file");
  const starts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /\/batches\/s\d+\/runs$/.test(request.url()))
      starts.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "打标", exact: true }).click();
  await page.getByRole("button", { name: "新建批次", exact: true }).click();
  for (const [label, directory] of [["来源目录", source], ["工作目录", destination]] as const) {
    await page.getByRole("button", { name: `选择${label}`, exact: true }).click();
    const picker = page.getByRole("dialog", { name: "选择目录", exact: true });
    await picker.getByRole("textbox", { name: "服务器路径" }).fill(directory);
    await picker.getByRole("button", { name: "跳转", exact: true }).click();
    await expect(picker.getByRole("textbox", { name: "服务器路径" })).toHaveValue(directory);
    await expect(picker.getByRole("button", { name: "选择此目录" })).toBeEnabled();
    await expect(picker).toContainText(hostname());
    if (label === "来源目录") {
      await expect(picker).toHaveCSS("opacity", "1");
      await page.screenshot({ path: testInfo.outputPath("directory-picker-desktop.png"), animations: "disabled" });
      await page.setViewportSize({ width: 390, height: 844 });
      const box = await picker.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      await page.screenshot({ path: testInfo.outputPath("directory-picker-mobile.png"), animations: "disabled" });
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    await picker.getByRole("button", { name: "选择此目录" }).click();
    await expect(page.getByRole("textbox", { name: label, exact: true })).toHaveValue(directory);
  }
  await page.getByRole("textbox", { name: "策略名", exact: true }).fill("首次复制预检");
  // 扫描就地给摘要：来源里那个 .psd 当着用户的面列出来（笔④⑯——不再拐发车前确认弹窗）。
  const form = page.getByRole("region", { name: "新建批次" });
  await form.getByRole("button", { name: "扫描", exact: true }).click();
  await expect(page.getByTestId("source-info")).toHaveText(
    "扫描到 1 项：图片 1 · 视频 0；未导入 1 项（1 个扩展名不支持）",
  );
  expect(starts).toHaveLength(0);
  expect(await readFile(path.join(source, "design.psd"), "utf8")).toBe("Unsupported source file");
  await page.screenshot({ path: testInfo.outputPath("new-batch-preflight.png"), fullPage: true, animations: "disabled" });

  await form.getByRole("button", { name: "导入", exact: true }).click();
  await expect(page.getByTestId("source-info")).toHaveText(
    "已导入 1 项（图片 1 · 视频 0） · 拒收 1 项",
  );
  // 拒收的那份不会被复制进工作目录（与扫描摘要同一份事实）。
  await expect(readFile(path.join(destination, "design.psd"))).rejects.toThrow();
  await page.getByRole("button", { name: "创建批次", exact: true }).click();
  await expect(form).toHaveCount(0);

  await page.getByRole("button", { name: "开始打标", exact: true }).click();
  await page.getByRole("tab", { name: /^已完成/ }).click();
  await expect(page.getByRole("tabpanel", { name: "已完成" }).getByText("sample.png", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "本次运行" })).toContainText("耗时", { timeout: 20_000 });
  expect(starts).toHaveLength(1);
  expect(await readFile(path.join(destination, "sample.png"))).toEqual(image);
  expect(await readFile(path.join(destination, "s1__sample.txt"), "utf8")).toBe("E2E 假模型的打标结果");
});

test("重建导入记录经真实任务恢复登记并自动刷新概览", async ({ page, request }, testInfo) => {
  test.setTimeout(60_000);
  const directory = testInfo.outputPath("materials");
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, "sample.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"));
  const created = await request.post("/api/workdirs", { data: { path: directory, title: "重建验证" } });
  expect(created.status()).toBe(202);
  const accepted = await created.json();
  await expect.poll(async () => (await (await request.get(`/api/tasks/${accepted.task_id}`)).json()).status).toBe("succeeded");
  const prompts = await (await request.get("/api/prompts")).json();
  const promptName: string = prompts[0].name;
  const batch = await request.post(`/api/workdirs/${accepted.workdir.id}/batches`, { data: { type: "scratch", name: "重建验证", endpoint_id: ((await (await request.get("/api/endpoints")).json()).find((e) => e.name === "default")?.id ?? "default"), prompt_id: prompts[0].id, skill_ids: [] } });
  expect(batch.ok()).toBeTruthy();
  await writeFile(path.join(directory, "s1__sample.txt"), "Existing caption");
  await rename(path.join(directory, ".dsf", "imports.jsonl"), path.join(directory, ".dsf", "imports.backup"));
  const errors: string[] = [];
  const rebuildRequests: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (req) => { if (req.url().endsWith("/imports/rebuild")) rebuildRequests.push(req.url()); });
  await page.goto("/");
  await page.getByRole("button", { name: "打标", exact: true }).click();
  await page.getByRole("button", { name: "校验素材完整性", exact: true }).click();
  const missingLedger = page.getByRole("button", {
    name: "校验失败，缺失导入记录",
    exact: true,
  });
  await expect(missingLedger).toBeVisible();
  await missingLedger.click();
  const dialog = page.getByRole("dialog", { name: "重建导入记录" });
  await dialog.getByRole("button", { name: "重建导入记录", exact: true }).click();
  // 成功＝自动关窗＋浮层汇报；句随重扫自消。
  await expect(page.getByText("重建完成 · 登记素材 1 条")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(missingLedger).toHaveCount(0);
  await expect(page.getByRole("region", { name: "条目汇总" }).getByText("总数").locator("..")).toContainText("1");
  const record = JSON.parse((await readFile(path.join(directory, ".dsf", "imports.jsonl"), "utf8")).trim());
  expect(record.kind).toBe("rebuild");
  expect(record.files[0].name).toBe("sample.png");
  expect(await readFile(path.join(directory, "s1__sample.txt"), "utf8")).toBe("Existing caption");
  expect(rebuildRequests).toHaveLength(1);
  await page.getByRole("button", { name: "开始打标", exact: true }).click();
  const overview = page.getByRole("region", { name: "本次运行" });
  await expect(overview).toContainText("耗时", { timeout: 20_000 });
  await expect(overview.getByText("成功", { exact: true }).locator("..")).toContainText("1");
  const historyResponse = await request.get(`/api/workdirs/${accepted.workdir.id}/batches/s1/runs/latest`);
  expect(historyResponse.ok()).toBeTruthy();
  const history = await historyResponse.json();
  const runDirectory = path.join(directory, ".dsf", "runs", history.record.run_id);
  const diskRun = JSON.parse(await readFile(path.join(runDirectory, "run.json"), "utf8"));
  expect(history.record).toEqual(diskRun);
  expect(diskRun.counters.succeeded).toBe(1);
  expect(diskRun.counters.failed).toBe(0);
  await page.getByRole("button", { name: "快照", exact: true }).click();
  const snapshotDialog = page.getByRole("dialog", { name: "策略快照", exact: true });
  // 分段控件取代三分区堆叠：默认落配置段，读取正常时无 alert。
  await expect(snapshotDialog.getByRole("tablist", { name: "快照内容" })).toBeVisible();
  await expect(snapshotDialog.getByRole("alert")).toHaveCount(0);
  // 弹窗壳几何锁（报障①，2026-10-14）：DialogContent 为单列网格，页脚那行「… 快照哈希 64位」
  // 的 nowrap 长文本曾把 auto 轨道按 min-content 顶破、整块内容溢出盒子右缘（症状＝页脚钮跑出弹窗）。
  // 壳基类改 grid-cols-1＝minmax(0,1fr) 给轨道下限 0 后：盒子不横向溢出、页脚钮落在盒内。jsdom 量不了
  // 布局，锁在真浏览器。
  const dialogOverflow = await snapshotDialog.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(dialogOverflow).toBeLessThanOrEqual(0);
  const footerWithinBox = await snapshotDialog.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const btn = el.querySelector<HTMLElement>('[data-slot="dialog-footer"] button');
    if (!btn) return { found: false, rightDelta: 0 };
    const b = btn.getBoundingClientRect();
    return { found: true, rightDelta: b.right - box.right };
  });
  expect(footerWithinBox.found).toBe(true);
  expect(footerWithinBox.rightDelta).toBeLessThanOrEqual(0);
  await snapshotDialog.getByRole("button", { name: "关闭", exact: true }).first().click();
  const snapshotPath = path.join(directory, ".dsf", "strategies", "s1.json");
  const savedSnapshot = JSON.parse(await readFile(snapshotPath, "utf8"));
  savedSnapshot.prompt.body = "E2E 手改后的快照正文";
  await writeFile(snapshotPath, JSON.stringify(savedSnapshot));
  const changedSnapshotBytes = await readFile(snapshotPath);
  await page.getByRole("button", { name: "快照", exact: true }).click();
  // 警告行改挂标题行右侧、换精简句、不再当 alert 播报（笔③⑬）。
  await expect(
    snapshotDialog.getByText("快照可能被手动修改，后续跑批将使用当前快照。"),
  ).toBeVisible();
  await snapshotDialog.getByRole("tab", { name: promptName, exact: true }).click();
  await expect(snapshotDialog.locator("pre").first()).toHaveText(savedSnapshot.prompt.body);
  expect(await readFile(snapshotPath)).toEqual(changedSnapshotBytes);
  await expect(snapshotDialog).toHaveCSS("opacity", "1");
  await expect(snapshotDialog).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.screenshot({ path: testInfo.outputPath("snapshot-warning.png"), fullPage: true, animations: "disabled" });
  await snapshotDialog.getByRole("button", { name: "关闭", exact: true }).first().click();
  await expect(overview.getByText("成功", { exact: true }).locator("..")).toContainText("1");
  await page.getByRole("button", { name: "查看日志", exact: true }).click();
  const logDialog = page.getByRole("dialog", { name: "运行日志" });
  // 日志路径的落点＝日志弹窗头行描述槽（概览分区那六行键值组 2026-10-07 用户裁撤）。
  await expect(logDialog.getByText(history.log_path)).toBeVisible();
  await expect(logDialog.locator("pre")).toHaveText(
    (await readFile(path.join(runDirectory, "run.log"), "utf8"))
      .replace(/\n$/, "")
      .split("\n")
      .reverse()
      .join("\n"),
  );
  await logDialog.getByRole("tab", { name: "逐条流水", exact: true }).click();
  await expect(logDialog.getByRole("table")).toBeVisible();
  await expect(logDialog.getByRole("cell", { name: "sample", exact: true })).toBeVisible();
  await logDialog.getByRole("button", { name: "关闭", exact: true }).first().click();
  expect(await readFile(path.join(directory, "s1__sample.txt"), "utf8")).toBe("E2E 假模型的打标结果");
  const assetPath = path.join(directory, "sample.png");
  await writeFile(assetPath, Buffer.concat([await readFile(assetPath), Buffer.from("changed")]));
  await writeFile(path.join(directory, "s1__sample.txt"), "Caption before selective redo");
  await page.getByRole("button", { name: "校验素材完整性", exact: true }).click();
  const changed = page.getByRole("region", { name: "打标后素材已变更", exact: true });
  await expect(changed.getByText("sample.png", { exact: true })).toBeVisible();
  const redoRequests: unknown[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().endsWith("/batches/s1/runs")) redoRequests.push(req.postDataJSON());
  });
  await changed.getByRole("button", { name: "加入重试", exact: true }).click();
  const materials = page.getByRole("complementary", { name: "素材条目" });
  const retryPanel = materials.getByRole("tabpanel", { name: "重试" });
  await expect(retryPanel.getByText("sample.png", { exact: true })).toBeVisible();
  // 本件只写名单、不起跑批（独立「重打」与确认弹窗已撤）；发车出口在左列重试操作条。
  expect(redoRequests).toEqual([]);
  await materials.getByRole("button", { name: /开始重试/ }).click();
  await expect
    .poll(
      async () => {
        const latest = await (await request.get(`/api/workdirs/${accepted.workdir.id}/batches/s1/runs/latest`)).json();
        return (
          latest.record.run_id !== history.record.run_id &&
          latest.record.status === "completed" &&
          latest.record.counters.succeeded === 1
        );
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  expect(redoRequests).toEqual([{ mode: "retry" }]);
  await expect(changed).toHaveCount(0);
  expect(await readFile(path.join(directory, "s1__sample.txt"), "utf8")).toBe("E2E 假模型的打标结果");
  const included = page.getByRole("region", { name: "将入包清单" });
  // 等待预算放宽（2026-09-21）：重打完成后导出面板要等 RunControl 报终态（idle 哨兵 /
  // run-finished）+ 计划重取，SSE 重连退避最长 10s——in-suite 高负载下 5s 不够。
  await expect(included.getByText("001.png + 001.txt", { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await included.getByRole("button", { name: "选择", exact: true }).click();
  await included.getByRole("button", { name: "全选", exact: true }).click();
  await included.getByRole("button", { name: /^排除\(/ }).click();
  const excluded = page.getByRole("region", { name: "被排除清单" });
  await expect(excluded.getByText("用户排除", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "打包导出", exact: true })).toBeDisabled();
  await excluded.getByRole("button", { name: "撤销排除", exact: true }).click();
  await expect(included.getByText("001.png + 001.txt", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "打包导出", exact: true }).click();
  const link = page.getByRole("link", { name: "下载 ZIP", exact: true });
  await expect(link).toBeVisible();
  const downloadEvent = page.waitForEvent("download");
  await link.click();
  const download = await downloadEvent;
  const downloadPath = testInfo.outputPath("download.zip");
  await download.saveAs(downloadPath);
  const zip = await readFile(downloadPath);
  expect(zip.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  expect(zip).toEqual(await readFile(path.join(directory, ".dsf", "export", download.suggestedFilename())));
  const source = testInfo.outputPath("source");
  await mkdir(source, { recursive: true });
  await writeFile(path.join(source, "recover.png"), Buffer.concat([await readFile(assetPath), Buffer.from("recover")]));
  await writeFile(path.join(source, "lost.png"), Buffer.concat([await readFile(assetPath), Buffer.from("lost")]));
  const imported = await (await request.post(`/api/workdirs/${accepted.workdir.id}/imports`, { data: { source } })).json();
  await expect.poll(async () => (await (await request.get(`/api/tasks/${imported.task_id}`)).json()).status).toBe("succeeded");
  await rename(path.join(directory, "recover.png"), testInfo.outputPath("recover.backup"));
  await rename(path.join(directory, "lost.png"), testInfo.outputPath("lost.backup"));
  await rename(path.join(source, "lost.png"), testInfo.outputPath("lost-source.backup"));
  // 顶栏「刷新条目」钮 2026-10-07 用户裁撤（稿上无此件）——盘外改动靠重进页面刷新。
  await page.reload();
  await materials.getByRole("tab", { name: /^缺失/ }).click();
  const missing = materials.getByRole("tabpanel", { name: "缺失" });
  await expect(missing.getByText("recover.png", { exact: true })).toBeVisible();
  await expect(missing.getByText("来源已失效", { exact: true })).toBeVisible();
  // 两枚组头「一键导入」与「重新导入缺失素材」弹窗已撤（2026-10-10 用户裁）：行内动作直接执行。
  await expect(missing.getByRole("button", { name: "一键导入", exact: true })).toHaveCount(0);
  const recoverRow = missing.locator("div.group", { hasText: "recover.png" });
  await recoverRow.hover();
  await recoverRow.getByRole("button", { name: "重新导入", exact: true }).click();
  // 恢复动作走后台任务（受理 → 界面轮询 → 落盘），没有弹窗的「导入完成」文字可等，
  // 于是按字节到位来判——判据本身不变，只是把等待预算给足（并发跑各 spec 时起服务更慢）。
  await expect
    .poll(
      async () => {
        try {
          return (await readFile(path.join(directory, "recover.png"))).equals(
            await readFile(path.join(source, "recover.png")),
          );
        } catch {
          return false;
        }
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  await expect(missing.getByText("recover.png", { exact: true })).toHaveCount(0, {
    timeout: 30_000,
  });
  // 来源已失效的缺失行走「重新指定」：开的是通用「目录选择弹窗」，不再进导入素材弹窗。
  const lostRow = missing.locator("div.group", { hasText: "lost.png" });
  await lostRow.hover();
  await lostRow.getByRole("button", { name: "重新指定", exact: true }).click();
  const picker = page.getByRole("dialog");
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: "关闭", exact: true }).first().click();
  await expect(missing.getByText("lost.png", { exact: true })).toBeVisible();
  await writeFile(path.join(directory, "sample.psd"), "Unsupported same-stem file");
  await writeFile(path.join(directory, "unregistered.png"), Buffer.concat([await readFile(assetPath), Buffer.from("unregistered")]));
  await page.reload();
  await materials.getByRole("tab", { name: /^已完成/ }).click();
  await expect(materials.getByRole("tabpanel", { name: "已完成" }).getByText("sample.png", { exact: true })).toBeVisible();
  await materials.getByRole("tab", { name: /^未导入/ }).click();
  const unregistered = materials.getByRole("tabpanel", { name: "未导入" });
  await expect(unregistered.getByText("sample.psd", { exact: true })).toBeVisible();
  // 行内「导入」＝纯图标钮（文件名进 aria-label）＋点击直接补登记（不经确认、不经弹窗）；扩展名不支持的那一行钮置灰。
  const blockedRow = unregistered.locator("div.group", { hasText: "sample.psd" });
  await blockedRow.hover();
  await expect(blockedRow.getByRole("button", { name: "导入 sample.psd", exact: true })).toBeDisabled();
  const registerRow = unregistered.locator("div.group", { hasText: "unregistered.png" });
  await registerRow.hover();
  await registerRow.getByRole("button", { name: "导入 unregistered.png", exact: true }).click();
  await expect(unregistered.getByText("unregistered.png", { exact: true })).toHaveCount(0, {
    timeout: 30_000,
  });
  await materials.getByRole("tab", { name: /^待打标/ }).click();
  await expect(
    materials.getByRole("tabpanel", { name: "待打标" }).getByText("unregistered.png", {
      exact: true,
    }),
  ).toBeVisible({ timeout: 30_000 });
  await materials.getByRole("tab", { name: /^未导入/ }).click();
  const retainedAsset = await readFile(assetPath);
  const retainedCaption = await readFile(path.join(directory, "s1__sample.txt"));
  const removeButton = unregistered.getByRole("button", { name: "删除未导入 sample.psd", exact: true });
  await unregistered.getByText("sample.psd", { exact: true }).hover();
  await removeButton.click();
  // 标题带对象名（删除类族形），页脚只有「取消／删除」两钮。
  const removeDialog = page.getByRole("dialog", { name: "删除未导入文件「sample.psd」？", exact: true });
  expect(await readFile(path.join(directory, "sample.psd"), "utf8")).toBe("Unsupported same-stem file");
  await expect(removeDialog).toHaveCSS("opacity", "1");
  await expect(removeDialog).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.screenshot({ path: testInfo.outputPath("remove-unimported-confirm.png"), fullPage: true, animations: "disabled" });
  const removalResponse = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/unimported/remove"));
  await removeDialog.getByRole("button", { name: "删除", exact: true }).click();
  const removed = await (await removalResponse).json();
  expect(removed.count).toBe(1);
  // 直删改造（2026-10-11 用户裁）：不产生可恢复暂存目录，字节当场没了；结果态退役＝成功即自动关窗（反馈走浮层）。
  expect(removed.recovery_path).toBeNull();
  await expect
    .poll(async () => {
      try {
        await readFile(path.join(directory, "sample.psd"));
        return true;
      } catch {
        return false;
      }
    })
    .toBe(false);
  await expect(removeDialog).toHaveCount(0);
  await expect(materials.getByRole("tab", { name: /^未导入/ })).toHaveCount(0);
  await expect(materials.getByText("sample.psd", { exact: true })).toHaveCount(0);
  expect(await readFile(assetPath)).toEqual(retainedAsset);
  expect(await readFile(path.join(directory, "s1__sample.txt"))).toEqual(retainedCaption);
  expect(errors).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("rebuild-overview.png"), fullPage: true });
});
