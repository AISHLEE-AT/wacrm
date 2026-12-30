import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'dart:convert';
import 'dart:async';

import '../../../core/env.dart';

// ─── OCI User Model ──────────────────────────────────────────────────────────
class OciUser {
  final String id;
  final String phone;
  final String role;
  final String category;
  final String? name;
  final String? upiId;
  final String? location;
  final Map<String, dynamic> userMetadata;

  OciUser({
    required this.id,
    required this.phone,
    required this.role,
    required this.category,
    this.name,
    this.upiId,
    this.location,
    Map<String, dynamic>? userMetadata,
  }) : userMetadata = userMetadata ?? {
          'role': role,
          'category': category,
          'name': ?name,
          'upi_id': ?upiId,
          'location': ?location,
        };
}

// ─── 24-Hour WhatsApp Session Model & State ──────────────────────────────────
class WhatsAppSessionState {
  final bool isSessionActive;
  final double hoursRemaining;
  final DateTime? expiresAt;
  final DateTime? lastInboundAt;
  final bool isChecking;

  const WhatsAppSessionState({
    this.isSessionActive = false,
    this.hoursRemaining = 0.0,
    this.expiresAt,
    this.lastInboundAt,
    this.isChecking = false,
  });

  String get formattedRemaining {
    if (!isSessionActive || hoursRemaining <= 0) return 'Expired';
    final totalMinutes = (hoursRemaining * 60).round();
    final h = totalMinutes ~/ 60;
    final m = totalMinutes % 60;
    if (h > 0) return '${h}h ${m}m';
    return '${m}m';
  }

  double get progressFraction {
    if (!isSessionActive || hoursRemaining <= 0) return 0.0;
    final fraction = hoursRemaining / 24.0;
    return fraction.clamp(0.0, 1.0);
  }

  WhatsAppSessionState copyWith({
    bool? isSessionActive,
    double? hoursRemaining,
    DateTime? expiresAt,
    DateTime? lastInboundAt,
    bool? isChecking,
  }) {
    return WhatsAppSessionState(
      isSessionActive: isSessionActive ?? this.isSessionActive,
      hoursRemaining: hoursRemaining ?? this.hoursRemaining,
      expiresAt: expiresAt ?? this.expiresAt,
      lastInboundAt: lastInboundAt ?? this.lastInboundAt,
      isChecking: isChecking ?? this.isChecking,
    );
  }
}

class WhatsAppSessionNotifier extends Notifier<WhatsAppSessionState> {
  Timer? _ticker;

  @override
  WhatsAppSessionState build() {
    _initFromPrefs();
    _startTicker();
    ref.onDispose(() {
      _ticker?.cancel();
    });
    return const WhatsAppSessionState();
  }

  Future<void> _initFromPrefs() async {
    final prefs = await SharedPreferences.getInstance();
    final expiresStr = prefs.getString('whatsapp_window_expires_at');
    final lastInboundStr = prefs.getString('last_whatsapp_inbound_at');

    DateTime? expiresAt;
    DateTime? lastInboundAt;

    if (expiresStr != null) expiresAt = DateTime.tryParse(expiresStr);
    if (lastInboundStr != null) lastInboundAt = DateTime.tryParse(lastInboundStr);

    if (expiresAt != null) {
      _recalc(expiresAt, lastInboundAt);
    }
  }

  void _startTicker() {
    _ticker?.cancel();
    _ticker = Timer.periodic(const Duration(seconds: 30), (_) {
      if (state.expiresAt != null) {
        _recalc(state.expiresAt!, state.lastInboundAt);
      }
    });
  }

  void _recalc(DateTime expiresAt, DateTime? lastInboundAt) {
    final now = DateTime.now();
    final diffSec = expiresAt.difference(now).inSeconds;
    if (diffSec <= 0) {
      state = WhatsAppSessionState(
        isSessionActive: false,
        hoursRemaining: 0.0,
        expiresAt: expiresAt,
        lastInboundAt: lastInboundAt,
      );
    } else {
      final hours = double.parse((diffSec / 3600.0).toStringAsFixed(1));
      state = WhatsAppSessionState(
        isSessionActive: true,
        hoursRemaining: hours,
        expiresAt: expiresAt,
        lastInboundAt: lastInboundAt,
      );
    }
  }

