import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/aisology_3d_brand.dart';
import '../../../core/app_lang_provider.dart';
import '../../../core/env.dart';
import '../../../core/mode_switch_helper.dart';
import '../../../core/role_config.dart';
import '../../../core/telegram_launcher.dart';
import '../../auth/providers/auth_provider.dart';

class _BrandSectionItem {
  final String title;
  final String subtitle;
  final Color color;
  final IconData icon;
  final String route;

  const _BrandSectionItem({
    required this.title,
    required this.subtitle,
    required this.color,
    required this.icon,
    required this.route,
  });
}

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  SuproRoleMode _roleMode = SuproRoleMode.student;
  bool _isAdmin = false;
  String _avatarUrl = '';
  String _profileName = '';
  String _locationText = 'Tamil Nadu, India';
  String _activeCourseLabel = '';
  int _unlockedDay = 1;
  int _hoursDoneToday = 0;
  int _requiredHours = 6;
  int _streakDays = 0;
  int _totalXp = 100;
  int _dueRevisionCount = 0;
  String _weakestSubject = '';
  String _activeLearnerKey = 'primary';
  List<Map<String, dynamic>> _familyLearners = [];
  String _milkSummaryLabel = '';

  static const List<_BrandSectionItem> _brandSections = [
    _BrandSectionItem(
      title: 'TutO Smart Courses',
      subtitle: 'LKG–12, College & Entrance Prep',
      color: Color(0xFF10B981),
      icon: LucideIcons.graduationCap,
      route: '/teacho',
    ),
    _BrandSectionItem(
      title: 'TestO Exam Lab',
      subtitle: 'Mock Tests: NEET, JEE, TNPSC & Boards',
      color: Color(0xFF38BDF8),
      icon: LucideIcons.clipboardCheck,
      route: '/testo',
    ),
    _BrandSectionItem(
      title: 'SIA AI ToolBox',
      subtitle: 'Doubts, News, Links/PDF, Letters & Milk/Flower',
      color: Color(0xFFA78BFA),
      icon: LucideIcons.sparkles,
      route: '/sia',
    ),
  ];

  @override
  void initState() {
    super.initState();
    _loadProfileDashboard();
  }

  Future<void> _loadProfileDashboard() async {
    final prefs = await SharedPreferences.getInstance();
    final savedRoleId = prefs.getString('supro_role_id');
    final user = ref.read(currentUserProvider);
    final phone = (user?.phone ?? prefs.getString('user_phone') ?? '')
        .replaceAll(RegExp(r'\D'), '');
    final resolved = RoleConfig.resolveInitialRole(
      savedRoleId: savedRoleId,
      userRole: user?.role,
      userCategory: user?.category,
    );

    if (mounted) {
      setState(() {
        _roleMode = resolved;
        _isAdmin = (user?.role.toLowerCase() == 'admin') || phone.contains('6381029380');
        _avatarUrl = prefs.getString('user_avatar_url') ?? '';
        _profileName = user?.name?.isNotEmpty == true
            ? user!.name!
            : (prefs.getString('user_name') ?? 'AISOLOGY Learner');
        _locationText = user?.location?.isNotEmpty == true
            ? user!.location!
            : (prefs.getString('user_location') ?? 'Tamil Nadu, India');
        _activeCourseLabel = prefs.getString('supro_edu_track') ?? '';
        _unlockedDay = prefs.getInt('supro_unlocked_day') ?? 1;
        final cachedJson = prefs.getString('supro_dash_cache_json');
        if (cachedJson != null && cachedJson.isNotEmpty) {
          try {
            final cached = json.decode(cachedJson);
            if (cached is Map<String, dynamic>) {
              _hoursDoneToday = int.tryParse('${cached['hours_done_today'] ?? 0}') ?? 0;
              _requiredHours = (int.tryParse('${cached['required_hours'] ?? 6}') ?? 6).clamp(1, 24);
              _streakDays = int.tryParse('${cached['streak_days'] ?? 0}') ?? 0;
              _totalXp = int.tryParse('${cached['total_xp'] ?? 100}') ?? 100;
              _dueRevisionCount = int.tryParse('${cached['due_revision_count'] ?? 0}') ?? 0;
              _weakestSubject = (cached['weakest_subject'] ?? '').toString();
              _activeLearnerKey = (cached['active_learner_key'] ?? 'primary').toString();
              if (cached['course_label'] != null && '${cached['course_label']}'.isNotEmpty) {
                _activeCourseLabel = '${cached['course_label']}';
              }
            }
          } catch (_) {}
        }
      });
    }

    if (phone.length >= 10) {
      try {
        final clean10 = phone.substring(phone.length - 10);
        final res = await http
            .get(Uri.parse('${AppEnv.apiUrl}/api/family/hub?phone=$clean10'))
            .timeout(const Duration(seconds: 6));
        if (res.statusCode == 200) {
          final data = json.decode(res.body);
          final prof = (data['profile'] is Map) ? data['profile'] as Map : const {};
          final geo = (data['geo'] is Map) ? data['geo'] as Map : const {};
          final name = (prof['full_name'] ?? '').toString().trim();
          final avatar = (prof['avatar_url'] ?? '').toString().trim();
          final dist = (geo['district'] ?? '').toString().trim();
          final pin = (geo['pincode'] ?? '').toString().trim();
          final loc = (dist.isNotEmpty && pin.isNotEmpty)
              ? '$dist ($pin)'
              : (prof['full_address'] ?? prof['location'] ?? _locationText).toString();

          if (name.isNotEmpty) await prefs.setString('user_name', name);
          if (avatar.isNotEmpty) await prefs.setString('user_avatar_url', avatar);
          if (loc.isNotEmpty) await prefs.setString('user_location', loc);

          if (mounted) {
            setState(() {
              if (name.isNotEmpty) _profileName = name;
              if (avatar.isNotEmpty) _avatarUrl = avatar;
              if (loc.isNotEmpty) _locationText = loc;
            });
          }
        }
        final eduRes = await http
            .get(Uri.parse('${AppEnv.apiUrl}/api/edu/dashboard?phone=$clean10'))
            .timeout(const Duration(seconds: 6));
        if (eduRes.statusCode == 200) {
          final eduData = json.decode(eduRes.body);
          final stuMap = (eduData['student'] is Map) ? eduData['student'] as Map : const {};
          final trMap = (stuMap['track'] is Map)
              ? stuMap['track'] as Map
              : ((eduData['track'] is Map) ? eduData['track'] as Map : const {});
          final courseLbl = (trMap['label'] ?? stuMap['academic_class'] ?? trMap['key'] ?? '').toString().trim();
          final courseKey = (trMap['key'] ?? stuMap['exam_goal'] ?? '').toString().trim();
          final uDay = int.tryParse('${eduData['unlocked_day'] ?? stuMap['unlocked_day'] ?? 1}') ?? 1;
          final hrsDone = int.tryParse('${eduData['hours_done_today'] ?? stuMap['hours_done_today'] ?? 0}') ?? 0;
          final reqHrs = (int.tryParse('${eduData['required_hours'] ?? stuMap['required_hours'] ?? 6}') ?? 6).clamp(1, 24);
          final streak = int.tryParse('${stuMap['current_streak'] ?? 0}') ?? 0;
          final xp = int.tryParse('${stuMap['total_xp'] ?? 100}') ?? 100;
          final dueRev = int.tryParse('${eduData['due_revision_count'] ?? stuMap['due_revision_count'] ?? 0}') ?? 0;
          final weakMap = eduData['weakest_subject'] is Map ? eduData['weakest_subject'] as Map : const {};
          final weakSubj = (weakMap['subject_name'] ?? '').toString().trim();
          final actKey = (eduData['active_learner_key'] ?? stuMap['active_learner_key'] ?? 'primary').toString();
          final learnersRaw = eduData['family_learners'] is List
              ? (eduData['family_learners'] as List).whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList()
              : <Map<String, dynamic>>[];

          if (courseKey.isNotEmpty) {
            await prefs.setString('supro_edu_track', courseKey);
          }
          await prefs.setInt('supro_unlocked_day', uDay);
          await prefs.setString(
            'supro_dash_cache_json',
            json.encode({
              'course_label': courseLbl,
              'unlocked_day': uDay,
              'hours_done_today': hrsDone,
              'required_hours': reqHrs,
              'streak_days': streak,
              'total_xp': xp,
              'due_revision_count': dueRev,
              'weakest_subject': weakSubj,
              'active_learner_key': actKey,
            }),
          );
          if (mounted) {
            setState(() {
              if (courseLbl.isNotEmpty) _activeCourseLabel = courseLbl;
              _unlockedDay = uDay;
              _hoursDoneToday = hrsDone;
              _requiredHours = reqHrs;
              _streakDays = streak;
              _totalXp = xp;
              _dueRevisionCount = dueRev;
              _weakestSubject = weakSubj;
              _activeLearnerKey = actKey;
              _familyLearners = learnersRaw;
            });
          }
        }
        final milkRes = await http
            .get(Uri.parse('${AppEnv.apiUrl}/api/sia/toolbox/my-account?phone=$clean10&commodity=milk'))
            .timeout(const Duration(seconds: 4));
        if (milkRes.statusCode == 200) {
          final mData = json.decode(milkRes.body);
          final sum = (mData['summary'] is Map) ? mData['summary'] as Map : const {};
          final cnt = int.tryParse('${sum['entry_count'] ?? 0}') ?? 0;
          if (cnt > 0 && mounted) {
            setState(() {
              _milkSummaryLabel = '🥛 ${sum['total_quantity'] ?? 0}L (₹${sum['gross_amount'] ?? 0})';
            });
          }
        }
      } catch (_) {}
    }
  }

  Future<void> _switchFamilyLearner(String learnerKey) async {
    final prefs = await SharedPreferences.getInstance();
    final phone = (ref.read(currentUserProvider)?.phone ?? prefs.getString('user_phone') ?? '').replaceAll(RegExp(r'\D'), '');
    if (phone.length < 10) return;
    final clean10 = phone.substring(phone.length - 10);
    try {
      await http
          .post(
            Uri.parse('${AppEnv.apiUrl}/api/edu/family-learners/switch'),
            headers: {'Content-Type': 'application/json'},
            body: json.encode({'phone': clean10, 'learner_key': learnerKey}),
          )
          .timeout(const Duration(seconds: 6));
      await _loadProfileDashboard();
    } catch (_) {}
  }

  Future<void> _showQuickJumpSheet() async {
    final items = const [
      ['📚 TutO Smart Courses (365×8)', 'Daily video lessons & progression', '/teacho'],
      ['📝 TestO Exam Lab (CBT)', 'NEET, JEE, TNPSC & Board secure tests', '/testo'],
      ['🧰 SIA AI ToolBox (Doubts / News / PDF / Milk)', 'Ask doubts, summarize links, draft letters PDF, milk/flower', '/sia'],
      ['📰 Daily Current Affairs & Bits', 'Exam-specific Prelims & School briefs', '/edu/feed'],
      ['📊 Learning Analytics & Mastery', 'Subject accuracy & 7-day study heatmap', '/edu/analytics'],
      ['🎓 College Admissions & Cutoffs', 'TNEA, NEET & Scholarship desk', '/admissions'],
      ['✏️ Edit Profile & Gemini API Key', 'Photo, course, location & AI key settings', '/profile'],
    ];
    String query = '';
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF0D1526),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) {
          final q = query.trim().toLowerCase();
          final hits = items.where((it) => q.isEmpty || it[0].toLowerCase().contains(q) || it[1].toLowerCase().contains(q)).toList();
          return SafeArea(
            child: Padding(
              padding: EdgeInsets.fromLTRB(16, 14, 16, MediaQuery.of(ctx).viewInsets.bottom + 18),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text('🔍 QUICK JUMP · AISOLOGY', style: TextStyle(color: Color(0xFF34D399), fontSize: 11.5, fontWeight: FontWeight.w900, letterSpacing: 1)),
                  const SizedBox(height: 10),
                  TextField(
                    autofocus: true,
                    onChanged: (v) => setSheet(() => query = v),
                    style: const TextStyle(color: Colors.white),
                    decoration: InputDecoration(
                      prefixIcon: const Icon(LucideIcons.search, size: 17, color: Color(0xFF38BDF8)),
                      hintText: 'Search courses, CBT, letters PDF, milk account...',
                      hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 13),
                      filled: true,
                      fillColor: const Color(0xFF111C35),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                    ),
                  ),
                  const SizedBox(height: 10),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 320),
                    child: ListView.separated(
                      shrinkWrap: true,
                      itemCount: hits.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 6),
                      itemBuilder: (_, idx) {
                        final item = hits[idx];
                        return InkWell(
                          onTap: () {
                            Navigator.pop(ctx);
                            context.go(item[2]);
                          },
                          borderRadius: BorderRadius.circular(12),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            decoration: BoxDecoration(
                              color: const Color(0xFF111C35),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: const Color(0xFF1E293B)),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(item[0], style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13)),
                                const SizedBox(height: 2),
                                Text(item[1], style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Future<void> _showSwitchModeSheet() async {
    final user = ref.read(currentUserProvider);
    final phone = user?.phone ?? '';
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF0D1526),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 14, 18, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'Switch Learning Mode',
                style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 4),
              const Text(
                'Uses your saved profile automatically — no repeat onboarding.',
                style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
              ),
              const SizedBox(height: 12),
              ...SuproRoleMode.values.map((mode) {
                final mExp = RoleConfig.getExperience(mode);
                final selected = _roleMode == mode;
                return Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                      side: BorderSide(
                        color: selected ? mExp.accentColor : const Color(0xFF1E293B),
                      ),
                    ),
                    tileColor: const Color(0xFF0F172A),
                    leading: Icon(mExp.icon, color: mExp.accentColor, size: 20),
                    title: Text(
                      mExp.labelEn,
                      style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.bold),
                    ),
                    subtitle: Text(
                      mExp.subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                    ),
                    trailing: selected
                        ? Icon(LucideIcons.check, color: mExp.accentColor, size: 18)
                        : null,
                    onTap: () async {
                      Navigator.pop(ctx);
                      setState(() => _roleMode = mode);
                      if (phone.length >= 10) {
                        await ModeSwitchHelper.switchMode(
                          context,
                          ref,
                          phone: phone,
                          targetRoleId: mExp.roleId,
                          categoryHint: mExp.labelEn.split(' ').first,
                        );
                      } else {
                        final prefs = await SharedPreferences.getInstance();
                        await prefs.setString('supro_role_id', mExp.roleId);
                      }
                    },
                  ),
                );
              }),
            ],
          ),
        ),
      ),
    );
  }

  Widget _pulseBadge(String label, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(
        label,
        style: TextStyle(color: color, fontSize: 10.5, fontWeight: FontWeight.w800),
      ),
    );
  }

  Future<void> _openWhatsAppHelper() async {
    final uri = Uri.parse(
      'https://wa.me/916381029380?text=${Uri.encodeComponent('Hi AISOLOGY Helper, I need study & admissions help.')}',
    );
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {}
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('WhatsApp Helper: +91 63810 29380')),
      );
    }
  }

  Future<void> _openTelegramHelper(String phone) async {
    final clean = phone.replaceAll(RegExp(r'\D'), '');
    final clean10 = clean.length >= 10 ? clean.substring(clean.length - 10) : clean;
    final url = clean10.length == 10
        ? 'https://t.me/Aishleetech_bot?start=link_$clean10'
        : 'https://t.me/Aishleetech_bot';
    await TelegramLauncher.openBot(context, rawUrl: url);
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(currentUserProvider);
    final exp = RoleConfig.getExperience(_roleMode);
    final phone = user?.phone ?? '';
    final isTa = ref.watch(appLangProvider) == 'ta';
    final localizedRole = isTa
        ? (_roleMode == SuproRoleMode.parent
            ? 'பெற்றோர் / பாதுகாவலர்'
            : _roleMode == SuproRoleMode.educator
                ? 'ஆசிரியர் / பயிற்சியாளர்'
                : _roleMode == SuproRoleMode.counselor
                    ? 'சேர்க்கை ஆலோசகர்'
                    : 'மாணவர்')
        : exp.labelEn;

    return RefreshIndicator(
      onRefresh: _loadProfileDashboard,
      color: const Color(0xFF10B981),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final minW = (constraints.maxWidth - 32).clamp(0.0, double.infinity);
          final minH = (constraints.maxHeight - 30).clamp(0.0, double.infinity);
          return SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
            child: ConstrainedBox(
              constraints: BoxConstraints(minWidth: minW, minHeight: minH),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // 1. Top Logo + Centered 3D App Name + Official Tagline
                  const Aisology3dHero(compact: true),
                  const SizedBox(height: 16),

                  // 2. Profile Area: Photo + Profile Name + Edit Options
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0D1526),
                      borderRadius: BorderRadius.circular(24),
                      border: Border.all(
                        color: const Color(0xFF10B981).withValues(alpha: 0.32),
                      ),
                    ),
                    child: Column(
                      children: [
                        Container(
                          width: 84,
                          height: 84,
                          padding: const EdgeInsets.all(3),
                          decoration: const BoxDecoration(
                            shape: BoxShape.circle,
                            gradient: LinearGradient(
                              colors: [Color(0xFF10B981), Color(0xFF38BDF8)],
                            ),
                          ),
                          child: ClipOval(
                            child: _avatarUrl.startsWith('http')
                                ? Image.network(
                                    _avatarUrl,
                                    fit: BoxFit.cover,
                                    errorBuilder: (_, _, _) => Image.asset(
                                      'assets/icon/app_icon.png',
                                      fit: BoxFit.cover,
                                    ),
                                  )
                                : Image.asset('assets/icon/app_icon.png', fit: BoxFit.cover),
                          ),
                        ),
                        const SizedBox(height: 12),
                        Text(
                          _profileName.isNotEmpty ? _profileName : 'AISOLOGY Learner',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 19,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          [
                            if (phone.isNotEmpty) '+91 $phone',
                            _locationText,
                          ].join(' · '),
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                        ),
                        const SizedBox(height: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                          decoration: BoxDecoration(
                            color: exp.accentColor.withValues(alpha: 0.14),
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(
                              color: exp.accentColor.withValues(alpha: 0.35),
                            ),
                          ),
                          child: Text(
                            '$localizedRole · The Study of Super-Intelligence',
                            style: TextStyle(
                              color: exp.accentColor,
                              fontSize: 10.5,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                        const SizedBox(height: 8),
                        InkWell(
                          onTap: () => context.go('/teacho'),
                          borderRadius: BorderRadius.circular(999),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                            decoration: BoxDecoration(
                              color: const Color(0xFF0EA5E9).withValues(alpha: 0.14),
                              borderRadius: BorderRadius.circular(999),
                              border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.42)),
                            ),
                            child: Text(
                              '🎯 ${_activeCourseLabel.isNotEmpty ? _activeCourseLabel : "Select Course"} · Day $_unlockedDay / 365',
                              textAlign: TextAlign.center,
                              style: const TextStyle(color: Color(0xFF7DD3FC), fontSize: 11, fontWeight: FontWeight.w800),
                            ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                          decoration: BoxDecoration(
                            color: const Color(0xFF0A1120),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: const Color(0xFF1E293B)),
                          ),
                          child: Column(
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Text(
                                    isTa ? '⚡ இன்றைய தேர்ச்சி இலக்கு' : "⚡ Unlock Day ${(_unlockedDay + 1).clamp(1, 365)}",
                                    style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 10.5, fontWeight: FontWeight.w700),
                                  ),
                                  Text(
                                    '$_hoursDoneToday / $_requiredHours hrs',
                                    style: const TextStyle(color: Color(0xFF34D399), fontSize: 11, fontWeight: FontWeight.w900),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 5),
                              ClipRRect(
                                borderRadius: BorderRadius.circular(999),
                                child: LinearProgressIndicator(
                                  value: (_hoursDoneToday / _requiredHours).clamp(0.05, 1.0),
                                  minHeight: 5,
                                  backgroundColor: const Color(0xFF1E293B),
                                  valueColor: const AlwaysStoppedAnimation<Color>(Color(0xFF10B981)),
                                ),
                              ),
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                alignment: WrapAlignment.center,
                                children: [
                                  _pulseBadge('🔥 ${_streakDays}d Streak', const Color(0xFF34D399)),
                                  _pulseBadge('⚡ $_totalXp XP', const Color(0xFF38BDF8)),
                                  InkWell(
                                    onTap: () => context.go('/edu/analytics'),
                                    borderRadius: BorderRadius.circular(999),
                                    child: _pulseBadge(
                                      _dueRevisionCount > 0 ? '🔁 Replay ($_dueRevisionCount)' : '🔁 SM-2 Vault',
                                      const Color(0xFFC084FC),
                                    ),
                                  ),
                                  if (_weakestSubject.isNotEmpty)
                                    InkWell(
                                      onTap: () => context.go('/testo'),
                                      borderRadius: BorderRadius.circular(999),
                                      child: _pulseBadge('🎯 $_weakestSubject', const Color(0xFFFBBF24)),
                                    ),
                                  if (_milkSummaryLabel.isNotEmpty)
                                    InkWell(
                                      onTap: () => context.go('/sia'),
                                      borderRadius: BorderRadius.circular(999),
                                      child: _pulseBadge(_milkSummaryLabel, const Color(0xFF2DD4BF)),
                                    ),
                                  InkWell(
                                    onTap: _showQuickJumpSheet,
                                    borderRadius: BorderRadius.circular(999),
                                    child: _pulseBadge('🔍 Jump', Colors.white70),
                                  ),
                                ],
                              ),
                              if (_familyLearners.length > 1) ...[
                                const SizedBox(height: 8),
                                Wrap(
                                  spacing: 6,
                                  runSpacing: 6,
                                  alignment: WrapAlignment.center,
                                  children: _familyLearners.map((l) {
                                    final key = (l['learner_key'] ?? 'primary').toString();
                                    final isAct = key == _activeLearnerKey;
                                    return InkWell(
                                      onTap: () => _switchFamilyLearner(key),
                                      borderRadius: BorderRadius.circular(999),
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                                        decoration: BoxDecoration(
                                          color: isAct ? const Color(0x3310B981) : const Color(0xFF111C35),
                                          borderRadius: BorderRadius.circular(999),
                                          border: Border.all(color: isAct ? const Color(0xFF10B981) : const Color(0xFF334155)),
                                        ),
                                        child: Text(
                                          '🎓 ${l['learner_name'] ?? 'Learner'} · D${l['unlocked_day'] ?? 1}',
                                          style: TextStyle(color: isAct ? Colors.white : const Color(0xFFCBD5E1), fontSize: 10.5, fontWeight: FontWeight.w700),
                                        ),
                                      ),
                                    );
                                  }).toList(),
                                ),
                              ],
                            ],
                          ),
                        ),
                        const SizedBox(height: 16),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          alignment: WrapAlignment.center,
                          children: [
                            ElevatedButton.icon(
                              onPressed: () => context.go('/profile'),
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF10B981),
                                foregroundColor: const Color(0xFF060A14),
                                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              icon: const Icon(LucideIcons.pencil, size: 15),
                              label: Text(
                                isTa ? 'சுயவிவரம் & புகைப்படம்' : 'Edit Profile & Photo',
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900),
                              ),
                            ),
                            OutlinedButton.icon(
                              onPressed: _showSwitchModeSheet,
                              style: OutlinedButton.styleFrom(
                                foregroundColor: Colors.white,
                                side: const BorderSide(color: Color(0xFF334155)),
                                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              icon: const Icon(LucideIcons.refreshCw, size: 14, color: Color(0xFF38BDF8)),
                              label: Text(
                                isTa ? 'நிலை மாற்று' : 'Switch Mode',
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                              ),
                            ),
                            if (_isAdmin)
                              OutlinedButton.icon(
                                onPressed: () => context.go('/admin'),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: const Color(0xFFFBBF24),
                                  side: const BorderSide(color: Color(0x4DFBBF24)),
                                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                ),
                                icon: const Icon(LucideIcons.shieldCheck, size: 14),
                                label: Text(
                                  isTa ? 'நிர்வாகம்' : 'Admin',
                                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        const Divider(color: Color(0xFF1E293B), height: 1),
                        const SizedBox(height: 12),
                        Row(
                          children: [
                            Expanded(
                              child: OutlinedButton.icon(
                                onPressed: _openWhatsAppHelper,
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: const Color(0xFF34D399),
                                  backgroundColor: const Color(0x1410B981),
                                  side: const BorderSide(color: Color(0x5510B981)),
                                  padding: const EdgeInsets.symmetric(vertical: 10),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                ),
                                icon: const Icon(LucideIcons.messageCircle, size: 15),
                                label: Text(
                                  isTa ? 'வாட்ஸ்அப் உதவி' : 'WhatsApp Helper',
                                  style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: OutlinedButton.icon(
                                onPressed: () => _openTelegramHelper(phone),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: const Color(0xFF38BDF8),
                                  backgroundColor: const Color(0x140EA5E9),
                                  side: const BorderSide(color: Color(0x550EA5E9)),
                                  padding: const EdgeInsets.symmetric(vertical: 10),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                ),
                                icon: const Icon(LucideIcons.send, size: 15),
                                label: Text(
                                  isTa ? 'டெலிகிராம் உதவி' : 'Telegram Helper',
                                  style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 18),

                  // 3. Bottom Branding App Sections (3 Clean Core Modules)
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Center(
                        child: ShaderMask(
                          shaderCallback: (bounds) => const LinearGradient(
                            colors: [
                              Color(0xFF34D399),
                              Color(0xFF38BDF8),
                              Color(0xFFC084FC),
                              Color(0xFFFBBF24),
                            ],
                          ).createShader(bounds),
                          child: Text(
                            isTa
                                ? 'AISOLOGY — கற்று, பயிற்சி செய்து உயர்ந்திட'
                                : 'EXPLORE AISOLOGY · STUDY, PRACTICE & GROW',
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 10.5,
                              fontWeight: FontWeight.w900,
                              letterSpacing: 1.0,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      ..._brandSections.asMap().entries.map((entry) {
                        final idx = entry.key;
                        final item = entry.value;
                        final title = isTa
                            ? (idx == 0
                                ? 'TutO ஸ்மார்ட் பாடங்கள்'
                                : idx == 1
                                    ? 'TestO தேர்வு ஆய்வகம்'
                                    : 'SIA AI கருவிப் பெட்டகம்')
                            : item.title;
                        final subtitle = isTa
                            ? (idx == 0
                                ? 'பள்ளி, கல்லூரி & நுழைவுத் தேர்வுப் பயிற்சி'
                                : idx == 1
                                    ? 'NEET, JEE, TNPSC & பொதுத் தேர்வு'
                                    : 'சந்தேகம், செய்தி, கடிதம் PDF & பால்/பூ கணக்கு')
                            : item.subtitle;
                        return Padding(
                          padding: EdgeInsets.only(bottom: idx < _brandSections.length - 1 ? 10 : 0),
                          child: InkWell(
                            onTap: () => context.go(item.route),
                            borderRadius: BorderRadius.circular(14),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  begin: Alignment.topLeft,
                                  end: Alignment.bottomRight,
                                  colors: [
                                    item.color.withValues(alpha: 0.22),
                                    const Color(0xFF0F172A),
                                  ],
                                ),
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(
                                  color: item.color.withValues(alpha: 0.48),
                                ),
                              ),
                              child: Row(
                                children: [
                                  Container(
                                    padding: const EdgeInsets.all(9),
                                    decoration: BoxDecoration(
                                      color: item.color.withValues(alpha: 0.18),
                                      borderRadius: BorderRadius.circular(11),
                                    ),
                                    child: Icon(item.icon, color: item.color, size: 19),
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          title,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            color: item.color,
                                            fontSize: 13,
                                            fontWeight: FontWeight.w900,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          subtitle,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                            color: Color(0xFFCBD5E1),
                                            fontSize: 11,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  Icon(LucideIcons.chevronRight, color: item.color, size: 16),
                                ],
                              ),
                            ),
                          ),
                        );
                      }),
                    ],
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

