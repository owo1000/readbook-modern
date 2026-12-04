#!/usr/bin/env bash
# ============================================================================
#  build-linux.sh — 在 Debian 系 Linux 上交叉编译 ReadBookModern.exe
#
#  用法：
#    bash build-linux.sh
#    bash build-linux.sh --clean
#    WV2_VERSION=1.0.4258.31 bash build-linux.sh
#
#  安装依赖（约 450 MB 安装后占用）：
#    sudo apt update
#    sudo apt install -y g++-mingw-w64-x86-64-posix \
#                        binutils-mingw-w64-x86-64 \
#                        mingw-w64-x86-64-dev \
#                        curl unzip ca-certificates
#
#  产物：dist/ReadBookModern.exe
#    前端资源与 WebView2Loader.dll 都作为 RCDATA 内嵌，仍是单个 exe。
#    运行时由 main.cpp 把 DLL 解包到 %LOCALAPPDATA%\ReadBookModern\app 并动态加载。
#
#  注意：交叉编译走 MinGW-w64，因此 main.cpp 使用 RB_USE_WEBVIEW2_LOADER_DLL
#        分支（不链接 MSVC 的 WebView2LoaderStatic.lib）。
#
#  修复记录（2026-11-30）：
#    官方 WebView2 NuGet 包并不包含 EventToken.h（它在 MSVC 下由 Windows SDK
#    提供）；MinGW-w64 通常也没有该文件或只有小写 eventtoken.h，导致
#    WebView2.h:2120 报 "fatal error: EventToken.h: No such file or directory"。
#    下面新增第 1.5 节，生成一份 ABI 兼容的 EventToken.h 垫片。
# ============================================================================
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WEB="$ROOT/web"
NATIVE="$ROOT/native"
DIST="$ROOT/dist"
SDK="$NATIVE/.sdk"
CXX="${CXX:-x86_64-w64-mingw32-g++}"
WINDRES="${WINDRES:-x86_64-w64-mingw32-windres}"
WV2_VERSION="${WV2_VERSION:-1.0.4258.31}"
CLEAN=0
if [ "${1:-}" = "--clean" ]; then CLEAN=1; fi

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    cat >&2 <<EOF
错误：找不到 $1。

Debian/Ubuntu 请先安装交叉编译工具链（约 450 MB）：
  sudo apt update
  sudo apt install -y g++-mingw-w64-x86-64-posix binutils-mingw-w64-x86-64 \\
                      mingw-w64-x86-64-dev curl unzip ca-certificates
EOF
    exit 1
  fi
}

need "$CXX"
need "$WINDRES"
need curl
need unzip
need sha256sum

if [ ! -f "$WEB/index.html" ] || [ ! -f "$NATIVE/main.cpp" ]; then
  echo "错误：源码不完整，请在完整仓库根目录运行本脚本。" >&2
  exit 1
fi

# ---------------------------------------------------------------- 1. WebView2 SDK
if [ ! -f "$SDK/include/WebView2.h" ] || [ ! -f "$SDK/x64/WebView2Loader.dll" ]; then
  echo "[linux] 下载 WebView2 SDK $WV2_VERSION ..."
  PKGTMP="$(mktemp -d)"
  trap 'rm -rf "$PKGTMP"' EXIT
  curl -fsSL \
    "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$WV2_VERSION/microsoft.web.webview2.$WV2_VERSION.nupkg" \
    -o "$PKGTMP/wv2.nupkg"
  unzip -q -o "$PKGTMP/wv2.nupkg" -d "$PKGTMP/pkg"
  mkdir -p "$SDK/include" "$SDK/x64"
  cp -rf "$PKGTMP"/pkg/build/native/include/* "$SDK/include/"
  cp -f "$PKGTMP/pkg/build/native/x64/WebView2Loader.dll" "$SDK/x64/"
  rm -rf "$PKGTMP"
  trap - EXIT
fi
[ -f "$SDK/x64/WebView2Loader.dll" ] || { echo "错误：WebView2Loader.dll 缺失" >&2; exit 1; }

# ---------------------------------------------------------------- 1.5 EventToken.h 兼容垫片
# WebView2.h 里有 #include "EventToken.h"。MSVC 下该文件来自 Windows SDK，
# 官方 NuGet 包不带它；MinGW-w64 要么没有，要么叫小写 eventtoken.h
# （Linux 大小写敏感，照样找不到）。每次构建都无条件生成，避免旧缓存缺文件。
# EventRegistrationToken 在 ABI 上就是一个 64 位 cookie，定义与 Windows SDK 一致。
cat > "$SDK/include/EventToken.h" <<'EVENTTOKEN_EOF'
/* MinGW-w64 compatibility shim for WebView2.h (#include "EventToken.h").
 * The official WebView2 NuGet package does not ship this header; on MSVC
 * builds it comes from the Windows SDK. Layout matches the SDK exactly:
 *   typedef struct EventRegistrationToken { INT64 value; } EventRegistrationToken;
 */
#ifndef RB_EVENTTOKEN_SHIM_H
#define RB_EVENTTOKEN_SHIM_H

/* 若工具链已经提供了 eventtoken.h，就不要重复定义。 */
#if !defined(__eventtoken_h__)
#define __eventtoken_h__

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct EventRegistrationToken {
    int64_t value;
} EventRegistrationToken;

#ifdef __cplusplus
}
#endif