  Future<void> updateFromApiData(Map<String, dynamic> data) async {
    final prefs = await SharedPreferences.getInstance();
    final bool active = data['is_whatsapp_session_active'] == true;
    final double hours = (data['whatsapp_hours_remaining'] ?? 0).toDouble();

    DateTime? expiresAt;
    DateTime? lastInboundAt;

    if (data['whatsapp_window_expires_at'] != null) {
      expiresAt = DateTime.tryParse(data['whatsapp_window_expires_at'].toString());
    } else if (active && hours > 0) {
      expiresAt = DateTime.now().add(Duration(minutes: (hours * 60).round()));
    }

    if (data['last_whatsapp_inbound_at'] != null) {
      lastInboundAt = DateTime.tryParse(data['last_whatsapp_inbound_at'].toString());
    }

    if (expiresAt != null) {
      await prefs.setString('whatsapp_window_expires_at', expiresAt.toIso8601String());
    }
    if (lastInboundAt != null) {
      await prefs.setString('last_whatsapp_inbound_at', lastInboundAt.toIso8601String());
    }

    if (expiresAt != null) {
      _recalc(expiresAt, lastInboundAt);
    } else {
      state = WhatsAppSessionState(
        isSessionActive: active,
        hoursRemaining: hours,
        expiresAt: expiresAt,
        lastInboundAt: lastInboundAt,
      );
    }
  }

  Future<void> renewSessionLocal24Hours() async {
    final now = DateTime.now();
    final expires = now.add(const Duration(hours: 24));
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('whatsapp_window_expires_at', expires.toIso8601String());
    await prefs.setString('last_whatsapp_inbound_at', now.toIso8601String());
    _recalc(expires, now);
  }

  Future<void> refreshSession([String? phone]) async {
    final targetPhone = phone ?? ref.read(currentUserPhoneProvider);
    if (targetPhone == null || targetPhone.isEmpty) return;

    state = state.copyWith(isChecking: true);
    try {
      final clean = targetPhone.replaceAll(RegExp(r'\D'), '');
      final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : clean;
      final res = await http.get(Uri.parse('${AppEnv.apiUrl}/api/auth/check?phone=$clean10')).timeout(const Duration(seconds: 6));
      if (res.statusCode == 200) {
        final data = json.decode(res.body);
        if (data is Map<String, dynamic>) {
          await updateFromApiData(data);
        }
      }
    } catch (_) {
    } finally {
      state = state.copyWith(isChecking: false);
    }
  }
}

final whatsAppSessionProvider = NotifierProvider<WhatsAppSessionNotifier, WhatsAppSessionState>(() {
  return WhatsAppSessionNotifier();
});

// ─── OCI Auth State ──────────────────────────────────────────────────────────
class OciAuthState {
  final bool isLoggedIn;
  final String? token;
  final OciUser? user;

  const OciAuthState({
    this.isLoggedIn = false,
    this.token,
    this.user,
  });

  String? get phone => user?.phone;

  OciAuthState copyWith({
    bool? isLoggedIn,
    String? token,
    OciUser? user,
  }) => OciAuthState(
    isLoggedIn: isLoggedIn ?? this.isLoggedIn,
    token: token ?? this.token,
    user: user ?? this.user,
  );
}

// ─── Auth State Notifier (Riverpod 3 Notifier) ────────────────────────────────
class OciAuthNotifier extends Notifier<OciAuthState> {
  @override
  OciAuthState build() {
    _loadFromPrefs();
    return const OciAuthState();
  }

  Future<void> _loadFromPrefs() async {
    final prefs = await SharedPreferences.getInstance();
    final token = prefs.getString('oci_auth_token');
    final phone = prefs.getString('user_phone');
    final userId = prefs.getString('user_id') ?? 'user_$phone';
    final role = prefs.getString('user_role') ?? 'user';
    final category = prefs.getString('user_category') ?? 'Traveller';
    final name = prefs.getString('user_name');
    final upi = prefs.getString('user_upi');
    final loc = prefs.getString('user_location');

    if (token != null && phone != null) {
      state = OciAuthState(
        isLoggedIn: true,
        token: token,
        user: OciUser(
          id: userId,
          phone: phone,
          role: role,
          category: category,
          name: name,
          upiId: upi,
          location: loc,
        ),
      );
    }
  }

