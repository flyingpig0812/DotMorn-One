# This invokes an installed COM class, never a production workstation.
param([Parameter(Mandatory)][guid]$Id)
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:DOTMORN_JOB_HOST -ne 'github-hosted' -or
    $env:RUNNER_OS -ne 'Windows' -or !$env:RUNNER_TEMP -or !$IsWindows -or $env:DOTMORN_PROFILE) {
  throw 'Notification activation requires a disposable GitHub-hosted Windows runner.'
}
$clsid='{DF1F1ED8-1763-4730-9F08-43582F107A76}'
$exe=Join-Path $env:LOCALAPPDATA 'DotMorn One Preview\dotmorn-one.exe'
$key="HKCU:\Software\Classes\CLSID\$clsid\LocalServer32"
if ((Get-Item -LiteralPath $key).GetValue('') -ne ('"'+$exe+'" --dotmorn-notification-server')) {
  throw 'Unexpected notification server'
}
# The Windows notification center uses this exact interface. The caller is
# automated here, so this does not assert that a human saw or clicked a toast.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DotMornActivationProbe {
    [ComImport, Guid("53E31837-6600-4A81-9395-75CFFE746F94"),
        InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface INotificationActivationCallback {
        void Activate([MarshalAs(UnmanagedType.LPWStr)] string aumid,
                      [MarshalAs(UnmanagedType.LPWStr)] string args, IntPtr data, uint count);
    }
    public static void Invoke(Guid clsid, string id) {
        object entry = Activator.CreateInstance(Type.GetTypeFromCLSID(clsid, true));
        try {
            ((INotificationActivationCallback)entry).Activate("app.dotmorn.one.preview", id, IntPtr.Zero, 0);
        } finally { Marshal.FinalReleaseComObject(entry); }
    }
}
'@
[DotMornActivationProbe]::Invoke([guid]$clsid,$Id.ToString("D"))
