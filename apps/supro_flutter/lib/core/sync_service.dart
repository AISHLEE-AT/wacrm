import 'package:flutter/foundation.dart';
import 'api_client.dart';
import 'env.dart';

class ParityState {
  final String version;
  final String minFlutterVersion;
  final String apkDownloadUrl;
  final bool updateRequired;
  final bool syncedFromServer;
  final Map<String, dynamic> modules;
  final Map<String, dynamic> officialEmails;

  const ParityState({
    required this.version,
    required this.minFlutterVersion,
    required this.apkDownloadUrl,
    required this.updateRequired,
    required this.syncedFromServer,
    required this.modules,
    required this.officialEmails,
  });

  factory ParityState.defaults() => const ParityState(
        version: AppEnv.appVersion,
        minFlutterVersion: AppEnv.appVersion,
        apkDownloadUrl: '${AppEnv.r2Url}/supro-app.apk',
        updateRequired: false,
        syncedFromServer: false,
        modules: {},
        officialEmails: {
          'support': AppEnv.supportEmail,
          'hello': AppEnv.helloEmail,
          'admin': AppEnv.adminEmail,
          'privacy': AppEnv.privacyEmail,
          'legal': AppEnv.legalEmail,
          'partners': AppEnv.partnersEmail,
          'grievance': AppEnv.grievanceEmail,
        },
      );
}

/// Synchronizes live Web-Flutter module metadata, official contacts, and
/// minimum required build version from OCI (`/api/system/parity`).
class SyncService {
  static ParityState current = ParityState.defaults();
  static bool _syncInFlight = false;

  static int _compareSemver(String a, String b) {
    final pa = a.split('.').map((e) => int.tryParse(e.replaceAll(RegExp(r'\D.*'), '')) ?? 0).toList();
    final pb = b.split('.').map((e) => int.tryParse(e.replaceAll(RegExp(r'\D.*'), '')) ?? 0).toList();
    for (int i = 0; i < 3; i++) {
      final va = i < pa.length ? pa[i] : 0;
      final vb = i < pb.length ? pb[i] : 0;
      if (va != vb) return va.compareTo(vb);
    }
    return 0;
  }

  static Future<ParityState> syncParityManifest() async {
    if (_syncInFlight) return current;
    _syncInFlight = true;
    try {
      final data = await ApiClient.getJson(
        '/api/system/parity',
        cacheKey: 'system_parity_v1',
        ttlSeconds: 900,
        timeout: const Duration(seconds: 4),
      );
      if (data is Map<String, dynamic>) {
        final remoteVersion = (data['version'] ?? AppEnv.appVersion).toString();
        final minVer = (data['min_flutter_version'] ?? AppEnv.appVersion).toString();
        final urls = (data['urls'] is Map ? data['urls'] : const {}) as Map;
        final apkUrl = (urls['apk_arm64'] ?? '${AppEnv.r2Url}/supro-app.apk').toString();
        final modules = (data['modules'] is Map ? Map<String, dynamic>.from(data['modules'] as Map) : <String, dynamic>{});
        final emails = (data['official_emails'] is Map ? Map<String, dynamic>.from(data['official_emails'] as Map) : current.officialEmails);

        final needsUpdate = _compareSemver(AppEnv.appVersion, minVer) < 0;
        current = ParityState(
          version: remoteVersion,
          minFlutterVersion: minVer,
          apkDownloadUrl: apkUrl,
          updateRequired: needsUpdate,
          syncedFromServer: true,
          modules: modules,
          officialEmails: emails,
        );
      }
    } catch (e) {
      debugPrint('[SyncService] Parity check deferred (offline cache fallback): $e');
    } finally {
      _syncInFlight = false;
    }
    return current;
  }
}
