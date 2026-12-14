// Envío por PowerShell en Windows, sin dependencias nativas de Node (nada que compilar en la PC de la tienda).
// El agente escribe cada script en una carpeta temporal CON BOM (PowerShell 5 lee bien los acentos) y le pasa los
// datos por variables de entorno, nunca pegados dentro del script. Los bytes van en un archivo.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const INICIO = `$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
function Fallar($err) {
  $e = $err.Exception
  while ($e.InnerException) { $e = $e.InnerException }
  [Console]::Error.WriteLine($e.Message)
  exit 1
}
`;

const SCRIPTS = {
  // Bluetooth (perfil serie) o USB-serie que Windows expone como puerto COM.
  com: `${INICIO}
try {
  $datos = [System.IO.File]::ReadAllBytes($env:TICKETERA_ARCHIVO)
  $puerto = New-Object System.IO.Ports.SerialPort($env:TICKETERA_PUERTO, [int]$env:TICKETERA_BAUDIOS, [System.IO.Ports.Parity]::None, 8, [System.IO.Ports.StopBits]::One)
  $puerto.Handshake = [System.IO.Ports.Handshake]::None
  $puerto.WriteTimeout = 20000
  try {
    $puerto.Open()
    $puerto.Write($datos, 0, $datos.Length)
    # Esperar a que salga todo antes de cerrar (por Bluetooth el envío tarda).
    $limite = (Get-Date).AddSeconds(20)
    while ($puerto.BytesToWrite -gt 0 -and (Get-Date) -lt $limite) { Start-Sleep -Milliseconds 100 }
    Start-Sleep -Milliseconds 300
  } finally {
    if ($puerto.IsOpen) { $puerto.Close() }
  }
} catch { Fallar $_ }
`,

  // Impresora instalada en Windows con su driver (USB, Bluetooth o red): los bytes van en RAW, sin pasar por el driver.
  windows: `${INICIO}
try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class TicketeraRaw {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }
  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool OpenPrinter(string name, out IntPtr h, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern int StartDocPrinter(IntPtr h, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] buf, int count, out int written);

  public static void Enviar(string impresora, string documento, byte[] datos) {
    IntPtr h;
    if (!OpenPrinter(impresora, out h, IntPtr.Zero))
      throw new Exception("No se encontró la impresora \\"" + impresora + "\\" (error " + Marshal.GetLastWin32Error() + ")");
    try {
      DOCINFO di = new DOCINFO();
      di.pDocName = documento;
      di.pDataType = "RAW";
      if (StartDocPrinter(h, 1, di) == 0)
        throw new Exception("La impresora no aceptó el trabajo (error " + Marshal.GetLastWin32Error() + ")");
      try {
        if (!StartPagePrinter(h)) throw new Exception("La impresora no inició la página (error " + Marshal.GetLastWin32Error() + ")");
        int escritos;
        bool ok = WritePrinter(h, datos, datos.Length, out escritos);
        EndPagePrinter(h);
        if (!ok || escritos != datos.Length)
          throw new Exception("Se enviaron " + escritos + " de " + datos.Length + " bytes (error " + Marshal.GetLastWin32Error() + ")");
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
'@
  $datos = [System.IO.File]::ReadAllBytes($env:TICKETERA_ARCHIVO)
  [TicketeraRaw]::Enviar($env:TICKETERA_IMPRESORA, $env:TICKETERA_DOCUMENTO, $datos)
} catch { Fallar $_ }
`,

  // Impresoras instaladas y puertos COM con su nombre amigable, para elegirlos en el panel sin escribir.
  dispositivos: `${INICIO}
try {
  $impresoras = @(Get-CimInstance Win32_Printer | ForEach-Object {
    [pscustomobject]@{ nombre = $_.Name; puerto = $_.PortName; predeterminada = [bool]$_.Default }
  })
  $vistos = @{}
  $puertos = @()
  Get-CimInstance Win32_PnPEntity -Filter "Name LIKE '%(COM%'" | ForEach-Object {
    if ($_.Name -match '\\((COM\\d+)\\)') {
      $vistos[$Matches[1]] = $true
      $puertos += [pscustomobject]@{ puerto = $Matches[1]; nombre = $_.Name }
    }
  }
  foreach ($p in [System.IO.Ports.SerialPort]::GetPortNames()) {
    if (-not $vistos.ContainsKey($p)) { $puertos += [pscustomobject]@{ puerto = $p; nombre = $p } }
  }
  ConvertTo-Json -Compress -Depth 3 -InputObject @{ impresoras = $impresoras; puertos = @($puertos) }
} catch { Fallar $_ }
`,
};

/** Primera línea útil del error de PowerShell (sin «At line», «CategoryInfo», «+ ~~~»…), para mostrarla a la persona. */
function primeraLineaUtil(texto) {
  const lineas = String(texto || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .filter((l) => !/^(At line|At [A-Z]:|En línea|En [A-Z]:|\+|CategoryInfo|FullyQualifiedErrorId|~)/i.test(l));
  let l = lineas[0] || 'Error desconocido de PowerShell';
  const m = l.match(/^Exception calling "[^"]+" with "\d+" argument\(s\): "(.*)"$/) || l.match(/^Excepción al llamar a "[^"]+" con los argumentos "\d+": "(.*)"$/);
  if (m) l = m[1];
  return l.length > 300 ? `${l.slice(0, 300)}…` : l;
}

/** Corre un script con sus variables. Resuelve con lo que escribió en la salida; rechaza con un mensaje legible. */
function correr(nombre, variables = {}, { timeoutMs = 45000, exe = 'powershell.exe' } = {}) {
  const script = SCRIPTS[nombre];
  if (!script) return Promise.reject(new Error(`Script desconocido: ${nombre}`));
  const archivo = path.join(os.tmpdir(), `ticketera-${nombre}.ps1`);
  fs.writeFileSync(archivo, '\ufeff' + script.replace(/\r?\n/g, '\r\n'), 'utf8');
  return new Promise((resolve, reject) => {
    const hijo = spawn(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', archivo], {
      env: { ...process.env, ...variables }, windowsHide: true,
    });
    let salida = '', errores = '';
    const reloj = setTimeout(() => {
      hijo.kill();
      reject(new Error(`No respondió en ${Math.round(timeoutMs / 1000)} s`));
    }, timeoutMs);
    hijo.stdout.on('data', (d) => { salida += d; });
    hijo.stderr.on('data', (d) => { errores += d; });
    hijo.on('error', (e) => { clearTimeout(reloj); reject(new Error(`No se pudo abrir PowerShell: ${e.message}`)); });
    hijo.on('close', (codigo) => {
      clearTimeout(reloj);
      if (codigo === 0) resolve(salida);
      else reject(new Error(primeraLineaUtil(errores || salida)));
    });
  });
}

module.exports = { SCRIPTS, correr, primeraLineaUtil };
