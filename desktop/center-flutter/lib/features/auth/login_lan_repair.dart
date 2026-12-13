import 'package:flutter/material.dart';

import '../../domain/models.dart';
import '../../lan/lan_controller.dart';
import '../../shared/problem_reporting.dart';
import '../../shared/scrollable_dialog.dart';

class LoginLanRepair extends StatelessWidget {
  const LoginLanRepair({
    super.key,
    required this.controller,
    this.enabled = true,
  });

  final LanController controller;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    if (!controller.supportsLoginRepair) return const SizedBox.shrink();
    return FilledButton.tonalIcon(
      key: const Key('auth-repair-lan'),
      onPressed: !enabled || controller.isBusy
          ? null
          : () => showDialog<void>(
              context: context,
              barrierDismissible: false,
              builder: (_) => _RepairProgress(controller),
            ),
      icon: const Icon(Icons.cable),
      label: Text(
        controller.clientOnly
            ? 'إصلاح اتصال الساكند تلقائيًا'
            : 'إصلاح اتصال الرئيسي تلقائيًا',
      ),
    );
  }
}

class _RepairProgress extends StatefulWidget {
  const _RepairProgress(this.controller);
  final LanController controller;

  @override
  State<_RepairProgress> createState() => _RepairProgressState();
}

class _RepairProgressState extends State<_RepairProgress> {
  final _steps = <String>[];
  final _warnings = <int, String>{};
  bool _offerCableAddress = false;
  String? _result;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _run();
  }

  Future<void> _run({bool addCableAddress = false}) async {
    setState(() {
      _steps.clear();
      _warnings.clear();
      _offerCableAddress = false;
      _result = null;
      _failed = false;
    });
    try {
      final message = await widget.controller.repairAtLogin(
        (step) {
          if (mounted) setState(() => _steps.add(step));
        },
        warning: (notice) {
          if (mounted) setState(() => _warnings[_steps.length - 1] = notice);
        },
        addCableAddress: addCableAddress,
      );
      if (mounted) setState(() => _result = message);
    } catch (error, stack) {
      reportProblem(error, stack, operation: 'ui.lan_settings_page');
      if (!mounted) return;
      setState(() {
        _failed = true;
        _offerCableAddress =
            !widget.controller.clientOnly &&
            error is CenterException &&
            error.diagnosticCode == 35;
        _result = error is CenterException
            ? error.message
            : 'تعذّر إكمال الفحص. راجع توصيل الكابل وصلاحيات ويندوز ثم أعد المحاولة.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final running = _result == null;
    final colors = Theme.of(context).colorScheme;
    return PopScope(
      canPop: !running,
      child: ScrollableMassarDialog(
        width: 480,
        title: Text(
          widget.controller.clientOnly ? 'فحص ربط الساكند' : 'فحص ربط الرئيسي',
        ),
        content: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            for (var i = 0; i < _steps.length; i++)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(
                  children: [
                    if (_warnings.containsKey(i))
                      Icon(
                        Icons.info_outline,
                        color: _failed ? colors.error : colors.secondary,
                      )
                    else if (i == _steps.length - 1 && running)
                      const SizedBox.square(
                        dimension: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    else if (i == _steps.length - 1 && _failed)
                      Icon(Icons.error_outline, color: colors.error)
                    else
                      Icon(Icons.check_circle_outline, color: colors.primary),
                    const SizedBox(width: 10),
                    Expanded(child: Text(_warnings[i] ?? _steps[i])),
                  ],
                ),
              ),
            const SizedBox(height: 12),
            Semantics(
              liveRegion: true,
              child: Text(
                _result ??
                    'لو ظهر طلب من ويندوز، وافق على صلاحية المسؤول لإكمال الإصلاح.',
                style: TextStyle(
                  color: _failed ? colors.error : colors.onSurface,
                ),
              ),
            ),
          ],
        ),
        actions: [
          if (!running)
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('إغلاق'),
            ),
          if (_offerCableAddress)
            FilledButton(
              onPressed: () => _run(addCableAddress: true),
              child: const Text('الكابل مباشر • أضف عنوان مسار'),
            )
          else if (_failed)
            FilledButton(onPressed: _run, child: const Text('إعادة المحاولة')),
        ],
      ),
    );
  }
}
