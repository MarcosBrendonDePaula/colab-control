# Instalador do Colab Control para Windows (PowerShell 5.1+).
#   irm https://raw.githubusercontent.com/MarcosBrendonDePaula/colab-control/main/install.ps1 | iex
# ou, dentro do repositório clonado:  powershell -ExecutionPolicy Bypass -File install.ps1
# O que faz: confere Git for Windows (bash), baixa o colab-cli pronto (sem precisar de Python) e o Colab Control e copia a skill para ~/.claude/skills/colab.
$ErrorActionPreference = 'Stop'
$Repo = 'MarcosBrendonDePaula/colab-control'
$Branch = if ($env:COLAB_CONTROL_BRANCH) { $env:COLAB_CONTROL_BRANCH } else { 'main' }
$SkillsDir = if ($env:CLAUDE_SKILLS_DIR) { $env:CLAUDE_SKILLS_DIR } else { Join-Path $HOME '.claude\skills' }
$Dest = Join-Path $SkillsDir 'colab'
function Say($m) { Write-Host "==> $m" -ForegroundColor Yellow }
function Ok($m) { Write-Host " v  $m" -ForegroundColor Green }
function Warn($m) { Write-Host " !  $m" -ForegroundColor Red }
# Programas nativos escrevem progresso no stderr; no PowerShell 5.1, com 'Stop', isso pode abortar o script.
# Aqui só o código de saída ($LASTEXITCODE) decide se deu certo.
function Invoke-Native([scriptblock]$Cmd) {
  $ErrorActionPreference = 'Continue'
  $global:LASTEXITCODE = 0
  & $Cmd 2>&1 | ForEach-Object { "$_" }
}
# O Windows traz um python.exe em WindowsApps que só abre a Microsoft Store: vale apenas o que de fato executa.
function Find-Python {
  foreach ($c in @(Get-Command python, py -CommandType Application -All -ErrorAction SilentlyContinue)) {
    $out = Invoke-Native { & $c.Source -c "print('py-ok')" }
    if ($LASTEXITCODE -eq 0 -and $out -contains 'py-ok') { return $c.Source }
  }
}

# para o app e o servidor que rodam de $Bin (senão a versão antiga segue no ar) e diz o que parou; o app vai primeiro
function Stop-ColabControl($Bin) {
  $p = @(Get-Process colab-control, colab-control-server -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Bin\*" } | Sort-Object ProcessName)
  $nomes = @($p | ForEach-Object { $_.ProcessName } | Sort-Object -Unique)   # depois de parar, o processo não tem mais nome
  $p | Stop-Process -Force -ErrorAction SilentlyContinue
  $p | Wait-Process -Timeout 10 -ErrorAction SilentlyContinue
  $nomes
}

# `colab` embutido: uma pasta por versão (nunca sobrescreve um colab.exe em uso); `current` diz qual usar
function Install-ColabCli($Archive, $UserHome) {
  $root = Join-Path $UserHome '.colab-control\colab-cli'; New-Item -ItemType Directory -Force $root | Out-Null
  $new = Join-Path $root ('.novo-' + [guid]::NewGuid()); New-Item -ItemType Directory -Force $new | Out-Null
  try {
    Invoke-Native { & "$env:SystemRoot\System32\tar.exe" -xzf $Archive -C $new } | Out-Null
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path (Join-Path $new 'colab.exe'))) { throw 'pacote do colab inválido' }
    $v = (Get-Content (Join-Path $new 'VERSION') -TotalCount 1).Trim()
    if ($v -notmatch '^\w[\w.+-]*$') { throw 'pacote do colab inválido' }
    $dst = Join-Path $root $v
    if (-not (Test-Path (Join-Path $dst 'colab.exe'))) { if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }; Move-Item $new $dst }
    [IO.File]::WriteAllText((Join-Path $root 'current'), "$v`n")
    # `colab.cmd`: comando que sempre chama a versão atual (inclusive depois da atualização automática)
    $bin = Join-Path $UserHome '.colab-control\bin'; New-Item -ItemType Directory -Force $bin | Out-Null
    Set-Content -Encoding ASCII (Join-Path $bin 'colab.cmd') '@echo off', 'set /p V=<"%~dp0..\colab-cli\current"', '"%~dp0..\colab-cli\%V%\colab.exe" %*'
  }
  finally { if (Test-Path $new) { Remove-Item -Recurse -Force $new } }
}

