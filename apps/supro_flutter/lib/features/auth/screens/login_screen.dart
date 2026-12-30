import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../providers/auth_provider.dart';
import '../../../core/aisology_3d_brand.dart';
import '../../../core/session_lock.dart';

enum AuthStep { phone, otp, setPin }

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen>
    with WidgetsBindingObserver, SingleTickerProviderStateMixin {
  AuthStep _step = AuthStep.phone;
  final TextEditingController _phoneController = TextEditingController();
  final TextEditingController _newPinController = TextEditingController();
  final TextEditingController _confirmPinController = TextEditingController();

  bool _isStartingOneTap = false;
  String? _waLoginToken;
  String? _waLoginCode;
  String? _waLaunchLink;
  Timer? _waPollTimer;
  late final AnimationController _waGlowCtrl;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _waGlowCtrl = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 4),
    )..repeat(reverse: true);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed &&
        _step == AuthStep.otp &&
        mounted) {
      _pollWaOnce();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _waGlowCtrl.dispose();
    _waPollTimer?.cancel();
    _phoneController.dispose();
    _newPinController.dispose();
    _confirmPinController.dispose();
    super.dispose();
  }

  Future<void> _routeAfterUnlock(Map<String, dynamic> res, String cleanPhone) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('user_phone', cleanPhone);
    await prefs.setString(
      'last_whatsapp_sync_timestamp',
      DateTime.now().millisecondsSinceEpoch.toString(),
    );
    final hasPin = res['hasPin'] == true || res['has_pin'] == true;
    await prefs.setBool('supro_has_pin', hasPin);
    final lockOn = res['pin_lock_enabled'] != false;
    await prefs.setBool('supro_pin_lock_enabled', lockOn);
    final needsOnb = res['needs_onboarding'] == true;
    await prefs.setBool('onboarding_complete', !needsOnb);
    SessionLock.markUnlocked();

    if (!mounted) return;
    if (needsOnb) {
      context.go('/onboarding/profile');
    } else if (res['needs_pin_setup'] == true || !hasPin) {
      context.go('/onboarding/set-pin');
    } else {
      context.go('/startup');
    }
  }

  Future<void> _openWhatsAppUrl(String webDeepLink, {String? appDeepLink}) async {
    final candidates = <String>[
      if (appDeepLink != null && appDeepLink.isNotEmpty) appDeepLink,
      webDeepLink,
    ];
    for (final raw in candidates) {
      try {
        final uri = Uri.parse(raw);
        if (await launchUrl(uri, mode: LaunchMode.externalApplication)) {
          return;
        }
      } catch (_) {}
    }
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          backgroundColor: Color(0xFFF59E0B),
          content: Text('Open WhatsApp and tap Send to unlock AISOLOGY.'),
        ),
      );
    }
  }

  Future<void> _pollWaOnce() async {
    final cleanPhone = _phoneController.text.replaceAll(RegExp(r'\D'), '');
    final st = await ref.read(authControllerProvider.notifier).pollWhatsAppLoginStatus(
      phone: cleanPhone,
      token: _waLoginToken ?? '',
    );
    if (st != null && st['authenticated'] == true && mounted) {
      _waPollTimer?.cancel();
      final resolved = (st['user']?['phone'] ?? st['phone'] ?? cleanPhone)
          .toString()
          .replaceAll(RegExp(r'\D'), '');
      final finalPhone = resolved.length >= 10
          ? resolved.substring(resolved.length - 10)
          : cleanPhone;
      if (finalPhone.length == 10 && _phoneController.text.trim().isEmpty) {
        _phoneController.text = finalPhone;
      }
      await _routeAfterUnlock(st, finalPhone);
    }
  }

  Future<void> _requestOneTapWhatsApp() async {
    if (_isStartingOneTap) return;
    setState(() => _isStartingOneTap = true);

    String deepLink =
        'https://wa.me/916381029380?text=${Uri.encodeComponent('🔐 AISOLOGY 1-Tap Login\nJust tap Send to sign in automatically!')}';
    String? appDeepLink;

    try {
      final init = await ref.read(authControllerProvider.notifier).initWhatsAppLogin('');
      if ((init['wa_deep_link'] ?? '').toString().isNotEmpty) {
        deepLink = init['wa_deep_link'].toString();
      }
      if ((init['wa_app_link'] ?? '').toString().isNotEmpty) {
        appDeepLink = init['wa_app_link'].toString();
      }
      if (mounted) {
        setState(() {
          _waLoginToken = init['token']?.toString();
          _waLoginCode = init['login_code']?.toString() ?? init['otp']?.toString();
          _waLaunchLink = deepLink;
          _step = AuthStep.otp;
          _isStartingOneTap = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _waLaunchLink = deepLink;
          _step = AuthStep.otp;
          _isStartingOneTap = false;
        });
      }
    }

    await _openWhatsAppUrl(deepLink, appDeepLink: appDeepLink);

    _waPollTimer?.cancel();
    int ticks = 0;
    _waPollTimer = Timer.periodic(const Duration(milliseconds: 1600), (timer) async {
      ticks++;
      if (!mounted || _step != AuthStep.otp || ticks > 120) {
        timer.cancel();
        return;
      }
      await _pollWaOnce();
    });
  }

  void _setPin() async {
    final cleanNew = _newPinController.text.replaceAll(RegExp(r'\D'), '');
    final cleanConfirm = _confirmPinController.text.replaceAll(RegExp(r'\D'), '');
    if (cleanNew.length != 4 || cleanNew != cleanConfirm) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(backgroundColor: Colors.redAccent, content: Text('Enter matching 4-digit PINs')),
      );
      return;
    }

    try {
      final cleanPhone = _phoneController.text.replaceAll(RegExp(r'\D'), '');
      final res = await ref.read(authControllerProvider.notifier).setPin(
        phone: cleanPhone,
        pin: cleanNew,
        confirmPin: cleanConfirm,
      );

      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('user_phone', cleanPhone);
      await prefs.setString(
        'last_whatsapp_sync_timestamp',
        DateTime.now().millisecondsSinceEpoch.toString(),
      );
      await prefs.setBool('supro_has_pin', true);
      final needsOnb = res['needs_onboarding'] == true;
      await prefs.setBool('onboarding_complete', !needsOnb);

      if (mounted) {
        if (needsOnb) {
          context.go('/onboarding/profile');
        } else {
          context.go('/startup');
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.redAccent, content: Text(e.toString())),
        );
      }
    }
  }

  Widget _buildColorfulWhatsAppButton(bool isLoading) {
    final disabled = _isStartingOneTap || isLoading;
    return AnimatedBuilder(
      animation: _waGlowCtrl,
      builder: (context, child) {
        final t = _waGlowCtrl.value;
        return Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(999),
            gradient: LinearGradient(
              begin: Alignment(-1.0 + t * 0.6, -0.5),
              end: Alignment(1.0 - t * 0.6, 0.5),
              colors: const [
                Color(0xFF25D366),
                Color(0xFF10B981),
                Color(0xFF06B6D4),
                Color(0xFF6366F1),
              ],
            ),
            border: Border.all(
              color: Colors.white.withValues(alpha: 0.32),
              width: 1.4,
            ),
            boxShadow: [
              BoxShadow(
                color: const Color(0xFF10B981).withValues(alpha: 0.42 + t * 0.16),
                blurRadius: 28,
                offset: const Offset(0, 10),
              ),
              BoxShadow(
                color: const Color(0xFF06B6D4).withValues(alpha: 0.28 + t * 0.14),
                blurRadius: 24,
              ),
            ],
          ),
          child: child,
        );
      },
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: disabled ? null : _requestOneTapWhatsApp,
          borderRadius: BorderRadius.circular(999),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 17),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (_isStartingOneTap)
                  const SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white),
                  )
                else
                  const Icon(LucideIcons.messageCircle, color: Colors.white, size: 22),
                const SizedBox(width: 11),
                Text(
                  _isStartingOneTap ? 'Opening WhatsApp...' : 'Login via WhatsApp',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 16,
                    fontWeight: FontWeight.w900,
                    letterSpacing: 0.2,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildOtpWaitingCard() {
    return Container(
      key: const ValueKey('otp_step'),
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: const Color(0xFF0D1526),
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: const Color(0x4D10B981), width: 1.2),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'WAITING FOR WHATSAPP SEND (${_waLoginCode ?? '1-TAP'})',
            textAlign: TextAlign.center,
            style: const TextStyle(
              color: Color(0xFF34D399),
              fontSize: 11.5,
              fontWeight: FontWeight.w900,
              letterSpacing: 1.1,
            ),
          ),
          const SizedBox(height: 8),
          const Text(
            'Tap Send in WhatsApp and return — AISOLOGY unlocks automatically.',
            textAlign: TextAlign.center,
            style: TextStyle(color: Colors.white70, fontSize: 12.5, height: 1.4),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: ElevatedButton.icon(
                  onPressed: () {
                    if (_waLaunchLink != null) {
                      _openWhatsAppUrl(_waLaunchLink!);
                    }
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  icon: const Icon(LucideIcons.messageCircle, size: 16),
                  label: const Text('Open WhatsApp', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.bold)),
                ),
              ),
              const SizedBox(width: 8),
              OutlinedButton(
                onPressed: _pollWaOnce,
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFF34D399),
                  side: const BorderSide(color: Color(0xFF34D399)),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                child: const Text('Check', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.bold)),
              ),
            ],
          ),
          const SizedBox(height: 6),
          TextButton(
            onPressed: () => setState(() => _step = AuthStep.phone),
            child: const Text('← Back', style: TextStyle(color: Color(0xFF94A3B8))),
          ),
        ],
      ),
    );
  }

  Widget _buildSetPinStep(bool isLoading) {
    final cleanNew = _newPinController.text.replaceAll(RegExp(r'\D'), '');
    final cleanConfirm = _confirmPinController.text.replaceAll(RegExp(r'\D'), '');

    return Container(
      key: const ValueKey('set_pin_step'),
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: const Color(0xFF0D1526),
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: const Color(0x4D10B981), width: 1.2),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Set 4-Digit Quick PIN',
            textAlign: TextAlign.center,
            style: TextStyle(color: Color(0xFFFBBF24), fontSize: 14, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _newPinController,
            keyboardType: TextInputType.number,
            maxLength: 4,
            obscureText: true,
            textAlign: TextAlign.center,
            onChanged: (_) => setState(() {}),
            style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.bold, letterSpacing: 4),
            decoration: InputDecoration(
              counterText: '',
              hintText: 'New PIN',
              hintStyle: const TextStyle(color: Color(0xFF475569), fontSize: 13),
              filled: true,
              fillColor: const Color(0xFF111C35),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _confirmPinController,
            keyboardType: TextInputType.number,
            maxLength: 4,
            obscureText: true,
            textAlign: TextAlign.center,
            onChanged: (_) => setState(() {}),
            style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.bold, letterSpacing: 4),
            decoration: InputDecoration(
              counterText: '',
              hintText: 'Confirm PIN',
              hintStyle: const TextStyle(color: Color(0xFF475569), fontSize: 13),
              filled: true,
              fillColor: const Color(0xFF111C35),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
            ),
          ),
          const SizedBox(height: 14),
          ElevatedButton(
            onPressed: (isLoading || cleanNew.length != 4 || cleanConfirm.length != 4) ? null : _setPin,
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF10B981),
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: const Text('Save PIN & Continue', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14)),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final isLoading = authState.isLoading;

    return Scaffold(
      backgroundColor: const Color(0xFF060A14),
      bottomNavigationBar: const AisologyBrandFooter(),
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            return SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 24.0, vertical: 24.0),
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: constraints.maxHeight - 48),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    const Aisology3dHero(),
                    const SizedBox(height: 36),
                    AnimatedSwitcher(
                      duration: const Duration(milliseconds: 280),
                      child: switch (_step) {
                        AuthStep.phone => _buildColorfulWhatsAppButton(isLoading),
                        AuthStep.otp => _buildOtpWaitingCard(),
                        AuthStep.setPin => _buildSetPinStep(isLoading),
                      },
                    ),
                  ],
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}
