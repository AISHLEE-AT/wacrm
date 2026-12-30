import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:http/http.dart' as http;
import 'dart:convert';
import 'env.dart';
import 'session_lock.dart';
import 'sync_service.dart';

class StartupScreen extends StatefulWidget {
  const StartupScreen({super.key});

  @override
  State<StartupScreen> createState() => _StartupScreenState();
}

class _StartupScreenState extends State<StartupScreen> {
  @override
  void initState() {
    super.initState();
    unawaited(SyncService.syncParityManifest());
    _checkDefaultModule();
  }

  Future<void> _checkDefaultModule() async {
    final prefs = await SharedPreferences.getInstance();
    final phone = prefs.getString('user_phone');
    final token = prefs.getString('oci_auth_token');

    if (phone == null || token == null) {
      if (mounted) context.go('/login');
      return;
    }

    // Fetch profile + PIN + onboarding state from OCI
    final localHasPin = prefs.getBool('supro_has_pin') ?? false;
    final onboardingComplete = prefs.getBool('onboarding_complete') ?? false;

    try {
      final response = await http.get(
        Uri.parse('${AppEnv.apiUrl}/api/auth/check?phone=$phone'),
      ).timeout(const Duration(seconds: 4));

      if (response.statusCode == 200) {
        final data = json.decode(response.body);
        final hasPinServer = data['has_pin'] == true;
        final pinLockServer = data['pin_lock_enabled'] != false;
        await prefs.setBool('supro_has_pin', hasPinServer);
        await prefs.setBool('supro_pin_lock_enabled', pinLockServer);

        if (data['needs_onboarding'] == true) {
          await prefs.setBool('onboarding_complete', false);
          if (mounted) { context.go('/onboarding/profile'); return; }
        }

        if (data['needs_pin_setup'] == true || !hasPinServer) {
          await prefs.setBool('supro_has_pin', false);
          if (mounted) { context.go('/onboarding/set-pin'); return; }
        }

        if (pinLockServer && !SessionLock.unlockedThisSession) {
          if (mounted) { context.go('/lock'); return; }
        }

        // Admin → education admin screen
        final role = data['role'] ?? '';
        if (role == 'admin' || data['category'] == 'Admin') {
          if (mounted) { context.go('/admin'); return; }
        }

        // Check default module from profile (normalized to Education modules)
        final defaultModule = data['default_module'];
        if (defaultModule != null && defaultModule.toString().isNotEmpty) {
          String route = defaultModule.toString();
          if (route == '/tuto') route = '/teacho';
          if (route == '/career') route = '/admissions';
          const eduRoutes = ['/home', '/dashboard', '/teacho', '/testo', '/admissions', '/sia', '/edu', '/profile', '/admin', '/tuto_admin'];
          final isEdu = eduRoutes.any((p) => route == p || route.startsWith('$p/'));
          if (mounted) { context.go(isEdu ? route : '/home'); return; }
        }

        // Route by educational category
        final category = (data['category'] ?? 'Student').toString().toLowerCase();
        if (category.contains('counselor') || category.contains('admission')) {
          if (mounted) { context.go('/admissions'); return; }
        } else if (category.contains('student') || category.contains('learner') || category.contains('teacher') || category.contains('educator')) {
          if (mounted) { context.go('/teacho'); return; }
        }
      }
    } catch (e) {
      final lockOn = prefs.getBool('supro_pin_lock_enabled') ?? true;
      if (!onboardingComplete && mounted) {
        context.go('/onboarding/profile');
        return;
      }
      if (!localHasPin && mounted) {
        context.go('/onboarding/set-pin');
        return;
      }
      if (localHasPin && lockOn && !SessionLock.unlockedThisSession && mounted) {
        context.go('/lock');
        return;
      }
    }

    if (mounted) context.go('/home');
  }

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      backgroundColor: Color(0xFF0a0f1e),
      body: Center(
        child: CircularProgressIndicator(color: Color(0xFF10b981)),
      ),
    );
  }
}