  Future<void> setLoggedIn({
    required String token,
    required String phone,
    String? userId,
    String? role,
    String? category,
    String? name,
    String? upiId,
    String? location,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('oci_auth_token', token);
    await prefs.setString('user_phone', phone);
    if (userId != null) await prefs.setString('user_id', userId);
    if (role != null) await prefs.setString('user_role', role);
    if (category != null) await prefs.setString('user_category', category);
    if (name != null) await prefs.setString('user_name', name);
    if (upiId != null) await prefs.setString('user_upi', upiId);
    if (location != null) await prefs.setString('user_location', location);

    final resolvedId = userId ?? 'user_$phone';
    final resolvedRole = role ?? 'user';
    final resolvedCat = category ?? 'Traveller';

    state = OciAuthState(
      isLoggedIn: true,
      token: token,
      user: OciUser(
        id: resolvedId,
        phone: phone,
        role: resolvedRole,
        category: resolvedCat,
        name: name,
        upiId: upiId,
        location: location,
      ),
    );
  }

  Future<void> updateCategory(String newCategory) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('user_category', newCategory);
    if (state.user != null) {
      final u = state.user!;
      state = state.copyWith(
        user: OciUser(
          id: u.id,
          phone: u.phone,
          role: newCategory.toLowerCase() == 'admin' ? 'admin' : (newCategory.toLowerCase() == 'driver' ? 'driver' : u.role),
          category: newCategory,
          name: u.name,
          upiId: u.upiId,
          location: u.location,
        ),
      );
    }
  }

  Future<void> signOut() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('oci_auth_token');
    await prefs.remove('user_id');
    await prefs.remove('user_role');
    await prefs.remove('user_category');
    await prefs.remove('supro_is_admin');
    await prefs.remove('supro_role_id');
    await prefs.remove('whatsapp_window_expires_at');
    await prefs.remove('last_whatsapp_inbound_at');

    state = const OciAuthState();
  }
}

final ociAuthStateProvider = NotifierProvider<OciAuthNotifier, OciAuthState>(() {
  return OciAuthNotifier();
});

// ─── Backward-compatible Providers ──────────────────────────────────────────
final currentUserProvider = Provider<OciUser?>((ref) {
  return ref.watch(ociAuthStateProvider).user;
});

final isLoggedInProvider = Provider<bool>((ref) {
  return ref.watch(ociAuthStateProvider).isLoggedIn;
});

final currentUserPhoneProvider = Provider<String?>((ref) {
  return ref.watch(ociAuthStateProvider).phone;
});

// ─── Auth Controller (API calls) ────────────────────────────────────────────
class AuthController extends AsyncNotifier<void> {
  final String _apiUrl = '${AppEnv.apiUrl}/api';

  @override
  FutureOr<void> build() {}

