#!/usr/bin/env node
/**
 * 本地同步脚本（v2.1.0）—— 接收云端（Gemini Linux 沙盒）回传的单通道 bundle 与交付回执。
 *
 * 特性：
 * - 固定单通道：<slug>-to-local.bundle（支持 *.part000... 自动拼接）+ REPORT.md
 * - 合并冲突自动 merge --abort 并保留原包
 * - 合并成功后直接删除入站 bundle/分卷，并将 REPORT.md 收取至 .git/sync-reports/（旧回执自动按时间戳归档防覆盖）
 * - 支持 0 提交熔断或异步落盘时的孤儿 REPORT.md 兜底收取
 * - 绝不自动 git push，推送统一留待本地验收收口后手动执行
 *
 * 双击项目根目录的 sync.cmd 即可运行，也可以：
 *   node scripts/sync.mjs
 */

import { execFileSync, spawnSync } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BRIDGE_DIR_NAME,
  DEFAULT_BRANCH,
  DISPLAY_NAME,
  NEXT_STEPS,
  PROJECT_SLUG,
} from "./config.mjs";

const INCOMING_NAME = `${PROJECT_SLUG}-to-local.bundle`;
const OUTGOING_NAME = `${PROJECT_SLUG}-to-cloud.bundle`;
const REPORT_NAME = "REPORT.md";
const HANDOFF_NAME = "HANDOFF.md";
const CLOUD_REF_PREFIX = "refs/remotes/cloud";
const CLOUD_REF = `${CLOUD_REF_PREFIX}/${DEFAULT_BRANCH}`;

const MARK = {
  ok: "[ OK ]",
  warn: "[ !! ]",
  err: "[ XX ]",
  info: "[ -- ]",
};

const ok = (m) => console.log(`${MARK.ok} ${m}`);
const warn = (m) => console.log(`${MARK.warn} ${m}`);
const err = (m) => console.log(`${MARK.err} ${m}`);
const info = (m) => console.log(`${MARK.info} ${m}`);
const line = () => console.log("-".repeat(56));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const formatTimestamp = (d = new Date()) => {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
};

const withLockRetryAsync = async (fn, tries = 5, delayMs = 500) => {
  for (let i = 1; i <= tries; i += 1) {
    try {
      return fn();
    } catch (e) {
      if (i === tries || !["EPERM", "EBUSY", "EACCES"].includes(e?.code)) {
        throw e;
      }
      await sleep(delayMs);
    }
  }
};

const renameWithRetry = (src, dst) => withLockRetryAsync(() => renameSync(src, dst));

const removeWithRetry = (filePath) =>
  withLockRetryAsync(() => {
    try {
      unlinkSync(filePath);
    } catch (e) {
      if (e?.code !== "ENOENT") throw e;
    }
  });

const moveFileWithRetry = async (src, dst) => {
  try {
    await renameWithRetry(src, dst);
  } catch (e) {
    if (e?.code !== "EXDEV") throw e;
    const xdevTmp = `${dst}.tmp`;
    copyFileSync(src, xdevTmp);
    await renameWithRetry(xdevTmp, dst);
    await removeWithRetry(src);
  }
};

const scriptRepoHint = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const getRepoInfo = () => {
  try {
    const repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: scriptRepoHint,
      encoding: "utf8",
    }).trim();
    const gitDirRaw = execFileSync("git", ["rev-parse", "--git-dir"], {
      cwd: repoRoot,
      encoding: "utf8",
    }).trim();
    return { repoRoot, gitDir: path.resolve(repoRoot, gitDirRaw) };
  } catch {
    err("当前目录不是 git 仓库，无法同步");
    process.exit(1);
  }
};

const { repoRoot, gitDir } = getRepoInfo();
const git = (args) =>
  execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" }).trim();
