# ============================================================================
#  build.ps1 — 把 web/ 打包成一个单文件 ReadBookModern.exe（Win32 + WebView2）
#
#  用法：
#    powershell -ExecutionPolicy Bypass -File native\build.ps1
#    powershell -ExecutionPolicy Bypass -File native\build.ps1 -Clean
#
#  产物：dist\ReadBookModern.exe（单文件，前端资源全部内嵌）
#  依赖：VS2022 的 cl.exe / rc.exe、首次构建需要联网下载 WebView2 SDK
#
#  实现说明：编译在一个纯 ASCII 的临时目录里进行。
#  rc.exe 至今不能正确处理非 ASCII 路径（会直接 exit 17），而本仓库的路径可能含中文，
#  所以先把源码/资源/SDK 复制到 %PUBLIC%\ReadBookModernBuild 再编译，产物再拷回来。
# ============================================================================
param(
  [switch]$Clean,
  [string]$WebView2Version = "1.0.4258.31"
)

$ErrorActionPreference = "Stop"
$native = $PSScriptRoot
$root = Split-Path -Parent $native
$web = Join-Path $root "web"
$dist = Join-Path $root "dist"
$gen = Join-Path $native "gen"
$sdk = Join-Path $native ".sdk"

function Write-Step($msg) { Write-Host "[build] $msg" -ForegroundColor Cyan }

if ($Clean) {
  foreach ($p in @($gen, $dist, (Join-Path $native "obj"))) {
    if (Test-Path $p) { Remove-Item $p -Recurse -Force }
  }
}

# ---------------------------------------------------------------- 1. WebView2 SDK
$incDir = Join-Path $sdk "include"
$libDir = Join-Path $sdk "x64"
if (-not (Test-Path (Join-Path $incDir "WebView2.h"))) {
  Write-Step "下载 WebView2 SDK $WebView2Version ..."
  New-Item -ItemType Directory -Force -Path $sdk | Out-Null
  $nupkg = Join-Path $sdk "wv2.nupkg"
  $zip = Join-Path $sdk "wv2.zip"
  $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$WebView2Version/microsoft.web.webview2.$WebView2Version.nupkg"
  Invoke-WebRequest -Uri $url -OutFile $nupkg -UseBasicParsing
  Copy-Item $nupkg $zip -Force
  $pkg = Join-Path $sdk "pkg"
  if (Test-Path $pkg) { Remove-Item $pkg -Recurse -Force }
  Expand-Archive $zip -DestinationPath $pkg -Force
  New-Item -ItemType Directory -Force -Path $incDir, $libDir | Out-Null
  Copy-Item (Join-Path $pkg "build\native\include\*") $incDir -Force
  Copy-Item (Join-Path $pkg "build\native\x64\WebView2LoaderStatic.lib") $libDir -Force
  Remove-Item $nupkg, $zip -Force -ErrorAction SilentlyContinue
}
$wv2Lib = Join-Path $libDir "WebView2LoaderStatic.lib"
if (-not (Test-Path $wv2Lib)) { throw "WebView2 SDK 不完整：缺少 $wv2Lib" }

# ---------------------------------------------------------------- 2. 找 vcvars
$vcvars = $null

# 优先用 vswhere 动态定位：GitHub Actions runner 上的 VS 版本与安装路径会随
# 镜像更新变化（windows-latest 现在可能是 windows-2022 或 windows-2025），
# 硬编码列表容易漏掉实际路径。vswhere 是 VS 自带组件，能列出所有已安装实例。
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path $vswhere)) {
  $vswhere = "$env:ProgramFiles\Microsoft Visual Studio\Installer\vswhere.exe"
}
if (Test-Path $vswhere) {
  foreach ($inst in (& $vswhere -products * -property installationPath 2>$null)) {
    if (-not $inst) { continue }
    $candidate = Join-Path $inst 'VC\Auxiliary\Build\vcvars64.bat'
    if (Test-Path $candidate) { $vcvars = $candidate; break }
  }
}

# 兜底：vswhere 不可用或没找到时，退回传统安装路径列表
if (-not $vcvars) {
  foreach ($c in @(
      "D:\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat",
      "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat",
      "C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat",
      "C:\Program Files\Microsoft Visual Studio\2022\Enterprise\VC\Auxiliary\Build\vcvars64.bat",
      "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
    )) { if (Test-Path $c) { $vcvars = $c; break } }
}
if (-not $vcvars) { throw "找不到 vcvars64.bat（需要 Visual Studio 2022 或 Build Tools；已尝试 vswhere 与常见安装路径）" }

# ---------------------------------------------------------------- 3. ASCII 工作目录
$work = Join-Path $env:PUBLIC "ReadBookModernBuild"
if ($work -match '[^\x20-\x7E]') { throw "工作目录仍是非 ASCII：$work" }
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
New-Item -ItemType Directory -Force -Path $work | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $work "staging\web"), (Join-Path $work "staging\gen"), (Join-Path $work "staging\sdk") | Out-Null
Write-Step "工作目录 $work"

# ---------------------------------------------------------------- 4. 收集前端文件
if (-not (Test-Path (Join-Path $web "index.html"))) { throw "找不到 web\index.html" }
$files = @()
$files += Get-ChildItem -Path $web -File -Filter "index.html"
foreach ($sub in @("css", "js")) {
  $dir = Join-Path $web $sub
  if (Test-Path $dir) { $files += Get-ChildItem -Path $dir -Recurse -File }
}
$files = $files | Sort-Object FullName

