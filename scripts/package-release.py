"""Generate self-hosted, source and Windows portable releases from an already-tested dist."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import json
import os
import subprocess

ROOT = Path(__file__).resolve().parent.parent
RELEASE = ROOT / "release"
DIST = ROOT / "dist"
VERSION = json.loads((ROOT / "package.json").read_text("utf-8"))["version"]
PREFIX = f"NovisFit-{VERSION}"

def pack(suffix, files, extras=None):
    target = RELEASE / f"{PREFIX}-{suffix}.zip"
    partial = target.with_suffix(".partial")
    with ZipFile(partial, "w", ZIP_DEFLATED, compresslevel=6) as archive:
        for source, name in sorted(files, key=lambda x: x[1]):
            archive.write(source, name)
        for name, content in (extras or {}).items():
            archive.writestr(name, content)
    os.replace(partial, target)
    print(target.name, target.stat().st_size, "bytes")
    return target

def files_in(directory, prefix):
    return [(f, prefix + f.relative_to(directory).as_posix()) for f in directory.rglob("*") if f.is_file()]

def build():
    if not (DIST / "sw.js").is_file():
        raise SystemExit("Run npm run build before packaging.")
    RELEASE.mkdir(exist_ok=True)
    result = [pack("web", files_in(DIST, ""))]
    source = []
    for folder in ["src", "scripts", "tests", "docs", "public"]:
        source.extend((path, name) for path, name in files_in(ROOT / folder, folder + "/")
                      if not name.startswith("public/report-engine/") and "__pycache__" not in name)
    for name in ["package.json", "package-lock.json", "index.html", "tsconfig.json", "LICENSE", "NOTICE.md", "README.md", "PRD.md", "AI健身私教-产品需求文档.docx", ".gitignore"]:
        source.append((ROOT / name, name))
    result.append(pack("source", source))
    if os.name == "nt":
        node = Path(subprocess.check_output(["node", "-p", "process.execPath"], text=True).strip())
        license_path = node.parent / "LICENSE"
        if not license_path.is_file():
            raise SystemExit("Node runtime license not found alongside node.exe.")
        arch = subprocess.check_output([str(node), "-p", "process.arch"], text=True).strip()
        runtime = files_in(DIST, "dist/")
        runtime.extend([(ROOT / "scripts/serve.mjs", "scripts/serve.mjs"), (ROOT / "src/questionRouting.mjs", "src/questionRouting.mjs"),
                        (node, "runtime/node.exe"), (license_path, "runtime/LICENSE.txt"),
                        (ROOT / "README.md", "README.md"), (ROOT / "NOTICE.md", "NOTICE.md"), (ROOT / "LICENSE", "LICENSE")])
        runtime.extend(files_in(ROOT / "docs", "docs/"))
        launch = '@echo off\r\nsetlocal\r\ncd /d "%~dp0"\r\n"runtime\\node.exe" "scripts\\serve.mjs" --open\r\nif errorlevel 1 pause\r\n'
        guide = ("NovisFit · AI 健身私教 "+VERSION+"\r\n\r\n"
                 "1. 将压缩包全部解压到一个文件夹。\r\n2. 双击「启动 NovisFit.cmd」，浏览器会打开本机地址 http://127.0.0.1:4173/。\r\n"
                 "3. 保持终端开启。使用完可在窗口按 Ctrl+C。重复打开同一地址、同一浏览器即可继续。\r\n"
                 "4. 要从头测试，打开右上角的「设置」，先导出需要保留的备份，再选择「重置测试数据」。\r\n\r\n"
                 "运行时和离线知识、体测识别文件均已随包提供。档案保存在浏览器，不在解压目录。手机访问可将 web 包部署至 HTTPS 站点根目录。\r\n")
        result.append(pack(f"Windows-{arch}", runtime, {"启动 NovisFit.cmd": launch.encode("ascii"), "先读我.txt": guide.encode("utf-8-sig")}))
    checksums = [hashlib.sha256(f.read_bytes()).hexdigest() + "  " + f.name for f in result]
    (RELEASE / "SHA256SUMS.txt").write_text("\n".join(checksums) + "\n", "utf-8")
if __name__ == "__main__":
    build()
