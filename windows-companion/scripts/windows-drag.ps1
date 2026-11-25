param([int]$X,[int]$Y,[int]$Dx=-100,[int]$Dy=60)
Add-Type @'
using System.Runtime.InteropServices;
public class DragInput {
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] public static extern void mouse_event(uint flags,uint x,uint y,uint data, System.UIntPtr extra);
}
'@
[DragInput]::SetCursorPos($X,$Y) | Out-Null
[DragInput]::mouse_event(2,0,0,0,[System.UIntPtr]::Zero)
Start-Sleep -Milliseconds 300
for($i=1;$i -le 20;$i++) {
 [DragInput]::SetCursorPos(($X+$Dx*$i/20),($Y+$Dy*$i/20)) | Out-Null
 Start-Sleep -Milliseconds 20
}
[DragInput]::mouse_event(4,0,0,0,[System.UIntPtr]::Zero)
Start-Sleep -Milliseconds 600
