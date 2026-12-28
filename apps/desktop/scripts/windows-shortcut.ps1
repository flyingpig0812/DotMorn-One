# Invoke only the global-hotkey window owned by this harness's immediate test
# process. Never synthesize keyboard input on the interactive desktop.
param([Parameter(Mandatory)][int]$TestProcess, [Parameter(Mandatory)][string]$TestBinary)
$ErrorActionPreference = 'Stop'
$target = Get-Process -Id $TestProcess -ErrorAction Stop
if ($target.Path -ne (Resolve-Path -LiteralPath $TestBinary).Path) { throw 'Test executable mismatch' }
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class DotMornShortcutProbe {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool PostMessage(IntPtr window, uint message, UIntPtr wParam, IntPtr lParam);
    public static bool Activate(uint expected) {
        var window = IntPtr.Zero;
        while ((window = FindWindowEx(IntPtr.Zero, window, "global_hotkey_app", null)) != IntPtr.Zero) {
            uint owner;
            if (GetWindowThreadProcessId(window, out owner) == 0 || owner != expected) continue;
            // global-hotkey 0.8 with keyboard-types 0.7.0. Ctrl + Alt + Shift + F11.
            // WPARAM uses the library ID. LPARAM carries the Win32 modifiers and VK_F11.
            const uint id = ((0x08 | 0x01 | 0x200) << 16) | 170;
            return PostMessage(window, 0x0312, (UIntPtr)id, (IntPtr)((0x7A << 16) | 7));
        }
        return false;
    }
}
"@
if ($target.HasExited -or ![DotMornShortcutProbe]::Activate($target.Id)) { throw 'No matching test shortcut window' }