#endif /* !__eventtoken_h__ */
#endif /* RB_EVENTTOKEN_SHIM_H */
EVENTTOKEN_EOF

# ---------------------------------------------------------------- 2. 临时构建目录
# 放在 /tmp 可避开中文/空格路径；windres 与 g++ 都只吃 ASCII 路径最稳妥。
BUILD="$(mktemp -d /tmp/readbook-modern-build.XXXXXX)"
if [ "$CLEAN" -eq 1 ]; then
  trap 'rm -rf "$BUILD"' EXIT
else
  echo "[linux] 中间产物保留在 $BUILD（用 --clean 可自动清理）"
fi
STAGE="$BUILD/staging"
mkdir -p "$STAGE/web" "$STAGE/gen" "$STAGE/sdk/include"

# ---------------------------------------------------------------- 3. 收集前端资源
mapfile -t FILES < <(
  {
    printf '%s\n' "$WEB/index.html"
    if [ -d "$WEB/css" ]; then find "$WEB/css" -type f; fi
    if [ -d "$WEB/js" ]; then find "$WEB/js" -type f; fi
  } | LC_ALL=C sort
)

: > "$STAGE/gen/all.bin"
: > "$STAGE/gen/filelist.txt"
: > "$STAGE/gen/rcfiles.txt"

id=1000
for src in "${FILES[@]}"; do
  rel="${src#"$WEB"/}"
  rel="${rel//\\//}"
  mkdir -p "$STAGE/web/$(dirname "$rel")"
  cp -f "$src" "$STAGE/web/$rel"
  printf '%d\t%s\n' "$id" "$rel" >> "$STAGE/gen/filelist.txt"
  printf '%d RCDATA "web/%s"\n' "$id" "$rel" >> "$STAGE/gen/rcfiles.txt"
  cat "$src" >> "$STAGE/gen/all.bin"
  id=$((id + 1))
done
DIGEST="$(sha256sum "$STAGE/gen/all.bin" | cut -c1-16)"
printf '%s' "$DIGEST" > "$STAGE/gen/buildmark.txt"
echo "[linux] 前端文件 ${#FILES[@]} 个，构建标记 $DIGEST"

# ---------------------------------------------------------------- 4. 生成资源脚本
cp -f "$NATIVE/main.cpp" "$NATIVE/wrl_compat.h" "$NATIVE/app.manifest" "$STAGE/"
if [ -f "$NATIVE/app.ico" ]; then cp -f "$NATIVE/app.ico" "$STAGE/"; fi
cp -rf "$SDK/include/"* "$STAGE/sdk/include/"
cp -f "$SDK/x64/WebView2Loader.dll" "$STAGE/web/WebView2Loader.dll"

{
  printf '1 24 "app.manifest"\n'
  if [ -f "$NATIVE/app.ico" ]; then printf '1 ICON "app.ico"\n'; fi
  printf '1 RCDATA "gen/filelist.txt"\n'
  printf '2 RCDATA "gen/buildmark.txt"\n'
  printf '3 RCDATA "web/WebView2Loader.dll"\n'
  cat "$STAGE/gen/rcfiles.txt"
  cat <<'EOF'

VS_VERSION_INFO VERSIONINFO
 FILEVERSION 1,0,0,0
 PRODUCTVERSION 1,0,0,0
 FILEFLAGSMASK 0x3fL
 FILEOS 0x40004L
 FILETYPE 0x1L
 FILESUBTYPE 0x0L
BEGIN
    BLOCK "StringFileInfo"
    BEGIN
        BLOCK "080404b0"
        BEGIN
            VALUE "FileDescription", "ReadBook Modern (WebView2 host)"
            VALUE "FileVersion", "1.0.0.0"
            VALUE "InternalName", "ReadBookModern"
            VALUE "OriginalFilename", "ReadBookModern.exe"
            VALUE "ProductName", "ReadBook Modern"
            VALUE "ProductVersion", "1.0.0.0"
        END
    END
    BLOCK "VarFileInfo"
    BEGIN
        VALUE "Translation", 0x804, 1200
    END
END
EOF
} > "$STAGE/gen/resources.rc"

( cd "$STAGE" && "$WINDRES" -O coff -i gen/resources.rc -o resources.res )

# ---------------------------------------------------------------- 5. 编译链接
mkdir -p "$DIST"
EXE="$DIST/ReadBookModern.exe"
echo "[linux] 交叉编译中 ..."
# 只加 -static-libgcc -static-libstdc++ 不够，libwinpthread 仍会动态依赖，
# Windows 上会报“找不到 libwinpthread-1.dll”。这里用 -static 全静态链接。
(
  cd "$STAGE"
  "$CXX" \
    -municode -mwindows -std=c++17 -O2 -s \
    -fexceptions -finput-charset=UTF-8 -fexec-charset=UTF-8 \
    -DUNICODE -D_UNICODE -DWIN32_LEAN_AND_MEAN \
    -DRB_USE_WEBVIEW2_LOADER_DLL \
    -I"$STAGE/sdk/include" \
    main.cpp resources.res -o "$EXE" \
    -static \
    -luser32 -lgdi32 -lshell32 -lshlwapi \
    -lole32 -loleaut32 -luuid -lcomdlg32 -ladvapi32
)

echo "[linux] 完成：$EXE  ($(du -h "$EXE" | cut -f1))"
echo "[linux] 运行：把 exe 拷到 Windows 10/11 即可，WebView2 Runtime 需已安装。"
