import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'aisology_3d_brand.dart';
import 'app_lang_provider.dart';

class MainLayout extends ConsumerStatefulWidget {
  final Widget child;
  const MainLayout({super.key, required this.child});

  @override
  ConsumerState<MainLayout> createState() => _MainLayoutState();
}

class _MainLayoutState extends ConsumerState<MainLayout> {
  @override
  void initState() {
    super.initState();
    _syncLastModuleFromRoute();
  }

  Future<void> _syncLastModuleFromRoute() async {
    try {
      if (!mounted) return;
      final location = GoRouterState.of(context).matchedLocation;
      const eduModules = [
        '/teacho',
        '/tuto',
        '/testo',
        '/admissions',
        '/career',
        '/edu/analytics',
        '/edu/mains',
        '/edu/feed',
        '/sia',
        '/admin',
      ];
      if (eduModules.any((m) => location.startsWith(m))) {
        final prefs = await SharedPreferences.getInstance();
        await prefs.setString('selected_module', location);
      }
    } catch (_) {}
  }

  int _calculateSelectedIndex(BuildContext context) {
    final location = GoRouterState.of(context).matchedLocation;
    if (location == '/home' || location == '/dashboard') return 0;
    if (location.startsWith('/teacho') || location.startsWith('/tuto') || location.startsWith('/testo') || location.startsWith('/edu')) {
      return 1;
    }
    if (location.startsWith('/sia') || location.startsWith('/ai-assistant')) return 2;
    if (location.startsWith('/admissions') || location.startsWith('/career')) return 3;
    return 0;
  }

