#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""手工构造 ReadBook Modern 的 Debian 包（不依赖 dpkg-deb 命令）。

deb 是 ar 归档，内含：
  debian-binary      "2.0\\n"
  control.tar.gz     仅 control（不含任何 maintainer script）
  data.tar.gz        /opt/readbook-modern 启动器 + 前端 + desktop + 图标

宿主为非 Debian 环境时也能生成，用 Python 标准库即可。
源码根目录取本文件的上一级（即 readbook-modern-main/），产物写到 dist/。
"""
from __future__ import annotations

import io
import os
import stat
import struct
import tarfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SRC = ROOT
OUT = ROOT / "dist" / "readbook-modern_1.0.4_all.deb"
STAGE = HERE / ".deb-stage"
PKG = "readbook-modern"
VERSION = "1.0.4"
PORT = 8765

# ---------------------------------------------------------------- 启动器
LAUNCHER = r'''#!/usr/bin/python3
# -*- coding: utf-8 -*-
"""ReadBook Modern — 使用系统 WebKitGTK 运行零依赖网页版。

不依赖 Chrome/Chromium。需要先安装：
  sudo apt install python3-gi gir1.2-webkit2-4.1     # Debian 12 / Ubuntu 22.04+
  sudo apt install python3-gi gir1.2-webkit2-4.0     # Debian 11 / Ubuntu 20.04

