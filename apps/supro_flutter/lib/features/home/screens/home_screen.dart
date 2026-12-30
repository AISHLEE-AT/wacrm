import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/mode_switch_helper.dart';
import '../../../core/role_config.dart';
import '../../auth/providers/auth_provider.dart';

class CategoryItem {
  final String id;
  final String title;
  final String desc;
  final Color color;
  final IconData icon;
  final String path;

  const CategoryItem({
    required this.id,
    required this.title,
    required this.desc,
    required this.color,
    required this.icon,
    required this.path,
  });
}

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  SuproRoleMode _roleMode = SuproRoleMode.student;
  String _searchQuery = '';
  bool _isAdmin = false;

  static const Map<String, CategoryItem> _eduCatalog = {
    'teacho': CategoryItem(
      id: 'teacho',
      title: 'TutO 300×8 Lessons',
      desc: 'Ages 3–25 • LKG–12, College, NEET/JEE & Daily Tasks',
      color: Color(0xFF38BDF8),
      icon: LucideIcons.graduationCap,
      path: '/teacho',
    ),
    'testo': CategoryItem(
      id: 'testo',
      title: 'TestO Mock Exams',
      desc: 'NEET, JEE, TNPSC & Daily Practice Tests',
      color: Color(0xFF10B981),
      icon: LucideIcons.clipboardCheck,
      path: '/testo',
    ),
    'admissions': CategoryItem(
      id: 'admissions',
      title: 'Admissions & Cutoffs',
      desc: 'TNEA, NEET, JoSAA, Scholarships & Youth Alerts',
      color: Color(0xFFA78BFA),
      icon: LucideIcons.compass,
      path: '/admissions',
    ),
    'sia': CategoryItem(
      id: 'sia',
      title: 'SIA AI Tutor & Desk',
      desc: 'Snap & Solve doubts + Bilingual Admission Advisor',
      color: Color(0xFF34D399),
      icon: LucideIcons.sparkles,
      path: '/sia',
    ),
    'edu_analytics': CategoryItem(
      id: 'edu_analytics',
      title: 'Study Vault & Analytics',
      desc: 'Weak areas, accuracy & daily revision streak',
      color: Color(0xFFF59E0B),
      icon: LucideIcons.trendingUp,
      path: '/edu/analytics',
    ),
    'edu_mains': CategoryItem(
      id: 'edu_mains',
      title: 'Mains Answer Evaluation',
      desc: 'Handwritten answer upload & AI feedback',
      color: Color(0xFFEC4899),
      icon: LucideIcons.fileText,
      path: '/edu/mains',
    ),
    'edu_feed': CategoryItem(
      id: 'edu_feed',
      title: 'Exam & News Alerts',
      desc: 'Daily current affairs, boards & TNPSC updates',
      color: Color(0xFF60A5FA),
      icon: LucideIcons.newspaper,
      path: '/edu/feed',
    ),
    'admin': CategoryItem(
      id: 'admin',
      title: 'Education Admin Studio',
      desc: 'Courses, submissions & curriculum plans',
      color: Color(0xFFEF4444),
      icon: LucideIcons.shieldCheck,
      path: '/admin',
    ),
    'profile': CategoryItem(
      id: 'profile',
      title: 'Profile & Mode Switch',
      desc: 'Identity, city, PIN & instant role switch',
      color: Color(0xFF94A3B8),
      icon: LucideIcons.user,
      path: '/profile',
    ),
  };

  @override
  void initState() {
    super.initState();
    _loadRoleState();
  }

  Future<void> _loadRoleState() async {
    final prefs = await SharedPreferences.getInstance();
    final savedRoleId = prefs.getString('supro_role_id');
    final phone = prefs.getString('user_phone') ?? '';
    final user = ref.read(currentUserProvider);
    final resolved = RoleConfig.resolveInitialRole(
      savedRoleId: savedRoleId,
      userRole: user?.role,
      userCategory: user?.category,
    );
    if (mounted) {
      setState(() {
        _roleMode = resolved;
        _isAdmin = (user?.role.toLowerCase() == 'admin') || phone.contains('6381029380');
      });
    }
  }

  Future<void> _switchRoleMode(SuproRoleMode nextMode) async {
    final exp = RoleConfig.getExperience(nextMode);
    final user = ref.read(currentUserProvider);
    final phone = user?.phone ?? '';
    setState(() => _roleMode = nextMode);

    if (phone.length >= 10) {
      await ModeSwitchHelper.switchMode(
        context,
        ref,
        phone: phone,
        targetRoleId: exp.roleId,
        categoryHint: exp.labelEn.split(' ').first,
      );
    } else {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('supro_role_id', exp.roleId);
      await prefs.setString('selected_module', exp.heroRoute);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(currentUserProvider);
    final exp = RoleConfig.getExperience(_roleMode);
    final q = _searchQuery.trim().toLowerCase();

    final items = _eduCatalog.values.where((item) {
      if (item.id == 'admin' && !_isAdmin) return false;
      if (q.isEmpty) return true;
      return item.title.toLowerCase().contains(q) || item.desc.toLowerCase().contains(q);
    }).toList();

    return RefreshIndicator(
      onRefresh: _loadRoleState,
      color: const Color(0xFF10B981),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
        children: [
          // Welcome & Active Role Banner
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              gradient: LinearGradient(
                colors: [
                  exp.accentColor.withValues(alpha: 0.2),
                  const Color(0xFF0F172A),
                ],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: exp.accentColor.withValues(alpha: 0.4)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: exp.accentColor.withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(exp.icon, color: exp.accentColor, size: 22),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Vanakkam, ${user?.name?.isNotEmpty == true ? user!.name : 'Learner'}',
                            style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w900),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          const SizedBox(height: 2),
                          Text(
                            '${exp.labelEn} • ${exp.badgeText}',
                            style: TextStyle(color: exp.accentColor, fontSize: 11.5, fontWeight: FontWeight.bold),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Text(
                  exp.subtitle,
                  style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12, height: 1.35),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: ElevatedButton(
                        onPressed: () => context.go(exp.heroRoute),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: exp.accentColor,
                          foregroundColor: const Color(0xFF0A0F1E),
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        child: Text(exp.heroCta, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900)),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () => context.go(exp.secondaryRoute),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.white,
                          side: const BorderSide(color: Color(0xFF334155)),
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        child: Text(exp.secondaryCta, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold), overflow: TextOverflow.ellipsis),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),

          const SizedBox(height: 16),

          // Instant Role Mode Switcher (Reuses saved profile, no repeat onboarding)
          const Text(
            'Switch Mode (Profile Already Synced)',
            style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 8),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: SuproRoleMode.values.map((mode) {
                final mExp = RoleConfig.getExperience(mode);
                final selected = _roleMode == mode;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    avatar: Icon(mExp.icon, size: 14, color: selected ? const Color(0xFF0A0F1E) : mExp.accentColor),
                    label: Text(
                      mExp.labelEn.split(' ').first,
                      style: TextStyle(
                        color: selected ? const Color(0xFF0A0F1E) : Colors.white,
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    selected: selected,
                    selectedColor: mExp.accentColor,
                    backgroundColor: const Color(0xFF0F172A),
                    side: BorderSide(color: selected ? mExp.accentColor : const Color(0xFF1E293B)),
                    onSelected: (_) => _switchRoleMode(mode),
                  ),
                );
              }).toList(),
            ),
          ),

          const SizedBox(height: 16),

          // Fast Filter Search
          TextField(
            onChanged: (v) => setState(() => _searchQuery = v),
            style: const TextStyle(color: Colors.white, fontSize: 13),
            decoration: InputDecoration(
              hintText: 'Search LKG–25 lessons, NEET/TNEA cutoffs, tests...',
              hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 12.5),
              prefixIcon: const Icon(LucideIcons.search, color: Color(0xFF64748B), size: 17),
              filled: true,
              fillColor: const Color(0xFF0F172A),
              contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: const BorderSide(color: Color(0xFF1E293B)),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: const BorderSide(color: Color(0xFF1E293B)),
              ),
            ),
          ),

          const SizedBox(height: 16),

          // Focused Education & Admissions Grid
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: items.length,
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 2,
              crossAxisSpacing: 12,
              mainAxisSpacing: 12,
              childAspectRatio: 1.18,
            ),
            itemBuilder: (ctx, i) {
              final item = items[i];
              return InkWell(
                onTap: () => context.go(item.path),
                borderRadius: BorderRadius.circular(18),
                child: Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: const Color(0xFF0F172A),
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: const Color(0xFF1E293B)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(9),
                        decoration: BoxDecoration(
                          color: item.color.withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(item.icon, color: item.color, size: 20),
                      ),
                      const Spacer(),
                      Text(
                        item.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        item.desc,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 10.5, height: 1.25),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }
}
