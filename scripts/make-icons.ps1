Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot "..\src\icons"
$sourcePath = Join-Path $PSScriptRoot "..\TabDrawer-icon.png"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$source = [System.Drawing.Image]::FromFile((Resolve-Path $sourcePath))

foreach ($size in @(128, 48, 32, 16)) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $gfx = [System.Drawing.Graphics]::FromImage($bmp)
  $gfx.Clear([System.Drawing.Color]::Transparent)
  $gfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $gfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $gfx.DrawImage($source, 0, 0, $size, $size)
  $gfx.Dispose()
  $path = Join-Path $outDir "icon-$size.png"
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

$source.Dispose()
Write-Output "icons written to $outDir from TabDrawer-icon.png"
