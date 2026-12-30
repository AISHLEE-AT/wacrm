import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'env.dart';
import 'offline_cache_service.dart';

/// Event emitted over Server-Sent Events (/api/events/stream)
class SseEvent {
  final String name;
  final Map<String, dynamic> data;
  SseEvent(this.name, this.data);
}

/// Persistent HTTP Keep-Alive & SSE Client for SuprO Flutter.
/// Reuses one TCP/TLS connection across Cloudflare Edge -> OCI Express
/// and automatically falls back to OfflineCacheService on rural network drops.
class ApiClient {
  static final http.Client _client = http.Client();

  static Uri _uri(String pathOrUrl, [Map<String, String>? query]) {
    final base = pathOrUrl.startsWith('http') ? pathOrUrl : '${AppEnv.apiUrl}$pathOrUrl';
    final parsed = Uri.parse(base);
    if (query == null || query.isEmpty) return parsed;
    return parsed.replace(queryParameters: {...parsed.queryParameters, ...query});
  }

  static Future<dynamic> getJson(
    String pathOrUrl, {
    Map<String, String>? query,
    String? cacheKey,
    int ttlSeconds = 3600,
    Duration timeout = const Duration(seconds: 8),
  }) async {
    Future<dynamic> fetchNetwork() async {
      final res = await _client
          .get(
            _uri(pathOrUrl, query),
            headers: const {'Accept': 'application/json'},
          )
          .timeout(timeout);
      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw HttpException('HTTP ${res.statusCode}: ${res.body}');
      }
      return jsonDecode(utf8.decode(res.bodyBytes));
    }

    if (cacheKey != null && cacheKey.isNotEmpty) {
      return OfflineCacheService.getOrFetch<dynamic>(
        cacheKey: cacheKey,
        ttlSeconds: ttlSeconds,
        fetcher: fetchNetwork,
      );
    }
    return fetchNetwork();
  }

  static Future<dynamic> postJson(
    String pathOrUrl,
    Map<String, dynamic> body, {
    Duration timeout = const Duration(seconds: 10),
  }) async {
    final res = await _client
        .post(
          _uri(pathOrUrl),
          headers: const {'Content-Type': 'application/json', 'Accept': 'application/json'},
          body: jsonEncode(body),
        )
        .timeout(timeout);
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw HttpException('HTTP ${res.statusCode}: ${res.body}');
    }
    return jsonDecode(utf8.decode(res.bodyBytes));
  }

  static Future<dynamic> patchJson(
    String pathOrUrl,
    Map<String, dynamic> body, {
    Duration timeout = const Duration(seconds: 8),
  }) async {
    final res = await _client
        .patch(
          _uri(pathOrUrl),
          headers: const {'Content-Type': 'application/json', 'Accept': 'application/json'},
          body: jsonEncode(body),
        )
        .timeout(timeout);
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw HttpException('HTTP ${res.statusCode}: ${res.body}');
    }
    return jsonDecode(utf8.decode(res.bodyBytes));
  }

  /// Subscribes to Server-Sent Events on /api/events/stream with automatic reconnect.
  /// Returns a handle whose [cancel()] closes the underlying stream cleanly.
  static SseSubscription subscribeSse(
    List<String> channels, {
    required void Function(SseEvent event) onEvent,
    void Function(bool connected)? onConnectionChange,
  }) {
    return SseSubscription(
      channels: channels,
      onEvent: onEvent,
      onConnectionChange: onConnectionChange,
    )..start();
  }
}

class SseSubscription {
  final List<String> channels;
  final void Function(SseEvent event) onEvent;
  final void Function(bool connected)? onConnectionChange;

  bool _disposed = false;
  HttpClient? _httpClient;
  StreamSubscription<String>? _lineSub;
  int _retryAttempt = 0;

  SseSubscription({
    required this.channels,
    required this.onEvent,
    this.onConnectionChange,
  });

  void start() {
    _connect();
  }

  Future<void> _connect() async {
    if (_disposed) return;
    _httpClient?.close(force: true);
    _httpClient = HttpClient()..connectionTimeout = const Duration(seconds: 10);

    try {
      final uri = Uri.parse('${AppEnv.apiUrl}/api/events/stream')
          .replace(queryParameters: {'channels': channels.join(',')});
      final req = await _httpClient!.getUrl(uri);
      req.headers.set(HttpHeaders.acceptHeader, 'text/event-stream');
      req.headers.set(HttpHeaders.cacheControlHeader, 'no-cache');
      final resp = await req.close();

      if (resp.statusCode != 200) {
        throw HttpException('SSE HTTP ${resp.statusCode}');
      }

      _retryAttempt = 0;
      onConnectionChange?.call(true);

      String currentEvent = 'message';
      final dataBuf = StringBuffer();

      _lineSub = resp
          .transform(utf8.decoder)
          .transform(const LineSplitter())
          .listen(
        (line) {
          if (_disposed) return;
          if (line.isEmpty) {
            if (dataBuf.isNotEmpty) {
              try {
                final decoded = jsonDecode(dataBuf.toString());
                if (decoded is Map<String, dynamic>) {
                  onEvent(SseEvent(currentEvent, decoded));
                }
              } catch (_) {}
            }
            currentEvent = 'message';
            dataBuf.clear();
            return;
          }
          if (line.startsWith(':')) return;
          if (line.startsWith('event:')) {
            currentEvent = line.substring(6).trim();
          } else if (line.startsWith('data:')) {
            if (dataBuf.isNotEmpty) dataBuf.write('\n');
            dataBuf.write(line.substring(5).trim());
          }
        },
        onError: (_) => _scheduleReconnect(),
        onDone: () => _scheduleReconnect(),
        cancelOnError: true,
      );
    } catch (e) {
      debugPrint('[SSE] Connection error ($channels): $e');
      _scheduleReconnect();
    }
  }

  void _scheduleReconnect() {
    onConnectionChange?.call(false);
    _lineSub?.cancel();
    _lineSub = null;
    if (_disposed) return;
    _retryAttempt = (_retryAttempt + 1).clamp(1, 5);
    final delaySeconds = _retryAttempt * 3;
    Future.delayed(Duration(seconds: delaySeconds), () {
      if (!_disposed) _connect();
    });
  }

  void cancel() {
    _disposed = true;
    _lineSub?.cancel();
    _lineSub = null;
    _httpClient?.close(force: true);
    _httpClient = null;
  }
}
