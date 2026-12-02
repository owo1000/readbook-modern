# ============================================================================
#  build-windows.ps1 — Windows 平台构建入口（MSVC / Visual Studio 2022）
#
#  这是 native/build.ps1 的薄封装，参数原样透传：
#    powershell -ExecutionPolicy Bypass -File build-windows.ps1
#    powershell -ExecutionPolicy Bypass -File build-windows.ps1 -Clean
#    powershell -ExecutionPolicy Bypass -File build-windows.ps1 -WebView2Version 1.0.4258.31
#
#  需要：VS2022（Community/Professional/Enterprise 或 Build Tools）+“使用 C++ 的桌面开发”
#  产物：dist\ReadBookModern.exe（前端资源内嵌，单文件）
# ============================================================================
$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$impl = Join-Path $root 'native\build.ps1'

if (-not (Test-Path $impl)) {
  throw "找不到 $impl —— 请在完整源码目录中运行本脚本。"
}

Write-Host "[build-windows] 使用 MSVC 构建：$impl" -ForegroundColor Cyan
& $impl @args
if (-not $?) { exit 1 }
