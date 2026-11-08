# Builds android/dist/JobSearch.apk without Gradle, using the Android SDK's own tools.
#   powershell -ExecutionPolicy Bypass -File android\build.ps1 -Url https://<your-pc>.<tailnet>.ts.net/ [-Version 1.0.0]
# The signing key is created once in android\keystore\ (never committed) and reused, so updates install over the old app.
param([Parameter(Mandatory = $true)][string]$Url, [string]$Version = '1.0.0', [int]$Code = 1)
$ErrorActionPreference = 'Continue'  # native tools print progress on stderr; each step checks its exit code instead
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
$bt = (Get-ChildItem "$sdk\build-tools" -Directory | Sort-Object { [version]($_.Name -replace '[^\d.].*$', '') } | Select-Object -Last 1).FullName
$plat = (Get-ChildItem "$sdk\platforms" -Directory | Where-Object { Test-Path "$($_.FullName)\android.jar" } | Sort-Object { [int]($_.Name -replace '\D', '') } | Select-Object -Last 1).FullName
$jar = "$plat\android.jar"; $jdk = 'C:\Program Files\Android\Android Studio\jbr\bin'
if (-not (Test-Path "$jdk\javac.exe")) { throw "No JDK found at $jdk" }
$b = "$here\build"; if (Test-Path $b) { Remove-Item -Recurse -Force $b }; New-Item -ItemType Directory -Force "$b\classes", "$b\dex", "$here\dist" | Out-Null
Write-Host "build-tools: $(Split-Path $bt -Leaf) | platform: $(Split-Path $plat -Leaf)"

# 1. resources (launcher icons)
& "$bt\aapt2.exe" compile --dir "$here\res" -o "$b\res.zip"; if ($LASTEXITCODE) { throw 'aapt2 compile failed' }
& "$bt\aapt2.exe" link -o "$b\base.apk" -I $jar --manifest "$here\AndroidManifest.xml" "$b\res.zip" --min-sdk-version 26 --target-sdk-version 35 --version-code $Code --version-name $Version; if ($LASTEXITCODE) { throw 'aapt2 link failed' }

# 2. code, with the PC address baked in as the default
$src = Get-Content "$here\src\com\jobsearch\dashboard\MainActivity.java" -Raw
$gen = "$b\src\com\jobsearch\dashboard"; New-Item -ItemType Directory -Force $gen | Out-Null
[IO.File]::WriteAllText("$gen\MainActivity.java", $src.Replace('__DEFAULT_URL__', $Url), (New-Object Text.UTF8Encoding $false))
& "$jdk\javac.exe" -source 8 -target 8 -bootclasspath $jar -Xlint:-options -d "$b\classes" "$gen\MainActivity.java"; if ($LASTEXITCODE) { throw 'javac failed' }
$classes = Get-ChildItem "$b\classes" -Recurse -Filter *.class | ForEach-Object FullName
& "$bt\d8.bat" --release --min-api 26 --lib $jar --output "$b\dex" @classes; if ($LASTEXITCODE) { throw 'd8 failed' }

# 3. put classes.dex in the apk, align, sign
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open("$b\base.apk", 'Update'); [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$b\dex\classes.dex", 'classes.dex'); $zip.Dispose()
& "$bt\zipalign.exe" -f -p 4 "$b\base.apk" "$b\aligned.apk"; if ($LASTEXITCODE) { throw 'zipalign failed' }
$ks = "$here\keystore"; New-Item -ItemType Directory -Force $ks | Out-Null
if (-not (Test-Path "$ks\release.jks")) {
  $pw = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ }); Set-Content "$ks\password.txt" $pw -NoNewline
  & "$jdk\keytool.exe" -genkeypair -keystore "$ks\release.jks" -alias jobsearch -keyalg RSA -keysize 2048 -validity 10000 -storepass $pw -keypass $pw -dname 'CN=Job Search Dashboard' 2>&1 | Out-Null; if ($LASTEXITCODE) { throw 'keytool failed' }
}
$pw = (Get-Content "$ks\password.txt" -Raw).Trim()
& "$bt\apksigner.bat" sign --ks "$ks\release.jks" --ks-key-alias jobsearch --ks-pass "pass:$pw" --key-pass "pass:$pw" --out "$here\dist\JobSearch.apk" "$b\aligned.apk"; if ($LASTEXITCODE) { throw 'apksigner failed' }
& "$bt\apksigner.bat" verify "$here\dist\JobSearch.apk"; if ($LASTEXITCODE) { throw 'signature check failed' }
Write-Host ("built android\dist\JobSearch.apk  ({0:N0} KB)" -f ((Get-Item "$here\dist\JobSearch.apk").Length / 1KB))
