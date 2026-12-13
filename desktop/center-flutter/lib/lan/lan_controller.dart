import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';

import '../application/center_store.dart';
import '../shared/problem_reporting.dart';
import '../shared/problem_log.dart';
import 'center_store_host_bridge.dart';
import 'lan_discovery.dart';
import 'lan_host_process.dart';
import 'lan_firewall_repair.dart';
import 'lan_settings.dart';
import 'lan_transport.dart';

part 'lan_login_repair.dart';

enum LanConnectionStatus {
  standalone,
  hosting,
  connecting,
  connected,
  disconnected,
}

/// Selects one authoritative store; never merges the two devices' databases.
class LanController extends ChangeNotifier {
  LanController({
    required this.localStore,
    LanSettings? settings,
    LanHostProcess? hostProcess,
    Future<List<LanEndpoint>> Function()? searchHosts,
    this.clientOnly = false,
    this.homeworkHotspot,
    Future<void> Function()? repairNetwork,
    Future<void> Function()? prepareNetwork,
    Future<String> Function({required bool clientOnly})? repairCable,
  }) : _settings =
           settings ?? LanSettings(File(localStore.databasePath).parent),
       _hostProcess = hostProcess ?? LanHostProcess(),
       _searchHosts = searchHosts ?? (() => LanDiscovery.search()),
       _repairCable = repairCable ?? LanFirewallRepair.repairCable,
       _repairNetwork = repairNetwork ?? LanFirewallRepair.repair,
       _prepareNetwork = prepareNetwork ?? LanFirewallRepair.ensureReady,
       _activeStore = localStore;

  final CenterStore localStore;
  final bool clientOnly;
  final Future<Map<String, dynamic>> Function(Map<String, dynamic>)?
  homeworkHotspot;
  Set<String> _homeworkHotspotAddresses = {};

  bool isHomeworkHotspotUrl(String url) =>
      _homeworkHotspotAddresses.contains(Uri.parse(url).host);

  String? preferredMobileHomeworkUrl(List<String> urls) =>
      urls.where(isHomeworkHotspotUrl).firstOrNull ?? urls.firstOrNull;

  Future<Map<String, dynamic>> startHomeworkHotspot() async {
    if (!isHost ||
        clientOnly ||
        !identical(activeStore, localStore) ||
        !localStore.canAssess) {
      throw const CenterException(
        'شغّل هوتسبوت الواجب من حساب الموظف على الهوست.',
      );
    }
    final configure = homeworkHotspot;
    if (configure == null) {
      throw const CenterException(
        'هوتسبوت الواجب متاح في حزمة ويندوز الكاملة.',
      );
    }
    _homeworkHotspotAddresses = {};
    final response = await configure({'action': 'tethering-start'});
    if (response['ok'] != true || response['active'] != true) {
      throw CenterException(
        response['message'] as String? ??
            'لم يؤكد ويندوز تشغيل هوتسبوت الواجب.',
      );
    }
    _homeworkHotspotAddresses = (response['addresses'] as List? ?? const [])
        .cast<String>()
        .toSet();
    return response;
  }

  Future<void> _refreshHomeworkHotspot() async {
    _homeworkHotspotAddresses = {};
    final readStatus = homeworkHotspot;
    if (readStatus == null) return;
    final status = await readStatus({'action': 'tethering-status'});
    if (status['ok'] != true || status['active'] != true) {
      throw CenterException(
        status['message'] as String? ??
            'هوتسبوت الهوست غير جاهز. شغّله أولًا ثم وصّل موبايل الموظف.',
      );
    }
    _homeworkHotspotAddresses = (status['addresses'] as List? ?? const [])
        .cast<String>()
        .toSet();
    if (_homeworkHotspotAddresses.isEmpty) {
      throw const CenterException(
        'الهوتسبوت يعمل لكن عنوان اتصال الموبايل لم يظهر بعد. وصّل الموبايل بشبكة الهوست ثم جهّز الرابط مجددًا.',
      );
    }
  }

