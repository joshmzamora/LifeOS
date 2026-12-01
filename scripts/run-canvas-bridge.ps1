param([Parameter(Mandatory = $true)][string]$KeyFile)
$ErrorActionPreference = 'Stop'
$encrypted = (Get-Content -LiteralPath $KeyFile -Raw).Trim() | ConvertTo-SecureString
$credential = [System.Management.Automation.PSCredential]::new('lifeos', $encrypted)
try {
    $env:LIFEOS_WORKSPACE = $credential.GetNetworkCredential().Password
    $env:CANVAS_MCP_RENEW = 'hidden'
    & node (Join-Path $PSScriptRoot 'canvas-bridge.mjs')
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Remove-Item Env:LIFEOS_WORKSPACE -ErrorAction SilentlyContinue
    Remove-Item Env:CANVAS_MCP_RENEW -ErrorAction SilentlyContinue
}