  Future<Map<String, dynamic>> checkUser(String phone) async {
    state = const AsyncValue.loading();
    final cleanPhone = phone.replaceAll(RegExp(r'\D'), '').replaceAll(' ', '');
    final clean10 = cleanPhone.length >= 10 ? cleanPhone.substring(cleanPhone.length - 10) : cleanPhone;

    try {
      final response = await http.get(
        Uri.parse('$_apiUrl/auth/check?phone=$clean10'),
      ).timeout(const Duration(seconds: 5));

      if (response.statusCode == 200) {
        final data = json.decode(response.body);
        if (data is Map<String, dynamic>) {
          ref.read(whatsAppSessionProvider.notifier).updateFromApiData(data);
          if (data['exists'] == true) {
            final prefs = await SharedPreferences.getInstance();
            final pinLoc = (data['pincode'] ?? data['geo']?['pincode'] ?? '').toString().trim();
            final gemKey = (data['gemini_api_key'] ?? '').toString().trim();
            final activeHub = (data['active_hub'] ?? '').toString().trim();
            if (pinLoc.length == 6) await prefs.setString('user_pincode', pinLoc);
            if (gemKey.isNotEmpty) await prefs.setString('gemini_api_key', gemKey);
            if (activeHub.isNotEmpty) await prefs.setString('active_hub', activeHub);
          }
        }
        state = const AsyncValue.data(null);
        return data;
      } else {
        state = const AsyncValue.data(null);
        return {
          'exists': false,
          'category': 'Traveller',
          'role': 'user',
          'has_pin': false,
          'is_whatsapp_session_active': false,
          'whatsapp_hours_remaining': 0.0,
        };
      }
    } catch (e, st) {
      state = AsyncValue.error(e, st);
      return {
        'exists': false,
        'category': 'Traveller',
        'role': 'user',
        'has_pin': false,
        'is_whatsapp_session_active': false,
        'whatsapp_hours_remaining': 0.0,
      };
    }
  }

  Future<Map<String, dynamic>> verifyOtp({
    required String phone,
    required String otp,
    String? fullName,
    String? category,
  }) async {
    state = const AsyncValue.loading();
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final response = await http.post(
        Uri.parse('$_apiUrl/auth/otp/verify'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({
          'phone': cleanPhone,
          'otp': otp,
          'fullName': ?fullName,
          'category': ?category,
        }),
      ).timeout(const Duration(seconds: 8));

      final data = json.decode(response.body);
      if (response.statusCode == 200) {
        final token = data['session']?['access_token'] ?? data['token'] ?? '';
        final u = (data['user'] as Map<String, dynamic>?) ?? {};
        final prof = (data['profile'] as Map<String, dynamic>?) ?? {};
        final userId = u['id']?.toString() ?? '';
        final role = (u['role'] ?? 'user').toString();
        final cat = (u['category'] ?? category ?? 'Traveller').toString();
        final name = (u['full_name'] ?? u['fullName'] ?? fullName)?.toString();
        final upi = (u['upi_id'] ?? prof['upi_id'])?.toString();
        final loc = (u['location'] ?? prof['location'])?.toString();
        final pinLoc = (data['pincode'] ?? data['geo']?['pincode'] ?? prof['pincode'] ?? '').toString().trim();
        final gemKey = (prof['gemini_api_key'] ?? u['gemini_api_key'] ?? '').toString().trim();
        final activeHub = (data['active_hub'] ?? prof['active_hub'] ?? '').toString().trim();
        final isAdmin = data['is_admin'] == true || role.toLowerCase() == 'admin';
        final effRoleId = (data['effective_role_id'] ?? (isAdmin ? 'admin' : '')).toString().trim();

        final prefs = await SharedPreferences.getInstance();
        await prefs.setBool('supro_is_admin', isAdmin);
        if (effRoleId.isNotEmpty) await prefs.setString('supro_role_id', effRoleId);
        if (pinLoc.length == 6) await prefs.setString('user_pincode', pinLoc);
        if (gemKey.isNotEmpty) await prefs.setString('gemini_api_key', gemKey);
        if (activeHub.isNotEmpty) await prefs.setString('active_hub', activeHub);

        if (token.isNotEmpty) {
          await ref.read(ociAuthStateProvider.notifier).setLoggedIn(
            token: token,
            phone: cleanPhone,
            userId: userId,
            role: role,
            category: cat,
            name: name,
            upiId: upi,
            location: loc,
          );
        }

        // Renew 24h WhatsApp session upon successful OTP entry
        await ref.read(whatsAppSessionProvider.notifier).renewSessionLocal24Hours();

        state = const AsyncValue.data(null);
        return data;
      } else {
        throw Exception(data['error'] ?? 'OTP Verification failed');
      }
    } catch (e, st) {
      state = AsyncValue.error(e, st);
      rethrow;
    }
  }