  bool get isClientOnly => clientOnly;
  final LanSettings _settings;
  final LanHostProcess _hostProcess;
  final Future<String> Function({required bool clientOnly}) _repairCable;
  final Future<void> Function() _repairNetwork;
  final Future<void> Function() _prepareNetwork;
  String? _networkPreparationError;
  String? get networkPreparationError => _networkPreparationError;
  bool get supportsNetworkRepair =>
      !clientOnly && defaultTargetPlatform == TargetPlatform.windows;

  Future<void> repairHostNetwork() => _exclusive(() async {
    _requireHostStaff();
    await _repairHostPermissions();
  });

  Future<void> _repairHostPermissions() async {
    try {
      await _repairNetwork();
      _networkPreparationError = null;
      reportLan('lan.control', 'config');
    } catch (error) {
      reportLan('lan.control', 'config', error: error);
      rethrow;
    }
  }

  final Future<List<LanEndpoint>> Function() _searchHosts;
  CenterStore _activeStore;
  LanConfiguration? _configuration;
  LanTransport? _transport;
  CenterStoreHostBridge? _bridge;
  LanHostReady? _hostReady;
  StreamSubscription<int>? _exitSubscription;
  Timer? _pollTimer;
  DateTime? _nextPollAt;
  Future<void> _queue = Future.value();
  bool _busy = false, _closed = false, _disposed = false, _polling = false;
  List<LanEndpoint> _endpoints = [];
  List<Map<String, dynamic>> _devices = [];
  String? _pairingCode;
  DateTime? _pairingExpiresAt;
  LanConnectionStatus _status = LanConnectionStatus.standalone;
  Map<String, String> _mobileHomeworkNetworks = {};

  String mobileHomeworkNetwork(String url) {
    final uri = Uri.parse(url);
    if (isHomeworkHotspotUrl(url)) return 'هوتسبوت الهوست • ${uri.host}';
    return _mobileHomeworkNetworks[uri.replace(fragment: '').toString()] ??
        uri.host;
  }

  Future<List<String>> openMobileHomework(
    String sessionId,
    String activityId,
  ) async {
    final bridge = _bridge;
    if (!isHost || bridge == null || _hostReady == null) {
      throw const CenterException(
        'افتح هذه الميزة على الهوست بعد تشغيل الربط المحلي.',
      );
    }
    await _refreshHomeworkHotspot();
    bridge.mobileHomework.revoke();
    final response = await _hostProcess.startMobileHomework();
    final urls = (response['urls'] as List).cast<String>();
    _mobileHomeworkNetworks = {
      for (final link
          in (response['links'] as List? ?? const []).whereType<Map>())
        if (link['url'] is String && link['network'] is String)
          link['url'] as String:
              '${link['network']} • ${link['address'] ?? ''}',
    };
    if (urls.isEmpty ||
        (_homeworkHotspotAddresses.isNotEmpty &&
            !urls.any(isHomeworkHotspotUrl))) {
      await _hostProcess.stopMobileHomework();
      throw const CenterException(
        'شغّل هوتسبوت الواجب على الهوست، ثم جهّز الرابط مجددًا.',
      );
    }
    if (!identical(_bridge, bridge)) {
      throw const CenterException('تغير اتصال الهوست. افتح الصفحة من جديد.');
    }
    final grant = await bridge.mobileHomework.open(sessionId, activityId);
    final preferred = [
      ...urls.where(isHomeworkHotspotUrl),
      ...urls.where((url) => !isHomeworkHotspotUrl(url)),
    ];
    return preferred.map((url) => '$url#${grant.token}').toList();
  }

  Future<void> closeMobileHomework() async {
    _bridge?.mobileHomework.revoke();
    if (_hostReady != null) await _hostProcess.stopMobileHomework();
  }

