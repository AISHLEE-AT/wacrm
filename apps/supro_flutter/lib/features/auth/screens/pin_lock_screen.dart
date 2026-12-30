import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/aisology_3d_brand.dart';
import '../../../core/session_lock.dart';
import '../providers/auth_provider.dart';

class PinLockScreen extends ConsumerStatefulWidget {
  const PinLockScreen({super.key});

  @override
  ConsumerState<PinLockScreen> createState() => _PinLockScreenState();
}

class _PinLockScreenState extends ConsumerState<PinLockScreen> {
  final TextEditingController _pinCtrl = TextEditingController();
  bool _unlocking = false;
  String? _error;

  @override
  void dispose() {
    _pinCtrl.dispose();
    super.dispose();
  }

  Future<void> _unlock() async {
    final cleanPin = _pinCtrl.text.replaceAll(RegExp(r'\D'), '');
    if (cleanPin.length != 4) return;
    setState(() {
      _unlocking = true;
      _error = null;
    });
    try {
      final prefs = await SharedPreferences.getInstance();
      final user = ref.read(currentUserProvider);
      final phone = (user?.phone ?? prefs.getString('user_phone') ?? '')
          .replaceAll(RegExp(r'\D'), '');
      if (phone.length < 10) {
        if (mounted) context.go('/login');
        return;
      }

      await ref.read(authControllerProvider.notifier).loginWithPin(
        phone: phone.substring(phone.length - 10),
        pin: cleanPin,
      );
      SessionLock.markUnlocked();
      if (mounted) context.go('/startup');
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _unlocking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(currentUserProvider);
    final username = user?.phone ?? '';
    final cleanPinLen = _pinCtrl.text.replaceAll(RegExp(r'\D'), '').length;

    return Scaffold(
      backgroundColor: const Color(0xFF060A14),
      bottomNavigationBar: const AisologyBrandFooter(),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 380),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Aisology3dHero(),
                  const SizedBox(height: 28),
                  Container(
                    padding: const EdgeInsets.all(22),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0D1526),
                      borderRadius: BorderRadius.circular(24),
                      border: Border.all(
                        color: const Color(0xFF10B981).withValues(alpha: 0.35),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            const Icon(LucideIcons.lock, color: Color(0xFFFBBF24), size: 16),
                            const SizedBox(width: 6),
                            Text(
                              username.isNotEmpty
                                  ? 'App PIN Lock · @$username'
                                  : 'App PIN Lock Active',
                              style: const TextStyle(
                                color: Color(0xFFFBBF24),
                                fontSize: 12,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        TextField(
                          controller: _pinCtrl,
                          keyboardType: TextInputType.number,
                          maxLength: 4,
                          obscureText: true,
                          autofocus: true,
                          textAlign: TextAlign.center,
                          onChanged: (v) {
                            setState(() {});
                            if (v.replaceAll(RegExp(r'\D'), '').length == 4) {
                              _unlock();
                            }
                          },
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 24,
                            fontWeight: FontWeight.w900,
                            letterSpacing: 10,
                          ),
                          decoration: InputDecoration(
                            counterText: '',
                            hintText: '••••',
                            hintStyle: const TextStyle(color: Color(0xFF475569)),
                            filled: true,
                            fillColor: const Color(0xFF111C35),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(16),
                              borderSide: BorderSide.none,
                            ),
                          ),
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: 10),
                          Text(
                            _error!,
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              color: Color(0xFFF87171),
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                        const SizedBox(height: 14),
                        ElevatedButton(
                          onPressed: (_unlocking || cleanPinLen != 4) ? null : _unlock,
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF10B981),
                            disabledBackgroundColor: const Color(0xFF1E293B),
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                            ),
                          ),
                          child: _unlocking
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                )
                              : const Text(
                                  'Unlock App',
                                  style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14.5),
                                ),
                        ),
                        const SizedBox(height: 8),
                        TextButton(
                          onPressed: () async {
                            SessionLock.lockNow();
                            await ref.read(authControllerProvider.notifier).signOut();
                            if (context.mounted) context.go('/login');
                          },
                          child: const Text(
                            'Re-Verify via WhatsApp Login',
                            style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                          ),
                        ),
                      ],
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
}
