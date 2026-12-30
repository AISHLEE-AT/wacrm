import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../providers/auth_provider.dart';
import '../../../core/aisology_3d_brand.dart';
import '../../../core/app_lang_provider.dart';
import '../../../core/env.dart';
import '../../../core/math_format.dart';
import '../../../core/session_lock.dart';
import '../../../core/telegram_launcher.dart';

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
  final TextEditingController _pinController = TextEditingController();
  final TextEditingController _newPinController = TextEditingController();
  final TextEditingController _confirmPinController = TextEditingController();
  final TextEditingController _tgOtpController = TextEditingController();

  bool _isStartingOneTap = false;
  bool _showPinCard = false;
  bool _tgOtpSent = false;
  bool _tgOtpLoading = false;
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
    _pinController.dispose();
    _newPinController.dispose();
    _confirmPinController.dispose();
    _tgOtpController.dispose();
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

  Future<void> _loginWithMobileAndPin() async {
    final cleanPhone = _phoneController.text.replaceAll(RegExp(r'\D'), '');
    final cleanPin = _pinController.text.replaceAll(RegExp(r'\D'), '');
    final finalPhone = cleanPhone.length >= 10
        ? cleanPhone.substring(cleanPhone.length - 10)
        : cleanPhone;
    if (finalPhone.length != 10 || cleanPin.length != 4) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          backgroundColor: Colors.redAccent,
          content: Text('Enter 10-digit mobile number and 4-digit PIN.'),
        ),
      );
      return;
    }

    try {
      final res = await ref.read(authControllerProvider.notifier).loginWithPin(
            phone: finalPhone,
            pin: cleanPin,
          );
      await _routeAfterUnlock(
        {
          'hasPin': res['hasPin'] ?? res['has_pin'] ?? true,
          'pin_lock_enabled': res['pin_lock_enabled'] ?? true,
          'needs_onboarding': res['needs_onboarding'] == true,
          'needs_pin_setup': res['needs_pin_setup'] == true,
        },
        finalPhone,
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.redAccent, content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _startTelegramOtpFallback(bool isTa) async {
    final raw = _phoneController.text.replaceAll(RegExp(r'\D'), '');
    if (raw.length < 10) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: Colors.redAccent,
          content: Text(isTa ? 'முதலில் 10 இலக்க எண்ணை உள்ளிடவும்' : 'Enter 10-digit mobile number above first.'),
        ),
      );
      return;
    }
    final clean10 = raw.substring(raw.length - 10);
    setState(() => _tgOtpLoading = true);
    try {
      final res = await http
          .post(
            Uri.parse('${AppEnv.apiUrl}/api/auth/telegram/otp/init'),
            headers: {'Content-Type': 'application/json'},
            body: json.encode({'phone': clean10, 'source': 'flutter'}),
          )
          .timeout(const Duration(seconds: 8));
      final data = json.decode(res.body);
      if (res.statusCode == 200) {
        if (mounted) setState(() => _tgOtpSent = true);
        final link = (data['tg_app_link'] ?? data['tg_deep_link'] ?? 'https://t.me/Aishleetech_bot?start=otp_$clean10').toString();
        if (data['delivered_direct'] != true && mounted) {
          await TelegramLauncher.openBot(context, rawUrl: link);
        }
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              backgroundColor: const Color(0xFF0EA5E9),
              content: Text(
                isTa ? '@Aishleetech_bot-ல் OTP பெற்று கீழே உள்ளிடவும்' : 'Get 6-digit OTP in @Aishleetech_bot & enter below.',
              ),
            ),
          );
        }
      } else {
        throw Exception(data['error'] ?? 'Could not init Telegram OTP');
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.redAccent, content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _tgOtpLoading = false);
    }
  }

  Future<void> _verifyTelegramOtp() async {
    final raw = _phoneController.text.replaceAll(RegExp(r'\D'), '');
    final otp = _tgOtpController.text.replaceAll(RegExp(r'\D'), '');
    if (raw.length < 10 || otp.length < 4) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(backgroundColor: Colors.redAccent, content: Text('Enter 10-digit number and 6-digit OTP.')),
      );
      return;
    }
    final clean10 = raw.substring(raw.length - 10);
    try {
      final res = await ref.read(authControllerProvider.notifier).verifyOtp(phone: clean10, otp: otp);
      await _routeAfterUnlock(res, clean10);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.redAccent, content: Text(e.toString())),
        );
      }
    }
  }

  Widget _buildScopeTagsRow(bool isTa) {
    Widget pill(String text, Color color) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.14),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: color.withValues(alpha: 0.45)),
        ),
        child: Text(
          text,
          style: TextStyle(
            color: color,
            fontSize: 10.5,
            fontWeight: FontWeight.w800,
          ),
        ),
      );
    }

    return Wrap(
      alignment: WrapAlignment.center,
      spacing: 7,
      runSpacing: 7,
      children: [
        pill(
          isTa ? '📚 TutO ஸ்மார்ட் பாடங்கள்' : '📚 TutO Smart Courses',
          const Color(0xFF34D399),
        ),
        pill(
          isTa ? '📝 TestO தேர்வு ஆய்வகம்' : '📝 TestO Exam Lab',
          const Color(0xFF38BDF8),
        ),
        pill(
          isTa ? '🧰 SIA AI கருவிப் பெட்டகம்' : '🧰 SIA AI ToolBox',
          const Color(0xFFC084FC),
        ),
      ],
    );
  }

  Widget _buildColorfulWhatsAppButton(bool isLoading, bool isTa) {
    final disabled = _isStartingOneTap || isLoading;
    return SizedBox(
      width: double.infinity,
      child: AnimatedBuilder(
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
                color: Colors.white.withValues(alpha: 0.34),
                width: 1.4,
              ),
              boxShadow: [
                BoxShadow(
                  color: const Color(0xFF10B981).withValues(alpha: 0.40 + t * 0.16),
                  blurRadius: 26,
                  offset: const Offset(0, 10),
                ),
                BoxShadow(
                  color: const Color(0xFF06B6D4).withValues(alpha: 0.25 + t * 0.12),
                  blurRadius: 22,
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
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  if (_isStartingOneTap)
                    const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white),
                    )
                  else
                    const Icon(LucideIcons.messageCircle, color: Colors.white, size: 21),
                  const SizedBox(width: 10),
                  Flexible(
                    child: Text(
                      _isStartingOneTap
                          ? (isTa ? 'வாட்ஸ்அப் திறக்கிறது...' : 'Opening WhatsApp...')
                          : (isTa ? 'வாட்ஸ்அப் மூலம் உள்நுழைக' : 'Login via WhatsApp'),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 15.5,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 0.2,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _openGuestSampleQuizDialog(bool isTa) async {
    List<Map<String, dynamic>> sampleQs = [];
    final picked = <int, String>{};
    bool graded = false;
    try {
      final res = await http
          .get(Uri.parse('${AppEnv.apiUrl}/api/edu/pyq?count=3'))
          .timeout(const Duration(seconds: 7));
      if (res.statusCode == 200) {
        final d = json.decode(res.body);
        sampleQs = ((d['questions'] as List?) ?? [])
            .whereType<Map>()
            .map((m) => Map<String, dynamic>.from(m))
            .take(3)
            .toList();
      }
    } catch (_) {}
    if (!mounted) return;
    if (sampleQs.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(isTa ? 'மாதிரி வினாக்கள் ஏற்ற முடியவில்லை' : 'Could not load sample questions right now.')),
      );
      return;
    }
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          backgroundColor: const Color(0xFF0D1526),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          title: Text(
            isTa ? '📝 3-வினா மாதிரித் தேர்வு' : '📝 Try 3-Question Verified PYQ',
            style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w900),
          ),
          content: SizedBox(
            width: 380,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: List.generate(sampleQs.length, (i) {
                  final q = sampleQs[i];
                  final qTxt = formatReadableMath((isTa && (q['question_text_ta'] ?? '').toString().isNotEmpty ? q['question_text_ta'] : (q['question_text'] ?? '')).toString());
                  final opts = (q['options'] is Map) ? Map<String, dynamic>.from(q['options'] as Map) : const <String, dynamic>{};
                  final ans = (q['correct_option'] ?? 'A').toString().toUpperCase();
                  return Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFF111C35),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFF1E293B)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Q${i + 1}. $qTxt', style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w700)),
                        const SizedBox(height: 6),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: ['A', 'B', 'C', 'D'].where((k) => opts.containsKey(k)).map((k) {
                            final sel = picked[i] == k;
                            return ChoiceChip(
                              label: Text('$k. ${formatReadableMath(opts[k].toString())}', style: const TextStyle(fontSize: 11)),
                              selected: sel,
                              selectedColor: const Color(0xFF10B981),
                              onSelected: graded ? null : (_) => setDlg(() => picked[i] = k),
                            );
                          }).toList(),
                        ),
                        if (graded) ...[
                          const SizedBox(height: 6),
                          Text(
                            '${picked[i] == ans ? "✅" : "❌"} Ans: $ans · ${formatReadableMath((q['explanation'] ?? '').toString())}',
                            style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11),
                          ),
                        ],
                      ],
                    ),
                  );
                }),
              ),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close', style: TextStyle(color: Colors.white70))),
            ElevatedButton(
              onPressed: () => setDlg(() => graded = true),
              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black),
              child: Text(graded ? 'Tap 1-Tap Login to Unlock All →' : 'Check Score'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPhoneAuthSection(bool isLoading, bool isTa) {
    return Container(
      key: const ValueKey('phone_step'),
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: const Color(0xFF0D1526),
        borderRadius: BorderRadius.circular(24),
        border: Border.all(
          color: const Color(0xFF10B981).withValues(alpha: 0.30),
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.35),
            blurRadius: 24,
            offset: const Offset(0, 12),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: const Color(0xFF10B981).withValues(alpha: 0.08),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.25)),
            ),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: Image.asset(
                    'assets/vis_wa_tg_connect.jpg',
                    width: 84,
                    height: 48,
                    fit: BoxFit.cover,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isTa ? '💬 WhatsApp / ✈️ Telegram இணைப்பு' : '💬 WhatsApp / ✈️ Telegram Connect',
                        style: const TextStyle(color: Color(0xFF34D399), fontSize: 11, fontWeight: FontWeight.w900),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        isTa ? '1-தட்டலில் OTP & இலவச தினசரி பாடம்' : '1-Tap OTP unlock & daily ₹0 alerts',
                        style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 10),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          _buildColorfulWhatsAppButton(isLoading, isTa),
          const SizedBox(height: 10),
          Text(
            isTa
                ? '1-தட்டல் வாட்ஸ்அப் (+91 63810 29380) பாதுகாப்பான உள்நுழைவு'
                : '1-Tap instant verification via WhatsApp (+91 63810 29380)',
            textAlign: TextAlign.center,
            style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              const Expanded(child: Divider(color: Color(0xFF1E293B))),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 10),
                child: Text(
                  isTa ? 'அல்லது பிற முறைகள்' : 'OTHER LOGIN OPTIONS',
                  style: const TextStyle(
                    color: Color(0xFF64748B),
                    fontSize: 9.8,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.8,
                  ),
                ),
              ),
              const Expanded(child: Divider(color: Color(0xFF1E293B))),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => setState(() => _showPinCard = !_showPinCard),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFFE2E8F0),
                    backgroundColor: _showPinCard ? const Color(0x1A10B981) : const Color(0xFF111C35),
                    side: BorderSide(
                      color: _showPinCard ? const Color(0xFF10B981) : const Color(0xFF28354D),
                    ),
                    padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 8),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
                  ),
                  icon: const Icon(LucideIcons.keyRound, size: 15, color: Color(0xFF34D399)),
                  label: Text(
                    isTa ? 'மொபைல் & PIN' : 'Mobile & PIN',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => TelegramLauncher.openBot(
                    context,
                    rawUrl: 'https://t.me/Aishleetech_bot',
                  ),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFF38BDF8),
                    backgroundColor: const Color(0xFF111C35),
                    side: const BorderSide(color: Color(0xFF28354D)),
                    padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 8),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
                  ),
                  icon: const Icon(LucideIcons.send, size: 15),
                  label: Text(
                    isTa ? 'டெலிகிராம் உதவி' : 'Telegram Bot',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextButton.icon(
                  onPressed: () => _openGuestSampleQuizDialog(isTa),
                  icon: const Icon(LucideIcons.clipboardCheck, size: 13, color: Color(0xFF34D399)),
                  label: Text(
                    isTa ? '3 வினா மாதிரி' : 'Try 3-Q Sample',
                    style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11.5, fontWeight: FontWeight.w700),
                  ),
                ),
              ),
              Expanded(
                child: TextButton.icon(
                  onPressed: () => context.go('/guest/sia'),
                  icon: const Icon(LucideIcons.sparkles, size: 13, color: Color(0xFFC084FC)),
                  label: Text(
                    isTa ? 'SIA AI மாதிரி' : 'Try SIA AI Demo',
                    style: const TextStyle(color: Color(0xFFD8B4FE), fontSize: 11.5, fontWeight: FontWeight.w700),
                  ),
                ),
              ),
            ],
          ),
          if (_showPinCard) ...[
            const SizedBox(height: 14),
            TextField(
              controller: _phoneController,
              keyboardType: TextInputType.phone,
              maxLength: 10,
              style: const TextStyle(color: Colors.white, fontSize: 14.5, fontWeight: FontWeight.w700),
              decoration: InputDecoration(
                counterText: '',
                prefixIcon: const Icon(LucideIcons.smartphone, color: Color(0xFF34D399), size: 18),
                prefixText: '+91 ',
                prefixStyle: const TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.bold),
                hintText: isTa ? '10 இலக்க மொபைல் எண்' : '10-digit mobile number',
                hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 13),
                filled: true,
                fillColor: const Color(0xFF111C35),
                contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(13),
                  borderSide: const BorderSide(color: Color(0xFF334155)),
                ),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _pinController,
              keyboardType: TextInputType.number,
              maxLength: 4,
              obscureText: true,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 16,
                fontWeight: FontWeight.w800,
                letterSpacing: 4,
              ),
              decoration: InputDecoration(
                counterText: '',
                prefixIcon: const Icon(LucideIcons.lock, color: Color(0xFF38BDF8), size: 18),
                hintText: isTa ? '4-இலக்க PIN' : '4-digit Quick PIN',
                hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 13, letterSpacing: 0),
                filled: true,
                fillColor: const Color(0xFF111C35),
                contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(13),
                  borderSide: const BorderSide(color: Color(0xFF334155)),
                ),
              ),
            ),
            const SizedBox(height: 12),
            ElevatedButton.icon(
              onPressed: isLoading ? null : _loginWithMobileAndPin,
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF10B981),
                foregroundColor: const Color(0xFF060A14),
                padding: const EdgeInsets.symmetric(vertical: 13),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
              ),
              icon: isLoading
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF060A14)),
                    )
                  : const Icon(LucideIcons.shieldCheck, size: 17),
              label: Text(
                isTa ? 'PIN மூலம் திறக்க' : 'Unlock with PIN',
                style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900),
              ),
            ),
            const SizedBox(height: 8),
            TextButton.icon(
              onPressed: _tgOtpLoading ? null : () => _startTelegramOtpFallback(isTa),
              icon: _tgOtpLoading
                  ? const SizedBox(width: 13, height: 13, child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF38BDF8)))
                  : const Icon(LucideIcons.send, size: 13, color: Color(0xFF38BDF8)),
              label: Text(
                isTa ? 'முதல் முறையா? Telegram OTP மூலம் உள்நுழைக' : 'First-time? Login via Telegram OTP (@Aishleetech_bot)',
                style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11.5, fontWeight: FontWeight.w700),
              ),
            ),
            if (_tgOtpSent) ...[
              const SizedBox(height: 6),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _tgOtpController,
                      keyboardType: TextInputType.number,
                      maxLength: 6,
                      style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800, letterSpacing: 3),
                      decoration: InputDecoration(
                        counterText: '',
                        hintText: isTa ? '6-இலக்க OTP' : '6-digit Telegram OTP',
                        hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 12, letterSpacing: 0),
                        filled: true,
                        fillColor: const Color(0xFF111C35),
                        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFF38BDF8))),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    onPressed: isLoading ? null : _verifyTelegramOtp,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF0EA5E9),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    child: Text(isTa ? 'சரிபார்' : 'Verify', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5)),
                  ),
                ],
              ),
            ],
          ],
        ],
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
    final isTa = ref.watch(appLangProvider) == 'ta';

    return Scaffold(
      backgroundColor: const Color(0xFF060A14),
      bottomNavigationBar: const AisologyBrandFooter(),
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            final minW = (constraints.maxWidth - 40).clamp(0.0, double.infinity);
            final minH = (constraints.maxHeight - 28).clamp(0.0, double.infinity);
            return SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 20.0, vertical: 14.0),
              child: ConstrainedBox(
                constraints: BoxConstraints(minWidth: minW, minHeight: minH),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    // Top-right Language Toggle Pill
                    Align(
                      alignment: Alignment.centerRight,
                      child: InkWell(
                        onTap: () => ref.read(appLangProvider.notifier).toggle(),
                        borderRadius: BorderRadius.circular(999),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
                          decoration: BoxDecoration(
                            color: isTa ? const Color(0x2E10B981) : const Color(0xFF0D1526),
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(
                              color: isTa ? const Color(0xFF10B981) : const Color(0xFF1E293B),
                            ),
                          ),
                          child: Text(
                            isTa ? 'தமிழ் ✓ · EN' : 'தமிழ் / EN',
                            style: TextStyle(
                              color: isTa ? const Color(0xFF34D399) : Colors.white,
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ),
                    ),

                    // Center Brand Logo + True 3D AISOLOGY + Tagline + Tags + Login Options
                    Center(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 400),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            const Aisology3dHero(),
                            const SizedBox(height: 16),
                            _buildScopeTagsRow(isTa),
                            const SizedBox(height: 24),
                            AnimatedSwitcher(
                              duration: const Duration(milliseconds: 260),
                              child: switch (_step) {
                                AuthStep.phone => _buildPhoneAuthSection(isLoading, isTa),
                                AuthStep.otp => _buildOtpWaitingCard(),
                                AuthStep.setPin => _buildSetPinStep(isLoading),
                              },
                            ),
                          ],
                        ),
                      ),
                    ),

                    const SizedBox(height: 12),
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