  CenterStore get activeStore => _activeStore;
  LanConfiguration? get configuration => _configuration;
  LanConnectionStatus get status => _status;
  bool get isBusy => _busy;
  bool get isHost => _configuration?.mode == LanMode.host;
  bool get canConfigureHost =>
      !clientOnly &&
      identical(activeStore, localStore) &&
      localStore.currentUser != null;
  LanHostReady? get hostReady => _hostReady;
  String? get pairingCode => _pairingCode;
  DateTime? get pairingExpiresAt => _pairingExpiresAt;
  List<LanEndpoint> get endpoints => List.unmodifiable(_endpoints);
  List<Map<String, dynamic>> get pairedDevices => List.unmodifiable(
    _devices.map((device) => Map<String, dynamic>.unmodifiable(device)),
  );
  String get statusLabel => switch (_status) {
    LanConnectionStatus.standalone =>
      clientOnly
          ? 'هذا جهاز فرعي؛ اربطه بالجهاز الرئيسي'
          : 'هذا الجهاز يعمل مستقلًا',
    LanConnectionStatus.hosting =>
      _networkPreparationError == null
          ? 'السيرفر يعمل على هذا الجهاز'
          : 'السيرفر يعمل؛ صلاحيات الشبكة تحتاج مراجعة',
    LanConnectionStatus.connecting => 'جارٍ الاتصال بالجهاز الرئيسي…',
    LanConnectionStatus.connected =>
      activeStore.currentUser == null
          ? 'الجهاز الرئيسي متاح؛ سجّل دخول الموظف'
          : 'متصل بالجهاز الرئيسي',
    LanConnectionStatus.disconnected => 'الاتصال بالجهاز الرئيسي متوقف',
  };

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  Future<T> _exclusive<T>(Future<T> Function() operation) {
    return _serialized(() async {
      _busy = true;
      _notify();
      try {
        return await operation();
      } finally {
        _busy = false;
        _notify();
      }
    });
  }

  Future<T> _serialized<T>(Future<T> Function() operation) {
    final result = _queue.then((_) async {
      if (_closed) throw const CenterException('تم إغلاق ربط الأجهزة.');
      return operation();
    });
    _queue = result.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    return result;
  }

  Future<void> initialize() => _exclusive(() async {
    if (_configuration != null) return;
    _configuration = await _settings.read();
    reportLan(
      'lan.initialize',
      'initialize',
      metrics: {
        'mode': _configuration!.mode.index,
        'paired': _configuration!.deviceToken?.isNotEmpty == true ? 1 : 0,
      },
    );
    if (clientOnly) {
      final paired =
          _configuration!.endpoint != null &&
          (_configuration!.deviceToken?.isNotEmpty ?? false);
      final mode = paired ? LanMode.client : LanMode.standalone;
      if (_configuration!.mode != mode) {
        final candidate = _configuration!.copyWith(mode: mode);
        await _settings.save(candidate);
        _configuration = candidate;
      }
    }
    if (_configuration!.mode == LanMode.host) {
      // A saved host was enabled by a signed-in employee in an earlier run.
      try {
        await _startHost(_configuration!);
      } catch (error, stackTrace) {
        _status = LanConnectionStatus.disconnected;
        reportProblem(error, stackTrace, operation: 'lan.host_start');
      }
    } else if (_configuration!.mode == LanMode.client) {
      await _activateClient(_configuration!);
      await _checkConnection(recoverAddress: true);
    }
    _pollTimer = Timer.periodic(const Duration(seconds: 1), (_) => _poll());
  });

  void _poll() {
    if (_closed ||
        _busy ||
        _polling ||
        _configuration?.mode != LanMode.client) {
      return;
    }
    final now = DateTime.now();
    final signedIn =
        activeStore.remoteConnected && activeStore.currentUser != null;
    if (_nextPollAt != null && now.isBefore(_nextPollAt!)) return;
    _nextPollAt = now.add(
      !signedIn
          ? const Duration(seconds: 5)
          : activeStore.supportsLiveRefresh
          ? const Duration(milliseconds: 100)
          : const Duration(seconds: 1),
    );
    _polling = true;
    // Unchanged background reads must not rebuild the entire workspace or
    // briefly disable connection controls every second.
    _serialized(() async {
          final previousStatus = _status;
          await _checkConnection(recoverAddress: true, waitForChanges: true);
          if (_status != previousStatus) _notify();
        })
        .whenComplete(() {
          _polling = false;
          if (!_closed &&
              activeStore.remoteConnected &&
              activeStore.currentUser != null) {
            Timer(const Duration(milliseconds: 100), _poll);
          }
        })
        .catchError((Object error, StackTrace stackTrace) {
          reportProblem(error, stackTrace, operation: 'lan.connection');
        });
  }