# 1) fonte
$Src = $null
if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot 'skill\SKILL.md'))) { $Src = $PSScriptRoot }
else {
  Say "Baixando $Repo@$Branch"
  $tmp = Join-Path $env:TEMP ("colab-control-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Force $tmp | Out-Null
  $zip = Join-Path $tmp 'src.zip'
  Invoke-WebRequest "https://github.com/$Repo/archive/refs/heads/$Branch.zip" -OutFile $zip -UseBasicParsing
  Expand-Archive $zip -DestinationPath $tmp -Force
  $Src = (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName
}

# 2) Git for Windows (os scripts da skill rodam no bash do Git)
$gitBash = @("$env:ProgramFiles\Git\bin\bash.exe", "${env:ProgramFiles(x86)}\Git\bin\bash.exe", "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe") | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if ($gitBash) { Ok "Git Bash encontrado ($gitBash)" }
else {
  Warn 'Git for Windows não encontrado (é ele que fornece o bash usado pelos scripts).'
  if (Get-Command winget -ErrorAction SilentlyContinue) { Say 'Instalando com winget'; Invoke-Native { winget install --id Git.Git -e --source winget --accept-package-agreements } | Out-Host
    if ($LASTEXITCODE -ne 0) { Warn "winget terminou com código $LASTEXITCODE; se o Git não foi instalado, baixe em https://git-scm.com/download/win" } }
  else { Warn 'Instale em https://git-scm.com/download/win e rode este instalador de novo.'; exit 1 }
}

# 3) google-colab-cli: primeiro o pacote pronto da release (não precisa de Python); sem ele, instala pelo Python
$cliOk = $false
try {
  $pkg = Join-Path $env:TEMP ("colab-cli-" + [guid]::NewGuid() + ".tar.gz")
  Invoke-WebRequest "https://github.com/$Repo/releases/latest/download/colab-cli-windows-x64.tar.gz" -OutFile $pkg -UseBasicParsing
  Install-ColabCli $pkg $HOME; Remove-Item $pkg -Force; $cliOk = $true; Ok 'colab-cli baixado (não precisa de Python)'
  $cliBin = Join-Path $HOME '.colab-control\bin'
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ($userPath -notlike "*$cliBin*") { [Environment]::SetEnvironmentVariable('Path', "$userPath;$cliBin", 'User'); Ok "adicionado ao PATH: $cliBin" }
}
catch { Warn "sem colab-cli pronto nesta release: $($_.Exception.Message)" }
if (-not $cliOk) {
$py = Find-Python
$scripts = if ($py) { Invoke-Native { & $py -c "import sysconfig;print(sysconfig.get_path('scripts','nt_user'))" } | Select-Object -Last 1 } else { '' }
$colabUser = if ($scripts) { Join-Path $scripts 'colab.exe' } else { '' }
if ((Get-Command colab -ErrorAction SilentlyContinue) -or ($colabUser -and (Test-Path $colabUser))) { Ok 'colab-cli já instalado' }
else {
  if (Get-Command uv -ErrorAction SilentlyContinue) { Say 'Instalando google-colab-cli (uv)'; Invoke-Native { uv tool install google-colab-cli } | Out-Host
    if ($LASTEXITCODE -ne 0) { Warn "uv falhou (código $LASTEXITCODE)"; exit 1 } }
  elseif ($py) {
    Say 'Instalando google-colab-cli (pip --user)'
    Invoke-Native { & $py -m pip install --user --upgrade google-colab-cli } | Out-Host
    if ($LASTEXITCODE -ne 0) { Warn "pip falhou (código $LASTEXITCODE)"; exit 1 }
    # coloca a pasta Scripts do usuário no PATH
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    if ($userPath -notlike "*$scripts*") { [Environment]::SetEnvironmentVariable('Path', "$userPath;$scripts", 'User'); Ok "adicionado ao PATH: $scripts" }
  }
  else { Warn 'Python 3.10+ não encontrado. Instale (winget install Python.Python.3.13) e rode de novo.'; exit 1 }
  Ok 'colab-cli instalado'
}
}

# 4) Bun
if ((Get-Command bun -ErrorAction SilentlyContinue) -or (Test-Path "$HOME\.bun\bin\bun.exe")) { Ok 'Bun já instalado' }
else { Say 'Instalando Bun (https://bun.sh)'; Invoke-Native { Invoke-RestMethod https://bun.sh/install.ps1 | Invoke-Expression } | Out-Host
  if (Test-Path "$HOME\.bun\bin\bun.exe") { Ok 'Bun instalado' } else { Warn 'Bun não foi instalado; veja https://bun.sh'; exit 1 } }

# 5) skill
Say "Copiando a skill para $Dest"
# backup por CÓPIA e instalação por cima (a pasta pode estar em uso por outro agente e não pode ser renomeada)
if (Test-Path $Dest) { $bk = Join-Path $HOME ".colab-control\backups\colab-$(Get-Date -Format yyyyMMddHHmmss)"; New-Item -ItemType Directory -Force (Split-Path $bk) | Out-Null; Copy-Item -Recurse $Dest $bk; Warn "versão anterior copiada para $bk" }
New-Item -ItemType Directory -Force $Dest | Out-Null
Copy-Item -Recurse -Force (Join-Path $Src 'skill\*') $Dest
Ok 'skill instalada'

# 6) executáveis do Colab Control (API + interface) da última release
$Bin = Join-Path $HOME '.colab-control\bin'; New-Item -ItemType Directory -Force $Bin | Out-Null
# baixa tudo antes de parar qualquer coisa: sem rede, o que está rodando continua
$novos = @()
foreach ($a in 'colab-control-server', 'colab-control') {
  try {
    Invoke-WebRequest "https://github.com/$Repo/releases/latest/download/$a-windows-x64.exe" -OutFile (Join-Path $Bin "$a.exe.tmp") -UseBasicParsing
    $novos += $a
  }
  catch { Warn "$a sem release ainda (a skill usa bun + server.ts)" }
}
$parados = @()
if ($novos) { $parados = @(Stop-ColabControl $Bin) }
foreach ($a in $novos) {
  try {
    $dst = Join-Path $Bin "$a.exe"
    Remove-Item "$dst.old" -Force -ErrorAction SilentlyContinue
    if (Test-Path $dst) { Rename-Item $dst "$a.exe.old" }
    Rename-Item "$dst.tmp" "$a.exe"; Ok "$a baixado"
  }
  catch { Warn "não consegui trocar $a.exe: $($_.Exception.Message)" }
}
# atalho no Menu Iniciar para o app
$app = Join-Path $Bin 'colab-control.exe'
if (Test-Path $app) {
  $lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Colab Control.lnk'
  $sc = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk); $sc.TargetPath = $app; $sc.Save(); Ok 'atalho "Colab Control" no Menu Iniciar'
}

# 7) iniciar junto com o Windows, sem janela ($env:COLAB_AUTOSTART='0' para não ativar)
$srv = Join-Path $Bin 'colab-control-server.exe'
if ($env:COLAB_AUTOSTART -ne '0' -and (Test-Path $srv)) {
  $vbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'Colab Control.vbs'
  # app na bandeja (ele sobe o servidor); sem o app, só o servidor
  $appExe = Join-Path $Bin 'colab-control.exe'
  $target, $arg = if (Test-Path $appExe) { $appExe, '--tray' } else { $srv, '8098' }
  # Unicode (UTF-16): em ASCII, um nome de usuário com acento corromperia o caminho
  Set-Content -Encoding Unicode $vbs ('CreateObject("WScript.Shell").Run """{0}"" {1}", 0, False' -f $target, $arg)
  Invoke-Native { cscript //nologo $vbs } | Out-Host
  if ($LASTEXITCODE -ne 0) {
    Warn "Não consegui validar o início automático (código $LASTEXITCODE)."
    Remove-Item -LiteralPath $vbs -Force -ErrorAction SilentlyContinue
    exit 1
  }
  Ok 'Colab Control inicia com o Windows (desativar: apague "Colab Control.vbs" da pasta Inicializar)'
}
# sem início automático, quem estava rodando volta a rodar
elseif ($parados -contains 'colab-control') { Start-Process (Join-Path $Bin 'colab-control.exe') '--tray' }
elseif ($parados) { Start-Process $srv '8098' -WindowStyle Hidden }
if ($parados) { Ok 'Colab Control reiniciado com a versão nova' }

Write-Host @"

Pronto! Próximos passos (abra um terminal NOVO para pegar o PATH):
  1. Faça login uma vez:   colab new        (abre uma URL; aprove e cole o código; depois: colab stop)
  2. Abra o painel:        & "$gitBash" "$Dest\scripts\colab-ensure-monitor.sh"   ->  http://127.0.0.1:8098
  3. No Claude Code, peça: "roda minha suíte de testes numa máquina do Colab" - a skill 'colab' cuida do resto.

Desinstalar: Remove-Item -Recurse "$Dest", "$HOME\.colab-monitor"
"@
