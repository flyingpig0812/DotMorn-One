param([Parameter(Mandatory)][int]$AppId,[int]$Seconds=4,[switch]$Idle,[switch]$WarmUp)
$ErrorActionPreference='Stop'
function Measure-AppTree {
  $items=Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,Name,CreationDate,PrivatePageCount,WorkingSetSize,UserModeTime,KernelModeTime
  $targets=New-Object 'System.Collections.Generic.HashSet[int]'
  [void]$targets.Add($AppId)
  do {
    $more=$false
    foreach ($item in $items) {
      if ($targets.Contains($item.ParentProcessId) -and $targets.Add($item.ProcessId)) { $more=$true }
    }
  } while ($more)
  $tree=@($items|Where-Object {$targets.Contains($_.ProcessId)})
  if ($tree.Count -lt 2) {throw 'Application tree missing'}
  $ws=[double]0;$privateBytes=[double]0;$ticks=[double]0
  foreach ($item in $tree) {
    $ws+=$item.WorkingSetSize
    $privateBytes+=$item.PrivatePageCount
    $ticks+=$item.KernelModeTime+$item.UserModeTime
  }
  [pscustomobject]@{
    processes=$tree.Count
    workingSetMiB=[math]::Round($ws/1MB,2)
    privateMiB=[math]::Round($privateBytes/1MB,2)
    ticks=$ticks
    stamp=[DateTime]::UtcNow.Ticks
  }
}
if ($Idle) {
  # Only compare-windows.mjs can request a normal close of its own sibling
  # process. A PID passed to the ordinary CPU sampler is always read-only.
  $owner=(Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$PID").ParentProcessId
  $launcher=Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$owner" -Property Name,CommandLine
  if ($launcher.Name -ne 'node.exe' -or $launcher.CommandLine -notmatch 'compare-windows\.mjs(?:"|\s|$)') {
    throw 'Idle mode is only available through compare-windows.mjs'
  }
  $process=Get-Process -Id $AppId
  [void]$process.Handle
  $record=Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$AppId"
  if ($process.HasExited -or !$owner -or $owner -ne $record.ParentProcessId -or $AppId -eq $PID) {
    throw 'Expected a test application launched by the benchmark'
  }
  $started=$process.StartTime.ToUniversalTime()
  $memory=@()
  $ages=if($WarmUp){3}else{8,30,60}
  foreach($age in $ages) {
    $remaining=$age*1000-([DateTime]::UtcNow-$started).TotalMilliseconds
    if ($remaining -gt 0) { Start-Sleep -Milliseconds ([int]$remaining) }
    $process.Refresh()
    if ($process.HasExited -or $process.MainWindowHandle -eq [IntPtr]::Zero) { throw 'Test window missing' }
    $point=Measure-AppTree
    $elapsed=[math]::Round(([DateTime]::UtcNow-$started).TotalMilliseconds)
    if ([math]::Abs($elapsed-1000*$age) -gt 2000) { throw 'Idle sampling outside the requested interval' }
    $memory+=[pscustomobject]@{
      sec=$age
      actualMs=$elapsed
      processes=$point.processes
      privateMiB=$point.privateMiB
      workingSetMiB=$point.workingSetMiB
    }
  }
  if (!$process.CloseMainWindow() -or !$process.WaitForExit(9000) -or $process.ExitCode -ne 0) {
    throw 'Test application did not close normally'
  }
  ConvertTo-Json -InputObject $memory -Compress
  return
}
$a=Measure-AppTree
Start-Sleep -Seconds $Seconds
$b=Measure-AppTree
$cpu=($b.ticks-$a.ticks)*100/($b.stamp-$a.stamp)
[pscustomobject]@{
  processes=$b.processes
  privateMiB=$b.privateMiB
  workingSetMiB=$b.workingSetMiB
  cpuSingle=[math]::Round($cpu,3)
  cpuTotal=[math]::Round($cpu/[Environment]::ProcessorCount,3)
  cpuStable=$a.processes -eq $b.processes -and $cpu -ge 0
  cores=[Environment]::ProcessorCount
} | ConvertTo-Json -Compress
