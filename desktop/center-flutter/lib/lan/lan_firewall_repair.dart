import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

import '../domain/models.dart';

abstract final class LanFirewallRepair {
  static const _launcher = r"""
$env:PSModulePath = [IO.Path]::Combine($PSHOME, 'Modules')
$ErrorActionPreference = 'Stop'
try {
  $pathBase64 = [Console]::In.ReadToEnd()
  $scriptPath = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($pathBase64))
  if (-not (Test-Path -LiteralPath $scriptPath -PathType Leaf)) { exit 10 }
  $command = '$env:PSModulePath = [IO.Path]::Combine($PSHOME, ''Modules''); $ErrorActionPreference = ''Stop''; try { $helper = ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(''' + $pathBase64 + '''))); & $helper; if ($null -eq $LASTEXITCODE) { exit 21 }; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; & $helper -CheckOnly; exit $LASTEXITCODE } catch { exit 21 }'
  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
  $start = [Diagnostics.ProcessStartInfo]::new()
  $start.FileName = [IO.Path]::Combine($PSHOME, 'powershell.exe')
  $start.Arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand ' + $encoded
  $start.UseShellExecute = $true
  $start.Verb = 'runas'
  $child = [Diagnostics.Process]::Start($start)
  if (-not $child.WaitForExit(120000)) { exit 22 }
  exit $child.ExitCode
} catch {
  $failure = $_.Exception
  while ($failure.InnerException) { $failure = $failure.InnerException }
  if ($failure -is [ComponentModel.Win32Exception] -and $failure.NativeErrorCode -eq 1223) { exit 20 }
  exit 21
}
""";

  static Future<void> repair({String? applicationDirectory}) async {
    final repairScript = await _repairScript(applicationDirectory);
    if (await _check(repairScript) != 0) await _apply(repairScript);
  }

  static Future<void> addHostCableAddress() async {
    final script = await _repairScript(null, name: 'repair-host-cable.ps1');
    if (await _check(script) != 35) throw failure(32);
    await _apply(script, addCableAddress: true);
  }

  static Future<void> _apply(
    File repairScript, {
    bool addCableAddress = false,
  }) async {
    final child = await _startLauncher(addCableAddress);
    unawaited(child.stdout.drain<void>());
    unawaited(child.stderr.drain<void>());
    child.stdin.write(base64Encode(utf8.encode(repairScript.absolute.path)));
    await child.stdin.close();
    final exitCode = await child.exitCode;
    if (exitCode != 0) throw failure(exitCode);
    // Verification runs in the same elevated process. A standard account
    // may not be able to enumerate Windows Firewall's ActiveStore.
  }

  static Future<String> repairCable({required bool clientOnly}) async {
    final script = await _repairScript(
      null,
      name: clientOnly ? 'repair-client-cable.ps1' : 'repair-host-cable.ps1',
    );
    final result = await _check(script);
    if (result != 0) {
      if (result != 15) throw failure(result);
      await _apply(script);
    }
    return '10.77.0.10';
  }

  static Future<void> ensureReady({String? applicationDirectory}) async {
    final repairScript = await _repairScript(applicationDirectory);
    final exitCode = await _check(repairScript);
    if (exitCode == 0) return;
    if (exitCode != 15) throw failure(exitCode);
    await _apply(repairScript);
  }

  static Future<File> _repairScript(
    String? applicationDirectory, {
    String name = 'repair-lan-firewall.ps1',
  }) async {
    if (!Platform.isWindows) {
      throw const CenterException('إصلاح صلاحيات الشبكة متاح على ويندوز.');
    }
    final repairScript = File(
      p.join(
        applicationDirectory ?? p.dirname(Platform.resolvedExecutable),
        name,
      ),
    );
    if (!await repairScript.exists()) throw failure(10);
    return repairScript;
  }

