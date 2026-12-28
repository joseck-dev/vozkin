# Salida: 0 listo, 10 falta reiniciar, 20 permiso rechazado, 1 error
$ErrorActionPreference = 'Stop'

function Test-Cable {
  [bool](Get-PnpDevice -Class AudioEndpoint -Status OK -ErrorAction SilentlyContinue |
    Where-Object { $_.InstanceId -like '*{0.0.0.*' -and $_.FriendlyName -like '*(VB-Audio Virtual Cable)' -and $_.FriendlyName -notlike '*16*ch*' })
}

if (Test-Cable) { exit 0 }

Add-Type @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  [PreserveSig] int Activate();
  [PreserveSig] int OpenPropertyStore();
  [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
}

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  [PreserveSig] int EnumAudioEndpoints();
  [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
}

[ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPolicyConfig {
  void M1(); void M2(); void M3(); void M4(); void M5(); void M6(); void M7(); void M8(); void M9(); void M10();
  [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }
[ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")] class PolicyConfig { }

public static class DefaultAudio {
  public static string Get(int flow, int role) {
    IMMDevice device;
    string id;
    if (((IMMDeviceEnumerator)new DeviceEnumerator()).GetDefaultAudioEndpoint(flow, role, out device) != 0) return null;
    return device.GetId(out id) == 0 ? id : null;
  }
  public static void Set(string id, int role) {
    ((IPolicyConfig)new PolicyConfig()).SetDefaultEndpoint(id, role);
  }
}
'@

$defaults = foreach ($flow in 0, 1) {
  foreach ($role in 0, 1, 2) {
    [pscustomobject]@{ Flow = $flow; Role = $role; Id = [DefaultAudio]::Get($flow, $role) }
  }
}

$zip = Join-Path $PSScriptRoot 'VBCABLE_Driver_Pack46.zip'
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne 'BC44E8974191A5A2427D6C979E2DAB08DBB09925F3F435DFA2F0BA3E45B6EB90') { exit 1 }
$dir = Join-Path $env:TEMP ('vbcable-' + [guid]::NewGuid())
Expand-Archive $zip $dir

try {
  $setup = if ([Environment]::Is64BitOperatingSystem) { 'VBCABLE_Setup_x64.exe' } else { 'VBCABLE_Setup.exe' }
  try {
    $process = Start-Process (Join-Path $dir $setup) '-i -h' -WorkingDirectory $dir -Verb RunAs -PassThru
  } catch { exit 20 }
  if (-not $process.WaitForExit(180000)) { exit 1 }

  $ready = $false
  for ($i = 0; $i -lt 10 -and -not $ready; $i++) {
    Start-Sleep 1
    $ready = Test-Cable
  }

  # Windows puede poner el cable como predeterminado y dejar el PC sin sonido
  for ($i = 0; $i -lt 3; $i++) {
    foreach ($d in $defaults) {
      if ($d.Id -and [DefaultAudio]::Get($d.Flow, $d.Role) -ne $d.Id) { [DefaultAudio]::Set($d.Id, $d.Role) }
    }
    Start-Sleep 1
  }

  if ($ready) { exit 0 }
  if (Get-PnpDevice -Class MEDIA -ErrorAction SilentlyContinue | Where-Object FriendlyName -like '*VB-Audio Virtual Cable*') { exit 10 }
  exit 1
} finally {
  Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
}
