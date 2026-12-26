// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../data/directory_repository.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';

/// Chiều cao cố định một thẻ hệ thống (lưới không giật khi cuộn, không chồng lấn ở mọi cỡ - PLAN mục 4).
const systemTileHeight = 132.0;

/// Phần không phải chữ (lề, khoảng cách) giữ nguyên; phần chữ lớn theo cỡ chữ hệ thống.
double systemTileExtent(BuildContext context) => 28 + (systemTileHeight - 28) * textFactor(context);

/// Tên miền đích của một hệ thống.
String systemHost(SystemDto s) => Uri.tryParse(s.url)?.host ?? s.url;

/// Thẻ một hệ thống: chạm để mở bằng trình duyệt của hệ điều hành; nút ghim riêng; nút ⋮ cho giám sát truy cập.
class SystemTile extends StatelessWidget {
  const SystemTile({
    super.key,
    required this.system,
    required this.onOpen,
    required this.onTogglePin,
    this.onToggleMonitor,
    this.onCheckNow,
  });

  final SystemDto system;
  final VoidCallback onOpen;
  final VoidCallback onTogglePin;
  final VoidCallback? onToggleMonitor;
  final VoidCallback? onCheckNow;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final host = systemHost(system);
    final moved = system.movedFrom != null;
    return Card(
      clipBehavior: Clip.antiAlias,
      child: Stack(
        children: [
          Positioned.fill(
            child: Semantics(
              button: true,
              label: moved ? l.movedSemantics(system.name, host) : l.directoryOpenSemantics(system.name),
              excludeSemantics: true,
              child: InkWell(
                key: ValueKey('open-${system.id}'),
                onTap: onOpen,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(TsSpace.s4, TsSpace.s3, 48, TsSpace.s3),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        system.name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: t.titleMedium?.copyWith(fontSize: TsFontSize.bodyWebLg, height: 1.3),
                      ),
                      const SizedBox(height: TsSpace.s1),
                      Expanded(
                        child: Text(
                          system.description,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: t.bodySmall?.copyWith(color: p.textSecondary, height: 1.4),
                        ),
                      ),
                      Row(
                        children: [
                          Icon(
                            moved ? Icons.warning_amber_rounded : Icons.open_in_new,
                            key: moved ? ValueKey('moved-${system.id}') : null,
                            size: 14,
                            color: moved ? p.warning : p.textMuted,
                          ),
                          const SizedBox(width: TsSpace.s1),
                          Flexible(
                            child: Text(
                              moved ? l.movedBadge(host) : host,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: t.labelSmall?.copyWith(color: moved ? p.warning : p.textMuted),
                            ),
                          ),
                          if (system.sso) ...[const SizedBox(width: TsSpace.s2), _SsoBadge(label: l.directorySso)],
                          if (system.monitor) ...[
                            const SizedBox(width: TsSpace.s2),
                            Tooltip(
                              message: l.systemMonitored,
                              child: Icon(
                                Icons.monitor_heart_outlined,
                                key: ValueKey('monitored-${system.id}'),
                                size: 14,
                                color: p.textMuted,
                                semanticLabel: l.systemMonitored,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          Positioned(
            top: 0,
            right: 0,
            child: IconButton(
              key: ValueKey('pin-${system.id}'),
              tooltip: system.pinned ? l.directoryUnpin(system.name) : l.directoryPin(system.name),
              isSelected: system.pinned,
              icon: Icon(Icons.push_pin_outlined, color: p.textMuted),
              selectedIcon: Icon(Icons.push_pin, color: p.primary),
              onPressed: onTogglePin,
            ),
          ),
          if (onToggleMonitor != null || onCheckNow != null)
            Positioned(
              bottom: 0,
              right: 0,
              child: PopupMenuButton<_Action>(
                key: ValueKey('actions-${system.id}'),
                tooltip: l.systemActions(system.name),
                icon: Icon(Icons.more_vert, color: p.textMuted),
                onSelected: (a) => switch (a) {
                  _Action.monitor => onToggleMonitor?.call(),
                  _Action.checkNow => onCheckNow?.call(),
                },
                itemBuilder: (_) => [
                  if (onToggleMonitor != null)
                    PopupMenuItem(
                      value: _Action.monitor,
                      child: ListTile(
                        leading: Icon(system.monitor ? Icons.visibility_off_outlined : Icons.monitor_heart_outlined),
                        title: Text(system.monitor ? l.systemMonitorOff : l.systemMonitorOn),
                      ),
                    ),
                  if (onCheckNow != null)
                    PopupMenuItem(
                      value: _Action.checkNow,
                      child: ListTile(leading: const Icon(Icons.network_check), title: Text(l.systemCheckNow)),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _SsoBadge extends StatelessWidget {
  const _SsoBadge({required this.label});
  final String label;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(TsRadius.sm),
        border: Border.all(color: p.borderStrong),
      ),
      child: Text(
        label,
        style: TextStyle(fontSize: TsFontSize.xs, color: p.textSecondary),
      ),
    );
  }
}

enum _Action { monitor, checkNow }
