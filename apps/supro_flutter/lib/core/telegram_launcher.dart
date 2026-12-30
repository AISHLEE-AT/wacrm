import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';

class TelegramLinkBundle {
  final String username;
  final String? startParam;
  final Uri tgSchemeUri;
  final Uri mirrorWebUri;
  final Uri tmeWebUri;

  const TelegramLinkBundle({
    required this.username,
    required this.startParam,
    required this.tgSchemeUri,
    required this.mirrorWebUri,
    required this.tmeWebUri,
  });
}

/// Opens Telegram bots (such as @Aishleetech_bot) directly via the native
/// `tg://resolve` URI scheme so Indian ISPs blocking `t.me` DNS never cause
/// browser `ERR_NAME_NOT_RESOLVED` failures inside Custom Tabs or WebViews.
class TelegramLauncher {
  static const String defaultBotUsername = 'Aishleetech_bot';
  static const String telegramPlayStoreUrl =
      'https://play.google.com/store/apps/details?id=org.telegram.messenger';

  static TelegramLinkBundle resolveLinks({
    String? rawUrl,
    String? startParam,
    String defaultUsername = defaultBotUsername,
  }) {
    String username = defaultUsername.replaceFirst('@', '').trim();
    String? start = (startParam != null && startParam.trim().isNotEmpty)
        ? startParam.trim()
        : null;

    final trimmed = (rawUrl ?? '').trim();
    if (trimmed.isNotEmpty) {
      final parsed = Uri.tryParse(trimmed);
      if (parsed != null) {
        if (parsed.scheme == 'tg') {
          final d = parsed.queryParameters['domain']?.trim();
          if (d != null && d.isNotEmpty) username = d;
          final s = parsed.queryParameters['start']?.trim();
          if (start == null && s != null && s.isNotEmpty) start = s;
        } else {
          final segs = parsed.pathSegments.where((s) => s.isNotEmpty).toList();
          if (segs.isNotEmpty && segs.first != 'joinchat' && !segs.first.startsWith('+')) {
            username = segs.first.replaceFirst('@', '').trim();
          }
          final s = parsed.queryParameters['start']?.trim();
          if (start == null && s != null && s.isNotEmpty) start = s;
        }
      }
    }

    if (username.isEmpty) username = defaultBotUsername;

    final tgQuery = <String, String>{'domain': username};
    final webQuery = <String, String>{};
    if (start != null && start.isNotEmpty) {
      tgQuery['start'] = start;
      webQuery['start'] = start;
    }

    final tgSchemeUri = Uri(
      scheme: 'tg',
      host: 'resolve',
      queryParameters: tgQuery,
    );

    final mirrorWebUri = Uri(
      scheme: 'https',
      host: 'telegram.me',
      pathSegments: [username],
      queryParameters: webQuery.isEmpty ? null : webQuery,
    );

    final tmeWebUri = Uri(
      scheme: 'https',
      host: 't.me',
      pathSegments: [username],
      queryParameters: webQuery.isEmpty ? null : webQuery,
    );

    return TelegramLinkBundle(
      username: username,
      startParam: start,
      tgSchemeUri: tgSchemeUri,
      mirrorWebUri: mirrorWebUri,
      tmeWebUri: tmeWebUri,
    );
  }

  /// Launches the installed Telegram app via `tg://resolve` directly, falling back
  /// to an interactive native assistance sheet instead of hitting an ISP-blocked
  /// `t.me` webpage when Telegram cannot be opened.
  static Future<bool> openBot(
    BuildContext context, {
    String? rawUrl,
    String? startParam,
  }) async {
    final links = resolveLinks(rawUrl: rawUrl, startParam: startParam);

    try {
      final openedNative = await launchUrl(
        links.tgSchemeUri,
        mode: LaunchMode.externalApplication,
      );
      if (openedNative) return true;
    } catch (_) {
      // Fall through to native fallback sheet cleanly without opening t.me browser error.
    }

    if (context.mounted) {
      await showFallbackSheet(context, links: links);
    }
    return false;
  }

  static Future<void> showFallbackSheet(
    BuildContext context, {
    TelegramLinkBundle? links,
    String? rawUrl,
    String? startParam,
  }) async {
    final resolved = links ?? resolveLinks(rawUrl: rawUrl, startParam: startParam);
    final handle = '@${resolved.username}';

    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF0F172A),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: const Color(0xFF38BDF8).withValues(alpha: 0.15),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(LucideIcons.send, color: Color(0xFF38BDF8), size: 18),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Connect $handle on Telegram',
                            style: const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w800,
                              fontSize: 15,
                            ),
                          ),
                          const Text(
                            'Direct tg:// launcher avoids Indian ISP t.me blocks',
                            style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFF1E293B),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    resolved.startParam != null && resolved.startParam!.isNotEmpty
                        ? 'If t.me fails on your mobile network: open the Telegram app, search $handle, tap Start, or enter code via /start ${resolved.startParam}'
                        : 'If t.me is blocked on your mobile network: open the Telegram app, search $handle, and tap Start for ₹0 daily Study & Quiz updates.',
                    style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12, height: 1.45),
                  ),
                ),
                const SizedBox(height: 14),
                ElevatedButton.icon(
                  onPressed: () async {
                    try {
                      await launchUrl(resolved.tgSchemeUri, mode: LaunchMode.externalApplication);
                    } catch (_) {}
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF0284C7),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  icon: const Icon(LucideIcons.send, size: 16),
                  label: const Text('Open Telegram App Directly (tg://)', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () async {
                          await Clipboard.setData(ClipboardData(text: handle));
                          if (ctx.mounted) {
                            ScaffoldMessenger.of(ctx).showSnackBar(
                              SnackBar(
                                backgroundColor: const Color(0xFF10B981),
                                content: Text('Copied $handle — paste into Telegram Search!'),
                              ),
                            );
                          }
                        },
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFF10B981),
                          side: const BorderSide(color: Color(0xFF10B981)),
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        icon: const Icon(LucideIcons.copy, size: 14),
                        label: Text('Copy $handle', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () async {
                          try {
                            await launchUrl(resolved.mirrorWebUri, mode: LaunchMode.externalApplication);
                          } catch (_) {}
                        },
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFFCBD5E1),
                          side: const BorderSide(color: Color(0xFF334155)),
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        icon: const Icon(LucideIcons.globe, size: 14),
                        label: const Text('Try telegram.me', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                TextButton.icon(
                  onPressed: () async {
                    try {
                      await launchUrl(
                        Uri.parse(telegramPlayStoreUrl),
                        mode: LaunchMode.externalApplication,
                      );
                    } catch (_) {}
                  },
                  icon: const Icon(LucideIcons.download, size: 14, color: Color(0xFF94A3B8)),
                  label: const Text(
                    'Need Telegram App? Install from Play Store',
                    style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