  static Future<int> _check(File repairScript) async {
    final child = await _startPowerShell([
      '-File',
      repairScript.absolute.path,
      '-CheckOnly',
    ]);
    unawaited(child.stdout.drain<void>());
    unawaited(child.stderr.drain<void>());
    await child.stdin.close();
    try {
      return await child.exitCode.timeout(const Duration(seconds: 30));
    } on TimeoutException {
      child.kill();
      throw failure(22);
    }
  }

  static Future<Process> _startLauncher(bool addCableAddress) async {
    final command = addCableAddress
        ? _launcher.replaceFirst(r'& $helper;', r'& $helper -AddCableAddress;')
        : _launcher;
    final utf16 = [
      for (final unit in command.codeUnits) ...[unit & 255, unit >> 8],
    ];
    return _startPowerShell(['-EncodedCommand', base64Encode(utf16)]);
  }

  static Future<Process> _startPowerShell(List<String> arguments) {
    final windowsRoot = Platform.environment['SystemRoot'] ?? r'C:\Windows';
    return Process.start(
      p.join(
        windowsRoot,
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      ),
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-WindowStyle',
        'Hidden',
        ...arguments,
      ],
      runInShell: false,
      environment: {
        for (final entry in Platform.environment.entries)
          if (entry.key.toLowerCase() != 'psmodulepath') entry.key: entry.value,
        'PSModulePath': p.join(
          windowsRoot,
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'Modules',
        ),
      },
      includeParentEnvironment: false,
    );
  }

  static CenterException failure(
    int exitCode,
  ) => CenterException(switch (exitCode) {
    10 || 11 =>
      'ملفات إصلاح الشبكة ناقصة أو تخص نسخة أخرى. فك ضغط حزمة جهازك كاملة ثم حاول مجددًا.',
    31 => 'وصّل الكابل بين الجهازين وتأكد أن منفذ Ethernet شغّال.',
    35 =>
      'عنوان الرئيسي الحالي 192.168.99.2. لو الكابل متصل بالساكند مباشرة، تقدر تضيف 10.77.0.10 من غير حذف العنوان القديم.',
    37 =>
      'فيه أكتر من كابل متصل. حدّد كابل الربط وافصل الكابلات الإضافية غير المستخدمة مؤقتًا ثم أعد المحاولة.',
    32 =>
      'الكابل مستخدم لشبكة أخرى أو العنوان مكرر. راجع توصيل الكابل المباشر.',
    33 =>
      'تعذّر تثبيت العنوان. راجع عدم تكرار عنوان الرئيسي 10.77.0.10 أو الساكند 10.77.0.1.',
    34 => 'تعذّر ضبط كابل الربط. راجع إعداد Ethernet وصلاحيات ويندوز.',
    12 =>
      'جدار الحماية يمنع هذه النسخة صراحةً. اسمح لمسار في إعدادات جدار حماية ويندوز، ثم أعد المحاولة.',
    13 =>
      'قواعد الشبكة الموجودة اتعدلت يدويًا. صدّر سجل مشكلة الربط لمراجعتها.',
    14 =>
      'لم يكتمل الإصلاح أو التراجع عن التغييرات. صدّر سجل مشكلة الربط لمراجعة الإعدادات.',
    15 =>
      'سماح الشبكة لهذه النسخة غير مكتمل. اضغط إصلاح صلاحيات الشبكة ووافق على طلب ويندوز.',
    16 =>
      'ضبط سماح الشبكة يحتاج صلاحية المسؤول من ويندوز. أعد الإصلاح ووافق على الطلب.',
    20 =>
      'اتلغى طلب صلاحية المسؤول. اضغط إصلاح صلاحيات الشبكة مجددًا ووافق على طلب ويندوز لإتمامه.',
    22 =>
      'لم يصل تأكيد انتهاء إصلاح الشبكة. انتظر قليلًا ثم اختبر الاتصال، وصدّر سجل الربط لو استمرت المشكلة.',
    _ =>
      'تعذّر إكمال إصلاح الشبكة (رمز ويندوز $exitCode). صوّر الرسالة وراجع صلاحيات المسؤول.',
  }, diagnosticCode: exitCode);
}
