import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

/** 三项浏览器验收共用同一个本机浏览器选择顺序。 */
export function launchTestBrowser() {
  let executablePath = process.env.FIRSTSET_BROWSER;
  const programFiles = process.env["ProgramFiles(x86)"];
  if (!executablePath && !existsSync(chromium.executablePath()) && programFiles) {
    const edge = join(programFiles, "Microsoft/Edge/Application/msedge.exe");
    if (existsSync(edge)) executablePath = edge;
  }
  return chromium.launch({ headless: true, executablePath });
}