  Future<void> discoverHosts() => _exclusive(() async {
    _endpoints = await _searchHosts();
  });

  Future<void> pairHost(
    LanEndpoint endpoint,
    String code,
  ) => _exclusive(() async {
    final config = _configuration;
    if (config == null) throw const CenterException('انتظر تهيئة ربط الأجهزة.');
    if (isHost) {
      throw const CenterException(
        'أوقف السيرفر المحلي قبل ربط هذا الجهاز كعميل.',
      );
    }
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      throw const CenterException('اكتب رمز الربط المكوّن من ستة أرقام.');
    }
    final saved = config.endpoint;
    if (saved == null ||
        saved.hostId != endpoint.hostId ||
        saved.certificateSha256 != endpoint.certificateSha256) {
      await activeStore.prepareLanSwitch();
    }
    final pairing = LanTransport(endpoint, '');
    try {
      final response = await pairing.pair(
        code,
        config.deviceId,
        config.deviceName,
      );
      final token = response['token'];
      if (token is! String || token.isEmpty) {
        throw const CenterException('لم يُكمل الجهاز الرئيسي ربط هذا الجهاز.');
      }
      final candidate = config.copyWith(
        mode: LanMode.client,
        endpoint: endpoint,
        deviceToken: token,
      );
      await _activateClient(candidate, persist: true);
      await _checkConnection(recoverAddress: false);
    } finally {
      pairing.close();
    }
  });

  Future<void> _activateClient(
    LanConfiguration candidate, {
    bool persist = false,
  }) async {
    final transport = LanTransport(candidate.endpoint!, candidate.deviceToken!);
    CenterStore? remote;
    try {
      remote = CenterStore.remote(
        transport,
        localDirectory: File(localStore.databasePath).parent.path,
      );
      if (persist) await _settings.save(candidate);
    } catch (_) {
      if (remote != null) await remote.close();
      transport.close();
      rethrow;
    }
    final previous = _activeStore;
    final previousTransport = _transport;
    previous.signOut();
    localStore.signOut();
    _activeStore = remote;
    _transport = transport;
    _configuration = candidate;
    _status = LanConnectionStatus.connecting;
    _devices = [];
    _notify();
    if (!identical(previous, localStore)) await previous.close();
    previousTransport?.close();
  }

  Future<void> reconnect() => _exclusive(() async {
    final config = _configuration;
    if (config?.endpoint == null || config?.deviceToken == null) {
      throw const CenterException(
        'اختار الجهاز الرئيسي وأدخل رمز الربط أول مرة.',
      );
    }
    if (isHost) throw const CenterException('أوقف السيرفر المحلي أولًا.');
    if (!activeStore.isRemote) {
      await _activateClient(
        config!.copyWith(mode: LanMode.client),
        persist: true,
      );
    }
    await _checkConnection(recoverAddress: true);
    if (_status != LanConnectionStatus.connected) {
      throw const CenterException(
        'الجهاز الرئيسي غير متاح. شغّله وتأكد أن الجهازين على نفس الشبكة.',
      );
    }
  });

  bool get supportsClientCableRepair =>
      clientOnly && defaultTargetPlatform == TargetPlatform.windows;

  bool get supportsLoginRepair =>
      defaultTargetPlatform == TargetPlatform.windows &&
      _configuration != null &&
      (clientOnly || identical(activeStore, localStore));

  Future<void> repairClientCable() => _exclusive(() async {
    await _repairSecondary((_) {});
  });

  Future<String> _repairSecondary(ValueChanged<String> step) async {
    if (!supportsClientCableRepair) {
      throw const CenterException('إصلاح كابل الربط متاح على ساكند ويندوز.');
    }
    step('فحص كابل الساكند وضبط العنوان 10.77.0.1');
    final address = await _repairCable(clientOnly: true);
    final config = _configuration;
    final saved = config?.endpoint;
    final port = saved?.port ?? 43873;
    step('اختبار الوصول للرئيسي على المنفذ $port');
    await _testCablePort(address, port);
    if (saved == null || config?.deviceToken == null) {
      step('البحث عن الجهاز الرئيسي للربط لأول مرة');
      _endpoints = await _searchHosts();
      if (_endpoints.isEmpty) {
        throw const CenterException(
          'المنفذ متاح لكن البحث لم يجد الرئيسي. استخدم بيانات الربط اليدوي وراجع البصمة على الجهازين.',
        );
      }
      return 'تم العثور على أجهزة للربط. اختَر الرئيسي وراجع البصمة وأدخل كود الربط لأول مرة.';
    }
    step('التحقق من بصمة الرئيسي وإعادة الاتصال');
    final direct = LanEndpoint(
      hostId: saved.hostId,
      name: saved.name,
      address: address,
      port: saved.port,
      certificateSha256: saved.certificateSha256,
    );
    await _verifyPairedEndpoint(direct, config!.deviceToken!);
    return _connectVerified(direct);
  }

  Future<void> _verifyPairedEndpoint(LanEndpoint endpoint, String token) async {
    final probe = LanTransport(endpoint, token);
    try {
      await probe.verifyPairing().timeout(const Duration(seconds: 6));
    } on LanAuthorizationException {
      rethrow;
    } on TimeoutException {
      throw const CenterException(
        'الرئيسي لا يرد على طلب التحقق. جرّب إصلاح الاتصال عليه.',
      );
    } on CenterException catch (error) {
      throw CenterException(
        'المنفذ متاح لكن تعذّر تأكيد هوية الرئيسي وخدمة الربط. راجع البصمة على الجهازين. تم الاحتفاظ بالربط المحفوظ.',
        cause: error,
      );
    } finally {
      probe.close();
    }
  }

  Future<String> _connectVerified(LanEndpoint direct) async {
    final config = _configuration!;
    final saved = config.endpoint!;
    if (saved.address != direct.address ||
        saved.port != direct.port ||
        !activeStore.isRemote) {
      await _activateClient(
        config.copyWith(mode: LanMode.client, endpoint: direct),
        persist: true,
      );
    }
    await _checkConnection(recoverAddress: false);
    if (_status != LanConnectionStatus.connected) {
      throw const CenterException(
        'الكابل يصل للرئيسي، لكن الربط المحفوظ لم يتأكد. راجع صلاحية ربط الجهاز ثم أعد الاتصال.',
      );
    }
    return 'تم التحقق من الرئيسي والاتصال به. تقدر تسجّل دخولك الآن.';
  }

  Future<void> _testCablePort(String address, int port) async {
    try {
      final socket = await Socket.connect(
        address,
        port,
        timeout: const Duration(seconds: 4),
      );
      socket.destroy();
      reportLan('lan.probe', 'connect', metrics: {'port': port});
    } on SocketException catch (error) {
      reportLan('lan.probe', 'connect', error: error, metrics: {'port': port});
      throw CenterException(
        clientOnly
            ? 'الساكند جاهز، لكن مفيش اتصال بالرئيسي على $address:$port. شغّل إصلاح الاتصال على الرئيسي وراجع الكابل ثم أعد المحاولة.'
            : 'السيرفر يعمل داخليًا لكن عنوان الكابل $address لا يستجيب على المنفذ $port. راجع توصيل الكابل.',
        cause: error,
      );
    }
  }

  Future<void> _checkLocalServer() async {
    if (!_hostProcess.isRunning || _hostReady == null) {
      throw const CenterException('السيرفر المحلي متوقف.');
    }
    final probe = LanTransport(_hostReady!.endpoint, '');
    try {
      await probe.health();
    } finally {
      probe.close();
    }
  }

  Future<void> testConnection() => _exclusive(() async {
    if (isHost) {
      await _checkLocalServer();
      return;
    }
    if (!activeStore.isRemote) {
      throw const CenterException(
        'هذا الجهاز يعمل مستقلًا؛ لا يوجد ربط لاختباره.',
      );
    }
    await _checkConnection(recoverAddress: true);
    if (_status != LanConnectionStatus.connected) {
      throw const CenterException(
        'تعذر الوصول للجهاز الرئيسي. لم تُحفظ عمليات دون اتصال.',
      );
    }
  });

  Future<void> _checkConnection({
    required bool recoverAddress,
    bool waitForChanges = false,
  }) async {
    try {
      await _verifyConnection(waitForChanges: waitForChanges);
      _status = LanConnectionStatus.connected;
      reportLan('lan.connection', 'connected');
      return;
    } catch (error, stackTrace) {
      reportProblem(error, stackTrace, operation: 'lan.connection');
      _status = LanConnectionStatus.disconnected;
      reportLan('lan.connection', 'disconnected', error: error);
    }
    if (!recoverAddress) return;
    final saved = _configuration!.endpoint!;
    List<LanEndpoint> discovered;
    try {
      discovered = await _searchHosts();
    } catch (error, stackTrace) {
      reportProblem(error, stackTrace, operation: 'lan.connection');
      return;
    }
    final matching = discovered
        .where(
          (endpoint) =>
              endpoint.hostId == saved.hostId &&
              endpoint.certificateSha256 == saved.certificateSha256,
        )
        .firstOrNull;
    reportLan(
      'lan.address_recovery',
      'address_match',
      metrics: {
        'hosts': discovered.length,
        'matches': matching == null ? 0 : 1,
      },
    );
    if (matching == null ||
        (matching.address == saved.address && matching.port == saved.port)) {
      return;
    }
    try {
      await _verifyPairedEndpoint(matching, _configuration!.deviceToken!);
      await _activateClient(
        _configuration!.copyWith(endpoint: matching),
        persist: true,
      );
      await _verifyConnection();
      _status = LanConnectionStatus.connected;
      reportLan('lan.address_recovery', 'address_changed');
    } catch (error, stackTrace) {
      reportProblem(error, stackTrace, operation: 'lan.connection');
      _status = LanConnectionStatus.disconnected;
      reportLan('lan.address_recovery', 'address_changed', error: error);
    }
  }

  Future<void> _verifyConnection({bool waitForChanges = false}) async {
    await activeStore.refreshRemote(waitForChanges: waitForChanges);
    if (!activeStore.remoteConnected) {
      throw const CenterException('تعذر تأكيد الاتصال بالجهاز الرئيسي.');
    }
  }

  /// Attach fresh, read-only evidence to the secondary's support export.
  Future<void> recordClientDiagnostics(ProblemLog log) async {
    final saved = _configuration?.endpoint;
    final metrics = <String, int>{
      'paired': _configuration?.deviceToken?.isNotEmpty == true ? 1 : 0,
      'signedIn': activeStore.currentUser == null ? 0 : 1,
      'connected': activeStore.remoteConnected ? 1 : 0,
      if (saved != null)
        'savedCableHost': saved.address == '10.77.0.10' ? 1 : 0,
    };
    String? address = saved?.address;
    try {
      final adapters = await NetworkInterface.list(
        type: InternetAddressType.IPv4,
      ).timeout(const Duration(seconds: 3));
      final cable = adapters.any(
        (nic) => nic.addresses.any((ip) => ip.address == '10.77.0.1'),
      );
      if (cable) address ??= '10.77.0.10';
      metrics['adapters'] = adapters.length;
      metrics['cableClient'] = cable ? 1 : 0;
      await log.recordLan('lan.probe', 'adapter', metrics: metrics);
    } catch (error) {
      await log.recordLan(
        'lan.probe',
        'adapter',
        metrics: metrics,
        error: error,
      );
    }
    if (address != null) {
      final port = saved?.port ?? 43873;
      try {
        final socket = await Socket.connect(
          address,
          port,
          timeout: const Duration(seconds: 3),
        );
        socket.destroy();
        await log.recordLan('lan.probe', 'connect', metrics: {'port': port});
      } catch (error) {
        await log.recordLan(
          'lan.probe',
          'connect',
          error: error,
          metrics: {'port': port},
        );
      }
    }
    if (saved != null) {
      final probe = LanTransport(saved, '');
      try {
        await probe.health().timeout(const Duration(seconds: 4));
        await log.recordLan('lan.probe', 'identity');
      } catch (error) {
        await log.recordLan('lan.probe', 'identity', error: error);
      } finally {
        probe.close();
      }
    }
    try {
      final hosts = await _searchHosts().timeout(const Duration(seconds: 4));
      await log.recordLan(
        'lan.probe',
        'discovery',
        metrics: {
          'hosts': hosts.length,
          'matches': hosts
              .where(
                (host) =>
                    host.hostId == saved?.hostId &&
                    host.certificateSha256 == saved?.certificateSha256,
              )
              .length,
        },
      );
    } catch (error) {
      await log.recordLan('lan.probe', 'discovery', error: error);
    }
  }

  void _requireHostStaff() {
    if (clientOnly) {
      throw const CenterException(
        'نسخة الجهاز الفرعي لا تعمل كسيرفر أو جهاز مستقل.',
      );
    }
    if (!canConfigureHost) {
      throw const CenterException(
        'سجّل دخول الموظف على الجهاز الرئيسي لتشغيل السيرفر وإدارة الأجهزة.',
      );
    }
  }

  Future<void> startHost({String? name}) => _exclusive(() async {
    _requireHostStaff();
    if (_hostProcess.isRunning) {
      throw const CenterException('السيرفر المحلي يعمل بالفعل.');
    }
    final config = _configuration;
    if (config == null) throw const CenterException('انتظر تهيئة ربط الأجهزة.');
    final hostName = (name ?? config.deviceName).trim();
    if (hostName.isEmpty || hostName.length > 120) {
      throw const CenterException('اكتب اسمًا للجهاز من حرف إلى ١٢٠ حرفًا.');
    }
    final candidate = config.copyWith(mode: LanMode.host, deviceName: hostName);
    try {
      await _startHost(candidate);
    } catch (_) {
      _status = isHost
          ? LanConnectionStatus.disconnected
          : LanConnectionStatus.standalone;
      rethrow;
    }
    try {
      await _settings.save(candidate);
      _configuration = candidate;
    } catch (_) {
      await _stopHostResources();
      _status = LanConnectionStatus.standalone;
      rethrow;
    }
    await _loadDevices();
  });

  Future<void> _startHost(
    LanConfiguration candidate, {
    bool permissionsReady = false,
  }) async {
    await _stopHostResources();
    if (!permissionsReady) await _prepareHostNetwork();
    final bridge = await CenterStoreHostBridge.start(localStore);
    try {
      final ready = await _hostProcess.start(
        dataDirectory: File(localStore.databasePath).parent.path,
        upstreamUrl: bridge.uri.toString(),
        upstreamSecret: bridge.secret,
        name: candidate.deviceName,
      );
      _bridge = bridge;
      _hostReady = ready;
      _pairingCode = ready.pairingCode;
      _pairingExpiresAt = ready.pairingExpiresAt;
      _status = LanConnectionStatus.hosting;
      _exitSubscription = _hostProcess.exitCodes.listen((code) {
        if (_configuration?.mode == LanMode.host && !_closed) {
          reportProblem(
            CenterException('توقفت خدمة الربط المحلي (رمز الخروج: $code).'),
            StackTrace.current,
            operation: 'lan.host_exit',
          );
          _status = LanConnectionStatus.disconnected;
          _hostReady = null;
          _pairingCode = null;
          _notify();
        }
      });
    } catch (_) {
      await bridge.close();
      rethrow;
    }
  }

  Future<void> _prepareHostNetwork() async {
    _networkPreparationError = null;
    if (!supportsNetworkRepair) return;
    try {
      await _prepareNetwork();
      reportLan('lan.control', 'config');
    } catch (error, stackTrace) {
      // Keep local reception and existing allowances usable after a denied UAC.
      _networkPreparationError = error is CenterException
          ? error.message
          : 'تعذر تجهيز صلاحيات الشبكة. اضغط إصلاح صلاحيات الشبكة وأعد المحاولة.';
      reportProblem(error, stackTrace, operation: 'lan.host_start');
    }
  }

  Future<void> _stopHostResources() async {
    await _exitSubscription?.cancel();
    _exitSubscription = null;
    await _hostProcess.stop();
    await _bridge?.close();
    _bridge = null;
    _hostReady = null;
    _pairingCode = null;
    _pairingExpiresAt = null;
    _devices = [];
  }

  Future<void> stopHost() => _exclusive(() async {
    _requireHostStaff();
    final candidate = _configuration!.copyWith(mode: LanMode.standalone);
    await _settings.save(candidate);
    await _stopHostResources();
    _configuration = candidate;
    _status = LanConnectionStatus.standalone;
  });

  Future<void> useStandalone() => _exclusive(() async {
    if (clientOnly) {
      throw const CenterException(
        'نسخة الجهاز الفرعي تعمل ببيانات الجهاز الرئيسي فقط؛ لا يوجد وضع محلي مستقل.',
      );
    }
    if (isHost) _requireHostStaff();
    await activeStore.prepareLanSwitch();
    final candidate = _configuration!.copyWith(mode: LanMode.standalone);
    await _settings.save(candidate);
    await _stopHostResources();
    final previous = _activeStore;
    previous.signOut();
    localStore.signOut();
    _activeStore = localStore;
    _transport?.close();
    _transport = null;
    _configuration = candidate;
    _status = LanConnectionStatus.standalone;
    _notify();
    if (!identical(previous, localStore)) await previous.close();
  });

  Future<void> _loadDevices() async {
    _devices = await _hostProcess.devices();
  }

  Future<void> refreshDevices() => _exclusive(() async {
    _requireHostStaff();
    if (!isHost || !_hostProcess.isRunning) {
      throw const CenterException('شغّل السيرفر المحلي أولًا.');
    }
    await _loadDevices();
  });
  Future<void> renewPairingCode() => _exclusive(() async {
    _requireHostStaff();
    if (!isHost || !_hostProcess.isRunning) {
      throw const CenterException('شغّل السيرفر المحلي أولًا.');
    }
    final result = await _hostProcess.controlPairing();
    final code = result['pairingCode'];
    final expires = result['expiresAt'];
    if (code is! String ||
        !RegExp(r'^\d{6}$').hasMatch(code) ||
        expires is! String ||
        DateTime.tryParse(expires) == null) {
      throw const CenterException('تعذر إصدار رمز ربط جديد.');
    }
    _pairingCode = code;
    _pairingExpiresAt = DateTime.parse(expires);
  });
  Future<void> revokeDevice(String id) => _exclusive(() async {
    _requireHostStaff();
    if (!isHost || !_hostProcess.isRunning) {
      throw const CenterException('شغّل السيرفر المحلي أولًا.');
    }
    await _hostProcess.revokeDevice(id);
    await _loadDevices();
  });

  Future<void> close() async {
    if (_closed) return;
    _pollTimer?.cancel();
    await _queue;
    if (_closed) return;
    _closed = true;
    await _stopHostResources();
    await _hostProcess.dispose();
    _transport?.close();
    _transport = null;
    if (!identical(_activeStore, localStore)) await _activeStore.close();
  }

  @override
  void dispose() {
    _disposed = true;
    _pollTimer?.cancel();
    super.dispose();
  }
}