  Future<Map<String, dynamic>> setPin({
    required String phone,
    required String pin,
    required String confirmPin,
    bool pinLockEnabled = true,
  }) async {
    state = const AsyncValue.loading();
    try {
      final response = await http.post(
        Uri.parse('$_apiUrl/auth/pin/set'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({
          'phone': phone,
          'pin': pin,
          'confirmPin': confirmPin,
          'pin_lock_enabled': pinLockEnabled,
        }),
      ).timeout(const Duration(seconds: 8));

      final data = json.decode(response.body);
      if (response.statusCode == 200) {
        final prefs = await SharedPreferences.getInstance();
        await prefs.setBool('supro_pin_lock_enabled', pinLockEnabled);
        final u = (data['user'] as Map<String, dynamic>?) ?? {};
        final prof = (data['profile'] as Map<String, dynamic>?) ?? {};
        final pinLoc = (data['pincode'] ?? data['geo']?['pincode'] ?? prof['pincode'] ?? '').toString().trim();
        final gemKey = (prof['gemini_api_key'] ?? u['gemini_api_key'] ?? '').toString().trim();
        if (pinLoc.length == 6) await prefs.setString('user_pincode', pinLoc);
        if (gemKey.isNotEmpty) await prefs.setString('gemini_api_key', gemKey);
        state = const AsyncValue.data(null);
        return data;
      } else {
        throw Exception(data['error'] ?? 'Failed to set PIN');
      }
    } catch (e, st) {
      state = AsyncValue.error(e, st);
      rethrow;
    }
  }

  Future<bool> togglePinLock({
    required String phone,
    required bool enabled,
  }) async {
    final clean = phone.replaceAll(RegExp(r'\D'), '');
    final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : clean;
    final res = await http.post(
      Uri.parse('$_apiUrl/auth/pin/lock'),
      headers: {'Content-Type': 'application/json'},
      body: json.encode({'phone': clean10, 'pin_lock_enabled': enabled}),
    ).timeout(const Duration(seconds: 8));
    final data = json.decode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) {
      throw Exception(data['error'] ?? 'Failed to update PIN lock');
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool('supro_pin_lock_enabled', enabled);
    return data['pin_lock_enabled'] == true;
  }

  Future<Map<String, dynamic>> requestPinEditOtp(String phone) async {
    final clean = phone.replaceAll(RegExp(r'\D'), '');
    final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : clean;
    final res = await http.post(
      Uri.parse('$_apiUrl/auth/pin/otp/request'),
      headers: {'Content-Type': 'application/json'},
      body: json.encode({'phone': clean10}),
    ).timeout(const Duration(seconds: 8));
    final data = json.decode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) {
      throw Exception(data['error'] ?? 'Failed to request WhatsApp OTP');
    }
    return data;
  }