localStorage 依赖固定 origin，因此用 127.0.0.1 上的本地静态服务加载前端；
若端口被占用，可通过环境变量 READBOOK_PORT 指定其它端口。
"""
import http.server
import os
import sys
import threading

WEB_ROOT = "/opt/readbook-modern/web"
PORT = int(os.environ.get("READBOOK_PORT", "8765"))


def start_server():
    # functools.partial 不能当类基类（TypeError: first argument must be callable），
    # 改成正常子类，在 __init__ 里把 directory 传给父类。
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=WEB_ROOT, **kwargs)

        def log_message(self, *args):
            pass

    try:
        httpd = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), QuietHandler)
    except OSError as exc:
        sys.stderr.write(
            "无法绑定 127.0.0.1:%d（%s）。请设置 READBOOK_PORT 为其它端口。\n" % (PORT, exc)
        )
        raise SystemExit(1)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def main():
    try:
        import gi
    except ImportError:
        sys.stderr.write("缺少 python3-gi，请先安装：sudo apt install python3-gi\n")
        raise SystemExit(1)

    gi.require_version("Gtk", "3.0")
    try:
        gi.require_version("WebKit2", "4.1")
    except ValueError:
        gi.require_version("WebKit2", "4.0")

    from gi.repository import Gtk, WebKit2, GLib

    httpd = start_server()

    win = Gtk.Window(title="ReadBook Modern")
    win.set_default_size(1120, 780)
    win.set_position(Gtk.WindowPosition.CENTER)
    win.connect("destroy", Gtk.main_quit)

    webview = WebKit2.WebView()
    settings = webview.get_settings()
    settings.set_property("enable-javascript", True)
    settings.set_property("enable-webgl", False)
    # 可选设置，不同 WebKit2GTK 版本支持不一致，忽略失败
    for prop, val in (("enable-html5-local-storage", True),
                      ("enable-file-access-from-file-uris", True)):
        try:
            settings.set_property(prop, val)
        except (TypeError, GLib.Error):
            pass

    webview.load_uri("http://127.0.0.1:%d/index.html" % PORT)

    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    box.pack_start(webview, True, True, 0)
    win.add(box)
    win.show_all()

    Gtk.main()
    httpd.shutdown()


if __name__ == "__main__":
    main()
'''

CONTROL = f'''Package: {PKG}
Version: {VERSION}
Architecture: all
Maintainer: ReadBook Modern <readbook@example.invalid>
Section: utils
Priority: optional
Depends: python3, python3-gi, gir1.2-webkit2-4.1 | gir1.2-webkit2-4.0
Description: Modern Chinese text reader rebuilt from ReadBook 1.5
 ReadBook Modern is a zero-dependency web reader with typography
 correction, encoding-aware save-as, instant selection editing and
 mouse-position scrolling. This package runs it with the system
 WebKitGTK engine (no Chrome/Chromium required).
'''

DESKTOP = '''[Desktop Entry]
Type=Application
Version=1.0
Name=ReadBook Modern
GenericName=Text Reader
Comment=Modern Chinese text reader (WebKitGTK)
Exec=/opt/readbook-modern/bin/readbook-modern
Icon=readbook-modern
Terminal=false
Categories=Utility;Office;Viewer;
StartupNotify=true
'''

COPYRIGHT = '''Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/
Upstream-Name: ReadBook Modern
Source: https://github.com/example/readbook-modern

Files: *
Copyright: 2026 ReadBook Modern contributors
License: MIT
 Permission is hereby granted, free of charge, to any person obtaining a copy
 of this software and associated documentation files (the "Software"), to deal
 in the Software without restriction, including without limitation the rights
 to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 copies of the Software, and to permit persons to whom the Software is
 furnished to do so, subject to the following conditions:
 .
 The above copyright notice and this permission notice shall be included in
 all copies or substantial portions of the Software.
 .
 THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 THE SOFTWARE.
'''


def extract_icons(ico_path: Path, out_dir: Path):
    data = ico_path.read_bytes()
    count = struct.unpack_from("<H", data, 4)[0]
    icons = {}
    for i in range(count):
        w, h, _, _, _, _, size, off = struct.unpack_from("<BBBBHHII", data, 6 + 16 * i)
        w, h = w or 256, h or 256
        blob = data[off:off + size]
        if blob[:4] == b"\x89PNG":
            icons[(w, h)] = blob
    out_dir.mkdir(parents=True, exist_ok=True)
    for dim, folder in ((256, "256x256"), (48, "48x48")):
        blob = icons.get((dim, dim)) or icons.get(max(icons))
        if not blob:
            continue
        target = out_dir / folder / "apps"
        target.mkdir(parents=True, exist_ok=True)
        (target / f"{PKG}.png").write_bytes(blob)


def write_lf(path: Path, text: str):
    """Windows 上 write_text 会把 \n 转成 \r\n，Linux shebang 会因此失效。"""
    path.write_bytes(text.replace("\r\n", "\n").encode("utf-8"))


def build_stage():
    if STAGE.exists():
        import shutil
        shutil.rmtree(STAGE)
    root = STAGE
    # 全部程序文件放 /opt/readbook-modern；只有 desktop / 图标 / 文档按 FHS 放 /usr/share
    opt = root / "opt" / PKG
    bin_dir = opt / "bin"
    web = opt / "web"
    apps = root / "usr" / "share" / "applications"
    icons = root / "usr" / "share" / "icons" / "hicolor"
    doc = root / "usr" / "share" / "doc" / PKG
    for d in (bin_dir, web / "css", web / "js", apps, doc):
        d.mkdir(parents=True, exist_ok=True)

    # 启动器
    launcher = bin_dir / PKG
    write_lf(launcher, LAUNCHER)
    launcher.chmod(0o755)

    # 前端：只复制运行时需要的文件（排除 tests/tools/package.json）
    import shutil
    src_web = SRC / "web"
    shutil.copy2(src_web / "index.html", web / "index.html")
    shutil.copy2(src_web / "css" / "app.css", web / "css" / "app.css")
    for sub in ("core", "data", "ui"):
        src_sub = src_web / "js" / sub
        dst_sub = web / "js" / sub
        dst_sub.mkdir(parents=True, exist_ok=True)
        for f in sorted(src_sub.glob("*.js")):
            shutil.copy2(f, dst_sub / f.name)

    # desktop / copyright
    write_lf(apps / f"{PKG}.desktop", DESKTOP)
    write_lf(doc / "copyright", COPYRIGHT)

    # 图标
    extract_icons(SRC / "native" / "app.ico", icons)

    # control 文件目录（单独放，不进 data.tar）
    # 刻意不放任何 maintainer script：升级时 dpkg 会先跑旧脚本，
    # 旧包残留的坏脚本是之前 exit 2 的根源，没有脚本就彻底避开。
    ctrl = root / "DEBIAN"
    ctrl.mkdir(exist_ok=True)
    write_lf(ctrl / "control", CONTROL)


EXEC_NAMES = {"postinst", "postrm", "preinst", "prerm", PKG}


def add_file(tar: tarfile.TarFile, path: Path, arcname: str):
    info = tar.gettarinfo(str(path), arcname=arcname)
    info.uid = info.gid = 0
    info.uname = info.gname = "root"
    if path.is_file():
        # Windows 上 chmod 的可执行位不落盘，按文件名显式指定权限
        info.mode = 0o755 if arcname in EXEC_NAMES or path.name in EXEC_NAMES else 0o644
        with path.open("rb") as f:
            tar.addfile(info, f)
    else:
        info.type = tarfile.DIRTYPE
        info.mode = 0o755
        tar.addfile(info)


def make_tar_gz(files):
    buf = io.BytesIO()
    # dpkg-deb 不认识 PAX 的 pax_global_header（类型 'x'），必须显式用 GNU 格式
    with tarfile.open(fileobj=buf, mode="w:gz", format=tarfile.GNU_FORMAT) as tar:
        for path, arcname in files:
            add_file(tar, path, arcname)
    return buf.getvalue()


def ar_header(name: str, size: int, mode: int = 0o644) -> bytes:
    return (
        name.ljust(16).encode("ascii")
        + "0".ljust(12).encode("ascii")
        + "0".ljust(6).encode("ascii")
        + "0".ljust(6).encode("ascii")
        + format(mode, "o").ljust(8).encode("ascii")
        + str(size).ljust(10).encode("ascii")
        + b"`\n"
    )


def add_member(out, name: str, data: bytes):
    out.write(ar_header(name, len(data)))
    out.write(data)
    if len(data) % 2:
        out.write(b"\n")


def main():
    if not (SRC / "web" / "index.html").exists():
        raise SystemExit("找不到源码 web/index.html，请在源码包根目录运行本脚本")
    build_stage()
    ctrl_dir = STAGE / "DEBIAN"

    control_files = [(ctrl_dir / "control", "control")]
    data_files = []
    # data.tar 内容是 /opt/... 与 /usr/share/...，排除 DEBIAN
    for top in ("opt", "usr"):
        data_root = STAGE / top
        for path in sorted(data_root.rglob("*")):
            if path.is_file() or path.is_dir():
                data_files.append((path, path.relative_to(STAGE).as_posix()))

    control_tar = make_tar_gz(control_files)
    data_tar = make_tar_gz(data_files)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("wb") as out:
        out.write(b"!<arch>\n")
        add_member(out, "debian-binary", b"2.0\n")
        add_member(out, "control.tar.gz", control_tar)
        add_member(out, "data.tar.gz", data_tar)

    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")
    print(f"control.tar.gz={len(control_tar)}  data.tar.gz={len(data_tar)}  files={len(data_files)}")


if __name__ == "__main__":
    main()
