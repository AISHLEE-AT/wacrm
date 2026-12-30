import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/app_lang_provider.dart';
import '../../../core/env.dart';
import '../../../core/mode_switch_helper.dart';
import '../../../core/role_config.dart';
import '../../../core/telegram_launcher.dart';
import '../../admin/screens/admin_screen.dart';
import '../../auth/providers/auth_provider.dart';

class _BrandSectionItem {
  final String title;
  final String subtitle;
  final Color color;
  final IconData icon;
  final String route;
  final String imageAsset;

  const _BrandSectionItem({
    required this.title,
    required this.subtitle,
    required this.color,
    required this.icon,
    required this.route,
    required this.imageAsset,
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
  bool _previewStudentMode = false;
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
      title: 'TutO Daily Study',
      subtitle: 'LKG–12, College & Exam Videos',
      color: Color(0xFF10B981),
      icon: LucideIcons.graduationCap,
      route: '/teacho',
      imageAsset: 'assets/vis_tuto_study.jpg',
    ),
    _BrandSectionItem(
      title: 'TestO Mock Tests',
      subtitle: 'Daily Tests: School, NEET, JEE & TNPSC',
      color: Color(0xFF38BDF8),
      icon: LucideIcons.clipboardCheck,
      route: '/testo',
      imageAsset: 'assets/vis_testo_exam.jpg',
    ),
    _BrandSectionItem(
      title: 'SIA AI Helper',
      subtitle: 'Doubts, News, Letters & Milk/Flower',
      color: Color(0xFFA78BFA),
      icon: LucideIcons.sparkles,
      route: '/sia',
      imageAsset: 'assets/vis_sia_helper.jpg',
    ),
    _BrandSectionItem(
      title: 'AdmitO Admission Guide',
      subtitle: 'Courses (CA, Law, Film, Fashion, ITI, Diploma), Schools & PG',
      color: Color(0xFFFBBF24),
      icon: LucideIcons.compass,
      route: '/admissions',
      imageAsset: 'assets/vis_admito_pathways.jpg',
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
    final savedIsAdmin = prefs.getBool('supro_is_admin') ?? false;
    final user = ref.read(currentUserProvider);
    final phone = (user?.phone ?? prefs.getString('user_phone') ?? '')
        .replaceAll(RegExp(r'\D'), '');
    final cleanPhone10 = phone.length >= 10 ? phone.substring(phone.length - 10) : phone;
    final phoneIsAdmin = cleanPhone10.isNotEmpty &&
        AppEnv.adminPhones.any((ap) {
          final digits = ap.replaceAll(RegExp(r'\D'), '');
          final ap10 = digits.length >= 10 ? digits.substring(digits.length - 10) : digits;
          return cleanPhone10 == ap10;
        });
    final resolved = RoleConfig.resolveInitialRole(
      savedRoleId: savedRoleId,
      userRole: user?.role,
      userCategory: user?.category,
      phone: cleanPhone10,
    );

    if (mounted) {
      setState(() {
        _roleMode = resolved;
        _isAdmin = savedIsAdmin || phoneIsAdmin || (user?.role.toLowerCase() == 'admin');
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
          final serverIsAdmin = data['is_admin'] == true || (prof['role']?.toString().toLowerCase() == 'admin');
          final serverEffRole = (data['effective_role_id'] ?? '').toString().trim();
          await prefs.setBool('supro_is_admin', serverIsAdmin);
          if (serverEffRole.isNotEmpty && (savedRoleId == null || savedRoleId.isEmpty || serverIsAdmin)) {
            await prefs.setString('supro_role_id', serverEffRole);
          }

          if (mounted) {
            setState(() {
              _isAdmin = serverIsAdmin || phoneIsAdmin;
              if (serverIsAdmin && !_previewStudentMode) {
                _roleMode = SuproRoleMode.admin;
              } else if (serverEffRole.isNotEmpty && (savedRoleId == null || savedRoleId.isEmpty)) {
                _roleMode = RoleConfig.fromString(serverEffRole);
              }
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
              ...SuproRoleMode.values
                  .where((m) => _isAdmin || m != SuproRoleMode.admin)
                  .map((mode) {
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
                      setState(() {
                        _roleMode = mode;
                        if (mode == SuproRoleMode.admin) {
                          _previewStudentMode = false;
                        } else if (_isAdmin) {
                          _previewStudentMode = true;
                        }
                      });
                      if (phone.length >= 10 && mode != SuproRoleMode.admin) {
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
    final isTa = ref.watch(appLangProvider) == 'ta';

    if (_isAdmin && !_previewStudentMode) {
      return AdminCrmWorkspace(
        embeddedInHome: true,
        onPreviewStudent: () {
          setState(() {
            _previewStudentMode = true;
            if (_roleMode == SuproRoleMode.admin) {
              _roleMode = SuproRoleMode.student;
            }
          });
        },
      );
    }

    final activeDisplayMode = (_isAdmin && _previewStudentMode && _roleMode == SuproRoleMode.admin)
        ? SuproRoleMode.student
        : _roleMode;
    final exp = RoleConfig.getExperience(activeDisplayMode);
    final phone = user?.phone ?? '';
    final localizedRole = isTa
        ? (activeDisplayMode == SuproRoleMode.parent
            ? 'பெற்றோர் / பாதுகாவலர்'
            : activeDisplayMode == SuproRoleMode.educator
                ? 'ஆசிரியர் / பயிற்சியாளர்'
                : activeDisplayMode == SuproRoleMode.counselor
                    ? 'சேர்க்கை ஆலோசகர்'
                    : 'மாணவர்')
        : exp.labelEn;

    final List<_BrandSectionItem> roleBrandSections = switch (activeDisplayMode) {
      SuproRoleMode.parent => const [
          _BrandSectionItem(
            title: 'TutO Daily Study',
            subtitle: 'Monitor Child Daily 8-Hour Lessons',
            color: Color(0xFF10B981),
            icon: LucideIcons.graduationCap,
            route: '/teacho',
            imageAsset: 'assets/vis_tuto_study.jpg',
          ),
          _BrandSectionItem(
            title: 'Family Progress Report',
            subtitle: 'Check Marks, Mistakes & Study Hours',
            color: Color(0xFF38BDF8),
            icon: LucideIcons.trendingUp,
            route: '/edu/analytics',
            imageAsset: 'assets/vis_ecosystem_journey.jpg',
          ),
          _BrandSectionItem(
            title: 'AdmitO Admission Guide',
            subtitle: 'Schools (CBSE/IB), Colleges, SWOT & Abroad',
            color: Color(0xFFFBBF24),
            icon: LucideIcons.compass,
            route: '/admissions',
            imageAsset: 'assets/vis_admito_pathways.jpg',
          ),
          _BrandSectionItem(
            title: 'SIA AI Helper',
            subtitle: 'Letters, News & Daily Help Tools',
            color: Color(0xFFA78BFA),
            icon: LucideIcons.sparkles,
            route: '/sia',
            imageAsset: 'assets/vis_sia_helper.jpg',
          ),
        ],
      SuproRoleMode.educator => const [
          _BrandSectionItem(
            title: 'TutO Daily Study',
            subtitle: 'Daily Plans, Video Lessons & Student Doubts',
            color: Color(0xFF10B981),
            icon: LucideIcons.bookOpen,
            route: '/teacho',
            imageAsset: 'assets/vis_tuto_study.jpg',
          ),
          _BrandSectionItem(
            title: 'Answer Sheet & OMR Check',
            subtitle: 'Grade Handwritten Sheets & Bubble OMRs',
            color: Color(0xFF38BDF8),
            icon: LucideIcons.fileCheck2,
            route: '/edu/mains',
            imageAsset: 'assets/vis_testo_exam.jpg',
          ),
          _BrandSectionItem(
            title: 'TestO Mock Tests',
            subtitle: 'Online Tests, Question Banks & Ranks',
            color: Color(0xFFA78BFA),
            icon: LucideIcons.clipboardCheck,
            route: '/testo',
            imageAsset: 'assets/vis_testo_exam.jpg',
          ),
          _BrandSectionItem(
            title: 'AdmitO Admission Guide',
            subtitle: 'Student SWOT, Colleges & Video Guidance',
            color: Color(0xFFFBBF24),
            icon: LucideIcons.compass,
            route: '/admissions',
            imageAsset: 'assets/vis_admito_pathways.jpg',
          ),
        ],
      SuproRoleMode.counselor => const [
          _BrandSectionItem(
            title: 'AdmitO Admission Guide',
            subtitle: 'School (CBSE/IB), UG/PG SWOT & Videos',
            color: Color(0xFFFBBF24),
            icon: LucideIcons.compass,
            route: '/admissions',
            imageAsset: 'assets/vis_admito_pathways.jpg',
          ),
          _BrandSectionItem(
            title: 'Free Govt Scholarships',
            subtitle: 'Fee Waivers, Stipends & Open Dates',
            color: Color(0xFF38BDF8),
            icon: LucideIcons.award,
            route: '/edu/analytics',
            imageAsset: 'assets/vis_ecosystem_journey.jpg',
          ),
          _BrandSectionItem(
            title: 'SIA AI Helper',
            subtitle: 'Bilingual Letters, PDF Summaries & Tools',
            color: Color(0xFFA78BFA),
            icon: LucideIcons.sparkles,
            route: '/sia',
            imageAsset: 'assets/vis_sia_helper.jpg',
          ),
          _BrandSectionItem(
            title: 'TutO Daily Study',
            subtitle: 'LKG–12, College & Exam Plans',
            color: Color(0xFF10B981),
            icon: LucideIcons.graduationCap,
            route: '/teacho',
            imageAsset: 'assets/vis_tuto_study.jpg',
          ),
        ],
      _ => _brandSections,
    };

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
                  if (_isAdmin && _previewStudentMode)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: InkWell(
                        onTap: () => setState(() => _previewStudentMode = false),
                        borderRadius: BorderRadius.circular(12),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          decoration: BoxDecoration(
                            color: const Color(0x22FBBF24),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: const Color(0x66FBBF24)),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Icon(LucideIcons.shieldCheck, size: 15, color: Color(0xFFFBBF24)),
                              const SizedBox(width: 8),
                              Text(
                                isTa ? 'நிர்வாக CRM-க்கு திரும்பு ←' : 'Previewing ${exp.labelEn} · Back to Admin CRM',
                                style: const TextStyle(color: Color(0xFFFDE68A), fontSize: 11.5, fontWeight: FontWeight.w900),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  // 1. Compact User Greeting Strip (Pro App Header Card)
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0D1526),
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(
                        color: const Color(0xFF10B981).withValues(alpha: 0.30),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          children: [
                            Container(
                              width: 46,
                              height: 46,
                              padding: const EdgeInsets.all(2),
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
                            const SizedBox(width: 11),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    _profileName.isNotEmpty ? _profileName : 'AISOLOGY Learner',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 15.5,
                                      fontWeight: FontWeight.w900,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    [
                                      localizedRole,
                                      if (phone.isNotEmpty) '@$phone',
                                      _locationText,
                                    ].join(' · '),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                                  ),
                                ],
                              ),
                            ),
                            IconButton(
                              tooltip: isTa ? 'சுயவிவரம்' : 'Edit Profile',
                              onPressed: () => context.go('/profile'),
                              icon: const Icon(LucideIcons.pencil, size: 17, color: Color(0xFF34D399)),
                            ),
                            IconButton(
                              tooltip: isTa ? 'நிலை மாற்று' : 'Switch Mode',
                              onPressed: _showSwitchModeSheet,
                              icon: const Icon(LucideIcons.refreshCw, size: 17, color: Color(0xFF38BDF8)),
                            ),
                            if (_isAdmin)
                              IconButton(
                                tooltip: 'Admin CRM',
                                onPressed: () => context.go('/admin'),
                                icon: const Icon(LucideIcons.shieldCheck, size: 17, color: Color(0xFFFBBF24)),
                              ),
                          ],
                        ),
                        if (_familyLearners.length > 1) ...[
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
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
                  const SizedBox(height: 12),

                  // 2. Main Role Focus Card (Study Plan + Stats OR Role Desk)
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0D1526),
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(
                        color: exp.accentColor.withValues(alpha: 0.35),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (activeDisplayMode == SuproRoleMode.student) ...[
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Text(
                                  '🎯 ${_activeCourseLabel.isNotEmpty ? _activeCourseLabel : "Select Course"} · Day $_unlockedDay / 365',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(color: Color(0xFF7DD3FC), fontSize: 13.5, fontWeight: FontWeight.w900),
                                ),
                              ),
                              Text(
                                '$_hoursDoneToday / $_requiredHours hrs',
                                style: const TextStyle(color: Color(0xFF34D399), fontSize: 12, fontWeight: FontWeight.w900),
                              ),
                            ],
                          ),
                          const SizedBox(height: 7),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(999),
                            child: LinearProgressIndicator(
                              value: (_hoursDoneToday / _requiredHours).clamp(0.05, 1.0),
                              minHeight: 7,
                              backgroundColor: const Color(0xFF1E293B),
                              valueColor: const AlwaysStoppedAnimation<Color>(Color(0xFF10B981)),
                            ),
                          ),
                          const SizedBox(height: 12),
                          Row(
                            children: [
                              Expanded(
                                child: ElevatedButton.icon(
                                  onPressed: () => context.go('/teacho'),
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: const Color(0xFF10B981),
                                    foregroundColor: const Color(0xFF060A14),
                                    padding: const EdgeInsets.symmetric(vertical: 11),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                                  ),
                                  icon: const Icon(LucideIcons.play, size: 15),
                                  label: Text(
                                    isTa ? 'நாள் $_unlockedDay பாடம்' : 'Day $_unlockedDay Lesson',
                                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: OutlinedButton.icon(
                                  onPressed: () => context.go('/testo'),
                                  style: OutlinedButton.styleFrom(
                                    foregroundColor: const Color(0xFF38BDF8),
                                    side: const BorderSide(color: Color(0xFF38BDF8)),
                                    padding: const EdgeInsets.symmetric(vertical: 11),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                                  ),
                                  icon: const Icon(LucideIcons.clipboardCheck, size: 15),
                                  label: Text(
                                    isTa ? 'நாள் $_unlockedDay தேர்வு' : 'Day $_unlockedDay Test',
                                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900),
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            alignment: WrapAlignment.start,
                            children: [
                              _pulseBadge('🔥 $_streakDays Days', const Color(0xFF34D399)),
                              _pulseBadge('⭐ $_totalXp Pts', const Color(0xFF38BDF8)),
                              InkWell(
                                onTap: () => context.go('/edu/analytics'),
                                borderRadius: BorderRadius.circular(999),
                                child: _pulseBadge(
                                  _dueRevisionCount > 0 ? '🔁 Revise ($_dueRevisionCount)' : '🔁 Revise Mistakes',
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
                            ],
                          ),
                        ] else ...[
                          Text(
                            exp.heroCta,
                            style: TextStyle(color: exp.accentColor, fontSize: 14, fontWeight: FontWeight.w900),
                          ),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              if (activeDisplayMode == SuproRoleMode.parent) ...[
                                InkWell(onTap: () => context.go('/edu/analytics'), child: _pulseBadge('📊 Weekly Report', const Color(0xFF34D399))),
                                InkWell(onTap: () => context.go('/teacho'), child: _pulseBadge("📚 Child's TutO", const Color(0xFF38BDF8))),
                              ] else if (activeDisplayMode == SuproRoleMode.educator) ...[
                                InkWell(onTap: () => context.go('/edu/mains'), child: _pulseBadge('📝 Copy & OMR Grader', const Color(0xFFFBBF24))),
                                InkWell(onTap: () => context.go('/teacho'), child: _pulseBadge('📘 Teaching Plans', const Color(0xFF34D399))),
                              ] else ...[
                                InkWell(onTap: () => context.go('/admissions'), child: _pulseBadge('🎓 AdmitO & SWOT', const Color(0xFFA78BFA))),
                                InkWell(onTap: () => context.go('/sia'), child: _pulseBadge('🤖 SIA Helper', const Color(0xFF38BDF8))),
                              ],
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),

                  const SizedBox(height: 14),

                  // 3. 2x2 Clean Core App Grid
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        isTa
                            ? 'முக்கியப் பகுதிகள் · படிப்பு, தேர்வு, AI & சேர்க்கை'
                            : 'STUDY · MOCK TESTS · AI HELP · ADMISSIONS',
                        style: const TextStyle(
                          color: Color(0xFF94A3B8),
                          fontSize: 10.5,
                          fontWeight: FontWeight.w900,
                          letterSpacing: 0.9,
                        ),
                      ),
                      const SizedBox(height: 9),
                      for (var rowIdx = 0; rowIdx < roleBrandSections.length; rowIdx += 2) ...[
                        if (rowIdx > 0) const SizedBox(height: 10),
                        IntrinsicHeight(
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              for (var col = 0; col < 2; col++) ...[
                                if (col == 1) const SizedBox(width: 10),
                                Expanded(
                                  child: (rowIdx + col) < roleBrandSections.length
                                      ? Builder(
                                          builder: (ctx) {
                                            final idx = rowIdx + col;
                                            final item = roleBrandSections[idx];
                                            final title = isTa && activeDisplayMode == SuproRoleMode.student
                                                ? (idx == 0
                                                    ? 'TutO தினசரி பாடம்'
                                                    : idx == 1
                                                        ? 'TestO தேர்வு பயிற்சி'
                                                        : idx == 2
                                                            ? 'SIA AI உதவி'
                                                            : 'AdmitO வழிகாட்டி')
                                                : item.title;
                                            final subtitle = isTa && activeDisplayMode == SuproRoleMode.student
                                                ? (idx == 0
                                                    ? 'பள்ளி, கல்லூரி & வீடியோ'
                                                    : idx == 1
                                                        ? 'NEET, JEE & TNPSC தேர்வு'
                                                        : idx == 2
                                                            ? 'சந்தேகம், கடிதம், பால்'
                                                            : 'CBSE/IB, கல்லூரி & SWOT')
                                                : item.subtitle;
                                            return InkWell(
                                              onTap: () => context.go(item.route),
                                              borderRadius: BorderRadius.circular(16),
                                              child: Container(
                                                padding: const EdgeInsets.all(13),
                                                decoration: BoxDecoration(
                                                  gradient: LinearGradient(
                                                    begin: Alignment.topLeft,
                                                    end: Alignment.bottomRight,
                                                    colors: [
                                                      item.color.withValues(alpha: 0.22),
                                                      const Color(0xFF0F172A),
                                                    ],
                                                  ),
                                                  borderRadius: BorderRadius.circular(16),
                                                  border: Border.all(
                                                    color: item.color.withValues(alpha: 0.48),
                                                  ),
                                                ),
                                                child: Column(
                                                  crossAxisAlignment: CrossAxisAlignment.start,
                                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                                  children: [
                                                    ClipRRect(
                                                      borderRadius: BorderRadius.circular(10),
                                                      child: AspectRatio(
                                                        aspectRatio: 16 / 9,
                                                        child: Image.asset(
                                                          item.imageAsset,
                                                          fit: BoxFit.cover,
                                                        ),
                                                      ),
                                                    ),
                                                    const SizedBox(height: 8),
                                                    Column(
                                                      crossAxisAlignment: CrossAxisAlignment.start,
                                                      children: [
                                                        Row(
                                                          children: [
                                                            Icon(item.icon, color: item.color, size: 15),
                                                            const SizedBox(width: 5),
                                                            Expanded(
                                                              child: Text(
                                                                title,
                                                                maxLines: 1,
                                                                overflow: TextOverflow.ellipsis,
                                                                style: TextStyle(
                                                                  color: item.color,
                                                                  fontSize: 12.2,
                                                                  fontWeight: FontWeight.w900,
                                                                ),
                                                              ),
                                                            ),
                                                          ],
                                                        ),
                                                        const SizedBox(height: 2),
                                                        Text(
                                                          subtitle,
                                                          maxLines: 2,
                                                          overflow: TextOverflow.ellipsis,
                                                          style: const TextStyle(
                                                            color: Color(0xFFCBD5E1),
                                                            fontSize: 10.3,
                                                          ),
                                                        ),
                                                      ],
                                                    ),
                                                  ],
                                                ),
                                              ),
                                            );
                                          },
                                        )
                                      : const SizedBox.shrink(),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),

                  const SizedBox(height: 12),

                  // 3B. Visual Journey Card (How AISOLOGY Works LKG -> Career)
                  InkWell(
                    onTap: () => context.go('/teacho'),
                    borderRadius: BorderRadius.circular(16),
                    child: Container(
                      padding: const EdgeInsets.all(11),
                      decoration: BoxDecoration(
                        color: const Color(0xFF0F172A),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.35)),
                      ),
                      child: Row(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(10),
                            child: Image.asset(
                              'assets/vis_ecosystem_journey.jpg',
                              width: 108,
                              height: 61,
                              fit: BoxFit.cover,
                            ),
                          ),
                          const SizedBox(width: 11),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  isTa ? '🪜 4 எளிய படிகள் · LKG → கல்லூரி' : '🪜 4-Step Visual Learning Flow',
                                  style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11.5, fontWeight: FontWeight.w900),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  isTa
                                      ? 'பாடம் பார் → தேர்வு எழுது → SIA உதவி → கல்லூரி சேர்க்கை'
                                      : 'Watch Class → Pass Test → Ask SIA AI → Pick College & Career',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 10.5),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),

                  const SizedBox(height: 12),

                  // 4. Slim Support Row (WhatsApp & Telegram Helpers)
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
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                          icon: const Icon(LucideIcons.messageCircle, size: 15),
                          label: Text(
                            isTa ? 'வாட்ஸ்அப் உதவி' : 'WhatsApp Help',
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
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                          icon: const Icon(LucideIcons.send, size: 15),
                          label: Text(
                            isTa ? 'டெலிகிராம் உதவி' : 'Telegram Help',
                            style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                          ),
                        ),
                      ),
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

