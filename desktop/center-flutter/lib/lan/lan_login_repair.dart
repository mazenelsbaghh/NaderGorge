part of 'lan_controller.dart';

/// A warning describes a path we could not use. It does not prevent testing
/// another path or repairing the other independent parts of the connection.
extension LoginRepair on LanController {
  Future<String> repairAtLogin(
    ValueChanged<String> step, {
    ValueChanged<String>? warning,
    bool addCableAddress = false,
  }) => _exclusive(() async {
    if (!supportsLoginRepair || activeStore.currentUser != null) {
      throw const CenterException(
        'افتح شاشة دخول مسار على ويندوز لإصلاح الربط.',
      );
    }
    if (clientOnly) return _recoverSecondary(step, warning);
    if (addCableAddress) {
      step('إضافة عنوان الكابل مع الاحتفاظ بعنوان الرئيسي القديم');
      await LanFirewallRepair.addHostCableAddress();
    }
    return _recoverHost(step, warning);
  });

  Future<String> _recoverHost(
    ValueChanged<String> step,
    ValueChanged<String>? warning,
  ) async {
    CenterException? permissions;
    step('مراجعة صلاحيات مسار في جدار حماية ويندوز');
    try {
      await _repairHostPermissions();
    } on CenterException catch (error) {
      permissions = error;
      warning?.call(error.message);
    }

    if (isHost) {
      step('فحص السيرفر المحلي واستعادة الخدمة المحفوظة');
      await _resumeSavedHost();
    }
    step('فحص كابل الرئيسي وضبط العنوان 10.77.0.10');
    String? address;
    CenterException? cable;
    try {
      address = await _repairCable(clientOnly: false);
    } on CenterException catch (error) {
      cable = error;
      warning?.call(error.message);
    }
    if (address != null && isHost) {
      final port = _hostReady?.port;
      if (port == null) throw const CenterException('توقفت خدمة الربط.');
      step('اختبار عنوان الكابل على المنفذ $port');
      await _testCablePort(address, port);
    }
    if (permissions != null) {
      step('تأكيد صلاحيات استقبال الاتصال');
      throw const CenterException(
        'لم تتأكد صلاحيات استقبال الاتصال. راجع الخطوة المعلّمة بالأحمر ثم أعد المحاولة.',
      );
    }
    if (cable != null) {
      throw CenterException(
        isHost
            ? 'السيرفر يعمل محليًا. لو الجهازين على نفس الراوتر، جرّب إصلاح الاتصال على الساكند الآن. للكابل راجع التنبيه أعلاه.'
            : 'سجّل الدخول لتشغيل السيرفر من «ربط الأجهزة». راجع تنبيه الكابل أعلاه.',
        diagnosticCode: cable.diagnosticCode,
      );
    }
    if (!isHost) {
      return 'تم تجهيز الكابل والصلاحيات. سجّل الدخول وافتح «ربط الأجهزة» ثم «تشغيل السيرفر» لتفعيل الرئيسي.';
    }
    return 'السيرفر يعمل محليًا. اضغط إصلاح الاتصال على الساكند للتأكد من الاتصال بين الجهازين.';
  }

  // Never enable a new host or stop an unrelated process from the login page.
  Future<void> _resumeSavedHost() async {
    if (_hostProcess.isRunning) {
      for (var attempt = 0; attempt < 2; attempt++) {
        try {
          await _checkLocalServer();
          return;
        } on CenterException {
          if (attempt == 0) {
            await Future<void>.delayed(const Duration(milliseconds: 400));
          }
        }
      }
    }
    try {
      await _startHost(_configuration!, permissionsReady: true);
      await _checkLocalServer();
    } catch (_) {
      _status = LanConnectionStatus.disconnected;
      rethrow;
    }
  }

