import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/api_client.dart';
import '../../../core/app_lang_provider.dart';
import '../../../core/env.dart';
import '../../auth/providers/auth_provider.dart';

class AdminScreen extends StatelessWidget {
  const AdminScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0A0F1E),
        elevation: 0,
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
          onPressed: () => context.canPop() ? context.pop() : context.go('/home'),
        ),
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'AISOLOGY Admin CRM',
              style: TextStyle(fontWeight: FontWeight.w900, fontSize: 16.5, color: Colors.white),
            ),
            Text(
              'Course Builder · Test Builder · User Roles',
              style: TextStyle(fontSize: 10.5, color: Color(0xFFFBBF24), fontWeight: FontWeight.w700),
            ),
          ],
        ),
      ),
      body: const AdminCrmWorkspace(embeddedInHome: false),
    );
  }
}

class AdminCrmWorkspace extends ConsumerStatefulWidget {
  final bool embeddedInHome;
  final VoidCallback? onPreviewStudent;

  const AdminCrmWorkspace({
    super.key,
    this.embeddedInHome = false,
    this.onPreviewStudent,
  });

  @override
  ConsumerState<AdminCrmWorkspace> createState() => _AdminCrmWorkspaceState();
}

class _AdminCrmWorkspaceState extends ConsumerState<AdminCrmWorkspace> {
  int _tabIndex = 0; // 0: Users CRM, 1: Course Builder, 2: Test Builder, 3: Alerts & Tasks
  bool _isLoading = true;
  bool _usersLoading = false;
  String? _usersError;
  List<Map<String, dynamic>> _crmUsers = [];
  Map<String, dynamic> _crmStats = {};
  List<dynamic> _submissions = [];
  int _courseCount = 0;
  String _search = '';
  String _roleFilter = 'all';
  String _adminPhone10 = '';
  String _adminName = 'AISOLOGY Admin';

  final TextEditingController _searchCtrl = TextEditingController();
  final TextEditingController _alertCtrl = TextEditingController();
  String _alertTrack = 'ALL';
  bool _sendingAlert = false;
  bool _checkingMissing = false;

