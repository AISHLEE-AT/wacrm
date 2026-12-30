import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'env.dart';

enum SuproRoleMode { student, parent, educator, counselor, admin }

class RoleExperience {
  final SuproRoleMode mode;
  final String roleId;
  final String labelEn;
  final String labelTa;
  final String appTitle;
  final String subtitle;
  final String badgeText;
  final Color accentColor;
  final IconData icon;
  final String heroRoute;
  final String heroCta;
  final String secondaryRoute;
  final String secondaryCta;
  final List<String> moduleIds;

  const RoleExperience({
    required this.mode,
    required this.roleId,
    required this.labelEn,
    required this.labelTa,
    required this.appTitle,
    required this.subtitle,
    required this.badgeText,
    required this.accentColor,
    required this.icon,
    required this.heroRoute,
    required this.heroCta,
    required this.secondaryRoute,
    required this.secondaryCta,
    required this.moduleIds,
  });
}

class RoleConfig {
  static const Map<SuproRoleMode, RoleExperience> experiences = {
    SuproRoleMode.student: RoleExperience(
      mode: SuproRoleMode.student,
      roleId: 'student',
      labelEn: 'Student / Learner',
      labelTa: 'மாணவர் & தேர்வு பயிற்சி (300×8)',
      appTitle: 'AISOLOGY · TUTOR & EXAMS',
      subtitle: 'LKG–12, College, NEET/JEE, TNPSC 300×8 daily study & AI Tutor',
      badgeText: 'Learner • AI Tutor',
      accentColor: Color(0xFF38BDF8),
      icon: LucideIcons.graduationCap,
      heroRoute: '/teacho',
      heroCta: 'Open Daily Lessons (TutO)',
      secondaryRoute: '/testo',
      secondaryCta: 'Practice Mock Exams',
      moduleIds: ['teacho', 'testo', 'admissions', 'sia', 'edu_analytics', 'edu_mains', 'edu_feed'],
    ),
    SuproRoleMode.parent: RoleExperience(
      mode: SuproRoleMode.parent,
      roleId: 'parent',
      labelEn: 'Parent / Guardian',
      labelTa: 'பெற்றோர் வழிகாட்டி',
      appTitle: 'AISOLOGY · PARENT TRACKER',
      subtitle: 'Monitor child attendance, mock test accuracy & admissions deadlines',
      badgeText: 'Parent • Progress',
      accentColor: Color(0xFF10B981),
      icon: LucideIcons.users,
      heroRoute: '/home',
      heroCta: 'View Study Overview',
      secondaryRoute: '/admissions',
      secondaryCta: 'Check School & College Admissions',
      moduleIds: ['teacho', 'testo', 'admissions', 'sia', 'edu_analytics', 'edu_feed'],
    ),
    SuproRoleMode.educator: RoleExperience(
      mode: SuproRoleMode.educator,
      roleId: 'educator',
      labelEn: 'Teacher / Coach',
      labelTa: 'ஆசிரியர் & பயிற்சியாளர்',
      appTitle: 'AISOLOGY · COACHING STUDIO',
      subtitle: 'Manage curriculum plans, test banks & student submissions',
      badgeText: 'Coach • Curriculum',
      accentColor: Color(0xFFF59E0B),
      icon: LucideIcons.bookOpen,
      heroRoute: '/teacho',
      heroCta: 'Open Curriculum Studio',
      secondaryRoute: '/tuto_admin',
      secondaryCta: 'Review Submissions',
      moduleIds: ['teacho', 'testo', 'edu_mains', 'edu_analytics', 'sia', 'tuto_admin'],
    ),
    SuproRoleMode.counselor: RoleExperience(
      mode: SuproRoleMode.counselor,
      roleId: 'counselor',
      labelEn: 'Admissions Counselor',
      labelTa: 'கல்லூரி சேர்க்கை ஆலோசகர்',
      appTitle: 'AISOLOGY · ADMISSIONS DESK',
      subtitle: 'TNEA, NEET, JoSAA cutoff calculator, scholarships & career guidance',
      badgeText: 'Admissions • Cutoffs',
      accentColor: Color(0xFFA78BFA),
      icon: LucideIcons.compass,
      heroRoute: '/admissions',
      heroCta: 'Open Admissions & Cutoffs',
      secondaryRoute: '/sia',
      secondaryCta: 'Ask AI Admissions Advisor',
      moduleIds: ['admissions', 'sia', 'testo', 'teacho', 'edu_analytics', 'edu_feed'],
    ),
    SuproRoleMode.admin: RoleExperience(
      mode: SuproRoleMode.admin,
      roleId: 'admin',
      labelEn: 'Admin CRM',
      labelTa: 'நிர்வாக CRM',
      appTitle: 'AISOLOGY · ADMIN CRM',
      subtitle: 'Course Builder (TutO), Test Builder (TestO) & User Role Management CRM',
      badgeText: 'Admin • CRM',
      accentColor: Color(0xFFF59E0B),
      icon: LucideIcons.shieldCheck,
      heroRoute: '/admin',
      heroCta: 'Open Admin CRM',
      secondaryRoute: '/tuto_admin',
      secondaryCta: 'Course & Test Studio',
      moduleIds: ['admin', 'tuto_admin', 'teacho', 'testo', 'sia', 'edu_analytics'],
    ),
  };

  static const List<String> allModuleOrder = [
    'teacho',
    'testo',
    'admissions',
    'sia',
    'edu_analytics',
    'edu_mains',
    'edu_feed',
    'career',
    'admin',
    'profile',
  ];

  static RoleExperience getExperience(SuproRoleMode mode) =>
      experiences[mode] ?? experiences[SuproRoleMode.student]!;

  static SuproRoleMode fromString(String? raw) {
    final s = (raw ?? '').trim().toLowerCase();
    switch (s) {
      case 'parent':
      case 'family':
        return SuproRoleMode.parent;
      case 'teacher':
      case 'educator':
      case 'coach':
      case 'mentor':
        return SuproRoleMode.educator;
      case 'counselor':
      case 'advisor':
      case 'admissions':
        return SuproRoleMode.counselor;
      case 'admin':
      case 'super_admin':
      case 'app_admin':
      case 'pincode_admin':
        return SuproRoleMode.admin;
      default:
        return SuproRoleMode.student;
    }
  }

  static SuproRoleMode resolveInitialRole({
    String? savedRoleId,
    String? userRole,
    String? userCategory,
    String? phone,
  }) {
    final cleanPhone = (phone ?? '').replaceAll(RegExp(r'\D'), '');
    final phoneMatchesAdmin = cleanPhone.length >= 10 &&
        AppEnv.adminPhones.any((ap) {
          final cleanAp = ap.replaceAll(RegExp(r'\D'), '');
          return cleanPhone == cleanAp || cleanPhone.endsWith(cleanAp.length >= 10 ? cleanAp.substring(cleanAp.length - 10) : cleanAp);
        });
    final combined = '${savedRoleId ?? ''} ${userRole ?? ''} ${userCategory ?? ''}'.toLowerCase();
    if (phoneMatchesAdmin || combined.contains('admin')) {
      return SuproRoleMode.admin;
    }
    if (combined.contains('parent') || combined.contains('family')) {
      return SuproRoleMode.parent;
    }
    if (combined.contains('teacher') || combined.contains('educator') || combined.contains('coach')) {
      return SuproRoleMode.educator;
    }
    if (combined.contains('counselor') || combined.contains('advisor') || combined.contains('admission')) {
      return SuproRoleMode.counselor;
    }
    return SuproRoleMode.student;
  }
}