  Future<String> _recoverSecondary(
    ValueChanged<String> step,
    ValueChanged<String>? warning,
  ) async {
    final config = _configuration!;
    final saved = config.endpoint;
    final token = config.deviceToken;
    final paired = saved != null && token != null && token.isNotEmpty;
    final attempted = <(String, int)>{};
    CenterException? verificationFailure;

    Future<bool> verify(LanEndpoint candidate) async {
      if (!attempted.add((candidate.address, candidate.port))) return false;
      try {
        await _testCablePort(candidate.address, candidate.port);
      } on CenterException {
        return false;
      }
      try {
        await _verifyPairedEndpoint(candidate, token!);
        return true;
      } on LanAuthorizationException {
        await _checkConnection(recoverAddress: false);
        rethrow;
      } on CenterException catch (error) {
        verificationFailure = error;
        return false;
      }
    }

    Future<String?> discover() async {
      List<LanEndpoint> found;
      try {
        found = await _searchHosts().timeout(const Duration(seconds: 4));
      } catch (error) {
        reportLan('lan.discovery', 'discovery', error: error);
        return null;
      }
      if (!paired) {
        _endpoints = found;
        return found.isEmpty
            ? null
            : 'ظهر الرئيسي على الشبكة. راجع الاسم والبصمة وأدخل كود الربط لأول مرة.';
      }
      for (final endpoint in found) {
        if (endpoint.hostId != saved.hostId ||
            endpoint.certificateSha256 != saved.certificateSha256) {
          continue;
        }
        if (await verify(endpoint)) {
          step('تأكيد هوية الرئيسي وحفظ العنوان الذي استجاب');
          return _connectVerified(endpoint);
        }
      }
      return null;
    }

    if (paired) {
      step('اختبار العنوان المحفوظ والبصمة وصلاحية ربط الساكند');
      if (await verify(saved)) {
        step('إعادة الاتصال بالجهاز الرئيسي');
        return _connectVerified(saved);
      }
      warning?.call(
        'العنوان المحفوظ لم يستجب بالشكل المتوقع. بنجرّب باقي طرق الاتصال.',
      );
    }
    step('البحث عن الرئيسي على الشبكات المتاحة حتى لو اتغيّر عنوانه');
    final available = await discover();
    if (available != null) return available;
    warning?.call('البحث التلقائي لم يؤكد الاتصال. بنفحص الكابل المباشر.');
    step('فحص كابل الساكند وضبط العنوان 10.77.0.1');
    CenterException? cableFailure;
    String? address;
    try {
      address = await _repairCable(clientOnly: true);
    } on CenterException catch (error) {
      cableFailure = error;
      warning?.call(error.message);
    }
    step('إعادة اختبار المنفذ والبحث بعد الإصلاح');
    attempted.clear();
    if (paired && address != null) {
      final direct = LanEndpoint(
        hostId: saved.hostId,
        name: saved.name,
        address: address,
        port: 43873,
        certificateSha256: saved.certificateSha256,
      );
      if (await verify(direct)) {
        step('تأكيد البصمة وصلاحية الربط وإعادة الاتصال بالكابل');
        return _connectVerified(direct);
      }
    }
    final recovered = await discover();
    if (recovered != null) return recovered;
    if (paired && await verify(saved)) return _connectVerified(saved);
    if (verificationFailure != null) throw verificationFailure!;
    if (cableFailure != null) {
      throw const CenterException(
        'تعذر الوصول للرئيسي عبر الشبكة المتاحة. راجع تنبيه الكابل ثم أعد المحاولة.',
      );
    }
    if (!paired) {
      await _testCablePort(address!, 43873);
      throw const CenterException(
        'المنفذ متاح لكن البحث لم يجد الرئيسي. افتح خيارات الربط اليدوي وراجع البصمة قبل إدخال الكود.',
      );
    }
    throw const CenterException(
      'مفيش اتصال بالرئيسي على المنفذ 43873. شغّل إصلاح الاتصال على الرئيسي وتأكد من توصيل الكابل ثم أعد المحاولة.',
    );
  }
}