  @override
  void initState() {
    super.initState();
    _loadAllCrm();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    _alertCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAllCrm() async {
    setState(() => _isLoading = true);
    final prefs = await SharedPreferences.getInstance();
    final user = ref.read(currentUserProvider);
    final rawPhone = (user?.phone ?? prefs.getString('user_phone') ?? '').replaceAll(RegExp(r'\D'), '');
    final clean10 = rawPhone.length >= 10 ? rawPhone.substring(rawPhone.length - 10) : rawPhone;
    _adminPhone10 = clean10;
    _adminName = (user?.name?.isNotEmpty == true ? user!.name! : (prefs.getString('user_name') ?? 'AISOLOGY Admin'));

    try {
      final results = await Future.wait([
        ApiClient.getJson('/api/tuto/submissions/list', cacheKey: 'admin_sub_v1', ttlSeconds: 45).catchError((_) => <String, dynamic>{}),
        ApiClient.getJson('/api/tuto/courses', cacheKey: 'admin_courses_v1', ttlSeconds: 180).catchError((_) => <String, dynamic>{}),
      ]);
      final subMap = results[0] is Map ? results[0] as Map<String, dynamic> : <String, dynamic>{};
      final courseMap = results[1] is Map ? results[1] as Map<String, dynamic> : <String, dynamic>{};
      final courses = (courseMap['courses'] ?? courseMap['data'] ?? <dynamic>[]) as List<dynamic>;
      if (mounted) {
        setState(() {
          _submissions = (subMap['submissions'] ?? <dynamic>[]) as List<dynamic>;
          _courseCount = courses.length;
        });
      }
    } catch (_) {}

    await _loadUsersCrm();
    if (mounted) setState(() => _isLoading = false);
  }

  Future<void> _loadUsersCrm() async {
    if (_adminPhone10.length < 10) {
      if (mounted) {
        setState(() {
          _usersError = 'Admin phone not linked yet.';
          _usersLoading = false;
        });
      }
      return;
    }
    if (mounted) {
      setState(() {
        _usersLoading = true;
        _usersError = null;
      });
    }
    try {
      final uri = Uri.parse(
        '${AppEnv.apiUrl}/api/edu/admin/users?admin_phone=$_adminPhone10&search=${Uri.encodeComponent(_search)}&role=${Uri.encodeComponent(_roleFilter)}&limit=60',
      );
      final res = await http.get(uri).timeout(const Duration(seconds: 8));
      final data = json.decode(res.body) as Map<String, dynamic>;
      if (res.statusCode != 200) {
        if (mounted) {
          setState(() {
            _usersError = (data['error'] ?? 'Admin permission required').toString();
            _crmUsers = [];
            _usersLoading = false;
          });
        }
        return;
      }
      final list = ((data['users'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      final stats = (data['stats'] is Map) ? Map<String, dynamic>.from(data['stats'] as Map) : <String, dynamic>{};
      if (mounted) {
        setState(() {
          _crmUsers = list;
          _crmStats = stats;
          _usersLoading = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _usersError = 'Unable to sync live user CRM right now.';
          _usersLoading = false;
        });
      }
    }
  }

  void _openEditUserSheet(Map<String, dynamic> u) {
    String roleId = (u['app_role'] ?? u['role'] ?? 'student').toString().toLowerCase();
    if (!['student', 'parent', 'educator', 'counselor', 'admin'].contains(roleId)) {
      roleId = 'student';
    }
    String staffAuth = (u['staff_role'] ?? 'none').toString().toLowerCase();
    if (!['none', 'pincode_manager', 'pincode_admin', 'app_admin'].contains(staffAuth)) {
      staffAuth = 'none';
    }
    final courseCtrl = TextEditingController(text: (u['exam_goal'] ?? u['academic_class'] ?? 'class_10').toString());
    final dayCtrl = TextEditingController(text: '${u['unlocked_day'] ?? 1}');
    bool saving = false;

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF0D1526),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(18, 16, 18, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Manage User: ${u['full_name'] ?? 'Learner'}',
                  style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 2),
                Text(
                  '@${u['phone'] ?? ''} · ${u['district'] ?? 'Tamil Nadu'} ${u['pincode'] != null && '${u['pincode']}'.isNotEmpty ? '(${u['pincode']})' : ''}',
                  style: const TextStyle(color: Color(0xFF34D399), fontSize: 12),
                ),
                const SizedBox(height: 14),
                const Text('App Dashboard Role', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5, fontWeight: FontWeight.bold)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: ['student', 'parent', 'educator', 'counselor', 'admin'].map((r) {
                    final sel = roleId == r;
                    return ChoiceChip(
                      label: Text(r.toUpperCase(), style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: sel ? Colors.black : Colors.white)),
                      selected: sel,
                      selectedColor: const Color(0xFF10B981),
                      backgroundColor: const Color(0xFF0F172A),
                      onSelected: (_) => setSheet(() => roleId = r),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 12),
                const Text('Staff / Pincode Authority', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5, fontWeight: FontWeight.bold)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: ['none', 'pincode_manager', 'pincode_admin', 'app_admin'].map((sa) {
                    final sel = staffAuth == sa;
                    return ChoiceChip(
                      label: Text(sa.replaceAll('_', ' '), style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: sel ? Colors.black : Colors.white)),
                      selected: sel,
                      selectedColor: const Color(0xFFFBBF24),
                      backgroundColor: const Color(0xFF0F172A),
                      onSelected: (_) => setSheet(() => staffAuth = sa),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      flex: 2,
                      child: TextField(
                        controller: courseCtrl,
                        style: const TextStyle(color: Colors.white, fontSize: 13),
                        decoration: InputDecoration(
                          labelText: 'Course / Track',
                          labelStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                          filled: true,
                          fillColor: const Color(0xFF0F172A),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFF1E293B))),
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        controller: dayCtrl,
                        keyboardType: TextInputType.number,
                        style: const TextStyle(color: Colors.white, fontSize: 13),
                        decoration: InputDecoration(
                          labelText: 'Day (1-365)',
                          labelStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                          filled: true,
                          fillColor: const Color(0xFF0F172A),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFF1E293B))),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: ['LKG_FOUNDATION', 'CLASS_10', 'CLASS_12', 'NEET_UG', 'JEE_MAIN', 'TNPSC_G4', 'UG_ARTS_SCI'].map((tr) {
                    return ActionChip(
                      label: Text(tr, style: const TextStyle(fontSize: 10.5, color: Color(0xFF7DD3FC))),
                      backgroundColor: const Color(0xFF0F172A),
                      onPressed: () => courseCtrl.text = tr,
                    );
                  }).toList(),
                ),
                const SizedBox(height: 16),
                ElevatedButton.icon(
                  onPressed: saving
                      ? null
                      : () async {
                          setSheet(() => saving = true);
                          try {
                            final r1 = await http.post(
                              Uri.parse('${AppEnv.apiUrl}/api/edu/admin/users/role'),
                              headers: {'Content-Type': 'application/json'},
                              body: json.encode({
                                'admin_phone': _adminPhone10,
                                'target_phone': u['phone'],
                                'app_role': roleId,
                                'staff_role': staffAuth,
                                'pincode': 'ALL',
                              }),
                            );
                            if (r1.statusCode != 200) throw Exception('Role update failed');

                            final r2 = await http.post(
                              Uri.parse('${AppEnv.apiUrl}/api/edu/admin/users/course'),
                              headers: {'Content-Type': 'application/json'},
                              body: json.encode({
                                'admin_phone': _adminPhone10,
                                'target_phone': u['phone'],
                                'track_key': courseCtrl.text.trim(),
                                'unlocked_day': int.tryParse(dayCtrl.text.trim()) ?? 1,
                              }),
                            );
                            if (r2.statusCode != 200) throw Exception('Course update failed');

                            if (ctx.mounted) Navigator.pop(ctx);
                            if (mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text('Updated @${u['phone']} → $roleId · ${courseCtrl.text.trim()} Day ${dayCtrl.text.trim()}')),
                              );
                            }
                            await _loadUsersCrm();
                          } catch (e) {
                            setSheet(() => saving = false);
                            if (mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Error: $e')));
                            }
                          }
                        },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: const Color(0xFF060A14),
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  icon: saving
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.black))
                      : const Icon(LucideIcons.save, size: 16),
                  label: Text(saving ? 'Saving...' : 'Save Role, Authority & Track', style: const TextStyle(fontWeight: FontWeight.w900)),
                ),
              ],
            ),
          ),
        ),
      ),
    ).whenComplete(() {
      courseCtrl.dispose();
      dayCtrl.dispose();
    });
  }

  Future<void> _sendBroadcastAlert() async {
    final msg = _alertCtrl.text.trim();
    if (msg.isEmpty) return;
    setState(() => _sendingAlert = true);
    try {
      final res = await http.post(
        Uri.parse('${AppEnv.apiUrl}/api/edu/admin/alerts/send'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({
          'admin_phone': _adminPhone10,
          'title': 'AISOLOGY Admin Notice',
          'message': msg,
          'course_track': _alertTrack,
        }),
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(res.statusCode == 200 ? 'Alert sent to $_alertTrack learners!' : 'Failed to send alert (${res.statusCode})')),
        );
        if (res.statusCode == 200) _alertCtrl.clear();
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Alert error: $e')));
      }
    } finally {
      if (mounted) setState(() => _sendingAlert = false);
    }
  }

  Future<void> _triggerMissingTestoAlert() async {
    setState(() => _checkingMissing = true);
    try {
      final res = await http.post(
        Uri.parse('${AppEnv.apiUrl}/api/testo/admin/check-missing'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({'admin_phone': _adminPhone10}),
      );
      final data = json.decode(res.body);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(data['message']?.toString() ?? 'Checked next-day TestO plan & notified admin.')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Check failed: $e')));
      }
    } finally {
      if (mounted) setState(() => _checkingMissing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isTa = ref.watch(appLangProvider) == 'ta';
    if (_isLoading) {
      return const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)));
    }

    final totalUsers = _crmStats['total_users'] ?? _crmUsers.length;
    final students = _crmStats['student_count'] ?? '-';
    final cbtAttempts = _crmStats['total_cbt_attempts'] ?? '-';

    return RefreshIndicator(
      onRefresh: _loadAllCrm,
      color: const Color(0xFF10B981),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          // Top CRM Hero Card
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              gradient: const LinearGradient(
                colors: [Color(0xFF1E1B4B), Color(0xFF064E3B)],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: const Color(0xFFFBBF24).withValues(alpha: 0.45)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFBBF24).withValues(alpha: 0.2),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(LucideIcons.shieldCheck, color: Color(0xFFFBBF24), size: 22),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _adminName,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w900),
                          ),
                          Text(
                            '${isTa ? 'நிர்வாக CRM கட்டளை மையம்' : 'AISOLOGY Admin CRM'} · @$_adminPhone10',
                            style: const TextStyle(color: Color(0xFFFDE68A), fontSize: 11, fontWeight: FontWeight.w700),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      onPressed: _loadAllCrm,
                      icon: const Icon(LucideIcons.refreshCw, color: Colors.white70, size: 18),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                // Live KPI Strip
                Row(
                  children: [
                    _kpiBox('Users', '$totalUsers', const Color(0xFF38BDF8)),
                    const SizedBox(width: 8),
                    _kpiBox('Students', '$students', const Color(0xFF34D399)),
                    const SizedBox(width: 8),
                    _kpiBox('Courses', '$_courseCount', const Color(0xFFA78BFA)),
                    const SizedBox(width: 8),
                    _kpiBox('CBTs', '$cbtAttempts', const Color(0xFFFBBF24)),
                  ],
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    if (widget.embeddedInHome && widget.onPreviewStudent != null)
                      OutlinedButton.icon(
                        onPressed: widget.onPreviewStudent,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFF7DD3FC),
                          side: const BorderSide(color: Color(0xFF38BDF8)),
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        ),
                        icon: const Icon(LucideIcons.eye, size: 14),
                        label: Text(isTa ? 'மாணவர் பார்வை' : 'Preview Student View', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                      ),
                    OutlinedButton.icon(
                      onPressed: () => context.go('/profile'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white,
                        side: const BorderSide(color: Colors.white24),
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                      ),
                      icon: const Icon(LucideIcons.pencil, size: 14),
                      label: Text(isTa ? 'சுயவிவரம்' : 'Edit Profile', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold)),
                    ),
                  ],
                ),
              ],
            ),
          ),

          const SizedBox(height: 14),

          // 4 CRM Workspace Tabs
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                _tabPill(0, LucideIcons.users, isTa ? 'பயனர் & பங்குகள்' : 'Users & Roles'),
                const SizedBox(width: 8),
                _tabPill(1, LucideIcons.bookOpen, isTa ? 'பாட உருவாக்கி' : 'Course Builder'),
                const SizedBox(width: 8),
                _tabPill(2, LucideIcons.clipboardCheck, isTa ? 'தேர்வு உருவாக்கி' : 'Test Builder'),
                const SizedBox(width: 8),
                _tabPill(3, LucideIcons.bellRing, isTa ? 'அறிவிப்பு & பணிகள்' : 'Alerts & Tasks'),
              ],
            ),
          ),

          const SizedBox(height: 14),

          if (_tabIndex == 0) _buildUsersCrmTab(),
          if (_tabIndex == 1) _buildCourseBuilderTab(),
          if (_tabIndex == 2) _buildTestBuilderTab(),
          if (_tabIndex == 3) _buildAlertsTasksTab(),
        ],
      ),
    );
  }

  Widget _kpiBox(String label, String val, Color color) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
        decoration: BoxDecoration(
          color: const Color(0xFF0A0F1E).withValues(alpha: 0.65),
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: color.withValues(alpha: 0.3)),
        ),
        child: Column(
          children: [
            Text(val, style: TextStyle(color: color, fontSize: 15, fontWeight: FontWeight.w900)),
            const SizedBox(height: 2),
            Text(label, style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 10, fontWeight: FontWeight.w700)),
          ],
        ),
      ),
    );
  }

  Widget _tabPill(int idx, IconData icon, String label) {
    final active = _tabIndex == idx;
    return InkWell(
      onTap: () => setState(() => _tabIndex = idx),
      borderRadius: BorderRadius.circular(999),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: active ? const Color(0xFF10B981) : const Color(0xFF0F172A),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: active ? const Color(0xFF34D399) : const Color(0xFF1E293B)),
        ),
        child: Row(
          children: [
            Icon(icon, size: 14, color: active ? const Color(0xFF060A14) : const Color(0xFF94A3B8)),
            const SizedBox(width: 6),
            Text(
              label,
              style: TextStyle(
                color: active ? const Color(0xFF060A14) : Colors.white,
                fontSize: 12,
                fontWeight: FontWeight.w900,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildUsersCrmTab() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _searchCtrl,
                onSubmitted: (v) {
                  _search = v.trim();
                  _loadUsersCrm();
                },
                style: const TextStyle(color: Colors.white, fontSize: 12.5),
                decoration: InputDecoration(
                  hintText: 'Search phone, name, course, district...',
                  hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 12),
                  prefixIcon: const Icon(LucideIcons.search, size: 16, color: Color(0xFF94A3B8)),
                  filled: true,
                  fillColor: const Color(0xFF0F172A),
                  contentPadding: const EdgeInsets.symmetric(vertical: 10),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFF1E293B))),
                ),
              ),
            ),
            const SizedBox(width: 8),
            ElevatedButton(
              onPressed: () {
                _search = _searchCtrl.text.trim();
                _loadUsersCrm();
              },
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFFFBBF24),
                foregroundColor: const Color(0xFF060A14),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              child: const Text('Find', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 12)),
            ),
          ],
        ),
        const SizedBox(height: 8),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: ['all', 'student', 'parent', 'educator', 'counselor', 'admin'].map((r) {
              final sel = _roleFilter == r;
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text(r.toUpperCase(), style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: sel ? Colors.black : Colors.white)),
                  selected: sel,
                  selectedColor: const Color(0xFF38BDF8),
                  backgroundColor: const Color(0xFF0F172A),
                  onSelected: (_) {
                    setState(() => _roleFilter = r);
                    _loadUsersCrm();
                  },
                ),
              );
            }).toList(),
          ),
        ),
        const SizedBox(height: 10),
        if (_usersLoading)
          const Padding(
            padding: EdgeInsets.all(24),
            child: Center(child: CircularProgressIndicator(color: Color(0xFF38BDF8))),
          )
        else if (_usersError != null)
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: const Color(0x1AEF4444), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0x55EF4444))),
            child: Text(_usersError!, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
          )
        else if (_crmUsers.isEmpty)
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFF1E293B))),
            child: const Text('No users matched this filter.', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12)),
          )
        else
          ..._crmUsers.map((u) {
            final roleStr = (u['app_role'] ?? u['role'] ?? 'student').toString();
            final staffStr = (u['staff_role'] ?? 'none').toString();
            final trackStr = (u['exam_goal'] ?? u['academic_class'] ?? 'class_10').toString();
            final dayNum = u['unlocked_day'] ?? 1;
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(13),
              decoration: BoxDecoration(
                color: const Color(0xFF0F172A),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFF1E293B)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          (u['full_name'] ?? 'AISOLOGY User').toString(),
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13.5),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '@${u['phone'] ?? ''} · $trackStr · Day $dayNum',
                          style: const TextStyle(color: Color(0xFF34D399), fontSize: 11.5, fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(height: 4),
                        Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: [
                            _miniTag('Role: $roleStr', const Color(0xFF38BDF8)),
                            if (staffStr != 'none' && staffStr.isNotEmpty)
                              _miniTag(staffStr, const Color(0xFFFBBF24)),
                            if ((u['district'] ?? '').toString().isNotEmpty)
                              _miniTag('${u['district']}', const Color(0xFFA78BFA)),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    onPressed: () => _openEditUserSheet(u),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF1E293B),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    child: const Text('Edit Role', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
            );
          }),
      ],
    );
  }

  Widget _buildCourseBuilderTab() {
    return Column(
      children: [
        _crmActionCard(
          icon: LucideIcons.graduationCap,
          color: const Color(0xFF10B981),
          title: 'TutO 365×8 Course & Day Plan Studio',
          subtitle: 'Edit LKG–25 daily 8-hour plans, YouTube links, AI notes & ad-hoc courses.',
          cta: 'Open TutO Studio →',
          onTap: () => context.push('/tuto_admin'),
        ),
        const SizedBox(height: 10),
        _crmActionCard(
          icon: LucideIcons.trendingUp,
          color: const Color(0xFF38BDF8),
          title: 'Learner Progress & Weekly Reports',
          subtitle: 'Monitor course completion, streaks, SM-2 mastery & parent Telegram digests.',
          cta: 'Open Analytics →',
          onTap: () => context.push('/edu/analytics'),
        ),
        const SizedBox(height: 10),
        _crmActionCard(
          icon: LucideIcons.compass,
          color: const Color(0xFFA78BFA),
          title: 'Admissions & Cutoffs Desk',
          subtitle: 'Inspect TNEA, NEET, JoSAA counseling & institutional guidance.',
          cta: 'Open Admissions →',
          onTap: () => context.push('/admissions'),
        ),
      ],
    );
  }

  Widget _buildTestBuilderTab() {
    return Column(
      children: [
        _crmActionCard(
          icon: LucideIcons.shieldCheck,
          color: const Color(0xFF38BDF8),
          title: 'TestO Secure CBT Builder & Series',
          subtitle: 'Build 365×8 CBT tests, ad-hoc test series, AI question banks & proctoring toggles.',
          cta: 'Open Test Builder →',
          onTap: () => context.push('/tuto_admin'),
        ),
        const SizedBox(height: 10),
        _crmActionCard(
          icon: LucideIcons.clipboardCheck,
          color: const Color(0xFF10B981),
          title: 'Preview TestO Exam Arena',
          subtitle: 'Verify strict CBT timer, KaTeX math formulas, cohort leaderboard & video explainers.',
          cta: 'Open TestO →',
          onTap: () => context.push('/testo'),
        ),
        const SizedBox(height: 10),
        _crmActionCard(
          icon: LucideIcons.send,
          color: const Color(0xFFFBBF24),
          title: 'Telegram Next-Day Missing Test Check',
          subtitle: 'Audit tomorrow TestO hourly plans across active learner courses & alert admin on Telegram.',
          cta: _checkingMissing ? 'Checking...' : 'Check & Notify Admin',
          onTap: _checkingMissing ? () {} : _triggerMissingTestoAlert,
        ),
      ],
    );
  }

  Widget _buildAlertsTasksTab() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFF0F172A),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: const Color(0xFF1E293B)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'Broadcast Important Admin Alert',
                style: TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 14),
              ),
              const SizedBox(height: 4),
              const Text(
                'Shows immediately across TutO, TestO, SIA & mobile notification bar.',
                style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: _alertTrack,
                dropdownColor: const Color(0xFF0F172A),
                style: const TextStyle(color: Colors.white, fontSize: 12.5),
                decoration: InputDecoration(
                  labelText: 'Target Course Track',
                  labelStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                  filled: true,
                  fillColor: const Color(0xFF0A0F1E),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                ),
                items: const [
                  DropdownMenuItem(value: 'ALL', child: Text('All Registered Learners')),
                  DropdownMenuItem(value: 'CLASS_10', child: Text('Class 10 Board')),
                  DropdownMenuItem(value: 'CLASS_12', child: Text('Class 12 Board')),
                  DropdownMenuItem(value: 'NEET_UG', child: Text('NEET UG')),
                  DropdownMenuItem(value: 'JEE_MAIN', child: Text('JEE Main')),
                  DropdownMenuItem(value: 'TNPSC_G4', child: Text('TNPSC Group 4')),
                ],
                onChanged: (v) => setState(() => _alertTrack = v ?? 'ALL'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _alertCtrl,
                maxLines: 3,
                style: const TextStyle(color: Colors.white, fontSize: 12.5),
                decoration: InputDecoration(
                  hintText: 'Type urgent exam schedule, holiday update, or scholarship deadline...',
                  hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 12),
                  filled: true,
                  fillColor: const Color(0xFF0A0F1E),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                ),
              ),
              const SizedBox(height: 10),
              ElevatedButton.icon(
                onPressed: _sendingAlert ? null : _sendBroadcastAlert,
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFFF59E0B),
                  foregroundColor: const Color(0xFF060A14),
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                icon: const Icon(LucideIcons.send, size: 15),
                label: Text(_sendingAlert ? 'Sending...' : 'Send Broadcast Alert', style: const TextStyle(fontWeight: FontWeight.w900)),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        const Text(
          'Recent Student Task Submissions',
          style: TextStyle(color: Color(0xFF94A3B8), fontWeight: FontWeight.bold, fontSize: 12),
        ),
        const SizedBox(height: 8),
        if (_submissions.isEmpty)
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFF1E293B))),
            child: const Text('No pending submissions yet.', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12)),
          )
        else
          ..._submissions.take(20).map((sub) => Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFF1E293B))),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text((sub['student_name'] ?? sub['phone'] ?? 'Learner').toString(), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13)),
                    const SizedBox(height: 3),
                    Text('${sub['course_id'] ?? ''} • Day ${sub['day_number'] ?? '-'} • ${sub['status'] ?? 'submitted'}', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                  ],
                ),
              )),
      ],
    );
  }

  Widget _miniTag(String text, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(text, style: TextStyle(color: color, fontSize: 10, fontWeight: FontWeight.w700)),
    );
  }

  Widget _crmActionCard({
    required IconData icon,
    required Color color,
    required String title,
    required String subtitle,
    required String cta,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.all(15),
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [color.withValues(alpha: 0.16), const Color(0xFF0F172A)],
          ),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: color.withValues(alpha: 0.42)),
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: color.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(12)),
              child: Icon(icon, color: color, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: TextStyle(color: color, fontSize: 13.5, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 3),
                  Text(subtitle, style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 11.5)),
                  const SizedBox(height: 8),
                  Text(cta, style: const TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w800)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