  void _onItemTapped(int index, BuildContext context) {
    switch (index) {
      case 0:
        context.go('/home');
        break;
      case 1:
        context.go('/teacho');
        break;
      case 2:
        context.go('/sia');
        break;
      case 3:
        context.go('/admissions');
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    final int currentIndex = _calculateSelectedIndex(context);
    final String location = GoRouterState.of(context).matchedLocation;
    final bool isTa = ref.watch(appLangProvider) == 'ta';
    final bool isHome = location == '/home' || location == '/dashboard';

    String? moduleLabel;
    IconData? moduleIcon;
    if (location.startsWith('/teacho') || location.startsWith('/tuto')) {
      moduleLabel = 'TutO Study';
      moduleIcon = LucideIcons.graduationCap;
    } else if (location.startsWith('/testo')) {
      moduleLabel = 'TestO Exams';
      moduleIcon = LucideIcons.clipboardCheck;
    } else if (location.startsWith('/admissions') || location.startsWith('/career')) {
      moduleLabel = 'Admissions';
      moduleIcon = LucideIcons.compass;
    } else if (location.startsWith('/edu/analytics')) {
      moduleLabel = 'Analytics';
      moduleIcon = LucideIcons.trendingUp;
    } else if (location.startsWith('/edu/mains')) {
      moduleLabel = 'Mains Eval';
      moduleIcon = LucideIcons.fileText;
    } else if (location.startsWith('/edu/feed')) {
      moduleLabel = 'Exam Alerts';
      moduleIcon = LucideIcons.newspaper;
    } else if (location.startsWith('/admin') || location.startsWith('/tuto_admin')) {
      moduleLabel = 'Edu Admin';
      moduleIcon = LucideIcons.shieldCheck;
    }

    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      appBar: PreferredSize(
        preferredSize: const Size.fromHeight(54),
        child: Container(
          color: const Color(0xFF0D1526),
          padding: const EdgeInsets.only(top: 6),
          child: SafeArea(
            bottom: false,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Row(
                children: [
                  Expanded(
                    child: isHome
                        ? Align(
                            alignment: Alignment.centerLeft,
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: const Color(0xFF132238),
                                borderRadius: BorderRadius.circular(999),
                                border: Border.all(
                                  color: const Color(0xFF10B981).withValues(alpha: 0.32),
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(LucideIcons.house, color: Color(0xFF34D399), size: 12),
                                  const SizedBox(width: 5),
                                  Text(
                                    isTa ? 'படிப்பு முகப்பு' : 'Study Home',
                                    style: const TextStyle(
                                      color: Color(0xFFE2E8F0),
                                      fontSize: 11,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          )
                        : Row(
                            children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(10),
                                child: Image.asset('assets/icon/app_icon.png', width: 30, height: 30, fit: BoxFit.cover),
                              ),
                              const SizedBox(width: 8),
                              const Flexible(
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'AISOLOGY',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 15.5,
                                        fontWeight: FontWeight.w900,
                                        color: Colors.white,
                                        letterSpacing: 0.4,
                                        height: 1.05,
                                      ),
                                    ),
                                    Text(
                                      'The Study of Super-Intelligence',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 8.2,
                                        fontWeight: FontWeight.w700,
                                        color: Color(0xFF34D399),
                                        letterSpacing: 0.15,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              if (moduleLabel != null) ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFF1E293B),
                                    borderRadius: BorderRadius.circular(10),
                                    border: Border.all(color: const Color(0xFF334155)),
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      if (moduleIcon != null) ...[
                                        Icon(moduleIcon, color: const Color(0xFF38BDF8), size: 11),
                                        const SizedBox(width: 3),
                                      ],
                                      Text(
                                        moduleLabel,
                                        style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 10, fontWeight: FontWeight.bold),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ],
                          ),
                  ),
                  const SizedBox(width: 6),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      InkWell(
                        onTap: () => ref.read(appLangProvider.notifier).toggle(),
                        borderRadius: BorderRadius.circular(10),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                          decoration: BoxDecoration(
                            color: isTa
                                ? const Color(0x2E10B981)
                                : const Color(0xFF1E293B),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(
                              color: isTa
                                  ? const Color(0xFF10B981)
                                  : const Color(0xFF334155),
                            ),
                          ),
                          child: Text(
                            isTa ? 'தமிழ் ✓' : 'தமிழ் / EN',
                            style: TextStyle(
                              color: isTa ? const Color(0xFF34D399) : Colors.white,
                              fontSize: 10.5,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ),
                      IconButton(
                        constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
                        padding: const EdgeInsets.all(6),
                        icon: const Icon(LucideIcons.sparkles, color: Color(0xFF10B981), size: 18),
                        tooltip: isTa ? 'SIA AI உதவியாளர்' : 'SIA AI Tutor',
                        onPressed: () => context.go('/sia'),
                      ),
                      IconButton(
                        constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
                        padding: const EdgeInsets.all(6),
                        icon: const Icon(LucideIcons.user, color: Color(0xFFCBD5E1), size: 18),
                        tooltip: isTa ? 'சுயவிவரம்' : 'Profile & Mode',
                        onPressed: () => context.go('/profile'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
      body: widget.child,
      bottomNavigationBar: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            decoration: const BoxDecoration(
              color: Color(0xFF0D1526),
              border: Border(top: BorderSide(color: Color(0xFF1E293B))),
            ),
            child: BottomNavigationBar(
              backgroundColor: const Color(0xFF0D1526),
              type: BottomNavigationBarType.fixed,
              currentIndex: currentIndex,
              selectedItemColor: const Color(0xFF10B981),
              unselectedItemColor: const Color(0xFF64748B),
              selectedFontSize: 11,
              unselectedFontSize: 11,
              onTap: (idx) => _onItemTapped(idx, context),
              items: [
                BottomNavigationBarItem(icon: const Icon(LucideIcons.house), label: isTa ? 'முகப்பு' : 'Home'),
                BottomNavigationBarItem(icon: const Icon(LucideIcons.graduationCap), label: isTa ? 'படிப்பு' : 'Study'),
                BottomNavigationBarItem(icon: const Icon(LucideIcons.sparkles), label: isTa ? 'AI உதவி' : 'SIA AI'),
                BottomNavigationBarItem(icon: const Icon(LucideIcons.compass), label: isTa ? 'சேர்க்கை' : 'Admissions'),
              ],
            ),
          ),
          const AisologyBrandFooter(),
        ],
      ),
    );
  }
}