  Future<Map<String, dynamic>> verifyPinEditOtp({
    required String phone,
    required String otp,
  }) async {
    final clean = phone.replaceAll(RegExp(r'\D'), '');
    final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : clean;
    final res = await http.post(
      Uri.parse('$_apiUrl/auth/pin/otp/verify'),
      headers: {'Content-Type': 'application/json'},
      body: json.encode({'phone': clean10, 'otp': otp.trim()}),
    ).timeout(const Duration(seconds: 8));
    final data = json.decode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200 || data['verified'] != true) {
      throw Exception(data['error'] ?? 'Invalid WhatsApp OTP');
    }
    return data;
  }

  Future<Map<String, dynamic>> updatePinWithOtpTicket({
    required String phone,
    required String ticket,
    required String newPin,
    required String confirmPin,
    required bool pinLockEnabled,
  }) async {
    final clean = phone.replaceAll(RegExp(r'\D'), '');
    final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : clean;
    final res = await http.post(
      Uri.parse('$_apiUrl/auth/pin/otp/update'),
      headers: {'Content-Type': 'application/json'},
      body: json.encode({
        'phone': clean10,
        'security_ticket': ticket,
        'new_pin': newPin,
        'confirm_pin': confirmPin,
        'pin_lock_enabled': pinLockEnabled,
      }),
    ).timeout(const Duration(seconds: 8));
    final data = json.decode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) {
      throw Exception(data['error'] ?? 'Failed to update App PIN');
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool('supro_has_pin', true);
    await prefs.setBool('supro_pin_lock_enabled', pinLockEnabled);
    return data;
  }

  Future<String> uploadProfilePhoto({
    required String phone,
    required String filePath,
  }) async {
    final clean = phone.replaceAll(RegExp(r'\D'), '');
    final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : clean;
    final req = http.MultipartRequest('POST', Uri.parse('$_apiUrl/profile/photo'));
    if (clean10.isNotEmpty) req.fields['phone'] = clean10;
    req.files.add(await http.MultipartFile.fromPath('file', filePath));
    final streamed = await req.send().timeout(const Duration(seconds: 20));
    final resp = await http.Response.fromStream(streamed);
    final data = json.decode(resp.body) as Map<String, dynamic>;
    if (resp.statusCode != 200 || (data['avatar_url'] ?? '').toString().isEmpty) {
      throw Exception(data['error'] ?? 'Photo upload failed');
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('user_avatar_url', data['avatar_url'].toString());
    return data['avatar_url'].toString();
  }

  Future<Map<String, dynamic>> loginWithPin({
    required String phone,
    required String pin,
  }) async {
    state = const AsyncValue.loading();
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final response = await http.post(
        Uri.parse('$_apiUrl/auth/pin'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({
          'phone': cleanPhone,
          'pin': pin,
        }),
      ).timeout(const Duration(seconds: 8));

      final data = json.decode(response.body);
      if (response.statusCode == 200) {
        final token = data['session']?['access_token'] ?? data['token'] ?? '';
        final u = (data['user'] as Map<String, dynamic>?) ?? {};
        final prof = (data['profile'] as Map<String, dynamic>?) ?? {};
        final userId = u['id']?.toString() ?? '';
        final role = (u['role'] ?? 'user').toString();
        final cat = (u['category'] ?? 'Traveller').toString();
        final name = (u['full_name'] ?? u['fullName'])?.toString();
        final upi = (u['upi_id'] ?? prof['upi_id'])?.toString();
        final loc = (u['location'] ?? prof['location'])?.toString();
        final pinLoc = (data['pincode'] ?? data['geo']?['pincode'] ?? prof['pincode'] ?? '').toString().trim();
        final gemKey = (prof['gemini_api_key'] ?? u['gemini_api_key'] ?? '').toString().trim();
        final activeHub = (data['active_hub'] ?? prof['active_hub'] ?? '').toString().trim();
        final isAdmin = data['is_admin'] == true || role.toLowerCase() == 'admin';
        final effRoleId = (data['effective_role_id'] ?? (isAdmin ? 'admin' : '')).toString().trim();

        final prefs = await SharedPreferences.getInstance();
        await prefs.setBool('supro_is_admin', isAdmin);
        if (effRoleId.isNotEmpty) await prefs.setString('supro_role_id', effRoleId);
        if (pinLoc.length == 6) await prefs.setString('user_pincode', pinLoc);
        if (gemKey.isNotEmpty) await prefs.setString('gemini_api_key', gemKey);
        if (activeHub.isNotEmpty) await prefs.setString('active_hub', activeHub);

        if (token.isNotEmpty) {
          await ref.read(ociAuthStateProvider.notifier).setLoggedIn(
            token: token,
            phone: cleanPhone,
            userId: userId,
            role: role,
            category: cat,
            name: name,
            upiId: upi,
            location: loc,
          );
        }

        // Refresh or renew session
        ref.read(whatsAppSessionProvider.notifier).refreshSession(cleanPhone);

        state = const AsyncValue.data(null);
        return data;
      } else {
        throw Exception(data['error'] ?? 'PIN Login failed');
      }
    } catch (e, st) {
      state = AsyncValue.error(e, st);
      rethrow;
    }
  }

  Future<Map<String, dynamic>> initWhatsAppLogin([String phone = '']) async {
    final clean = phone.replaceAll(RegExp(r'\D'), '');
    final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : '';
    final res = await http.post(
      Uri.parse('$_apiUrl/auth/wa/init'),
      headers: {'Content-Type': 'application/json'},
      body: json.encode({'phone': clean10, 'source': 'flutter'}),
    ).timeout(const Duration(seconds: 6));
    if (res.statusCode == 200) {
      return json.decode(res.body) as Map<String, dynamic>;
    }
    return {};
  }

  Future<Map<String, dynamic>?> pollWhatsAppLoginStatus({
    String phone = '',
    String token = '',
  }) async {
    try {
      final clean = phone.replaceAll(RegExp(r'\D'), '');
      final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : '';
      final params = <String, String>{};
      if (token.trim().isNotEmpty) params['token'] = token.trim();
      if (clean10.isNotEmpty) params['phone'] = clean10;
      if (params.isEmpty) return null;

      final uri = Uri.parse('$_apiUrl/auth/wa/status').replace(queryParameters: params);
      final res = await http.get(uri).timeout(const Duration(seconds: 4));
      if (res.statusCode == 200) {
        final data = json.decode(res.body) as Map<String, dynamic>;
        if (data['authenticated'] == true && (data['token'] ?? '').toString().isNotEmpty) {
          final jwtToken = data['token'].toString();
          final u = data['user'] as Map<String, dynamic>? ?? {};
          final prof = data['profile'] as Map<String, dynamic>? ?? {};
          final resolvedPhone = (u['phone'] ?? u['whatsapp'] ?? prof['phone'] ?? clean10).toString().replaceAll(RegExp(r'\D'), '');
          final finalClean10 = resolvedPhone.length >= 10
              ? resolvedPhone.substring(resolvedPhone.length - 10)
              : clean10;
          final pinLoc = (data['pincode'] ?? data['geo']?['pincode'] ?? prof['pincode'] ?? '').toString().trim();
          final gemKey = (prof['gemini_api_key'] ?? u['gemini_api_key'] ?? '').toString().trim();
          final activeHub = (data['active_hub'] ?? prof['active_hub'] ?? '').toString().trim();
          final prefs = await SharedPreferences.getInstance();
          if (finalClean10.length == 10) await prefs.setString('user_phone', finalClean10);
          if (pinLoc.length == 6) await prefs.setString('user_pincode', pinLoc);
          if (gemKey.isNotEmpty) await prefs.setString('gemini_api_key', gemKey);
          if (activeHub.isNotEmpty) await prefs.setString('active_hub', activeHub);

          await ref.read(ociAuthStateProvider.notifier).setLoggedIn(
            token: jwtToken,
            phone: finalClean10,
            userId: u['id']?.toString(),
            role: u['role']?.toString(),
            category: u['category']?.toString(),
            name: (u['fullName'] ?? u['full_name'])?.toString(),
            upiId: (u['upi_id'] ?? prof['upi_id'])?.toString(),
            location: (u['location'] ?? prof['location'])?.toString(),
          );
          await ref.read(whatsAppSessionProvider.notifier).renewSessionLocal24Hours();
          return data;
        }
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>> initTelegramOtp(String phone, {String source = 'flutter'}) async {
    final clean = phone.replaceAll(RegExp(r'\D'), '');
    final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : clean;
    final res = await http.post(
      Uri.parse('$_apiUrl/auth/telegram/otp/init'),
      headers: {'Content-Type': 'application/json'},
      body: json.encode({'phone': clean10, 'source': source}),
    ).timeout(const Duration(seconds: 8));
    final data = json.decode(res.body) as Map<String, dynamic>;
    if (res.statusCode == 200) return data;
    throw Exception(data['error'] ?? 'Unable to send Telegram OTP');
  }

  Future<Map<String, dynamic>?> fetchOnboardingSchema() async {
    try {
      final res = await http.get(
        Uri.parse('$_apiUrl/auth/onboarding/schema'),
      ).timeout(const Duration(seconds: 6));
      if (res.statusCode == 200) {
        final data = json.decode(res.body) as Map<String, dynamic>;
        final schema = data['schema'];
        if (schema is Map<String, dynamic>) return schema;
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>> completeOnboarding({
    required String phone,
    String? fullName,
    String? pincode,
    double? latitude,
    double? longitude,
    String? fullAddress,
    String? avatarUrl,
    String? geminiApiKey,
    required String roleId,
    required Map<String, dynamic> selections,
    String? pin,
    bool pinLockEnabled = true,
  }) async {
    state = const AsyncValue.loading();
    try {
      final clean = phone.replaceAll(RegExp(r'\D'), '');
      final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : clean;
      final cleanGemKey = (geminiApiKey ?? '').trim();
      final res = await http.post(
        Uri.parse('$_apiUrl/auth/onboarding/complete'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({
          'phone': clean10,
          if (fullName != null && fullName.trim().isNotEmpty) 'full_name': fullName.trim(),
          if (pincode != null && pincode.trim().isNotEmpty) 'pincode': pincode.trim(),
          'latitude': ?latitude,
          'longitude': ?longitude,
          if (fullAddress != null && fullAddress.trim().isNotEmpty) 'full_address': fullAddress.trim(),
          if (avatarUrl != null && avatarUrl.trim().isNotEmpty) 'avatar_url': avatarUrl.trim(),
          if (cleanGemKey.isNotEmpty) 'gemini_api_key': cleanGemKey,
          'role_id': roleId,
          'selections': selections,
          if (pin != null && pin.length == 4) 'pin': pin,
          'pin_lock_enabled': pinLockEnabled,
        }),
      ).timeout(const Duration(seconds: 10));

      final data = json.decode(res.body) as Map<String, dynamic>;
      if (res.statusCode != 200) {
        throw Exception(data['error'] ?? 'Failed to save onboarding');
      }

      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool('onboarding_complete', true);
      await prefs.setString('tuto_student_onboarding_completed', 'true');
      await prefs.setString('supro_role_id', roleId);
      final activeHub = (data['active_hub'] ?? '').toString().trim();
      if (activeHub.isNotEmpty) await prefs.setString('active_hub', activeHub);
      if (fullName != null && fullName.trim().isNotEmpty) {
        await prefs.setString('user_name', fullName.trim());
        await prefs.setString('user-name', fullName.trim());
      }
      await prefs.setString('user-phone', clean10);
      final selClass = (selections['academic_class'] ?? selections['exam_goal'] ?? '').toString().trim();
      if (selClass.isNotEmpty) await prefs.setString('student-academic-class', selClass);
      final selBoard = (data['student_profile']?['school_board'] ?? '').toString().trim();
      if (selBoard.isNotEmpty) await prefs.setString('user-board', selBoard);
      final geoPin = (data['geo']?['pincode'] ?? pincode ?? '').toString().trim();
      if (geoPin.length == 6) await prefs.setString('user_pincode', geoPin);
      if (cleanGemKey.isNotEmpty) {
        await prefs.setString('gemini_api_key', cleanGemKey);
        await const FlutterSecureStorage().write(key: 'gemini_api_key', value: cleanGemKey);
      }
      if (data['next_steps'] != null) {
        await prefs.setString('supro_next_steps_json', json.encode(data['next_steps']));
      }

      final token = (data['token'] ?? prefs.getString('oci_auth_token') ?? '').toString();
      final u = (data['user'] as Map<String, dynamic>?) ?? {};
      final prof = (data['profile'] as Map<String, dynamic>?) ?? {};
      if (token.isNotEmpty) {
        await ref.read(ociAuthStateProvider.notifier).setLoggedIn(
          token: token,
          phone: clean10,
          userId: u['id']?.toString(),
          role: u['role']?.toString(),
          category: (u['category'] ?? prof['main_category'])?.toString(),
          name: (fullName?.trim().isNotEmpty == true ? fullName!.trim() : u['full_name'])?.toString(),
          upiId: (u['upi_id'] ?? prof['upi_id'])?.toString(),
          location: (data['geo']?['district'] ?? u['location'])?.toString(),
        );
      }

      state = const AsyncValue.data(null);
      return data;
    } catch (e, st) {
      state = AsyncValue.error(e, st);
      rethrow;
    }
  }

  Future<void> signOut() async {
    await ref.read(ociAuthStateProvider.notifier).signOut();
  }
}

final authControllerProvider = AsyncNotifierProvider<AuthController, void>(() {
  return AuthController();
});