const gitTry = (args, opts = {}) => {
  const r = spawnSync("git", args, { cwd: repoRoot, encoding: "utf8", ...opts });
  return { success: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
};

const bridgeDir = path.join(repoRoot, BRIDGE_DIR_NAME);
const outgoing = path.join(bridgeDir, OUTGOING_NAME);
const incomingPath = path.join(bridgeDir, INCOMING_NAME);
const reportsDir = path.join(gitDir, "sync-reports");

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const listBundleParts = (dir, baseName) => {
  if (!existsSync(dir)) return [];
  const re = new RegExp(`^${escapeRegExp(baseName)}\\.part(\\d+)$`);
  return readdirSync(dir)
    .map((name) => {
      const m = name.match(re);
      return m
        ? { name, index: Number(m[1]), width: m[1].length, fullPath: path.join(dir, name) }
        : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.index - b.index);
};

const checkPartContiguity = (baseName, parts) => {
  if (parts.length === 0) return { ok: false, missingName: null };
  const start = parts[0].index;
  if (start !== 0 && start !== 1) {
    return {
      ok: false,
      missingName: `${baseName}.part${String(0).padStart(parts[0].width, "0")}`,
    };
  }
  for (let i = 0; i < parts.length; i += 1) {
    const expected = start + i;
    if (parts[i].index !== expected) {
      return {
        ok: false,
        missingName: `${baseName}.part${String(expected).padStart(parts[0].width, "0")}`,
      };
    }
  }
  return { ok: true, missingName: null };
};

const writeAllSync = (fd, buf, length) => {
  let offset = 0;
  while (offset < length) {
    offset += writeSync(fd, buf, offset, length - offset);
  }
};

const assembleParts = (parts, dstFile) => {
  const buf = Buffer.allocUnsafe(1024 * 1024);
  const dstFd = openSync(dstFile, "w");
  try {
    for (const part of parts) {
      const srcFd = openSync(part.fullPath, "r");
      try {
        while (true) {
          const bytesRead = readSync(srcFd, buf, 0, buf.length, null);
          if (bytesRead <= 0) break;
          writeAllSync(dstFd, buf, bytesRead);
        }
      } finally {
        closeSync(srcFd);
      }
    }
  } finally {
    closeSync(dstFd);
  }
};

const rebuildOutgoing = () => {
  execFileSync("node", [path.join(repoRoot, "scripts", "make-bundle.mjs")], {
    cwd: repoRoot,
    stdio: "inherit",
  });
};

const cleanupIncomingBundle = async (state, reason = "") => {
  const suffix = reason ? `（${reason}）` : "";
  try {
    if (state.isSplit) {
      for (const part of listBundleParts(bridgeDir, INCOMING_NAME)) {
        await removeWithRetry(part.fullPath);
      }
      ok(`已删除入站分卷 ${INCOMING_NAME}.part*（共 ${state.partCount} 卷）${suffix}`);
    } else {
      await removeWithRetry(incomingPath);
      ok(`已删除入站包 ${INCOMING_NAME}${suffix}`);
    }
  } catch (e) {
    warn(`未能自动删除 ${INCOMING_NAME}（可手动删除）：${e.message}`);
  }
};

const collectIncomingReport = async () => {
  const srcReport = path.join(bridgeDir, REPORT_NAME);
  if (!existsSync(srcReport)) return null;
  try {
    mkdirSync(reportsDir, { recursive: true });
    const dstReport = path.join(reportsDir, REPORT_NAME);
    if (existsSync(dstReport)) {
      const archivePath = path.join(reportsDir, `REPORT.${formatTimestamp()}.md`);
      await moveFileWithRetry(dstReport, archivePath);
    }
    await moveFileWithRetry(srcReport, dstReport);
    ok(`已收取交付回执至 .git/sync-reports/${REPORT_NAME}`);
    return dstReport;
  } catch (e) {
    warn(`未能移动交付回执 ${REPORT_NAME}：${e.message}`);
    return null;
  }
};

const readBundleHead = (file) => {
  const r = gitTry(["bundle", "list-heads", file]);
  if (!r.success) return null;
  const targetRef = `refs/heads/${DEFAULT_BRANCH}`;
  for (const l of r.out.split("\n")) {
    const parts = l.trim().split(/\s+/);
    if (parts.length === 2 && parts[1] === targetRef) return parts[0];
  }
  return null;
};

const waitForValidIncoming = async (assembledTemp, tries = 5, delayMs = 3000) => {
  let lastOut = "";
  for (let i = 1; i <= tries; i += 1) {
    const hasSingle = existsSync(incomingPath);
    const parts = listBundleParts(bridgeDir, INCOMING_NAME);

    if (hasSingle && parts.length > 0) {
      return { ok: false, ambiguous: true, out: "" };
    }

    let candidatePath = incomingPath;
    let isSplit = false;

    if (!hasSingle && parts.length > 0) {
      isSplit = true;
      const cont = checkPartContiguity(INCOMING_NAME, parts);
      if (!cont.ok) {
        lastOut = `缺少分卷 ${cont.missingName}`;
        if (i < tries) {
          warn(`分卷尚未齐备（${lastOut}），可能仍在同步中，${delayMs / 1000} 秒后重试 (${i}/${tries})`);
          await sleep(delayMs);
          continue;
        }
        return { ok: false, incompleteParts: true, out: lastOut };
      }
      assembleParts(parts, assembledTemp);
      candidatePath = assembledTemp;
    } else if (!hasSingle) {
      return { ok: false, missing: true, out: "" };
    }

    const r = gitTry(["bundle", "verify", candidatePath]);
    lastOut = r.out;
    if (r.success) {
      const isIncremental = /requires th(is|ese) ref/i.test(r.out);
      return {
        ok: true,
        bundlePath: candidatePath,
        isSplit,
        partCount: parts.length,
        mode: isIncremental ? "incremental" : "full",
        out: r.out,
      };
    }

    if (/lacks these prerequisite commits/i.test(r.out)) {
      return { ok: false, missingPrereq: true, out: r.out };
    }
    if (i < tries) {
      warn(
        `${isSplit ? "分卷合并后 " : ""}bundle 校验未通过，可能仍在同步中，${delayMs / 1000} 秒后重试 (${i}/${tries})`
      );
      await sleep(delayMs);
    }
  }
  return { ok: false, missingPrereq: false, out: lastOut };
};

const main = async () => {
  line();
  console.log(`${DISPLAY_NAME} 云端同步 (v2.1)`);
  line();

  const branchRes = gitTry(["symbolic-ref", "--short", "HEAD"]);
  if (!branchRes.success) {
    err(`当前处于 detached HEAD 状态，请先切回 ${DEFAULT_BRANCH} 分支再同步`);
    return 1;
  }
  if (branchRes.out !== DEFAULT_BRANCH) {
    err(`当前在分支 "${branchRes.out}"，并非默认分支 "${DEFAULT_BRANCH}"`);
    info(`为防止误合并，请先执行 git checkout ${DEFAULT_BRANCH} 再运行同步脚本`);
    return 1;
  }

  const headNow = git(["rev-parse", "HEAD"]);
  const preSyncShort = git(["rev-parse", "--short", "HEAD"]);
  const outgoingParts = listBundleParts(bridgeDir, OUTGOING_NAME);
  if (!existsSync(outgoing) && outgoingParts.length === 0) {
    info("本地还没有出站包，先生成一份");
    rebuildOutgoing();
  } else if (existsSync(outgoing) && readBundleHead(outgoing) === headNow) {
    ok("出站包已是最新，跳过重建");
  } else if (!existsSync(outgoing) && outgoingParts.length > 0) {
    info("检测到分卷出站包，检查并同步最新状态…");
    rebuildOutgoing();
  } else {
    info("本地有新提交，重建出站包");
    rebuildOutgoing();
  }

  const hasIncoming =
    existsSync(incomingPath) || listBundleParts(bridgeDir, INCOMING_NAME).length > 0;

  if (!hasIncoming) {
    line();
    const orphanReport = await collectIncomingReport();
    if (orphanReport) {
      warn("未发现入站代码包，但收到了云端交付回执（可能是 0 提交熔断或回执晚于代码包到达）");
      info(`请查看回执：${path.relative(repoRoot, orphanReport)}`);
      if (existsSync(path.join(bridgeDir, HANDOFF_NAME))) {
        info(`处理完毕后记得清理或更新同步桥中的 ${HANDOFF_NAME}`);
      }
      line();
      return 0;
    }
    warn(`还没有收到云端的入站包（${INCOMING_NAME}）`);
    info(`本地出站目录：${bridgeDir}`);
    line();
    return 0;
  }

  const dirty = gitTry(["status", "--porcelain"]).out;
  if (dirty) {
    line();
    err("工作区有未提交的改动，已跳过合并");
    info("请先提交（会自动更新出站包）或 git stash，再重新运行同步脚本");
    console.log("");
    console.log(dirty.split("\n").slice(0, 15).join("\n"));
    return 1;
  }

  const assembledTemp = path.join(gitDir, `${INCOMING_NAME}.assembled.tmp`);
  let mergedCommits = 0;
  let reportPath = null;

  try {
    line();
    info(`校验 ${INCOMING_NAME}…`);
    const verified = await waitForValidIncoming(assembledTemp);
    if (!verified.ok) {
      if (verified.ambiguous) {
        err(`同时检测到 ${INCOMING_NAME} 与分卷 ${INCOMING_NAME}.part*，入站通道冲突`);
      } else if (verified.incompleteParts) {
        err(`云端分卷不完整（${verified.out}），请等 Drive 同步完成后重试`);
      } else if (verified.missingPrereq) {
        err("云端增量 bundle 校验失败 —— 本地仓库缺少该增量包依赖的基点提交");
        info("请让云端基于最新出站包重打，或改用全量打包（超 5 MB 时 split -b 4M 分卷）回传：");
        info(`  git bundle create ${INCOMING_NAME} HEAD --branches --tags`);
      } else {
        err(`云端 bundle 校验失败（${INCOMING_NAME}）—— 文件可能不完整或已损坏`);
      }
      return 1;
    }

    const splitLabel = verified.isSplit ? ` · 已自动合并 ${verified.partCount} 个分卷` : "";
    ok(`bundle 校验通过（${verified.mode === "incremental" ? "增量包" : "全量包"}${splitLabel}）`);

    const fetched = gitTry([
      "fetch",
      "--no-tags",
      verified.bundlePath,
      `+refs/heads/*:${CLOUD_REF_PREFIX}/*`,
    ]);
    if (!fetched.success) {
      err("fetch 失败：");
      console.log(fetched.out);
      return 1;
    }

    if (!gitTry(["rev-parse", "--verify", CLOUD_REF]).success) {
      err(`云端 bundle 里没有 ${DEFAULT_BRANCH} 分支，无法合并`);
      return 1;
    }

    const incomingCount = Number(git(["rev-list", "--count", `HEAD..${CLOUD_REF}`]));
    const outgoingCount = Number(git(["rev-list", "--count", `${CLOUD_REF}..HEAD`]));

    if (incomingCount === 0) {
      ok("云端没有新提交，本地已是最新");
      await cleanupIncomingBundle(verified, "无新提交，清理入站通道");
      reportPath = await collectIncomingReport();
    } else {
      info(`云端带来 ${incomingCount} 个新提交`);
      if (outgoingCount > 0) {
        info(`本地同时领先基线 ${outgoingCount} 个提交 —— 将自动执行三方合并`);
      }

      // 三点 diff 只展示云端相对共同祖先的真实改动，避免混入本地领先提交
      const changed = git(["diff", "--name-status", `HEAD...${CLOUD_REF}`]);
      const changedLines = changed.split("\n").filter(Boolean);
      console.log("");
      console.log("云端变更文件：");
      for (const l of changedLines.slice(0, 20)) console.log(`  ${l}`);
      if (changedLines.length > 20) {
        console.log(`  … 另有 ${changedLines.length - 20} 个文件`);
      }
      console.log("");

      info("开始合并…");
      const merge = spawnSync("git", ["merge", "--no-edit", CLOUD_REF], {
        cwd: repoRoot,
        encoding: "utf8",
        env: { ...process.env, GEMINI_SYNC_INTERNAL: "1" },
      });

      if (merge.status !== 0) {
        const conflicts = gitTry(["diff", "--name-only", "--diff-filter=U"]).out;
        spawnSync("git", ["merge", "--abort"], { cwd: repoRoot });

        err("合并冲突，已自动中止并恢复干净状态（入站包已保留）");
        if (conflicts) {
          console.log("冲突文件：");
          console.log(conflicts);
          info(`可手动排查冲突或执行：git merge ${CLOUD_REF}`);
        } else {
          console.log(merge.stderr || merge.stdout);
        }
        return 1;
      }

      mergedCommits = incomingCount;
      ok(`合并完成（+${incomingCount} 个提交）`);
      await cleanupIncomingBundle(verified);
      reportPath = await collectIncomingReport();
    }
  } finally {
    rmSync(assembledTemp, { force: true });
  }

  line();
  if (mergedCommits > 0) {
    info("正在重建最新出站基线包…");
    rebuildOutgoing();
  }

  if (reportPath) {
    info(`交付回执已收取：${path.relative(repoRoot, reportPath)}`);
  }
  if (mergedCommits > 0) {
    info(`整轮验收 Diff：git diff ${preSyncShort}..HEAD`);
    info(`如需整轮回退 ：git reset --hard ${preSyncShort}`);
    info("已彻底取消自动推送；请本地验收收口后再手动执行 git push");
  }
  if (existsSync(path.join(bridgeDir, HANDOFF_NAME))) {
    info(`验收完成后记得删除或更新同步桥中的 ${HANDOFF_NAME}`);
  }

  if (mergedCommits > 0 && NEXT_STEPS.length > 0) {
    line();
    console.log("下一步建议验证：");
    for (const step of NEXT_STEPS) console.log(`  ${step}`);
  }
  line();
  return 0;
};

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    err(`脚本异常：${e.message}`);
    process.exit(1);
  });
