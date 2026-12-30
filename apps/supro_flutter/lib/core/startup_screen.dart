import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:http/http.dart' as http;
import 'dart:convert';
import 'aisology_3d_brand.dart';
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

        // Unified post-login Dashboard (/home): Logo + Name + Profile Photo/Name/Edit + Bottom Brand Sections
        if (mounted) {
          context.go('/home');
          return;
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
    return Scaffold(
      backgroundColor: const Color(0xFF060A14),
      body: SafeArea(
        child: Center(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: const [
              Aisology3dHero(),
              SizedBox(height: 28),
              CircularProgressIndicator(color: Color(0xFF10B981)),
            ],
          ),
        ),
      ),
      bottomNavigationBar: const AisologyBrandFooter(),
    );
  }
}