$stage = Join-Path $work "staging"
$hash = New-Object System.Security.Cryptography.SHA256Managed
$allBytes = New-Object System.IO.MemoryStream
$listLines = New-Object System.Collections.Generic.List[string]
$rcLines = New-Object System.Collections.Generic.List[string]
$rcLines.Add("#pragma code_page(65001)")
$rcLines.Add("1 24 `"app.manifest`"")
if (Test-Path (Join-Path $native "app.ico")) { $rcLines.Add("1 ICON `"app.ico`"") }
$rcLines.Add("1 RCDATA `"gen/filelist.txt`"")
$rcLines.Add("2 RCDATA `"gen/buildmark.txt`"")

$id = 1000
foreach ($f in $files) {
  $rel = $f.FullName.Substring($web.Length + 1) -replace '\\', '/'
  $target = Join-Path (Join-Path $stage "web") ($rel -replace '/', '\')
  $targetDir = Split-Path -Parent $target
  New-Item -ItemType Directory -Force -Path $targetDir | Out-Null
  Copy-Item $f.FullName $target -Force
  $listLines.Add("$id`t$rel")
  # rc 的字符串字面量会解释反斜杠转义（\a=\b 会被吃掉），所以 rc 里统一用正斜杠
  $rcLines.Add("$id RCDATA `"web/$rel`"")
  $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
  $allBytes.Write($bytes, 0, $bytes.Length)
  $id++
}
$digest = [BitConverter]::ToString($hash.ComputeHash($allBytes.ToArray())).Replace("-", "").Substring(0, 16)
$allBytes.Dispose()

$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $stage "gen\filelist.txt"), ($listLines -join "`r`n") + "`r`n", $utf8)
[System.IO.File]::WriteAllText((Join-Path $stage "gen\buildmark.txt"), $digest, $utf8)

$rcLines.Add(@"

VS_VERSION_INFO VERSIONINFO
 FILEVERSION 1,0,0,0
 PRODUCTVERSION 1,0,0,0
 FILEFLAGSMASK 0x3fL
 FILEFLAGS 0x0L
 FILEOS 0x40004L
 FILETYPE 0x1L
 FILESUBTYPE 0x0L
BEGIN
    BLOCK "StringFileInfo"
    BEGIN
        BLOCK "080404b0"
        BEGIN
            VALUE "FileDescription", "ReadBook 现代版（WebView2 套壳）"
            VALUE "FileVersion", "1.0.0.0 ($digest)"
            VALUE "InternalName", "ReadBookModern"
            VALUE "OriginalFilename", "ReadBookModern.exe"
            VALUE "ProductName", "ReadBook 现代版"
            VALUE "ProductVersion", "1.0.0.0"
            VALUE "Comments", "Modernized rewrite of ReadBook 1.5; web assets embedded."
        END
    END
    BLOCK "VarFileInfo"
    BEGIN
        VALUE "Translation", 0x804, 1200
    END
END
"@)
[System.IO.File]::WriteAllText((Join-Path $stage "gen\resources.rc"), ($rcLines -join "`r`n") + "`r`n", $utf8)

Copy-Item (Join-Path $native "main.cpp") $stage -Force
Copy-Item (Join-Path $native "app.manifest") $stage -Force
if (Test-Path (Join-Path $native "app.ico")) { Copy-Item (Join-Path $native "app.ico") $stage -Force }
Copy-Item $incDir (Join-Path $stage "sdk\include") -Recurse -Force
Copy-Item $wv2Lib (Join-Path $stage "sdk") -Force
Write-Step ("前端文件 " + $files.Count + " 个，构建标记 " + $digest)

# ---------------------------------------------------------------- 5. 编译
$exePath = Join-Path $stage "ReadBookModern.exe"
$compile = @(
  "call `"$vcvars`" >nul",
  "cd /d `"$stage`"",
  "rc /nologo /c 65001 /fo resources.res gen\resources.rc",
  ("cl /nologo /O2 /MT /EHsc /W3 /utf-8 /GS- /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN " +
   "/I`"sdk\include`" main.cpp resources.res /Fe`"$exePath`" " +
   "/link /SUBSYSTEM:WINDOWS /MANIFEST:NO /OPT:REF /OPT:ICF `"sdk\WebView2LoaderStatic.lib`" " +
   "user32.lib gdi32.lib shell32.lib shlwapi.lib ole32.lib oleaut32.lib advapi32.lib comdlg32.lib uuid.lib")
) -join " && "

Write-Step "使用 $vcvars"
Write-Step "编译中 ..."
$out = cmd /c $compile 2>&1
$code = $LASTEXITCODE
$out | ForEach-Object { Write-Host $_ }
if ($code -ne 0) { throw "编译失败（exit=$code）" }
if (-not (Test-Path $exePath)) { throw "编译未产出 exe" }

New-Item -ItemType Directory -Force -Path $dist | Out-Null
$final = Join-Path $dist "ReadBookModern.exe"
Copy-Item $exePath $final -Force

$size = (Get-Item $final).Length
Write-Step ("完成：" + $final + "  " + [math]::Round($size / 1KB) + " KB")
Write-Host ""
Write-Host "运行：" -NoNewline
Write-Host ("  " + $final) -ForegroundColor Green
Write-Host "数据：" -NoNewline
Write-Host "  %LOCALAPPDATA%\ReadBookModern\{app,profile,window.ini}" -ForegroundColor DarkGray
if (-not $Clean) {
  Write-Host ("中间产物保留在 " + $work + "（诊断用；可加 -Clean 清理）") -ForegroundColor DarkGray
} else {
  Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
