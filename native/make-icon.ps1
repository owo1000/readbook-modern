# 生成 app.ico（多尺寸，PNG 压缩条目）——纯 System.Drawing，无外部依赖
param([string]$OutFile = (Join-Path $PSScriptRoot "app.ico"))

Add-Type -AssemblyName System.Drawing

function New-IconPng([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

  # 圆角渐变底
  $pad = [Math]::Max(1, [int]($size * 0.04))
  $rect = New-Object System.Drawing.Rectangle($pad, $pad, ($size - 2 * $pad), ($size - 2 * $pad))
  $r = [Math]::Max(2, [int]($size * 0.22))
  $d2 = $r * 2
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc($rect.X, $rect.Y, $d2, $d2, 180, 90)
  $path.AddArc($rect.Right - $d2, $rect.Y, $d2, $d2, 270, 90)
  $path.AddArc($rect.Right - $d2, $rect.Bottom - $d2, $d2, $d2, 0, 90)
  $path.AddArc($rect.X, $rect.Bottom - $d2, $d2, $d2, 90, 90)
  $path.CloseFigure()

  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    [System.Drawing.Color]::FromArgb(255, 47, 111, 237),
    [System.Drawing.Color]::FromArgb(255, 122, 75, 255),
    40.0)
  $g.FillPath($brush, $path)

  # 中间一个"读"字
  $fontSize = [float]($size * 0.56)
  try {
    $font = New-Object System.Drawing.Font("Microsoft YaHei", $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  } catch {
    $font = New-Object System.Drawing.Font("SimHei", $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  }
  $fmt = New-Object System.Drawing.StringFormat
  $fmt.Alignment = [System.Drawing.StringAlignment]::Center
  $fmt.LineAlignment = [System.Drawing.StringAlignment]::Center
  $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $box = New-Object System.Drawing.RectangleF(0, [float]($size * -0.02), [float]$size, [float]$size)
  $g.DrawString("读", $font, $white, $box, $fmt)

  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $png = $ms.ToArray()
  $ms.Dispose(); $g.Dispose(); $bmp.Dispose(); $brush.Dispose(); $white.Dispose(); $font.Dispose(); $path.Dispose()
  return , $png
}

$sizes = @(16, 32, 48, 64, 128, 256)
$images = New-Object System.Collections.ArrayList
foreach ($s in $sizes) { [void]$images.Add((New-IconPng $s)) }

$out = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($out)
$bw.Write([UInt16]0)                  # reserved
$bw.Write([UInt16]1)                  # type = icon
$bw.Write([UInt16]$sizes.Count)

$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]
  $bytes = $images[$i]
  $dim = if ($s -ge 256) { 0 } else { $s }   # 0 表示 256
  $bw.Write([Byte]$dim)                       # width
  $bw.Write([Byte]$dim)                       # height
  $bw.Write([Byte]0)                          # palette
  $bw.Write([Byte]0)                          # reserved
  $bw.Write([UInt16]1)                        # planes
  $bw.Write([UInt16]32)                       # bit count
  $bw.Write([UInt32]$bytes.Length)
  $bw.Write([UInt32]$offset)
  $offset += $bytes.Length
}
foreach ($bytes in $images) { $bw.Write($bytes, 0, $bytes.Length) }
$bw.Flush()
[System.IO.File]::WriteAllBytes($OutFile, $out.ToArray())
$bw.Dispose(); $out.Dispose()

Write-Host ("[icon] " + $OutFile + "  " + [math]::Round((Get-Item $OutFile).Length / 1KB, 1) + " KB")
